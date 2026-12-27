// Um processo por conta na ligação. Só o DarkLune conhece o token, que muda a cada fala.
import { AsyncLocalStorage } from 'node:async_hooks';
import { SEM_FERRAMENTAS, type RpcCliente, type RpcMensagem } from '../app/voz-ao-vivo.ts';
import type { Saida } from './runner.ts';

export type CriarRpc = (bin: string, cwd: string, op: { args: string[]; env: NodeJS.ProcessEnv }) => RpcCliente;
export type PortaVoz = (token: string, pedido: { id: number; method: string; params?: Record<string, unknown> }) => Promise<object | null | undefined>;
interface Fala {
  bot: string; modelo: string; prompt: string; texto: string; imagens?: string[];
  sinal: AbortSignal; token?: string; porta?: PortaVoz; sair(linha: string): void;
  tempo: number; esperando(): boolean;
}
interface Ferramenta { name: string; description?: string; inputSchema: object }
interface Resultado { isError?: boolean; content?: { type: string; text?: string; data?: string; mimeType?: string }[] }
interface Fio { id: string; chave: string; entrada: number; cache: number; saida: number }
interface Turno { id: string; status: string; error?: { message?: string; codexErrorInfo?: unknown } }
const args = ['app-server', '--disable', 'apps', '--disable', 'plugins', '--disable', 'hooks',
  '-c', 'windows.sandbox="unelevated"', '-c', 'web_search="disabled"', '-c', 'approval_policy="never"',
  '-c', 'sandbox_mode="read-only"', '-c', 'model_provider="openai"'];

export class VozRapida {
  private readonly rpc: RpcCliente;
  private readonly pronto: Promise<boolean>;
  private readonly fios = new Map<string, Fio>();
  private readonly ocupados = new Set<string>();
  private readonly ativos = new Map<string, (m?: RpcMensagem) => void>();
  private relogio?: NodeJS.Timeout;
  private fechada = false;

  constructor(bin: string, private readonly pasta: string, env: NodeJS.ProcessEnv, private readonly fim: AbortSignal,
    private readonly tirar: () => void, criar: CriarRpc) {
    const rpc = this.rpc = criar(bin, pasta, { args, env });
    const receber = (m: RpcMensagem) => {
      const tratar = this.ativos.get(String(m.params?.threadId));
      if (tratar) tratar(m);
      else if (m.id !== undefined) rpc.responderErro(m.id, -32601, 'Pedido fora da rodada.');
    };
    rpc.on('pedido', receber);
    rpc.on('notificacao', receber);
    rpc.on('saiu', this.fechar);
    rpc.iniciar();
    fim.addEventListener('abort', this.fechar, { once: true });
    process.once('exit', this.fechar);
    this.descansar();
    this.pronto = rpc.pedir('initialize', {
      clientInfo: { name: 'darklune_voz', version: '1.0.0' }, capabilities: { experimentalApi: true },
    }, 5000).then(() => {
      rpc.avisar('initialized');
      return true;
    }).catch(() => { this.fechar(); return false; });
  }

  private descansar() {
    if (!this.fechada && !this.ocupados.size) this.relogio = setTimeout(this.fechar, 120_000).unref();
  }

  fechar = () => {
    if (this.fechada) return;
    this.fechada = true;
    clearTimeout(this.relogio);
    process.off('exit', this.fechar);
    this.fim.removeEventListener('abort', this.fechar);
    for (const terminar of this.ativos.values()) terminar();
    this.rpc.parar();
    this.tirar();
  };

