import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import { marca } from './preparo-chat.ts';
import { matarArvore } from '../agents/matar.ts';
import { CodexRpc, type RpcCliente, type RpcMensagem } from '../app/voz-ao-vivo.ts';
import type { Bot } from './registry.ts';
import type { Saida } from './runner.ts';
import type { CriarRpc } from './voz-rapida.ts';

export interface PortaChat {
  url: string; token: string; listou?(): boolean;
  vincular?(fio: object): string | null;
  desvincular?(encerrar?: boolean): void;
}

interface Rodada {
  parcial?(texto: string): void;
  versaoSkills?: string;
  bin: string; env: NodeJS.ProcessEnv; conta?: string; bot: Bot; pasta: string;
  codexModelo?: string; codexEsforco?: string; prompt: string; pedido: string;
  imagens?: string[]; pastas?: string[]; sessao?: { id: string; retomar: boolean } | null;
  porta?: PortaChat | null;
  sinal: AbortSignal; esperando(): boolean; aoSair(linha: string): void; mudancas: string[];
}
interface Erro { message?: string; codexErrorInfo?: unknown }
interface Turno { id: string; status: string; error?: Erro }
interface Uso { inputTokens: number; cachedInputTokens: number; outputTokens: number }
interface SaidaChat extends Saida { ultima: string; avisoCorrecao?: string }
type Recusar = () => void;
const entrada = (text: string, imagens?: string[]) => [
  { type: 'text', text, text_elements: [] }, ...(imagens ?? []).map(path => ({ type: 'localImage', path })),
];

function mensagem(e?: Erro): string {
  const info = e?.codexErrorInfo;
  const limite = ['usageLimitExceeded', 'rateLimitExceeded', 'serverOverloaded'].includes(String(info)) ||
    (info && typeof info === 'object' && Object.values(info).some(v => v?.httpStatusCode === 429));
  return (limite ? 'IA no limite de uso. ' : '') + (e?.message ?? (limite ? '' : 'Falha do Codex.'));
}

// O exec escreve o texto final inteiro em -o. A transcrição limita o tamanho de cada fala.
class Eventos {
  private stdout = '';
  private ultima = '';
  private erro = '';
  private uso?: Uso;
  private item?: string;
  private texto = '';
  private proxima = 0;
  private timer?: NodeJS.Timeout;

  private mostrar(texto: string) {
    try { this.r.parcial?.(texto); } catch { /* A tela não interrompe a rodada. */ }
  }

  private publicar = () => {
    this.timer = undefined;
    if (this.r.sinal.aborted) return;
    this.proxima = performance.now() + 125;
    let texto = this.texto;
    const token = this.r.porta?.token;
    if (token) {
      texto = texto.replaceAll(token, '[oculto]');
      // Até a chave pode vir dividida entre dois deltas.
      for (let n = token.length - 1; n > 0; n--) {
        if (texto.endsWith(token.slice(0, n))) { texto = texto.slice(0, -n); break; }
      }
    }
    if (texto) this.mostrar(texto);
  };

  limpar() {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.item = undefined;
    if (this.texto) this.mostrar('');
    this.texto = '';
    this.ultima = '';
  }

  constructor(private readonly r: Rodada) {}

  escrever(evento: object, acompanhar = true) {
    const json = JSON.stringify(evento);
    const linha = (this.r.porta ? json.replaceAll(this.r.porta.token, '[oculto]') : json) + '\n';
    this.stdout += linha;
    if (!acompanhar) return;
    try { this.r.aoSair(linha); } catch { /* O acompanhamento não interrompe o pedido. */ }
  }

