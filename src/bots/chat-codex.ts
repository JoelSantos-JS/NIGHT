import { AsyncLocalStorage } from 'node:async_hooks';
import { avisoDeLotacao, livre, lotou } from '../agents/lotacao.ts';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import { marca } from './preparo-chat.ts';
import { capacidade } from './capacidade.ts';
import { pedidoComEstado, type EstadoDoTurno } from './prompt.ts';
import { AjudantesCodex } from './ajudantes-codex.ts';
import type { DaConversa } from './orquestra.ts';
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
  delegada?: boolean;
  aoPassar?: DaConversa['aoPassar'];
  parcial?(texto: string): void;
  versaoSkills?: string;
  selecaoSkills?: string;
  estado?: EstadoDoTurno;
  bin: string; env: NodeJS.ProcessEnv; conta?: string; bot: Bot; pasta: string;
  codexModelo?: string; codexEsforco?: string; prompt: string; pedido: string;
  imagens?: string[]; pastas?: string[]; sessao?: { id: string; retomar: boolean } | null;
  porta?: PortaChat | null;
  recadoDaParte?(): string;
  sinal: AbortSignal; esperando(): boolean; aoSair(linha: string): void; mudancas: string[]; /** Um turno novo vai continuar o pedido: o que já tinha começado precisa ser conferido antes de repetir. */ aoRetomar?(): void;
}
type ProcessoChat = Pick<Rodada, 'bin' | 'env' | 'conta' | 'pasta'>;
interface Erro { message?: string; codexErrorInfo?: unknown }
interface Turno { id: string; status: string; error?: Erro }
interface Uso { inputTokens: number; cachedInputTokens: number; outputTokens: number }
interface SaidaChat extends Saida { ultima: string; avisoCorrecao?: string }
type Recusar = () => void;
/** Em 425 respostas medidas, o primeiro sinal da IA levou até 29 s, e 99% vieram em até 11 s. Mudo além disto é conexão parada. */
const SILENCIO_MS = 45_000;
export const CONTINUA = '(Do DarkLune: a conexão com a IA falhou no meio. Continue o pedido acima de onde parou, sem repetir o que já foi feito e sem comentar a falha.)';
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

  private semChave() {
    let texto = this.texto;
    const token = this.r.porta?.token;
    if (token) {
      texto = texto.replaceAll(token, '[oculto]');
      // Até a chave pode vir dividida entre dois deltas.
      for (let n = token.length - 1; n > 0; n--) {
        if (texto.endsWith(token.slice(0, n))) { texto = texto.slice(0, -n); break; }
      }
    }
    return texto;
  }

  private publicar = () => {
    this.timer = undefined;
    if (this.r.sinal.aborted) return;
    const texto = this.semChave();
    // O primeiro trecho pode ser só "O" (início de Objetivo) ou parte da chave.
    // Deixe o filtro da conversa ver o começo antes de agrupar as atualizações.
    if (texto.length >= 16) this.proxima = performance.now() + 125;
    if (texto) this.mostrar(texto);
  };

  limpar() {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.proxima = 0;
    this.item = undefined;
    if (this.texto) this.mostrar('');
    this.texto = '';
    this.ultima = '';
  }

  constructor(private readonly r: Rodada) {}

  get temResposta() { return !!this.ultima; }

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
      if (!this.texto) marca('codex.primeiroDelta');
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
      if (p.willRetry) this.limpar();
      else this.erro = mensagem(p.error as Erro);
    } else if (method === 'item/completed') {
      const i = p.item as Record<string, unknown>;
      const tipo = { agentMessage: 'agent_message', webSearch: 'web_search', fileChange: 'file_change',
        commandExecution: 'command_execution', mcpToolCall: 'mcp_tool_call' }[String(i?.type)];
      if (!tipo) return;
      if (tipo === 'agent_message' && typeof i.text === 'string' && i.phase !== 'commentary' && i.phase !== 'partial_answer') {
        marca('codex.textoCompleto');
        this.ultima = i.text.trim();
        // Algumas respostas chegam inteiras, sem deltas. Só publique o item final ainda ativo.
        if (this.item && this.item === i.id && !this.texto && i.phase === 'final_answer') {
          this.texto = i.text;
          this.publicar();
        }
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
    const ultima = this.ultima || ((erro || morto) && !this.r.sinal.aborted ? this.semChave().trim() : '');
    if (erro || morto) this.limpar();
    if (erro) this.escrever({ type: 'turn.failed', error: { message: erro } });
    const limpar = (s: string) => this.r.porta ? s.replaceAll(this.r.porta.token, '[oculto]') : s;
    return { code: erro || morto ? 1 : 0, stdout: this.stdout, stderr: limpar(erro), morto, ultima: limpar(ultima) };
  }
}