  /** null libera o exec antigo. Depois de entregar uma ferramenta à casa, nunca repita o pedido. */
  async falar(f: Fala): Promise<Saida | null> {
    if (this.ocupados.has(f.bot) || (f.token && !f.porta)) return null;
    this.ocupados.add(f.bot);
    clearTimeout(this.relogio);
    try {
      if (!await this.pronto || this.fechada || f.sinal.aborted) return null;
      const lista = f.token ? await f.porta!(f.token, { id: 1, method: 'tools/list' }) as { result?: { tools?: Ferramenta[] } } : null;
      const tools = f.token ? lista?.result?.tools : [];
      if (!tools || this.fechada || f.sinal.aborted) return null;
      const dynamicTools = tools.map(t => ({ type: 'function', name: t.name, description: t.description ?? '', inputSchema: t.inputSchema }));
      const chave = JSON.stringify([f.modelo, f.prompt, dynamicTools]);
      let fio = this.fios.get(f.bot);
      if (fio?.chave !== chave) {
        if (fio) this.soltar(f.bot, fio);
        // A conta pode ter mudado desde o último fio. Só aproveite os nomes dos MCPs.
        const cfg = await this.rpc.pedir('config/read', { includeLayers: false, cwd: this.pasta }, 5000);
        const config = cfg.config as { mcp_servers?: unknown } | undefined;
        const servidores = config?.mcp_servers ?? {};
        if (!config || typeof config !== 'object' || Array.isArray(config) ||
            typeof servidores !== 'object' || Array.isArray(servidores)) throw new Error('Configuração inválida.');
        const mcp_servers = Object.fromEntries(Object.keys(servidores).map(nome => [nome, { enabled: false }]));
        if (this.fechada || f.sinal.aborted) return null;
        const r = await this.rpc.pedir('thread/start', {
          cwd: this.pasta, model: f.modelo, modelProvider: 'openai', ephemeral: true, isolatedDynamicTools: true,
          sandbox: 'read-only', approvalPolicy: 'never', baseInstructions: f.prompt, developerInstructions: '',
          dynamicTools, environments: [], config: { mcp_servers, web_search: 'disabled', features: SEM_FERRAMENTAS, agents: { enabled: false } },
        }, 8000);
        const id = (r.thread as { id?: string })?.id;
        const sandbox = r.sandbox as { type?: string; networkAccess?: boolean };
        if (!id || r.isolatedDynamicTools !== true || r.approvalPolicy !== 'never' || sandbox?.type !== 'readOnly' || sandbox.networkAccess !== false ||
            r.modelProvider !== 'openai' || !Array.isArray(r.instructionSources) || r.instructionSources.length) {
          this.fechar();
          return null;
        }
        fio = { id, chave, entrada: 0, cache: 0, saida: 0 };
        this.fios.set(f.bot, fio);
      }
      if (this.fechada || f.sinal.aborted) return null;
      return await this.rodar(f, fio, new Set(tools.map(t => t.name)));
    } catch { this.fechar(); return null; }
    finally { this.ocupados.delete(f.bot); this.descansar(); }
  }

  private soltar(bot: string, fio: Fio) {
    this.fios.delete(bot);
    if (!this.fechada) void this.rpc.pedir('thread/unsubscribe', { threadId: fio.id }).catch(() => {});
  }