  receber(method: string, p: Record<string, unknown>) {
    if (method === 'item/started') {
      const item = p.item as { type: string; id: string; phase?: string };
      if (item?.type === 'agentMessage' && item.phase === 'final_answer' && item.id) {
        this.limpar();
        this.item = item.id;
      }
    } else if (method === 'item/agentMessage/delta' && this.item && p.itemId === this.item && typeof p.delta === 'string') {
      this.texto += p.delta;
      const falta = this.proxima - performance.now();
      if (!this.timer) {
        if (falta <= 0) this.publicar();
        else this.timer = setTimeout(this.publicar, falta);
      }
    } else if (method === 'thread/tokenUsage/updated') {
      const ultimo = (p.tokenUsage as { last?: Uso })?.last;
      if (ultimo) marca('codex.ultimo', undefined, { entrada: ultimo.inputTokens, cache: ultimo.cachedInputTokens });
      // O total é cumulativo. TotaisDoCodex desconta as mensagens anteriores, inclusive as do exec.
      this.uso = (p.tokenUsage as { total?: Uso })?.total ?? this.uso;
    } else if (method === 'error') {
      this.limpar();
      if (!p.willRetry) this.erro = mensagem(p.error as Erro);
    } else if (method === 'item/completed') {
      const i = p.item as Record<string, unknown>;
      const tipo = { agentMessage: 'agent_message', webSearch: 'web_search', fileChange: 'file_change',
        commandExecution: 'command_execution', mcpToolCall: 'mcp_tool_call' }[String(i?.type)];
      if (!tipo) return;
      if (tipo === 'agent_message' && typeof i.text === 'string' && i.phase !== 'commentary' && i.phase !== 'partial_answer') {
        this.ultima = i.text.trim();
      }
      if (this.item && this.item === i.id) this.item = undefined;
      const { exitCode, aggregatedOutput, ...item } = i;
      const status = i.status === 'declined' || i.status === 'cancelled' ? 'failed' : i.status;
      this.escrever({ type: 'item.completed', item: { ...item, type: tipo, status,
        exit_code: exitCode, aggregated_output: aggregatedOutput } }, tipo !== 'agent_message' || i.phase === 'commentary');
    }
  }

  terminar(turno?: Turno, morto = false): SaidaChat {
    clearTimeout(this.timer);
    const t = this.uso;
    if (t) this.escrever({ type: 'turn.completed', usage: {
      input_tokens: t.inputTokens, cached_input_tokens: t.cachedInputTokens, output_tokens: t.outputTokens,
    } });
    const erro = turno?.error ? mensagem(turno.error) : this.erro ||
      (!turno ? 'O processo do Codex saiu durante a rodada.' : turno.status !== 'completed' ? 'Rodada interrompida.' : '');
    // O rascunho sai da tela, mas uma resposta já entregue conta mesmo que o processo caia depois.
    const ultima = this.ultima;
    if (erro || morto) this.limpar();
    if (erro) this.escrever({ type: 'turn.failed', error: { message: erro } });
    const limpar = (s: string) => this.r.porta ? s.replaceAll(this.r.porta.token, '[oculto]') : s;
    return { code: erro || morto ? 1 : 0, stdout: this.stdout, stderr: limpar(erro), morto, ultima: limpar(ultima) };
  }
}

class Servidor {
  private readonly rpc: RpcCliente;
  private readonly pronto: Promise<boolean>;
  private relogio?: NodeJS.Timeout;
  private notificar?: (m?: RpcMensagem) => void;
  private quente?: { id: string; chave: string; fio: object };
  private fechado = false;
  ocupado = false;
  /** O Codex demora a descarregar um fio solto. Só outro processo o abre com a configuração nova. */
  preso = false;

  constructor(r: Rodada, criar: CriarRpc, varPorta: string, private readonly fios: Map<string, Servidor>, private readonly remover: () => void) {
    const env = { ...r.env };
    for (const k of Object.keys(env)) if (k.toUpperCase() === varPorta) delete env[k];
    const args = ['app-server'];
    if (process.platform === 'win32') args.push('-c', 'windows.sandbox="unelevated"');
    const rpc = this.rpc = criar(r.bin, path.dirname(path.resolve(r.pasta)), { args, env });
    rpc.on('pedido', m => rpc.responderErro(m.id!, -32601, 'Sem autorização.'));
    rpc.on('notificacao', m => {
      const id = m.params?.threadId;
      if (m.method === 'thread/closed' && typeof id === 'string' && fios.get(id) === this) fios.delete(id);
      this.notificar?.(m);
    });
    rpc.on('saiu', this.fechar);
    rpc.iniciar();
    process.once('exit', this.fechar);
    this.pronto = rpc.pedir('initialize', {
      clientInfo: { name: 'darklune_chat', version: '1.0.0' }, capabilities: { experimentalApi: true },
    }, 5000).then(() => { rpc.avisar('initialized'); return true; }).catch(() => false);
  }