/** Com o PC ocupado o Codex demora a abrir. Desistir cedo só começa outro processo do zero, ainda mais tarde. */
const ABERTURA_MS = 20_000;
const RESPOSTA_MS = 15_000;
/** Bots que conversam ao mesmo tempo na mesma conta. Do seguinte em diante, exec. */
const POR_CONTA = 3;

class Servidor {
  get temConversa() { return !!this.quente; }
  private readonly rpc: RpcCliente;
  private readonly pronto: Promise<boolean>;
  private relogio?: NodeJS.Timeout;
  private notificar?: (m?: RpcMensagem) => void;
  private quente?: { id: string; chave: string; fio: object; estado?: EstadoDoTurno; selecao?: string; versao?: string };
  private fechado = false;
  ocupado = false;
  /** O Codex demora a descarregar um fio solto. Só outro processo o abre com a configuração nova. */
  preso = false;
  /** Recebeu o pedido e não deu sinal nenhum. Nada foi feito, então outro processo pode refazer. */
  mudo = false;
  /** Ferramentas pessoais de quem usa o computador. O bot usa as da casa, e abrir as outras atrasa e pode travar a conversa. */
  private semMcp?: Promise<Record<string, { enabled: false }>>;

  constructor(r: ProcessoChat, criar: CriarRpc, varPorta: string, private readonly fios: Map<string, Servidor>, private readonly remover: () => void) {
    const env = { ...r.env };
    for (const k of Object.keys(env)) if (k.toUpperCase() === varPorta) delete env[k];
    const args = ['app-server', '--disable', 'apps', '--disable', 'plugins'];
    if (process.platform === 'win32') args.push('-c', 'windows.sandbox="unelevated"');
    const rpc = this.rpc = criar(r.bin, path.dirname(path.resolve(r.pasta)), { args, env });
    rpc.on('pedido', m => rpc.responderErro(m.id!, -32601, 'Sem autorização.'));
    rpc.on('notificacao', m => {
      const id = m.params?.threadId;
      if (m.method === 'thread/closed' && typeof id === 'string' && fios.get(id) === this) fios.delete(id);
      if (this.quente && id === this.quente.id && (m.method === 'thread/compacted' ||
          (m.method === 'item/completed' && (m.params?.item as { type?: string })?.type === 'contextCompaction'))) {
        this.quente.estado = undefined;
      }
      this.notificar?.(m);
    });
    rpc.on('saiu', this.fechar);
    rpc.iniciar();
    process.once('exit', this.fechar);
    this.pronto = rpc.pedir('initialize', {
      clientInfo: { name: 'darklune_chat', version: '1.0.0' }, capabilities: { experimentalApi: true },
    }, ABERTURA_MS).then(() => { rpc.avisar('initialized'); return true; }).catch(() => { this.fechar(); return false; });
  }

  descansar() {
    if (this.fechado) return;
    clearTimeout(this.relogio);
    this.relogio = setTimeout(this.fechar, 300_000).unref();
    capacidade.chatLivre(this.fechar);
  }