  private async rodar(f: Fala, fio: Fio, nomes: Set<string>): Promise<Saida | null> {
    const threadId = fio.id;
    const rpc = this.rpc;
    let turnId = '', stdout = '', usou = false, resposta = false, terminou = false;
    const fim = Promise.withResolvers<Saida | null>();
    const escrever = (e: object) => {
      const linha = JSON.stringify(e) + '\n';
      stdout += linha;
      try { f.sair(linha); } catch { /* o acompanhamento não interrompe o pedido */ }
    };
    const concluir = (erro = '', morto = false, limite = false) => {
      if (terminou) return;
      terminou = true;
      this.ativos.delete(threadId);
      if (erro || morto || !resposta) this.soltar(f.bot, fio);
      if (!morto && !usou && !limite && (erro || !resposta)) return fim.resolve(null);
      fim.resolve({ code: erro || morto ? 1 : 0, stdout, stderr: erro, morto });
    };
    const cortar = () => {
      if (turnId) void rpc.pedir('turn/interrupt', { threadId, turnId }, 2000).catch(() => {});
      concluir('', true);
    };
    const chamadas = new Set<string>();
    const chamar = async (id: number | string, p: Record<string, unknown>) => {
      const tool = String(p.tool), call = String(p.callId);
      if (!f.token || !f.porta || !nomes.has(tool) || p.namespace || !p.callId || chamadas.has(call)) {
        rpc.responderErro(id, -32601, 'Ferramenta indisponível.');
        return;
      }
      chamadas.add(call);
      usou = true;
      escrever({ type: 'item.completed', item: { type: 'mcp_tool_call', server: 'night', tool, arguments: p.arguments } });
      if (terminou) return;
      const r = await f.porta(f.token, { id: chamadas.size + 1, method: 'tools/call', params: { name: tool, arguments: p.arguments } }) as { result?: Resultado } | null;
      if (terminou) return;
      const contentItems = r?.result?.content?.map(c => c.type === 'image'
        ? { type: 'inputImage', imageUrl: 'data:' + c.mimeType + ';base64,' + c.data }
        : { type: 'inputText', text: c.text ?? '' }) ?? [];
      rpc.responder(id, { success: !!r?.result && !r.result.isError, contentItems });
    };
    this.ativos.set(threadId, AsyncLocalStorage.bind((m?: RpcMensagem) => {
      if (!m) return concluir('O Codex saiu.');
      const p = m.params ?? {};
      const turno = p.turn as Turno | undefined;
      if (m.method === 'turn/started' && turno && !turnId) turnId = turno.id;
      if (!turnId || (turno?.id ?? p.turnId) !== turnId) {
        if (m.id !== undefined) rpc.responderErro(m.id, -32601, 'Rodada encerrada.');
        return;
      }
      if (m.id !== undefined) {
        if (m.method !== 'item/tool/call') return rpc.responderErro(m.id, -32601, 'Sem autorização.');
        void chamar(m.id, p).catch(() => concluir('A ferramenta não respondeu.'));
      } else if (m.method === 'item/completed') {
        const item = p.item as { type: string; text?: string; phase?: string };
        if (item?.type === 'agentMessage' && item.text && item.phase !== 'commentary') {
          resposta = true;
          escrever({ type: 'item.completed', item: { type: 'agent_message', text: item.text } });
        }
      } else if (m.method === 'thread/tokenUsage/updated') {
        const t = (p.tokenUsage as { total: { inputTokens: number; cachedInputTokens: number; outputTokens: number } })?.total;
        if (t) {
          escrever({ type: 'turn.completed', usage: { input_tokens: t.inputTokens - fio.entrada, cached_input_tokens: t.cachedInputTokens - fio.cache, output_tokens: t.outputTokens - fio.saida } });
          Object.assign(fio, { entrada: t.inputTokens, cache: t.cachedInputTokens, saida: t.outputTokens });
        }
      } else if (m.method === 'turn/completed' && turno) {
        const limite = ['usageLimitExceeded', 'rateLimitExceeded', 'serverOverloaded'].includes(String(turno.error?.codexErrorInfo)) || /usage limit|rate limit|429|quota/i.test(turno.error?.message ?? '');
        concluir(limite ? 'IA no limite de uso' : turno.status === 'failed' ? 'Falha do Codex.' : '', turno.status === 'interrupted', limite);
      }
    }));
    f.sinal.addEventListener('abort', cortar, { once: true });
    let restante = f.tempo;
    const passo = Math.min(5000, restante);
    const timer = setInterval(() => {
      if (!f.esperando()) restante -= passo;
      if (restante <= 0) cortar();
    }, passo);
    void rpc.pedir('turn/start', { threadId, effort: 'low', input: [
      { type: 'text', text: f.texto, text_elements: [] }, ...(f.imagens ?? []).map(path => ({ type: 'localImage', path })),
    ] }, 8000).then(r => {
      const id = (r.turn as Turno)?.id;
      if (!id) return concluir('Rodada sem identificação.');
      if (terminou && !turnId) void rpc.pedir('turn/interrupt', { threadId, turnId: id }).catch(() => {});
      turnId = id;
    }).catch(() => concluir('O Codex não iniciou a rodada.'));
    try { return await fim.promise; }
    finally { clearInterval(timer); f.sinal.removeEventListener('abort', cortar); }
  }
}