  fechar = () => {
    if (this.fechado) return;
    this.fechado = true;
    clearTimeout(this.relogio);
    process.off('exit', this.fechar);
    this.notificar?.();
    this.rpc.parar();
    this.remover();
    void Promise.resolve(this.rpc.fimDoProcesso).then(() => {
      for (const [id, servidor] of this.fios) if (servidor === this) this.fios.delete(id);
    });
  };

  async soltar(id: string) {
    if (this.ocupado && !this.fechado) {
      // Outro bot usa o mesmo processo. O unsubscribe pode terminar antes de o fio sair da lista.
      const ate = Date.now() + 2000;
      let pediu = false;
      while (this.fios.get(id) === this && !this.fechado) {
        const resta = ate - Date.now();
        if (resta <= 0) return;
        const lista = await this.rpc.pedir('thread/loaded/list', {}, resta);
        if (Array.isArray(lista.data) && !lista.data.includes(id) && !lista.nextCursor) {
          this.fios.delete(id);
          return;
        }
        if (!pediu) {
          await this.rpc.pedir('thread/unsubscribe', { threadId: id }, Math.max(1, ate - Date.now()));
          pediu = true;
        } else await esperar(50);
      }
      if (!this.fechado) return;
    }
    this.fechar();
    await Promise.race([this.rpc.fimDoProcesso, esperar(2000, undefined, { ref: false })]);
  }

  /** O processo anterior leva um instante para soltar o arquivo da conversa. */
  private async retomar(params: object, sinal: AbortSignal) {
    const ate = Date.now() + 4000;
    for (;;) {
      const resta = ate - Date.now();
      if (resta <= 0) throw new Error('Tempo esgotado ao retomar a conversa.');
      try { return await this.rpc.pedir('thread/resume', params, resta); }
      catch (erro) {
        const falta = ate - Date.now();
        if (!/active writer/.test((erro as Error).message) || falta <= 0) throw erro;
        await esperar(Math.min(150, falta), undefined, { signal: sinal });
      }
    }
  }