  fechar = () => {
    if (this.fechado) return;
    this.fechado = true;
    capacidade.retirarChatLivre(this.fechar);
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

  /** O processo anterior leva um instante para soltar o arquivo da conversa: até 4 s pedindo de novo. Um pedido só pode demorar mais, com o PC ocupado. */
  private async retomar(params: object, sinal: AbortSignal) {
    const ate = Date.now() + 4000;
    for (;;) {
      if (Date.now() >= ate) throw new Error('Tempo esgotado ao retomar a conversa.');
      try { return await this.rpc.pedir('thread/resume', params, RESPOSTA_MS); }
      catch (erro) {
        const falta = ate - Date.now();
        if (!/active writer/.test((erro as Error).message) || falta <= 0) throw erro;
        await esperar(Math.min(150, falta), undefined, { signal: sinal });
      }
    }
  }

  private pessoais(delegada?: boolean) {
    return this.semMcp ??= this.rpc.pedir('config/read', { includeLayers: false }, 3000).then(r => {
      const lista = (r.config as { mcp_servers?: unknown } | undefined)?.mcp_servers;
      return Object.fromEntries(Object.keys(lista && typeof lista === 'object' ? lista : {}).sort().map(nome => [nome, { enabled: false as const }]));
    }).catch(erro => {
      this.semMcp = undefined;
      if (delegada) throw erro;
      return {};
    });
  }

  private async abrir(r: Rodada) {
    const retomar = r.sessao?.retomar ? r.sessao.id : undefined;
    if (retomar) {
      const outro = this.fios.get(retomar);
      if (outro && outro !== this) {
        await outro.soltar(retomar);
        // Ele não soltou a tempo, ou esta rodada foi parada na espera: a conversa continua sendo dele.
        if (this.fechado || r.sinal.aborted || this.fios.get(retomar) === outro) return;
      }
      this.fios.set(retomar, this);
    }
    const cwd = path.resolve(r.pasta);
    // O exec do delegado recebe os caminhos no pedido, sem adicionar raízes ao cercado.
    const pastas = r.delegada ? [] : [...new Set(r.pastas?.map(p => path.resolve(p)))].sort();
    const chave = JSON.stringify([r.bot.nome, r.bot.hash, r.bot.skills.toSorted(), r.bot.podeFalarCom.toSorted(), r.bot.conectores.toSorted(),
      r.bot.semTerminal, r.bot.navegador, r.bot.criaBots, cwd, pastas, r.bot.autonomia, r.bot.web,
      r.bot.modelo, r.codexModelo, r.codexEsforco, r.prompt, r.porta?.url]);
    const antes = this.quente;
    this.quente = undefined;
    const inicio = performance.now();
    // Com busca, o manifesto cobre só as pastas selecionadas para o pedido.
    // A mesma seleção com arquivos modificados exige recarregar o fio.
    if (antes && antes.id === retomar && antes.chave === chave &&
        (antes.versao === r.versaoSkills ||
          (antes.selecao !== undefined && r.selecaoSkills !== undefined && antes.selecao !== r.selecaoSkills))) {
      const lista = await this.rpc.pedir('thread/loaded/list', {}, RESPOSTA_MS);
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
      const lista = await this.rpc.pedir('thread/loaded/list', {}, RESPOSTA_MS);
      this.preso = Array.isArray(lista.data) && lista.data.includes(retomar);
      if (!Array.isArray(lista.data) || this.preso || lista.nextCursor) return;
    }
    marca('fio.descarregar', inicio);
    const fioMcp = {};
    // O delegado reaproveita o processo. Mesmo ao retomar a sessão, usa a chave da nova rodada.
    const token = !r.delegada && r.sessao && r.porta?.desvincular && r.porta.vincular?.(fioMcp);
    if (token && r.porta) r.porta = { ...r.porta, token };
    const leitura = r.bot.autonomia === 'investigar';
    const night = r.porta ? {
      url: r.porta.url, http_headers: { Authorization: 'Bearer ' + r.porta.token },
      tool_timeout_sec: 43500, default_tools_approval_mode: 'approve',
    } : undefined;
    const config = { mcp_servers: { ...await this.pessoais(r.delegada), ...(night ? { night } : {}) }, ...(r.bot.web ? { web_search: 'live' } : {}),
      ...(r.codexEsforco ? { model_reasoning_effort: r.codexEsforco } : {}),
      // O exec do delegado não lê a configuração da pessoa. Aqui ela existe, mas não abre outras pastas nem a rede.
      ...(r.delegada ? { sandbox_workspace_write: { writable_roots: [], network_access: false } } : {}) };
    const params = {
      cwd, model: livre(r.bot.modelo ?? r.codexModelo), approvalPolicy: 'never', developerInstructions: r.prompt,
      sandbox: leitura ? 'read-only' : 'workspace-write', config,
      ...(pastas.length ? { runtimeWorkspaceRoots: [cwd, ...pastas] } : {}),
    };
    const abrir = performance.now();
    const res = retomar
      ? await this.retomar({ ...params, threadId: retomar, excludeTurns: true }, r.sinal)
      : await this.rpc.pedir('thread/start', { ...params, ephemeral: !r.sessao }, ABERTURA_MS);
    marca(retomar ? 'thread/resume' : 'thread/start', abrir);
    const fio = res.thread as { id: string; ephemeral: boolean; status?: { type: string } };
    if (r.sessao && fio?.id) this.fios.set(fio.id, this);
    const sandbox = res.sandbox as { type: string; writableRoots?: string[] };
    if (!fio?.id || (retomar && fio.id !== retomar) || fio.ephemeral !== !r.sessao || fio.status?.type === 'active' ||
        res.approvalPolicy !== 'never' || sandbox?.type !== (leitura ? 'readOnly' : 'workspaceWrite') ||
        typeof res.cwd !== 'string' || path.relative(cwd, res.cwd)) return;
    // As pastas dos anexos são só para leitura.
    if (pastas.some(p => sandbox.writableRoots?.some(w => !path.relative(p, w)))) return;
    if (r.porta) {
      // A lista em cache não comprova que o cliente HTTP usou o token desta rodada.
      const confirmar = performance.now();
      const ate = Date.now() + RESPOSTA_MS;
      while (!this.fechado && !r.sinal.aborted) {
        const status = await this.rpc.pedir('mcpServerStatus/list', {
          threadId: fio.id, serverName: 'night', detail: 'toolsAndAuthOnly',
        }, RESPOSTA_MS);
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
    if (r.sessao && !r.delegada) this.quente = { id: fio.id, chave, fio: fioMcp };
    return fio.id;
  }

  async rodar(r: Rodada, tempo: number, ativos: Map<string, TurnoVivo>, silencio: number, refazer: boolean): Promise<SaidaChat | null> {
    this.ocupado = true;
    capacidade.retirarChatLivre(this.fechar);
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
      const pedido = r.estado ? pedidoComEstado(r.pedido, r.estado, this.quente?.estado) : r.pedido;
      // O estado pertence só a este fio. Rodada sem resposta descarta o fio
      // abaixo, e retomada em outro processo sempre envia o retrato completo.
      if (this.quente) {
        this.quente.estado = r.estado;
        this.quente.selecao = r.selecaoSkills;
        this.quente.versao = r.versaoSkills;
      }
      const vivo = new TurnoVivo(this.rpc, id, { ...r, pedido }, this.fechar);
      this.notificar = AsyncLocalStorage.bind(vivo.receber);
      // Na delegação a correção para e recomeça com a nota e os anexos, como no exec.
      if (!r.delegada) ativos.set(r.bot.nome, vivo);
      const saida = await vivo.rodar(tempo, silencio, refazer).finally(() => {
        this.mudo = vivo.mudo;
        this.notificar = undefined;
        if (!r.delegada) ativos.delete(r.bot.nome);
      });
      if (!saida || this.fechado) return saida;
      if (saida.code !== 0 || !saida.ultima) this.quente = undefined;
      try { if (!this.quente) await this.rpc.pedir('thread/unsubscribe', { threadId: id }, 2000); }
      catch { this.fechar(); }
      this.descansar();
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
  private ajudantes?: AjudantesCodex;
  private id?: string;
  private readonly eventos: Eventos;
  private readonly fim = Promise.withResolvers<Turno | undefined>();
  private terminado = false;
  private aguardandoTexto?: Turno;
  mudo = false;
  private espera?: NodeJS.Timeout;
  private aberto = false;
  private tropeco?: NodeJS.Timeout;
  private paciencia = 0;
  private retomando = false;
  /** Já pensou, falou ou usou ferramenta: daqui em diante refazer poderia repetir uma ação. */
  private agiu = false;
  private retomadas = 0;
  private modelo?: string;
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
    if (this.r.aoPassar) this.ajudantes = new AjudantesCodex(this.rpc, this.threadId, id, this.r.bot.nome, this.r.aoPassar, this.r.porta?.token);
    if (!this.aberto) this.eventos.escrever({ type: 'thread.started', thread_id: this.threadId });
    this.aberto = true;
    if (this.retomadas) this.largarEm(this.paciencia);
    if (this.cortado) this.interromper();
    for (const m of this.adiantadas.splice(0)) this.receber(m);
  }

  receber = (m?: RpcMensagem) => {
    if (this.terminado) return;
    if (!m) {
      this.terminado = true;
      this.ajudantes?.encerrar();
      this.r.porta?.desvincular?.(!!this.id && !this.mudo);
      this.fim.resolve(undefined);
      return;
    }
    const p = m.params;
    if (!p) return;
    // Nunca encaminhar os eventos de outro fio para os relógios, recibos ou texto do pai.
    if (p.threadId !== this.threadId || m.method === 'thread/started') {
      if (this.id && !this.cortado) this.ajudantes?.doFilho(m);
      return;
    }
    if (m.method === 'thread/closed') return this.matar();
    const turno = p.turn as Turno | undefined;
    if (m.method === 'turn/started' && turno) this.iniciar(turno.id);
    // O readline pode entregar o recibo e os itens no mesmo bloco, antes do .then de turn/start.
    if (!this.id && (p.turnId || turno?.id)) this.adiantadas.push(m);
    if (!this.id || (turno?.id ?? p.turnId) !== this.id) return;
    if (this.aguardandoTexto) {
      if (m.method === 'turn/completed' && turno?.status === 'failed') return this.concluir(turno);
      this.eventos.receber(m.method!, p);
      if (this.eventos.temResposta || (m.method === 'error' && !p.willRetry)) this.concluir(this.aguardandoTexto);
      return;
    }
    if (!this.cortado) this.ajudantes?.doPai(m);
    const item = p.item as { type: string; clientId?: string } | undefined;
    if (m.method === 'error' && p.willRetry) this.vigiarTropeco(avisoDeLotacao(p.error));
    else if (m.method === 'turn/completed' || (m.method!.startsWith('item/') && item?.type !== 'userMessage')) {
      clearTimeout(this.espera);
      clearTimeout(this.tropeco);
      if (m.method !== 'turn/completed') {
        if (!this.agiu) marca('codex.primeiroEvento');
        this.agiu = true;
      }
    }
    if (item?.type === 'userMessage' && item.clientId === this.recibo) this.recibo = undefined;
    if (m.method === 'turn/completed' && this.retomando) {
      this.retomando = false;
      clearTimeout(this.prazo);
      if (turno?.status === 'interrupted' && !this.cortado) return this.continuar();
    }
    if (m.method === 'turn/completed' && turno) {
      this.ajudantes?.encerrar();
      this.r.porta?.desvincular?.(true);
      // O fim pode chegar antes do item final. Só o caminho sem texto espera, com prazo.
      if (this.r.delegada && !this.cortado && turno.status === 'completed' && !this.eventos.temResposta) {
        this.aguardandoTexto = turno;
        this.prazo = setTimeout(() => this.concluir(turno), 1000);
      } else this.concluir(turno);
    } else if (!this.cortado || m.method !== 'item/agentMessage/delta') this.eventos.receber(m.method!, p);
  };

  private concluir(turno: Turno) {
    this.terminado = true;
    this.fim.resolve(turno);
  }

  corrigir(texto: string, imagens: string[] | undefined, recusar: Recusar) {
    if (!this.id || this.retomando || this.cortado || this.r.sinal.aborted || (this.terminado && !this.pendentes.length)) return false;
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
        this.r.imagens?.push(...imagens ?? []);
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

  /** Com o servidor lotado, o Codex dorme minutos antes de tentar de novo, e um pedido novo é atendido na hora. */
  private vigiarTropeco(lotado: boolean) {
    // Lotado, a saída é o outro modelo, e ele já está livre. Queda de rede ganha a vez do próprio Codex primeiro.
    if (lotado) lotou(this.modelo);
    const outro = lotado && livre(this.modelo) !== this.modelo;
    this.largarEm(outro ? Math.min(500, this.paciencia / 5) : this.paciencia / 5 * 2 ** this.retomadas);
  }

  /** Se nada andar até lá, larga este turno e continua em outro. */
  private largarEm(ms: number) {
    clearTimeout(this.tropeco);
    this.tropeco = setTimeout(() => {
      if (this.terminado || this.cortado || this.retomando || !this.id) return;
      // A correção do dono está a caminho deste turno. Espere o recibo dela.
      if (this.pendentes.length) return this.largarEm(ms);
      if (this.retomadas >= 5) return this.matar();
      marca('ia.lotada');
      this.retomadas++;
      this.retomando = true;
      clearTimeout(this.prazo);
      // Recomeçar do zero em outro processo custa mais que esperar um computador lento confirmar.
      this.prazo = setTimeout(() => {
        // Caiu e nem parar ele conseguiu. Sem nada feito, o mesmo pedido recomeça sozinho em outro processo.
        if (!this.agiu && !this.pendentes.length) this.mudo = true;
        this.matar();
      }, 8000);
      this.interromper();
    }, ms);
  }

  /** Mesma conversa, turno novo: o que ele já leu e fez continua lá. */
  private continuar() {
    this.ajudantes?.encerrar();
    this.r.aoRetomar?.();
    this.id = undefined;
    void this.rpc.pedir('turn/start', { threadId: this.threadId, model: this.escolher(), effort: this.r.codexEsforco, input: entrada(CONTINUA + (this.r.recadoDaParte?.() ?? '')) }, 10000).then(res => {
      const turno = res.turn as Turno;
      if (this.terminado) return;
      if (!turno?.id) return this.matar();
      this.iniciar(turno.id);
    }).catch(() => { if (!this.id && !this.terminado) this.matar(); });
  }

  private escolher() { return this.modelo = livre(this.r.bot.modelo ?? this.r.codexModelo); }

  private interromper() {
    void this.rpc.pedir('turn/interrupt', { threadId: this.threadId, turnId: this.id }, 2000).catch(() => {});
  }

  private cortar = () => {
    if (this.cortado || this.terminado) return;
    this.cortado = true;
    this.ajudantes?.encerrar();
    this.r.porta?.desvincular?.(true);
    if (this.r.sinal.aborted) this.eventos.limpar();
    clearTimeout(this.prazo);
    if (this.aguardandoTexto) return this.concluir(this.aguardandoTexto);
    this.prazo = setTimeout(this.matar, 3000);
    if (this.id && !this.retomando) this.interromper();
  };

  async rodar(tempo: number, silencio: number, refazer: boolean): Promise<SaidaChat | null> {
    const r = this.r;
    this.paciencia = silencio;
    if (refazer) this.espera = setTimeout(() => {
      if (this.terminado || this.cortado || this.pendentes.length) return;
      this.mudo = true;
      marca('ia.muda');
      this.matar();
    }, silencio);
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
      void this.rpc.pedir('turn/start', { threadId: this.threadId, model: this.escolher(), effort: r.codexEsforco,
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
      if (this.mudo || (recusado && !this.id && !this.cortado)) return null;
      if (this.incerto) {
        const avisoCorrecao = 'O ChatGPT não confirmou a correção, então confira o que já foi feito antes de repetir.';
        const saida = this.eventos.terminar({ id: this.id!, status: 'failed', error: { message: avisoCorrecao } });
        return { ...saida, ultima: avisoCorrecao, avisoCorrecao };
      }
      return this.eventos.terminar(turno, this.cortado || turno?.status === 'interrupted');
    } finally {
      this.ajudantes?.encerrar();
      clearInterval(timer);
      clearTimeout(this.prazo);
      clearTimeout(this.espera);
      clearTimeout(this.tropeco);
      r.sinal.removeEventListener('abort', this.cortar);
    }
  }
}

export class ChatCodex {
  private readonly contas = new Map<string, Set<Servidor>>();
  private readonly fios = new Map<string, Servidor>();
  private readonly ativos = new Map<string, TurnoVivo>();
  private fechado = false;

  constructor(private readonly varPorta: string, private readonly tempo: number,
    private readonly criar: CriarRpc = (bin, cwd, op) => new CodexRpc(bin, cwd, { ...op, matarArvore }), private readonly silencio = SILENCIO_MS) {}

  corrigir(bot: string, texto: string, imagens: string[] | undefined, recusar: Recusar): boolean {
    return this.ativos.get(bot)?.corrigir(texto, imagens, recusar) ?? false;
  }

  soltar(id: string) { return this.fios.get(id)?.soltar(id); }

  fechar() {
    this.fechado = true;
    for (const daConta of this.contas.values()) for (const servidor of [...daConta]) servidor.fechar();
  }

  /** Apenas processo e initialize. Nenhum fio, ferramenta ou turno. */
  aquecer(r: ProcessoChat) {
    if (this.fechado || !capacidade.podeAquecer()) return;
    const daConta = this.daConta(r);
    if (!daConta.size || [...daConta].some(s => !s.ocupado)) this.servidor(r)?.descansar();
  }

  private daConta(r: ProcessoChat) {
    const home = Object.keys(r.env).find(k => k.toUpperCase() === 'CODEX_HOME');
    const chave = JSON.stringify([r.bin, r.conta, home && r.env[home]]);
    let daConta = this.contas.get(chave);
    if (!daConta) this.contas.set(chave, daConta = new Set());
    return daConta;
  }

  private servidor(r: ProcessoChat, fio?: string | null, delegada?: boolean) {
    const iniciar = performance.now();
    const daConta = this.daConta(r);
    // Cada processo cuida de um turno por vez: o cancelamento forçado de um bot não derruba o trabalho de outro.
    // O que já está com esta conversa responde antes, com ela aberta.
    const livres = [...daConta].filter(s => !s.ocupado);
    // Não descarregue o fio do líder, que vai fechar o pedido logo após receber a resposta.
    const pronto = livres.find(s => fio && this.fios.get(fio) === s) ?? livres.find(s => !delegada || !s.temConversa);
    if (pronto) return pronto;
    if (daConta.size >= POR_CONTA || (daConta.size && !capacidade.podeAquecer())) return null;
    try {
      const servidor: Servidor = new Servidor(r, this.criar, this.varPorta, this.fios, () => daConta.delete(servidor));
      daConta.add(servidor);
      marca('app-server', iniciar);
      return servidor;
    } catch { return null; }
  }

  async rodar(r: Rodada, denovo = true): Promise<SaidaChat | null> {
    if (this.fechado || r.sinal.aborted) return { code: null, stdout: '', stderr: '', morto: true, ultima: '' };
    const servidor = this.servidor(r, r.sessao?.retomar ? r.sessao.id : null, r.delegada);
    if (!servidor) return null;
    const saida = await servidor.rodar(r, this.tempo, this.ativos, this.silencio, denovo);
    // Só uma vez: na segunda, espera o quanto precisar.
    if (!saida && servidor.mudo && denovo && !this.fechado && !r.sinal.aborted) {
      return this.rodar({ ...r, pedido: [r.pedido, ...r.mudancas].join('\n\n') }, false);
    }
    if (!saida && servidor.preso && denovo && !this.fechado && !r.sinal.aborted) return this.rodar(r, false);
    return !saida && this.fechado ? { code: null, stdout: '', stderr: '', morto: true, ultima: '' } : saida;
  }
}
