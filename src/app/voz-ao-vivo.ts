// Voz ao vivo: a voz da OpenAI pelo login do ChatGPT do Joel, por um processo do Codex (`codex app-server`).
//
// Como funciona (mesmo tipo de conexão que o OpenBot usa; código nosso):
// - O painel cria a conexão WebRTC e manda a oferta (SDP). Aqui, um Codex sem ferramentas abre a voz da
//   OpenAI e devolve a resposta (SDP). O ÁUDIO vai direto do navegador para a OpenAI; o DarkLune não o vê.
// - A voz entrega cada pedido falado a uma "ponte" (um modelo pequeno do Codex), que só pode chamar uma
//   ferramenta: pedir_ao_night. O DarkLune responde e a voz fala a resposta.
// - O pedido passa por modelos da OpenAI antes de chegar aqui, então entra com origem 'voz': aprovar,
//   cancelar e campanha com R$ devolvem o link do painel, nunca executam pela voz ao vivo.
// - A ponte não tem shell, arquivos, internet nem MCP do Joel: tudo desligado no thread/start, e ela roda
//   numa pasta temporária vazia, só leitura, sem aprovações.
// - Tudo o que vai para a OpenAI passa por redactKeyLike antes.

import { comONome } from '../core/dono.ts';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { agentEnv } from '../agents/env.ts';
import { findCodexBin, redactKeyLike } from '../agents/research.ts';
import { forSpeech } from './coordinator.ts';
import { abrirComVozDaConta, lerDaConta, type VozDaConta } from './voz-da-conta.ts';
import type { Vozes } from '../bots/genero.ts';

/** O que a voz ao vivo pede ao DarkLune. `depois` = resposta que chega mais tarde (pesquisa). */
export interface RespostaNight { texto: string; depois?: Promise<string> }

export interface VozAoVivoDeps {
  pedir(texto: string): Promise<RespostaNight>;
  /** Cria o processo do Codex (o de verdade ou um falso nos testes). */
  criarCliente?: () => RpcCliente | null;
  /** Voz da OpenAI (cove, marin, ember...). Vazio = a OpenAI escolhe. */
  voz?: string;
  /** O que se sabe das vozes e a troca na conta (Codex 0.174+). Sem isto, os bots falam com a voz da conta. */
  vozes?: Vozes;
  /** Ordem de parar ouvida na própria transcrição: cumprida já, sem esperar a voz repassar. null = não é ordem. */
  ehParar?: (texto: string) => boolean;
  /** Quanto espera a voz repassar a ordem de parar antes de o programa contar que parou. */
  contarParadaMs?: number;
  /** Quanto a ponte espera o DarkLune antes de dizer "ainda estou trabalhando". */
  esperaMs?: number;
  /** Quanto espera a OpenAI responder a oferta. */
  esperaSdpMs?: number;
  /** Sem o painel perguntar pelos eventos por esse tempo, a voz desliga (aba fechada ou travada). */
  prazoSemPainelMs?: number;
  /** Tempo de fala por caractere, para esperar uma fala acabar antes da próxima (reunião). Padrão 65 ms (~15 por s). */
  msPorCaractere?: number;
}

/** O que muda de uma sessão para outra: a voz, quem fala e para onde vão os pedidos (chat de um bot, reunião). */
export interface OpcoesDaSessao {
  /** Voz da OpenAI desta sessão; sem ela, a voz padrão (deps.voz). */
  voz?: string | null;
  /** Primeira mensagem para a voz (quem ela é). Sem ela, a do DarkLune. */
  regra?: string;
  /** Para onde vão os pedidos falados; sem ela, deps.pedir. */
  pedir?: (texto: string) => Promise<RespostaNight>;
  /** Nome que aparece na legenda (o bot); sem ele, DarkLune. */
  quem?: string;
  /** false = voz que só fala (bot na reunião): não atende pedido nenhum. */
  ouvir?: boolean;
  /** A sessão acabou, por qualquer motivo (desligou, caiu, aba fechada). */
  aoFechar?: () => void;
}

export type EventoVoz =
  | { n: number; tipo: 'transcricao'; papel: 'voce' | 'night'; texto: string; quem?: string }
  | { n: number; tipo: 'chamar'; bots: string[] }
  | { n: number; tipo: 'aviso'; texto: string }
  | { n: number; tipo: 'pedido'; texto: string }
  | { n: number; tipo: 'resposta'; texto: string }
  | { n: number; tipo: 'fim'; erro: string | null };

type DistEventoVoz = EventoVoz extends infer E ? E extends EventoVoz ? Omit<E, 'n'> : never : never;

// ---------- JSON-RPC com o processo do Codex (uma mensagem JSON por linha) ----------

export interface RpcMensagem { id?: number | string; method?: string; params?: Record<string, unknown>; result?: unknown; error?: { code?: number; message?: string } }