  private async abrir(r: Rodada) {
    const retomar = r.sessao?.retomar ? r.sessao.id : undefined;
    if (retomar) this.fios.set(retomar, this);
    const chave = JSON.stringify([r.bot.nome, r.pasta, r.pastas, r.bot.autonomia, r.bot.web, r.bot.modelo,
      r.codexModelo, r.codexEsforco, r.prompt, r.porta?.url, r.versaoSkills]);
    const antes = this.quente;
    this.quente = undefined;
    const inicio = performance.now();
    if (antes && antes.id === retomar && antes.chave === chave) {
      const lista = await this.rpc.pedir('thread/loaded/list', {}, 3000);
      if (Array.isArray(lista.data) && lista.data.includes(retomar)) {
        const token = r.porta?.desvincular && r.porta.vincular?.(antes.fio);
        if (!r.porta || token) {
          if (r.porta && token) r.porta = { ...r.porta, token };
          this.quente = antes;
          marca('fio.quente', inicio);
          return antes.id;
        }
      }
    }
    if (antes) await this.rpc.pedir('thread/unsubscribe', { threadId: antes.id }, 2000);
    if (retomar) {
      // Um resume de fio ainda carregado só se reinscreve e pode ignorar os novos overrides.
      const lista = await this.rpc.pedir('thread/loaded/list', {}, 3000);
      this.preso = Array.isArray(lista.data) && lista.data.includes(retomar);
      if (!Array.isArray(lista.data) || this.preso || lista.nextCursor) return;
    }
    marca('fio.descarregar', inicio);
    const fioMcp = {};
    const token = r.sessao && r.porta?.desvincular && r.porta.vincular?.(fioMcp);
    if (token && r.porta) r.porta = { ...r.porta, token };
    const cwd = path.resolve(r.pasta);
    const leitura = r.bot.autonomia === 'investigar';
    const night = r.porta ? {
      url: r.porta.url, http_headers: { Authorization: 'Bearer ' + r.porta.token },
      tool_timeout_sec: 43500, default_tools_approval_mode: 'approve',
    } : undefined;
    const config = { ...(night ? { mcp_servers: { night } } : {}), ...(r.bot.web ? { web_search: 'live' } : {}),
      ...(r.codexEsforco ? { model_reasoning_effort: r.codexEsforco } : {}) };
    const params = {
      cwd, model: r.bot.modelo ?? r.codexModelo, approvalPolicy: 'never', developerInstructions: r.prompt,
      sandbox: leitura ? 'read-only' : 'workspace-write', config,
      ...(r.pastas?.length ? { runtimeWorkspaceRoots: [cwd, ...r.pastas.map(p => path.resolve(p))] } : {}),
    };
    const abrir = performance.now();
    const res = retomar
      ? await this.retomar({ ...params, threadId: retomar, excludeTurns: true }, r.sinal)
      : await this.rpc.pedir('thread/start', { ...params, ephemeral: !r.sessao }, 10000);
    marca(retomar ? 'thread/resume' : 'thread/start', abrir);
    const fio = res.thread as { id: string; ephemeral: boolean; status?: { type: string } };
    if (r.sessao && fio?.id) this.fios.set(fio.id, this);
    const sandbox = res.sandbox as { type: string; writableRoots?: string[] };
    if (!fio?.id || (retomar && fio.id !== retomar) || fio.ephemeral !== !r.sessao || fio.status?.type === 'active' ||
        res.approvalPolicy !== 'never' || sandbox?.type !== (leitura ? 'readOnly' : 'workspaceWrite') ||
        typeof res.cwd !== 'string' || path.relative(cwd, res.cwd)) return;
    // As pastas dos anexos são só para leitura.
    if (r.pastas?.some(p => sandbox.writableRoots?.some(w => !path.relative(p, w)))) return;
    if (r.porta) {
      // A lista em cache não comprova que o cliente HTTP usou o token desta rodada.
      const confirmar = performance.now();
      const ate = Date.now() + 5000;
      while (!this.fechado && !r.sinal.aborted) {
        const status = await this.rpc.pedir('mcpServerStatus/list', {
          threadId: fio.id, serverName: 'night', detail: 'toolsAndAuthOnly',
        }, 5000);
        const servidor = Array.isArray(status.data) && status.data.find(s => s.name === 'night');
        if (!servidor || (servidor.httpUrl && servidor.httpUrl !== r.porta.url)) return;
        if (servidor.runtimeStatus !== 'starting' && servidor.runtimeStatus !== 'notStarted') {
          if ((servidor.runtimeStatus && servidor.runtimeStatus !== 'connected') ||
              servidor.toolsError || !Object.keys(servidor.tools ?? {}).length || !r.porta.listou?.()) return;
          marca('mcp.confirmar', confirmar);
          if (token) this.quente = { id: fio.id, chave, fio: fioMcp };
          return fio.id;
        }
        if (Date.now() >= ate) return;
        await esperar(100, undefined, { signal: r.sinal });
      }
      return;
    }
    if (r.sessao) this.quente = { id: fio.id, chave, fio: fioMcp };
    return fio.id;
  }

  async rodar(r: Rodada, tempo: number, ativos: Map<string, TurnoVivo>): Promise<SaidaChat | null> {
    this.ocupado = true;
    clearTimeout(this.relogio);
    this.relogio = undefined;
    const cancelar = () => this.fechar();
    r.sinal.addEventListener('abort', cancelar, { once: true });
    try {
      const inicio = performance.now();
      if (!await this.pronto || this.fechado) return null;
      marca('initialize', inicio);
      const abrir = performance.now();
      const id = await this.abrir(r).catch(() => undefined);
      marca('fio.abrir', abrir, { pronto: !!id });
      if (!id || this.fechado || r.sinal.aborted) return null;
      r.sinal.removeEventListener('abort', cancelar);
      const vivo = new TurnoVivo(this.rpc, id, r, this.fechar);
      this.notificar = AsyncLocalStorage.bind(vivo.receber);
      ativos.set(r.bot.nome, vivo);
      const saida = await vivo.rodar(tempo).finally(() => {
        this.notificar = undefined;
        ativos.delete(r.bot.nome);
      });
      if (!saida || this.fechado) return saida;
      if (saida.code !== 0 || !saida.ultima) this.quente = undefined;
      try { if (!this.quente) await this.rpc.pedir('thread/unsubscribe', { threadId: id }, 2000); }
      catch { this.fechar(); }
      if (!this.fechado) this.relogio = setTimeout(this.fechar, 180_000).unref();
      return saida;
    } finally {
      r.porta?.desvincular?.();
      r.sinal.removeEventListener('abort', cancelar);
      this.ocupado = false;
      if (!this.relogio) this.fechar();
    }
  }
}

class TurnoVivo {
  private id?: string;
  private readonly eventos: Eventos;
  private readonly fim = Promise.withResolvers<Turno | undefined>();
  private terminado = false;
  private cortado = false;
  private prazo?: NodeJS.Timeout;
  private fila = Promise.resolve();
  private readonly pendentes: Recusar[] = [];
  private recibo?: string;
  private incerto = false;
  private readonly adiantadas: RpcMensagem[] = [];

  constructor(private readonly rpc: RpcCliente, private readonly threadId: string, private readonly r: Rodada,
    private readonly matar: () => void) {
    this.eventos = new Eventos(r);
  }

  private iniciar(id: string) {
    if (this.id || !id || this.terminado) return;
    this.id = id;
    this.eventos.escrever({ type: 'thread.started', thread_id: this.threadId });
    if (this.cortado) this.interromper();
    for (const m of this.adiantadas.splice(0)) this.receber(m);
  }

  receber = (m?: RpcMensagem) => {
    if (this.terminado) return;
    if (!m) {
      this.terminado = true;
      this.r.porta?.desvincular?.(!!this.id);
      this.fim.resolve(undefined);
      return;
    }
    const p = m.params;
    if (!p || p.threadId !== this.threadId) return;
    if (m.method === 'thread/closed') return this.matar();
    const turno = p.turn as Turno | undefined;
    if (m.method === 'turn/started' && turno) this.iniciar(turno.id);
    // O readline pode entregar o recibo e os itens no mesmo bloco, antes do .then de turn/start.
    if (!this.id && (p.turnId || turno?.id)) this.adiantadas.push(m);
    if (!this.id || (turno?.id ?? p.turnId) !== this.id) return;
    const item = p.item as { type: string; clientId?: string } | undefined;
    if (item?.type === 'userMessage' && item.clientId === this.recibo) this.recibo = undefined;
    if (m.method === 'turn/completed' && turno) {
      this.terminado = true;
      this.r.porta?.desvincular?.(true);
      this.fim.resolve(turno);
    } else if (!this.cortado || m.method !== 'item/agentMessage/delta') this.eventos.receber(m.method!, p);
  };

  corrigir(texto: string, imagens: string[] | undefined, recusar: Recusar) {
    if (!this.id || this.cortado || this.r.sinal.aborted || (this.terminado && !this.pendentes.length)) return false;
    this.eventos.limpar();
    this.pendentes.push(recusar);
    // O fim da rodada espera o recibo. Duas correções seguidas têm a mesma ordem no steer e na nota.
    this.fila = this.fila.then(async () => {
      if (this.cortado || this.r.sinal.aborted || !this.pendentes.length) return;
      const clientUserMessageId = this.recibo = randomUUID();
      let incerto = !this.terminado;
      const resposta = !this.terminado && await this.rpc.pedir('turn/steer', {
        threadId: this.threadId, expectedTurnId: this.id, clientUserMessageId, input: entrada(texto, imagens),
      }, 3000).catch(erro => {
        incerto = typeof erro?.code !== 'number';
        return null;
      });
      if (this.cortado || this.r.sinal.aborted) return;
      if (!this.recibo || (resposta && resposta.turnId === this.id)) {
        this.pendentes.shift();
        this.r.mudancas.push(texto);
      } else {
        if (incerto) {
          // Só a primeira pode ter sido executada. As demais ainda não saíram.
          this.incerto = true;
          this.pendentes.shift();
          this.matar();
        }
        for (const devolver of this.pendentes.splice(0)) devolver();
      }
    });
    return true;
  }

  private interromper() {
    void this.rpc.pedir('turn/interrupt', { threadId: this.threadId, turnId: this.id }, 2000).catch(() => {});
  }