export interface RpcCliente {
  iniciar(): void;
  pedir(method: string, params: object, timeoutMs?: number): Promise<Record<string, unknown>>;
  avisar(method: string, params?: object): void;
  responder(id: number | string, result: object): void;
  responderErro(id: number | string, code: number, message: string): void;
  /** 'notificacao' (msg sem id), 'pedido' (o Codex pedindo algo a nós) e 'saiu'. */
  on(evento: 'notificacao' | 'pedido', fn: (m: RpcMensagem) => void): void;
  on(evento: 'saiu', fn: (motivo: string) => void): void;
  /** Só na voz direta: o que o navegador deve pôr no canal de dados da ligação. */
  on(evento: 'canal', fn: (e: Record<string, unknown>) => void): void;
  parar(): void;
  /** Voz ligada direto na conta (src/app/voz-direta.ts): sem ponte, e a regra vai já na abertura. */
  readonly direta?: boolean;
  readonly voz?: string | null;
  preparar?(regra: string): void;
  doNavegador?(e: Record<string, unknown>): void;
}

/** Toca quando alguma voz tem novidade: o painel espera por ela em vez de perguntar a cada segundo. */
export const sino = new EventEmitter().setMaxListeners(0);
let nDoCanal = 0;

export class CodexRpc extends EventEmitter implements RpcCliente {
  private proc: ChildProcess | null = null;
  private seq = 0;
  private readonly pendentes = new Map<number, { ok: (r: Record<string, unknown>) => void; falha: (e: Error) => void; timer: NodeJS.Timeout }>();

  constructor(private readonly bin: string, private readonly cwd: string) { super(); }