  private cortar = () => {
    if (this.cortado || this.terminado) return;
    this.cortado = true;
    this.r.porta?.desvincular?.(true);
    this.eventos.limpar();
    this.prazo = setTimeout(this.matar, 3000);
    if (this.id) this.interromper();
  };

  async rodar(tempo: number): Promise<SaidaChat | null> {
    const r = this.r;
    r.sinal.addEventListener('abort', this.cortar, { once: true });
    let resta = tempo;
    const passo = Math.min(5000, tempo);
    const timer = setInterval(() => {
      if (!r.esperando()) resta -= passo;
      if (resta <= 0) this.cortar();
    }, passo);
    try {
      let recusado = false;
      marca('turn/start', undefined, { instrucoesChars: r.prompt.length, entradaChars: r.pedido.length });
      void this.rpc.pedir('turn/start', { threadId: this.threadId, effort: r.codexEsforco,
        input: entrada(r.pedido, r.imagens) }, 10000).then(res => {
        const turno = res.turn as Turno;
        if (this.terminado) return;
        if (!turno?.id || (this.id && this.id !== turno.id)) return this.matar();
        this.iniciar(turno.id);
      }).catch(erro => {
        if (this.id || this.terminado) return;
        // Perder a confirmação de um pedido já enviado não prova que ele não agiu.
        recusado = typeof erro?.code === 'number';
        this.matar();
      });
      const turno = await this.fim.promise;
      while (this.pendentes.length && !this.cortado && !r.sinal.aborted) await this.fila;
      if (recusado && !this.id && !this.cortado) return null;
      if (this.incerto) {
        const avisoCorrecao = 'O ChatGPT não confirmou a correção, então confira o que já foi feito antes de repetir.';
        const saida = this.eventos.terminar({ id: this.id!, status: 'failed', error: { message: avisoCorrecao } });
        return { ...saida, ultima: avisoCorrecao, avisoCorrecao };
      }
      return this.eventos.terminar(turno, this.cortado || turno?.status === 'interrupted');
    } finally {
      clearInterval(timer);
      clearTimeout(this.prazo);
      r.sinal.removeEventListener('abort', this.cortar);
    }
  }
}

export class ChatCodex {
  private readonly contas = new Map<string, Servidor>();
  private readonly fios = new Map<string, Servidor>();
  private readonly ativos = new Map<string, TurnoVivo>();
  private fechado = false;

  constructor(private readonly varPorta: string, private readonly tempo: number,
    private readonly criar: CriarRpc = (bin, cwd, op) => new CodexRpc(bin, cwd, { ...op, matarArvore })) {}

  corrigir(bot: string, texto: string, imagens: string[] | undefined, recusar: Recusar): boolean {
    return this.ativos.get(bot)?.corrigir(texto, imagens, recusar) ?? false;
  }

  soltar(id: string) { return this.fios.get(id)?.soltar(id); }

  fechar() {
    this.fechado = true;
    for (const servidor of this.contas.values()) servidor.fechar();
  }

  async rodar(r: Rodada, denovo = true): Promise<SaidaChat | null> {
    if (this.fechado || r.sinal.aborted) return { code: null, stdout: '', stderr: '', morto: true, ultima: '' };
    const home = Object.keys(r.env).find(k => k.toUpperCase() === 'CODEX_HOME');
    const chave = JSON.stringify([r.bin, r.conta, home && r.env[home]]);
    const iniciar = performance.now();
    let servidor = this.contas.get(chave);
    // O cancelamento forçado de um bot não pode derrubar o trabalho de outro na mesma conta.
    if (servidor?.ocupado) return null;
    if (!servidor) {
      try {
        servidor = new Servidor(r, this.criar, this.varPorta, this.fios, () => this.contas.delete(chave));
        this.contas.set(chave, servidor);
        marca('app-server', iniciar);
      } catch { return null; }
    }
    const saida = await servidor.rodar(r, this.tempo, this.ativos);
    if (!saida && servidor.preso && denovo && !this.fechado && !r.sinal.aborted) return this.rodar(r, false);
    return !saida && this.fechado ? { code: null, stdout: '', stderr: '', morto: true, ultima: '' } : saida;
  }
}