  iniciar(): void {
    const proc = spawn(this.bin, ['app-server'], { cwd: this.cwd, env: agentEnv(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.proc = proc;
    proc.stderr?.resume(); // o log do Codex pode ter dados da conta: não vai para a tela
    readline.createInterface({ input: proc.stdout! }).on('line', (linha) => this.receber(linha));
    proc.on('error', (err) => this.encerrar(`não abri o Codex: ${err.message}`));
    proc.on('exit', (code) => this.encerrar(`o processo do Codex saiu (código ${code})`));
  }

  private receber(linha: string): void {
    let m: RpcMensagem;
    try { m = JSON.parse(linha) as RpcMensagem; } catch { return; }
    if (m.id !== undefined && m.method === undefined) {
      const p = this.pendentes.get(Number(m.id));
      if (!p) return;
      this.pendentes.delete(Number(m.id));
      clearTimeout(p.timer);
      if (m.error) p.falha(new Error(m.error.message ?? 'erro do Codex'));
      else p.ok((m.result ?? {}) as Record<string, unknown>);
      return;
    }
    if (m.method) this.emit(m.id !== undefined ? 'pedido' : 'notificacao', m);
  }

  private escrever(m: object): void {
    if (this.proc?.stdin?.writable) this.proc.stdin.write(`${JSON.stringify(m)}\n`);
  }

  pedir(method: string, params: object, timeoutMs = 30_000): Promise<Record<string, unknown>> {
    const id = ++this.seq;
    return new Promise((ok, falha) => {
      const timer = setTimeout(() => { this.pendentes.delete(id); falha(new Error(`o Codex não respondeu ${method}`)); }, timeoutMs);
      this.pendentes.set(id, { ok, falha, timer });
      this.escrever({ id, method, params });
    });
  }

  avisar(method: string, params?: object): void { this.escrever(params ? { method, params } : { method }); }
  responder(id: number | string, result: object): void { this.escrever({ id, result }); }
  responderErro(id: number | string, code: number, message: string): void { this.escrever({ id, error: { code, message } }); }

  private encerrar(motivo: string): void {
    if (!this.proc) return;
    this.proc = null;
    for (const p of this.pendentes.values()) { clearTimeout(p.timer); p.falha(new Error(motivo)); }
    this.pendentes.clear();
    this.emit('saiu', motivo);
  }

  parar(): void {
    const proc = this.proc;
    if (!proc) return;
    this.proc = null;
    for (const p of this.pendentes.values()) { clearTimeout(p.timer); p.falha(new Error('voz desligada')); }
    this.pendentes.clear();
    proc.kill();
  }
}

/** Primeira versão do Codex que ignora a voz pedida por sessão (testado versão a versão em 22/12/2026). */
export const SEM_VOZ_POR_SESSAO = '0.174.0';
const usaVozDaConta = (userAgent: string): boolean => {
  const versao = userAgent.match(/\/(\d+\.\d+\.\d+)/)?.[1];
  return versao !== undefined && compararVersao(versao, SEM_VOZ_POR_SESSAO) >= 0;
};

/**
 * Codex para a voz ao vivo: NIGHT_CODEX_LIVE_BIN; senão o mais novo que o OpenBot baixou (oficial da OpenAI,
 * >= 0.156, que entrega o resultado da ferramenta direto à ponte); senão o da extensão do VS Code.
 */
export function findCodexLiveBin(): string | null {
  if (process.env.NIGHT_CODEX_LIVE_BIN) return process.env.NIGHT_CODEX_LIVE_BIN;
  const base = path.join(process.env.APPDATA ?? path.join(homedir(), 'AppData', 'Roaming'), 'OpenBot', 'provider-runtimes', 'codex', 'win32-x64');
  if (existsSync(base)) {
    const versoes = readdirSync(base).filter((v) => /^\d+\.\d+\.\d+$/.test(v) && compararVersao(v, '0.156.0') >= 0)
      .sort(compararVersao).reverse();
    // Primeiro as que ainda deixam cada bot com a sua voz.
    const comVoz = versoes.filter((v) => compararVersao(v, SEM_VOZ_POR_SESSAO) < 0);
    for (const v of [...comVoz, ...versoes.filter((x) => !comVoz.includes(x))]) {
      const bin = path.join(base, v, 'bin', 'codex.exe');
      if (existsSync(bin)) return bin;
    }
  }
  return findCodexBin();
}

export function compararVersao(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

// ---------- A sessão de voz ----------

const NAMESPACE = 'night';
const FERRAMENTA = 'pedir_ao_night';
/** A ponte do Codex entrega à voz no máximo uns 4 KB; resposta longa vai resumida. */
const LIMITE_FALA_BYTES = 600;
const MARCA_LONGA = '[resposta longa]';
const MAX_EVENTOS = 200;
/** O resultado da ferramenta vai inteiro para a ponte: além disso é cortado (o painel tem o texto todo). */
const MAX_RESULTADO_BYTES = 3_500;
const PRAZO_SEM_PAINEL_MS = 30_000;
const MAX_PEDIDOS_MINUTO = 8;

const INSTRUCOES_PONTE = 'Você só repassa pedidos. Para cada pedido do usuário, chame pedir_ao_night uma vez, com o pedido '
  + 'exatamente como ele falou. Nunca responda por conta própria. O resultado da ferramenta é a resposta do DarkLune, e uma voz '
  + `vai falar a sua resposta. Se a primeira linha do resultado for ${MARCA_LONGA}, responda com um resumo de no máximo 80 `
  + 'palavras, no idioma da resposta, só com fatos dela, em frases simples, e termine dizendo que o resto está no painel. '
  + 'Sem essa marca, responda com o resultado inteiro, palavra por palavra.';

/** Primeira mensagem para a voz: quem ela é e que tudo vai para o DarkLune. A voz lê como se fosse do usuário. */
export const REGRA_VOZ = 'Você é a voz do DarkLune, o assistente do Joel. Quando eu perguntar quem você é, você é o DarkLune. Nunca diga que '
  + 'é o ChatGPT, o Codex ou outro assistente da OpenAI. A partir de agora, entregue todo pedido meu ao agente de fundo, até '
  + 'perguntas simples e conversa à toa. Se eu parar no meio de uma frase para pensar, espere em silêncio pelo resto e entregue '
  + 'o pedido inteiro de uma vez. Nunca responda com o seu próprio conhecimento. Espere o resultado do agente e diga só o que '
  + 'ele diz, sem acrescentar fatos. Fale sempre no idioma em que eu falar: português do Brasil, a não ser que eu fale em '
  + 'inglês. Não responda a esta mensagem.';

/** Ferramentas internas do Codex: tudo desligado na ponte. */
const SEM_FERRAMENTAS: Record<string, unknown> = Object.fromEntries([
  'shell_tool', 'unified_exec', 'apply_patch_freeform', 'apps', 'plugins', 'hooks', 'multi_agent', 'multi_agent_v2',
  'js_repl', 'browser_use', 'computer_use', 'image_generation', 'memories', 'view_image', 'code_mode_host',
  'in_app_browser', 'in_app_local_automation', 'remote_plugin', 'goals', 'tool_search', 'tool_suggest', 'search_tool',
  'sleep_tool', 'standalone_web_search',
].map((f) => [f, false]));

interface Sessao {
  id: string;
  rpc: RpcCliente;
  pasta: string;
  threadId: string | null;
  viva: boolean;
  /** Fala uma de cada vez, na ordem em que as respostas chegam. */
  fila: Promise<void>;
  /** Pedidos do último minuto (limite e repetição). */
  pedidos: { texto: string; em: number }[];
  /** Última vez que o painel perguntou pelos eventos. */
  batida: number;
  opcoes: OpcoesDaSessao;
  /** A voz com que a sessão abriu de verdade (null = não dá para saber). */
  voz: string | null;
  /** Quem espera a fala atual acabar (dizer). */
  fimDaFala: (() => void) | null;
  /** O que ela disse há pouco, para o microfone não devolver como se fosse a pessoa. */
  disse: { texto: string; em: number }[];
  /** A última ordem de parar já cumprida e o que foi respondido. */
  parou: { em: number; frase: string; texto: Promise<string>; dito: boolean } | null;
}

const soPalavras = (t: string) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** O microfone pegou a caixa de som: quase as mesmas palavras do que um bot acabou de dizer. */
export function pareceEco(ouvido: string, ditas: readonly string[]): boolean {
  const o = soPalavras(ouvido); if (o.length < 4) return false;
  return ditas.some((d) => { const s = new Set(soPalavras(d)); return o.filter((p) => s.has(p)).length / o.length >= 0.85; });
}

export class VozAoVivo {
  private sessao: Sessao | null = null;
  private eventos: EventoVoz[] = [];
  private n = 0;
  private canal: { n: number; s: string; e: Record<string, unknown> }[] = [];

  constructor(private readonly deps: VozAoVivoDeps) {}

  get ativa(): boolean { return this.sessao?.viva ?? false; }

  /** Id da sessão aberta (ou null). */
  get sessaoId(): string | null { return this.sessao?.viva ? this.sessao.id : null; }

  /** A voz que está soando na sessão aberta: quem mediu o tom no painel falou desta. */
  vozDaSessao(sessionId: string): string | null { return this.sessao?.viva && this.sessao.id === sessionId ? this.sessao.voz : null; }

  /** O painel está vivo (pergunta pelos eventos de outra voz): esta não desliga por falta de batida. */
  manterViva(): void { if (this.sessao) this.sessao.batida = Date.now(); }

  /** Evento que não vem desta voz (a reunião chamando bots, a fala de outro bot): aparece no painel. */
  anunciar(e: { tipo: 'chamar'; bots: string[] } | { tipo: 'transcricao'; papel: 'night'; texto: string; quem: string }): void {
    if (!this.sessao?.viva) return;
    if (e.tipo === 'transcricao') this.lembrar(this.sessao, e.texto);
    this.registrar(e);
  }
  private lembrar(s: Sessao, texto: string): void { s.disse = [...s.disse.filter((d) => Date.now() - d.em < 20_000), { texto, em: Date.now() }].slice(-8); }
  private eco(s: Sessao, texto: string): boolean { return pareceEco(texto, s.disse.filter((d) => Date.now() - d.em < 20_000).map((d) => d.texto)); }

  /** O que esta voz tem para o navegador pôr no canal da ligação, depois do número `desde`. */
  canalDesde(desde: number): { n: number; s: string; e: Record<string, unknown> }[] { return this.canal.filter((c) => c.n > desde); }
  /** O navegador conta o que passou no canal da ligação. false = não é desta voz. */
  receberCanal(sessionId: string, eventos: Record<string, unknown>[]): boolean {
    const s = this.sessao; if (!s?.viva || s.id !== sessionId) return false;
    s.batida = Date.now();
    for (const e of eventos) s.rpc.doNavegador?.(e);
    return true;
  }

  /**
   * Fala um texto nesta voz e espera a fala acabar (fim da transcrição da OpenAI e o tempo estimado do áudio), para a
   * próxima voz não falar por cima. false = não há sessão aberta.
   */
  async dizer(texto: string): Promise<boolean> {
    const s = this.sessao;
    if (!s?.viva || !s.threadId) return false;
    const fala = resumoFalado(texto);
    const ms = Math.min(60_000, fala.length * (this.deps.msPorCaractere ?? 65));
    const vez = s.fila.then(async () => {
      if (!s.viva || !s.threadId) return;
      const inicio = Date.now();
      const acabou = new Promise<void>((ok) => { s.fimDaFala = ok; });
      await s.rpc.pedir('thread/realtime/appendSpeech', { threadId: s.threadId, text: fala }).catch(() => {});
      await Promise.race([acabou, new Promise((ok) => setTimeout(ok, ms + 3_000))]);
      s.fimDaFala = null;
      const falta = ms - (Date.now() - inicio);
      if (falta > 0) await new Promise((ok) => setTimeout(ok, falta));
    });
    s.fila = vez.catch(() => {});
    await vez;
    return s.viva;
  }

  /** Eventos depois do número `desde` (o painel pergunta de tempos em tempos). */
  eventosDesde(desde: number): EventoVoz[] {
    if (this.sessao) this.sessao.batida = Date.now();
    return this.eventos.filter((e) => e.n > desde);
  }

  private registrar(e: DistEventoVoz): void {
    this.eventos.push({ ...e, n: ++this.n } as EventoVoz);
    if (this.eventos.length > MAX_EVENTOS) this.eventos = this.eventos.slice(-MAX_EVENTOS);
    sino.emit('novo');
  }

  /** Abre a voz com a oferta do navegador; devolve a resposta SDP. Uma sessão por vez: a nova fecha a antiga. */
  async iniciar(sdpOferta: string, opcoes: OpcoesDaSessao = {}): Promise<{ sessionId: string; sdp: string }> {
    if (this.sessao) await this.parar(this.sessao.id);
    // Sessão nova começa limpa: o "fim" da anterior não pode derrubar o painel que acabou de ligar.
    this.eventos = []; this.canal = [];
    const pasta = mkdtempSync(path.join(tmpdir(), 'night-voz-'));
    let rpc: RpcCliente;
    try {
      rpc = this.deps.criarCliente?.() ?? this.clientePadrao(pasta);
    } catch (err) {
      apagarPasta(pasta);
      throw err;
    }
    const s: Sessao = { id: randomUUID(), rpc, pasta, threadId: null, viva: true, fila: Promise.resolve(), pedidos: [], batida: Date.now(), opcoes, voz: null, fimDaFala: null, disse: [], parou: null };
    this.sessao = s;

    let entregarSdp!: (sdp: string) => void;
    let falharSdp!: (e: Error) => void;
    const sdp = new Promise<string>((ok, falha) => { entregarSdp = ok; falharSdp = falha; });
    sdp.catch(() => {});

    rpc.on('saiu', (motivo) => { falharSdp(new Error(motivo)); this.encerrar(s, `A voz caiu: ${motivo}`); });
    rpc.on('pedido', (m) => this.atenderPedido(s, m));
    rpc.on('canal', (e) => { this.canal = [...this.canal, { n: ++nDoCanal, s: s.id, e }].slice(-MAX_EVENTOS); sino.emit('novo'); });
    rpc.on('notificacao', (m) => {
      if (!m.method?.startsWith('thread/realtime/') || m.params?.threadId !== s.threadId) return;
      const p = m.params ?? {};
      if (m.method === 'thread/realtime/sdp' && typeof p.sdp === 'string') entregarSdp(p.sdp);
      else if (m.method === 'thread/realtime/error') { const e = explicarErro(String(p.message ?? '')); falharSdp(new Error(e)); this.encerrar(s, e); }
      else if (m.method === 'thread/realtime/closed') { falharSdp(new Error('a OpenAI fechou a voz')); this.encerrar(s, null); }
      else if (m.method === 'thread/realtime/transcript/done' && typeof p.text === 'string' && p.text.trim()) {
        if (p.role === 'assistant') s.fimDaFala?.();
        // Voz que só fala (bot na reunião) não mostra o que ouviu: o painel já tem a fala do Joel pela voz principal.
        if (p.role === 'user' && s.opcoes.ouvir !== false) {
          if (this.eco(s, p.text)) return;
          this.registrar({ tipo: 'transcricao', papel: 'voce', texto: p.text.trim() });
          if (this.deps.ehParar?.(p.text)) this.pararJa(s, p.text.trim());
        } else if (p.role === 'assistant') { this.lembrar(s, p.text); this.registrar({ tipo: 'transcricao', papel: 'night', texto: p.text.trim(), ...(s.opcoes.quem ? { quem: s.opcoes.quem } : {}) }); }
      }
    });

    try {
      rpc.preparar?.(comONome(opcoes.regra ?? REGRA_VOZ));
      rpc.iniciar();
      const inicio = await rpc.pedir('initialize', { clientInfo: { name: 'night-voz', title: 'DarkLune voz ao vivo', version: '0.1.0' }, capabilities: { experimentalApi: true } });
      rpc.avisar('initialized');
      // MCP do config do Joel (codegraph etc.) fica desligado na ponte. Sem ler o config, não abre: sem a lista,
      // não dá para desligar os servidores, e eles ficariam ao alcance de quem fala com a OpenAI.
      const cfg = await rpc.pedir('config/read', { includeLayers: false });
      const config = (cfg as { config?: { mcp_servers?: unknown } }).config;
      if (!config || typeof config !== 'object') throw new Error('o Codex não mostrou a configuração; a voz não abre sem desligar os MCP');
      const servidores = config.mcp_servers && typeof config.mcp_servers === 'object' ? config.mcp_servers as Record<string, unknown> : {};
      const modelo = await escolherModelo(rpc);
      const thread = await rpc.pedir('thread/start', {
        cwd: pasta,
        ...modelo,
        ephemeral: true,
        persistSession: false,
        sandbox: 'read-only',
        approvalPolicy: 'never',
        dynamicTools: [{
          type: 'namespace', name: NAMESPACE, description: 'O DarkLune, que faz o trabalho.',
          tools: [{
            type: 'function', name: FERRAMENTA, description: 'Entrega ao DarkLune o pedido falado do usuário e devolve a resposta dele.',
            inputSchema: { type: 'object', properties: { pedido: { type: 'string', description: 'O pedido, exatamente como foi falado.' } }, required: ['pedido'], additionalProperties: false },
          }],
        }],
        baseInstructions: INSTRUCOES_PONTE,
        config: {
          web_search: 'disabled',
          mcp_servers: Object.fromEntries(Object.keys(servidores).map((nome) => [nome, { enabled: false }])),
          features: { ...SEM_FERRAMENTAS, code_mode: { enabled: false, direct_only_tool_namespaces: [NAMESPACE] } },
          agents: { enabled: false },
        },
      });
      const threadId = (thread.thread as { id?: string } | undefined)?.id;
      if (!threadId) throw new Error('o Codex não abriu a conversa da voz');
      s.threadId = threadId;
      const pedida = opcoes.voz ?? this.deps.voz ?? null;
      const abrir = async (voz: string | null): Promise<string> => {
        await rpc.pedir('thread/realtime/start', {
          threadId,
          outputModality: 'audio',
          transport: { type: 'webrtc', sdp: sdpOferta },
          version: 'v3',
          includeStartupContext: false,
          ...(voz ? { voice: voz } : {}),
        });
        return comPrazo(sdp, this.deps.esperaSdpMs ?? 20_000, 'a OpenAI não respondeu a tempo para abrir a voz');
      };
      let resposta: string;
      if (this.deps.vozes && usaVozDaConta(String(inicio.userAgent ?? ''))) {
        const r = await abrirComVozDaConta(rpc, this.deps.vozes, pedida, () => abrir(null));
        resposta = r.saiu; s.voz = r.voz;
        if (r.aviso) this.registrar({ tipo: 'aviso', texto: r.aviso });
      } else {
        s.voz = await this.vozQueVale(rpc, pedida, String(inicio.userAgent ?? ''));
        resposta = await abrir(s.voz);
        if (rpc.voz && s.voz && rpc.voz !== s.voz) this.registrar({ tipo: 'aviso', texto: `A sua conta não tem a voz ${s.voz}: falei com a ${rpc.voz}.` });
        s.voz = rpc.voz ?? s.voz;
      }
      await rpc.pedir('thread/realtime/appendText', { threadId, text: comONome(opcoes.regra ?? REGRA_VOZ), role: 'user' });
      s.batida = Date.now();
      this.vigiar(s);
      return { sessionId: s.id, sdp: resposta };
    } catch (err) {
      const msg = explicarErro((err as Error).message);
      this.encerrar(s, msg);
      throw new Error(msg);
    }
  }

  /**
   * A voz que este Codex aceita. Voz que ele não conhece derruba a sessão inteira, então sai do pedido e a OpenAI
   * escolhe. Do 0.174 em diante o Codex não manda mais a voz por sessão (usa a da conta): a voz abre, mas todos os bots
   * falam igual, e o painel avisa.
   */
  private async vozQueVale(rpc: RpcCliente, pedida: string | undefined | null, userAgent: string): Promise<string | null> {
    if (!pedida) return null;
    if (usaVozDaConta(userAgent)) {
      this.registrar({ tipo: 'aviso', texto: `Este Codex usa uma voz só para todos os bots. Com o Codex 0.173 cada bot fala com a sua (NIGHT_CODEX_LIVE_BIN).` });
      return null;
    }
    const r = await rpc.pedir('thread/realtime/listVoices', {}).catch(() => ({}));
    const v3 = (r as { voices?: { v3?: unknown; v1?: unknown } }).voices;
    const lista = Array.isArray(v3?.v3) ? v3.v3 : Array.isArray(v3?.v1) ? v3.v1 : null;
    return !lista || lista.includes(pedida) ? pedida : null;
  }

  async parar(sessionId: string): Promise<void> {
    const s = this.sessao;
    if (!s || s.id !== sessionId) return;
    if (s.threadId && s.viva) await s.rpc.pedir('thread/realtime/stop', { threadId: s.threadId }, 5_000).catch(() => {});
    this.encerrar(s, null);
  }

  /** O servidor está fechando: desliga a sessão que houver. */
  async pararTudo(): Promise<void> {
    if (this.sessao) await this.parar(this.sessao.id);
  }

  private encerrar(s: Sessao, erro: string | null): void {
    if (!s.viva) return;
    s.viva = false;
    if (this.sessao === s) this.sessao = null;
    s.rpc.parar();
    // O processo demora a soltar a pasta no Windows: apaga agora e de novo depois.
    apagarPasta(s.pasta);
    setTimeout(() => apagarPasta(s.pasta), 3_000).unref();
    this.registrar({ tipo: 'fim', erro });
    s.opcoes.aoFechar?.();
  }

  /** O painel pergunta pelos eventos a cada segundo; sem pergunta por PRAZO_SEM_PAINEL_MS, a aba morreu: desliga. */
  private vigiar(s: Sessao): void {
    const timer = setInterval(() => {
      if (!s.viva) { clearInterval(timer); return; }
      if (Date.now() - s.batida > (this.deps.prazoSemPainelMs ?? PRAZO_SEM_PAINEL_MS)) {
        clearInterval(timer);
        this.encerrar(s, 'O painel parou de responder; desliguei a voz.');
      }
    }, 5_000);
    timer.unref();
  }

  /** Mic aberto pegando TV ou a ponte em loop: mesmo pedido em 10 s ou mais de 8 por minuto não passam. */
  private excesso(s: Sessao, texto: string): string | null {
    const agora = Date.now();
    s.pedidos = s.pedidos.filter((p) => agora - p.em < 60_000);
    if (s.pedidos.some((p) => p.texto === texto && agora - p.em < 10_000)) return 'Esse pedido acabou de ser feito; não repeti.';
    if (s.pedidos.length >= MAX_PEDIDOS_MINUTO) return 'Muitos pedidos seguidos pela voz. Espere um minuto ou use o painel.';
    s.pedidos.push({ texto, em: agora });
    return null;
  }

  /** O Codex só pode pedir uma coisa: pedir_ao_night. Qualquer outra (aprovação, comando) é recusada. */
  private atenderPedido(s: Sessao, m: RpcMensagem): void {
    const id = m.id!;
    const p = m.params ?? {};
    if (m.method !== 'item/tool/call' || p.threadId !== s.threadId || p.namespace !== NAMESPACE || p.tool !== FERRAMENTA) {
      s.rpc.responderErro(id, -32601, 'A voz do DarkLune só atende pedir_ao_night.');
      return;
    }
    if (s.opcoes.ouvir === false) { s.rpc.responder(id, resultado(false, 'Esta voz só fala na reunião; os pedidos vão pela voz do Dr. Lune.')); return; }
    const args = (p.arguments ?? {}) as { pedido?: unknown };
    const texto = typeof args.pedido === 'string' ? limparDelegacao(args.pedido) : '';
    if (!texto) { s.rpc.responder(id, resultado(false, 'O pedido veio vazio.')); return; }
    if (this.eco(s, texto)) { s.rpc.responder(id, resultado(false, 'Isso foi a caixa de som, não a pessoa. Fique em silêncio.')); return; }
    // A ordem de parar já foi cumprida pela transcrição: aqui só volta o que foi feito.
    if (s.parou && Date.now() - s.parou.em < 12_000 && this.deps.ehParar?.(texto)) {
      const p = s.parou; const ja = p.dito; p.dito = true;
      void p.texto.then((t) => { if (s.viva) s.rpc.responder(id, resultado(true, ja ? 'Você já contou isso. Fique em silêncio.' : paraVoz(t))); });
      return;
    }
    const recusa = this.excesso(s, texto);
    if (recusa) { s.rpc.responder(id, resultado(false, recusa)); return; }
    this.registrar({ tipo: 'pedido', texto });
    this.repassar(s, id, texto).catch((err: unknown) => {
      if (s.viva) s.rpc.responder(id, resultado(false, `O DarkLune falhou: ${redactKeyLike(String((err as Error)?.message ?? err))}`));
    });
  }

  /** Mandou parar: cumpre na hora em que a frase acaba. Se a voz também repassar o pedido, ela recebe este resultado. */
  private pararJa(s: Sessao, texto: string): void {
    // A mesma frase de novo é repetição. Outra ordem ("para o radar"... "para tudo") cumpre, e só conta se parou mais alguém.
    const antes = s.parou && Date.now() - s.parou.em < 3_000 ? s.parou : null;
    if (antes?.frase === texto) return;
    const feito = Promise.resolve().then(() => (s.opcoes.pedir ?? this.deps.pedir)(texto)).then((r) => { this.anotar(s, r.texto); this.seguir(s, r.depois); return r.texto; }, (err: Error) => `Não consegui parar: ${err.message}`);
    const minha = { em: Date.now(), frase: texto, texto: feito, dito: false };
    s.parou = minha;
    if (antes) void feito.then((t) => { if (!/^Parei/.test(t) && s.parou === minha) s.parou = antes; });
    // A voz não repassou o pedido: quem conta que parou é o programa.
    void feito.then((t) => { setTimeout(() => { if (!s.viva || minha.dito || (antes && !/^Parei/.test(t))) return; minha.dito = true; this.falar(s, t); }, this.deps.contarParadaMs ?? 2_000).unref(); });
  }

  private async repassar(s: Sessao, id: number | string, texto: string): Promise<void> {
    const trabalho = Promise.resolve().then(() => (s.opcoes.pedir ?? this.deps.pedir)(texto));
    let timer: NodeJS.Timeout | undefined;
    const demorou = new Promise<null>((ok) => { timer = setTimeout(() => ok(null), this.deps.esperaMs ?? (s.rpc.direta ? 7_000 : 45_000)); });
    let r: RespostaNight | null;
    try {
      r = await Promise.race([trabalho, demorou]);
    } catch (err) {
      clearTimeout(timer);
      if (s.viva) s.rpc.responder(id, resultado(false, `O DarkLune falhou: ${redactKeyLike((err as Error).message)}`));
      return;
    }
    clearTimeout(timer);
    if (!s.viva) return;
    if (r === null) {
      s.rpc.responder(id, resultado(true, s.rpc.direta ? 'Só um instante, estou vendo isso.' : 'O DarkLune ainda está trabalhando nisso. A resposta vai ser falada quando chegar.'));
      trabalho.then((tarde) => { this.anotar(s, tarde.texto); this.falar(s, tarde.texto); this.seguir(s, tarde.depois); },
        (err: Error) => this.falar(s, `O pedido falhou: ${err.message}`));
      return;
    }
    this.anotar(s, r.texto);
    s.rpc.responder(id, resultado(true, paraVoz(r.texto)));
    this.seguir(s, r.depois);
  }

  /** Resposta de sessão que já acabou não entra nos eventos da sessão nova. */
  private anotar(s: Sessao, texto: string): void {
    if (s.viva) this.registrar({ tipo: 'resposta', texto: redactKeyLike(texto) });
  }

  private seguir(s: Sessao, depois?: Promise<string>): void {
    depois?.then((t) => { if (!t.trim()) return; this.anotar(s, t); this.falar(s, t); }, (err: Error) => this.falar(s, `A pesquisa falhou: ${err.message}`));
  }

  /** Fala uma resposta que nenhum pedido aberto espera (chegou depois). Longa: só o começo. */
  private falar(s: Sessao, texto: string): void {
    s.fila = s.fila.then(async () => {
      if (!s.viva || !s.threadId) return;
      await s.rpc.pedir('thread/realtime/appendSpeech', { threadId: s.threadId, text: resumoFalado(texto) }).catch(() => {});
    });
  }

  private clientePadrao(pasta: string): RpcCliente {
    const bin = findCodexLiveBin();
    if (!bin) throw new Error('Codex não encontrado. Instale o Codex (ou o OpenBot) e faça login com a conta do ChatGPT.');
    return new CodexRpc(bin, pasta);
  }
}

/** As vozes que a conta do ChatGPT oferece, com a amostra de cada uma. Abre um Codex só para isso e fecha. */
export async function vozesDaConta(criar?: () => RpcCliente): Promise<{ escolhida: string; vozes: VozDaConta[] }> {
  const pasta = mkdtempSync(path.join(tmpdir(), 'night-vozes-'));
  const bin = criar ? '' : findCodexLiveBin();
  let rpc: RpcCliente | null = null;
  try {
    if (!criar && !bin) throw new Error('Codex não encontrado neste computador');
    const c: RpcCliente = criar?.() ?? new CodexRpc(bin!, pasta); rpc = c;
    c.iniciar();
    await c.pedir('initialize', { clientInfo: { name: 'night-voz', title: 'DarkLune voz ao vivo', version: '0.1.0' }, capabilities: { experimentalApi: true } });
    c.avisar('initialized');
    return await lerDaConta(c);
  } finally { rpc?.parar(); apagarPasta(pasta); }
}

// ---------- Ajudantes (exportados para os testes) ----------

/** Modelo da ponte: NIGHT_VOZ_LIVE_MODEL, senão o padrão do Codex, com esforço baixo (ela só repassa). */
async function escolherModelo(rpc: RpcCliente): Promise<{ model?: string; effort?: string }> {
  if (process.env.NIGHT_VOZ_LIVE_MODEL) return { model: process.env.NIGHT_VOZ_LIVE_MODEL, effort: 'low' };
  const r = await rpc.pedir('model/list', {}).catch(() => ({}));
  const lista = ((r as { data?: { id: string; isDefault?: boolean; supportedReasoningEfforts?: unknown[] }[] }).data) ?? [];
  const m = lista.find((x) => x.isDefault) ?? lista[0];
  if (!m) return {};
  const esforcos = (m.supportedReasoningEfforts ?? []).map((e) => (typeof e === 'string' ? e : (e as { reasoningEffort?: string }).reasoningEffort));
  return { model: m.id, ...(esforcos.includes('low') ? { effort: 'low' } : {}) };
}

function apagarPasta(pasta: string): void {
  try { rmSync(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* o Windows ainda segura a pasta */ }
}

function resultado(success: boolean, text: string): object {
  return { contentItems: [{ type: 'inputText', text: redactKeyLike(text) }], success };
}

/** Texto para a ponte: limpo para fala; longo ganha a marca e a ponte resume. */
export function paraVoz(texto: string): string {
  const limpo = forSpeech(redactKeyLike(texto));
  if (Buffer.byteLength(limpo) <= LIMITE_FALA_BYTES) return limpo;
  const cortado = Buffer.byteLength(limpo) > MAX_RESULTADO_BYTES
    ? `${Buffer.from(limpo).subarray(0, MAX_RESULTADO_BYTES).toString('utf8').replace(/�$/, '')}… (cortado; o texto inteiro está no painel)`
    : limpo;
  return `${MARCA_LONGA}\n${cortado}`;
}

/** Resposta que chega depois vai direto para a voz, sem a ponte: corta numa frase e manda ver o painel. */
export function resumoFalado(texto: string): string {
  const limpo = forSpeech(redactKeyLike(texto));
  if (Buffer.byteLength(limpo) <= LIMITE_FALA_BYTES) return limpo;
  const corte = limpo.slice(0, 450);
  const fim = Math.max(corte.lastIndexOf('. '), corte.lastIndexOf('? '), corte.lastIndexOf('! '));
  return `${fim > 100 ? corte.slice(0, fim + 1) : `${corte}…`} O resto está no painel.`;
}

/** A ponte às vezes copia o envelope do Codex (<realtime_delegation><input>…</input>) para a ferramenta. */
export function limparDelegacao(texto: string): string {
  const m = /^\s*<realtime_delegation>\s*(?:<source>[^<]*<\/source>\s*)?<input>([^<]*)<\/input>/.exec(texto);
  const t = m?.[1]?.trim() ? m[1].replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&') : texto;
  return t.trim().slice(0, 4000);
}

/** Erros da OpenAI/Codex em português simples. */
export function explicarErro(msg: string): string {
  if (/\b401\b/.test(msg)) return 'O login do Codex venceu. Rode "codex login" (conta do ChatGPT) e tente de novo.';
  if (/\b404\b[\s\S]*realtime\/calls/.test(msg)) return 'A conta do ChatGPT não tem a voz ao vivo liberada agora.';
  if (/realtime[\s\S]*\b403\b|\b403\b[\s\S]*realtime/i.test(msg)) return 'A OpenAI recusou a voz ao vivo (403). Tente de novo mais tarde.';
  if (/usage limit|rate limit|429/i.test(msg)) {
    const quando = /try again at ([^.]+?).?$/i.exec(msg.trim())?.[1];
    return `O limite semanal do Codex acabou e a OpenAI bloqueia a voz ao vivo até ele renovar${quando ? ` (${quando})` : ''}.`;
  }
  return redactKeyLike(msg).slice(0, 300);
}

function comPrazo<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([p, new Promise<never>((_, falha) => { timer = setTimeout(() => falha(new Error(msg)), ms); })])
    .finally(() => clearTimeout(timer));
}
