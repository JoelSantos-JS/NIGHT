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

import { comONome, quemEDono } from '../core/dono.ts';
import { semMarcaInterna } from '../casa/comprovantes.ts';
import { soCortaSom } from '../bots/intencao.ts';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { medirOperacao } from './operacao.ts';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { agentEnv } from '../agents/env.ts';
import { findCodexBin, redactKeyLike } from '../agents/research.ts';
import { forSpeech } from './coordinator.ts';
import { abrirComVozDaConta, lerDaConta, type VozDaConta } from './voz-da-conta.ts';
import type { Vozes } from '../bots/genero.ts';
import { recado } from './voz-direta.ts';
import { FalhaDaConta } from './conta-chatgpt.ts';

/** O que a voz ao vivo pede ao DarkLune. `depois` = resposta que chega mais tarde (pesquisa). */
export interface RespostaNight { texto: string; calado?: true; depois?: Promise<string> }
export interface OrigemDaFala { turno: string; soSilencio: boolean; jaDisse?: string; comando?: 'ligacao' | 'roda' | 'seguir' }

export interface VozAoVivoDeps {
  botFalou?(texto: string): void;
  donoFalou?(): void;
  ritmo?(): string;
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
  esperaInicioMs?: number;
}

/** O que muda de uma sessão para outra: a voz, quem fala e para onde vão os pedidos (chat de um bot, reunião). */
export interface OpcoesDaSessao {
  /** Usa a fala original, sem depender de uma segunda chamada da ferramenta. */
  pelaTranscricao?: boolean;
  /** Na voz direta, ela mesma conversa (como no Soaken) e só entrega o que é trabalho ou dado da casa. */
  livre?: boolean;
  /** Uma troca que a voz resolveu sozinha: vai para a conversa gravada. */
  papo?(voce: string, bot: string): void;
  aoEvento?(e: Extract<DistEventoVoz, { tipo: 'transcricao' | 'textoPronto' }>): void;
  temPalavra?(): boolean;
  perguntaPendente?(): string | undefined;
  transcrever?(papel: 'voce' | 'night', texto: string, leitura: boolean): void;
  turno?(papel: 'user' | 'assistant', id: unknown, terminou: boolean): void;
  somAcabou?(id: unknown): void;
  pausaMs?: number;
  interromper?(): void;
  /** Voz da OpenAI desta sessão; sem ela, a voz padrão (deps.voz). */
  voz?: string | null;
  /** Primeira mensagem para a voz (quem ela é). Sem ela, a do DarkLune. */
  regra?: string;
  /** Só na retomada. Pode estar vazio se o áudio caiu antes da primeira legenda. */
  historico?: string;
  /** Para onde vão os pedidos falados; sem ela, deps.pedir. */
  pedir?: (texto: string, continua?: boolean, resumo?: string, tarefa?: boolean, origem?: OrigemDaFala) => Promise<RespostaNight>;
  ouvirCartao?: () => ((fala: string) => Promise<RespostaNight>) | undefined;
  semAviso?: (texto: string) => boolean;
  /** Nome que aparece na legenda (o bot); sem ele, DarkLune. */
  quem?: string;
  /** false = voz que só fala (bot na reunião): não atende pedido nenhum. */
  ouvir?: boolean;
  /** A sessão acabou, por qualquer motivo (desligou, caiu, aba fechada). */
  aoFechar?: (erro?: boolean) => void;
}

export type EventoVoz =
  | { n: number; tipo: 'transcricao'; papel: 'voce' | 'night'; texto: string; quem?: string; turno?: string; sessao?: string }
  | { n: number; tipo: 'chamar'; bots: string[] }
  | { n: number; tipo: 'vozes'; bots: string[] }
  | { n: number; tipo: 'palavra'; bot: string }
  | { n: number; tipo: 'falando'; bot: string | null }
  | { n: number; tipo: 'trabalho'; ativo: boolean }
  | { n: number; tipo: 'textoPronto'; bot: string; ms: number }
  | { n: number; tipo: 'gravarRecado'; em: number; pedido: string }
  | { n: number; tipo: 'ritmo'; ritmo: string }
  | { n: number; tipo: 'aviso'; texto: string }
  | { n: number; tipo: 'pedido'; texto: string }
  | { n: number; tipo: 'resposta'; texto: string }
  | { n: number; tipo: 'fim'; erro: string | null };

type DistEventoVoz = EventoVoz extends infer E ? E extends EventoVoz ? Omit<E, 'n'> : never : never;

// ---------- JSON-RPC com o processo do Codex (uma mensagem JSON por linha) ----------

export interface RpcMensagem { id?: number | string; method?: string; params?: Record<string, unknown>; result?: unknown; error?: { code?: number; message?: string } }

export interface RpcCliente {
  iniciar(): void;
  readonly fimDoProcesso?: Promise<void>;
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
  readonly modelo?: string | null;
  readonly voz?: string | null;
  preparar?(regra: string): void;
  reabrir?(sdp: string): Promise<string>;
  doNavegador?(e: Record<string, unknown>): void;
  /** Só na voz direta: manda a voz largar a fala que está soando agora. */
  cortar?(): void;
}

/** Toca quando alguma voz tem novidade: o painel espera por ela em vez de perguntar a cada segundo. */
export const sino = new EventEmitter().setMaxListeners(0);
let nDoCanal = 0;

export class CodexRpc extends EventEmitter implements RpcCliente {
  private proc: ChildProcess | null = null;
  fimDoProcesso?: Promise<void>;
  private seq = 0;
  private readonly pendentes = new Map<number, { ok: (r: Record<string, unknown>) => void; falha: (e: Error) => void; timer: NodeJS.Timeout }>();

  constructor(private readonly bin: string, private readonly cwd: string, private readonly op?: { args: string[]; env: NodeJS.ProcessEnv; matarArvore?: (pid: number) => Promise<boolean> | void }) { super(); }

  iniciar(): void {
    const proc = spawn(this.bin, this.op?.args ?? ['app-server'], { cwd: this.cwd, env: this.op?.env ?? agentEnv(), detached: !!this.op?.matarArvore && process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.proc = proc;
    // parar() solta a referência antes de o processo liberar o arquivo da sessão.
    this.fimDoProcesso = new Promise(resolve => {
      proc.once('exit', () => resolve());
      proc.once('error', () => { if (!proc.pid) resolve(); });
    });
    proc.stdin?.on('error', () => this.pararPorErro());
    proc.stderr?.resume(); // o log do Codex pode ter dados da conta: não vai para a tela
    readline.createInterface({ input: proc.stdout! }).on('line', (linha) => medirOperacao('voz.rpc', () => this.receber(linha)));
    proc.on('error', (err) => this.encerrar(`não abri o Codex: ${err.message}`));
    proc.on('exit', (code) => this.encerrar(`o processo do Codex saiu (código ${code})`));
  }

  private pararPorErro(): void {
    if (this.proc) this.matar(this.proc);
    this.encerrar('O Codex fechou a entrada.');
  }

  private receber(linha: string): void {
    let m: RpcMensagem;
    try { m = JSON.parse(linha) as RpcMensagem; } catch { return; }
    if (m.id !== undefined && m.method === undefined) {
      const p = this.pendentes.get(Number(m.id));
      if (!p) return;
      this.pendentes.delete(Number(m.id));
      clearTimeout(p.timer);
      if (m.error) p.falha(Object.assign(new Error(m.error.message ?? 'erro do Codex'), { code: m.error.code }));
      else p.ok((m.result ?? {}) as Record<string, unknown>);
      return;
    }
    if (m.method) this.emit(m.id !== undefined ? 'pedido' : 'notificacao', m);
  }

  private escrever(m: object): void {
    if (this.proc?.stdin?.writable) medirOperacao('voz.envio', () => this.proc!.stdin!.write(`${JSON.stringify(m)}\n`));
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
    this.matar(proc);
  }

  private matar(proc: ChildProcess): void {
    // Matar o pai antes esconderia os filhos do taskkill.
    const arvore = proc.pid ? this.op?.matarArvore?.(proc.pid) : undefined;
    if (arvore) void arvore.then((ok) => { if (!ok) proc.kill(); }); else proc.kill();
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
const PRAZO_SEM_PAINEL_MS = 135_000;
const MAX_PEDIDOS_MINUTO = 8;
const SILENCIO = 'Fique em silêncio. Não leia este recado nem responda. Quem responde é o outro bot, na voz dele.';

const INSTRUCOES_PONTE = 'Você só repassa pedidos. Para cada pedido do usuário, chame pedir_ao_night uma vez, com o pedido '
  + 'exatamente como ele falou. Nunca responda por conta própria. O resultado da ferramenta é a resposta do DarkLune, e uma voz '
  + `vai falar a sua resposta. Se a primeira linha do resultado for ${MARCA_LONGA}, resuma em uma frase no idioma da resposta, só com fatos dela. `
  + 'Se o resultado mandar ficar em silêncio, não diga nada. Nos demais casos, sem essa marca, responda com o resultado inteiro, palavra por palavra.';

/** Primeira mensagem para a voz: quem ela é e que tudo vai para o DarkLune. A voz lê como se fosse do usuário. */
export const REGRA_VOZ = 'Você é a voz do DarkLune, o assistente do Joel. Quando eu perguntar quem você é, você é o DarkLune. Nunca diga que '
  + 'é o ChatGPT, o Codex ou outro assistente da OpenAI. A partir de agora, entregue todo pedido meu ao agente de fundo, até '
  + 'perguntas simples e conversa à toa. Se eu parar no meio de uma frase para pensar, espere em silêncio pelo resto e entregue '
  + 'o pedido inteiro de uma vez. Nunca responda com o seu próprio conhecimento. Espere o resultado do agente e diga só o que '
  + 'ele diz, sem acrescentar fatos. Fale sempre no idioma em que eu falar: português do Brasil, a não ser que eu fale em '
  + 'inglês. Não responda a esta mensagem.';

/** Ferramentas internas do Codex: tudo desligado na ponte. */
export const SEM_FERRAMENTAS: Record<string, unknown> = Object.fromEntries([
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
  cancelarAbertura?: () => void;
  /** Fala uma de cada vez, na ordem em que as respostas chegam. */
  fila: Promise<void>;
  /** Sobe a cada corte: o que foi enfileirado antes dele não fala mais. */
  corte: number;
  rascunho?: { texto: string; timer: NodeJS.Timeout; enviar(): Promise<void> };
  semSom?: string;
  transcritas?: Map<string, string>;
  interjeicoes?: string[];
  papo?: string[];
  semPapo?: string;
  turnoDoCartao?: string;
  leituraRetida?: boolean;
  aguardandoVoz?: NodeJS.Timeout;
  limiteEscuta?: NodeJS.Timeout;
  escutando?: ReturnType<typeof Promise.withResolvers<void>>;
  inicioDoDono?: number;
  ouvidas?: { chave: string; em: number; tamanho: number }[];
  /** Pedidos do último minuto (limite e repetição). */
  pedidos: { texto: string; em: number }[];
  /** Última vez que o painel perguntou pelos eventos. */
  batida: number;
  opcoes: OpcoesDaSessao;
  /** A voz com que a sessão abriu de verdade (null = não dá para saber). */
  voz: string | null;
  /** Quem espera a fala atual acabar (dizer). */
  fimDaFala: (() => void) | null;
  turno?: (id: unknown, terminou: boolean, som?: number, semAudio?: boolean) => void;
  perguntaRecebida?: string;
  aguardaPainel?: (terminou: boolean, descartar?: unknown, silencio?: boolean) => void;
  escutas: Map<string, (texto: string) => Promise<RespostaNight>>;
  atendidas: Set<string>;
  ultimoTurno?: string;
  fimDoDono?: number;
  falando: Set<unknown>;
  /** O que ela disse há pouco, para o microfone não devolver como se fosse a pessoa. */
  disse: { texto: string; em: number }[];
  /** A última ordem de parar já cumprida e o que foi respondido. */
  parou: { em: number; frase: string; texto: Promise<string>; dito: boolean } | null;
}

const soPalavras = (t: string) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** O transcritor intercala marcações de som e pode cortar o último colchete. */
function falaDoMicrofone(texto: string): string {
  if (!texto.includes('[')) return soPalavras(texto).length ? texto.trim() : '';
  let fala = '', nivel = 0;
  for (const caractere of texto) {
    if (caractere === '[') nivel++;
    else if (caractere === ']' && nivel) {
      nivel--;
      if (!nivel) fala += ' ';
    } else if (!nivel) fala += caractere;
  }
  return soPalavras(fala).length ? fala.trim() : '';
}
/** O microfone pegou a caixa de som: quase as mesmas palavras do que um bot acabou de dizer. */
export function pareceEco(ouvido: string, ditas: readonly string[]): boolean {
  const o = soPalavras(ouvido); if (o.length < 4) return false;
  return ditas.some((d) => { const s = new Set(soPalavras(d)); return o.filter((p) => s.has(p)).length / o.length >= 0.85; });
}

export class VozAoVivo {
  private sessao: Sessao | null = null;
  private ultimaSessao: string | null = null;
  private eventos: EventoVoz[] = [];
  private readonly participantes = new Map<string, EventoVoz>();
  private n = 0;
  private canal: { n: number; s: string; e: Record<string, unknown> }[] = [];

  constructor(private readonly deps: VozAoVivoDeps) {}

  get ativa(): boolean { return this.sessao?.viva ?? false; }
  get direta(): boolean { return !!this.sessao?.rpc.direta; }

  private regra(o: OpcoesDaSessao): string {
    return [comONome(o.regra ?? REGRA_VOZ), quemEDono(), comONome(this.deps.ritmo?.() ?? '')].filter(Boolean).join('\n');
  }

  get falandoAgora(): boolean {
    const s = this.sessao;
    return !!(s?.escutando || s?.falando.size || s?.fimDaFala || s?.aguardandoVoz);
  }

  async esperarSilencio(): Promise<void> {
    const s = this.sessao;
    while (s?.viva && s.escutando) await s.escutando.promise;
  }

  lembrarFala(texto: string): void {
    if (this.sessao) this.lembrar(this.sessao, texto);
  }

  textoPronto(bot: string): void {
    const s = this.sessao;
    if (s?.fimDoDono === undefined) return;
    this.registrar({ tipo: 'textoPronto', bot, ms: Date.now() - s.fimDoDono });
  }

  /** Id da sessão aberta (ou null). */
  get sessaoId(): string | null { return this.sessao?.viva ? this.sessao.id : null; }

  outraSessao(id: unknown, aceitarFim = false): boolean {
    if (id === undefined) return false;
    const atual = this.sessaoId ?? (aceitarFim ? this.ultimaSessao : null);
    return !atual || id !== atual;
  }

  receberContexto(contexto: string): boolean {
    const s = this.sessao;
    if (!s?.viva || !s.rpc.direta || !s.threadId) return false;
    if (contexto) void s.rpc.pedir('thread/realtime/commentary', { threadId: s.threadId, text: redactKeyLike(contexto) });
    return true;
  }

  async mudarRitmo(text: string): Promise<boolean> {
    const s = this.sessao;
    if (!s?.viva || !s.threadId) return false;
    try {
      if (s.rpc.direta) await s.rpc.pedir('thread/realtime/commentary', { threadId: s.threadId, text });
      else await s.rpc.pedir('thread/realtime/appendText', { threadId: s.threadId, role: 'user', text });
      return s.viva;
    } catch { return false; }
  }

  receberPalavra(contexto: string, ordem: string): boolean {
    const s = this.sessao;
    if (!s || !this.receberContexto([contexto, this.deps.ritmo?.()].filter(Boolean).join('\n'))) return false;
    delete s.ultimoTurno;
    delete s.transcritas;
    s.perguntaRecebida = ordem ? s.opcoes.perguntaPendente?.() : undefined;
    if (ordem) void s.rpc.pedir('thread/realtime/responder', { threadId: s.threadId, text: ordem });
    return true;
  }

  conversandoCom(nome: string | null): void {
    const s = this.sessao;
    if (!s?.viva || !s.rpc.direta || !s.threadId || (s.opcoes.pelaTranscricao && !s.opcoes.livre)) return;
    const text = nome
      ? `Agora estou falando com ${nome}. Até eu voltar a falar com você, entregue tudo ao agente de fundo, até cumprimentos e conversa à toa. Não responda por conta própria. Fique em silêncio.`
      : 'Voltei a falar com você. Retome as regras normais da ligação, inclusive para conversa à toa. Não responda a este recado.';
    void s.rpc.pedir('thread/realtime/commentary', { threadId: s.threadId, text: redactKeyLike(text) }).catch(() => {});
  }

  /** A voz que está soando na sessão aberta: quem mediu o tom no painel falou desta. */
  vozDaSessao(sessionId: string): string | null { return this.sessao?.viva && this.sessao.id === sessionId ? this.sessao.voz : null; }

  /** O painel está vivo (pergunta pelos eventos de outra voz): esta não desliga por falta de batida. */
  manterViva(): void { if (this.sessao) this.sessao.batida = Date.now(); }

  /** Evento que não vem desta voz (a reunião chamando bots, a fala de outro bot): aparece no painel. */
  anunciar(e: DistEventoVoz): void {
    if (!this.sessao?.viva) return;
    if (e.tipo === 'transcricao' && e.papel === 'night') this.lembrar(this.sessao, e.texto);
    if (e.tipo === 'falando') this.reproducao(this.sessao, null, !e.bot);
    this.registrar(e);
  }
  private reproducao(s: Sessao, id: unknown, terminou: boolean): void {
    if (terminou) s.falando.delete(id);
    else {
      s.falando.add(id);
      if (s.opcoes.livre) setTimeout(() => s.falando.delete(id), 120_000).unref();
      // Uma fala que atravessa a reprodução também pode conter eco.
      s.escutas.clear();
    }
  }
  private lembrar(s: Sessao, texto: string): void {
    this.deps.botFalou?.(texto);
    s.disse = [...s.disse.filter((d) => Date.now() - d.em < 20_000), { texto, em: Date.now() }].slice(-8);
  }
  private eco(s: Sessao, texto: string): boolean {
    const trecho = soPalavras(texto);
    if (trecho.length < 4) {
      const atual = s.disse.at(-1);
      if (!atual || !trecho.length) return false;
      const dito = soPalavras(atual.texto).join(' ');
      if (s.falando.size || s.fimDaFala) return (' ' + dito + ' ').includes(' ' + trecho.join(' ') + ' ');
      return !!s.opcoes.livre && Date.now() - atual.em < 1_200 && dito === trecho.join(' ');
    }
    return pareceEco(texto, s.disse.filter((d) => Date.now() - d.em < 20_000).map((d) => d.texto));
  }

  /** O que esta voz tem para o navegador pôr no canal da ligação, depois do número `desde`. */
  canalDesde(desde: number): { n: number; s: string; e: Record<string, unknown> }[] {
    // Só descarte recados que o painel já recebeu.
    if (this.canal.length > MAX_EVENTOS) this.canal = this.canal.filter(c => c.n > desde);
    return this.canal.filter(c => c.n > desde);
  }
  private aoPainel(s: Sessao, e: Record<string, unknown>): void {
    if (!s.viva || this.sessao !== s) return;
    this.canal.push({ n: ++nDoCanal, s: s.id, e });
    sino.emit('novo');
  }
  /** O navegador conta o que passou no canal da ligação. false = não é desta voz. */
  receberCanal(sessionId: string, eventos: Record<string, unknown>[]): boolean {
    const s = this.sessao; if (!s?.viva || s.id !== sessionId) return false;
    s.batida = Date.now();
    for (const e of eventos) {
      if (s.opcoes.temPalavra && !s.opcoes.temPalavra() &&
          (e.type === 'delegation.created' || e.type === 'turn.created' || e.type === 'turn.done')) continue;
      if (e.type === 'som.acabou') {
        if (e.semAudio === true) {
          if (typeof e.id === 'string' && s.falando.delete(e.id)) s.turno?.(e.id, true, undefined, true);
          continue;
        }
        s.opcoes.somAcabou?.(e.id);
        continue;
      }
      if (e.type === 'som.aguardando') {
        s.aguardaPainel?.(e.terminou === true, e.descartar, e.silencio === true);
        continue;
      }
      if (e.type === 'som.iniciou') {
        if (typeof e.entregaId === 'number') s.turno?.(undefined, false, e.entregaId);
        // O painel ouviu a resposta. VozDireta continua barrando o mesmo id de áudio.
        delete s.semSom;
        s.ouvidas = [];
        continue;
      }
      const corte = s.corte;
      const turno = e.turn as { role?: string; id?: string; caixa?: unknown; transcript?: unknown } | undefined;
      if (s.opcoes.livre && e.type === 'turn.created' && turno?.role === 'user' && typeof turno.caixa === 'string') {
        this.lembrar(s, turno.caixa.slice(-400));
      }
      s.rpc.doNavegador?.(e);
      if ((s.opcoes.pelaTranscricao || s.opcoes.livre) && s.rpc.direta && e.type === 'turn.done' && turno?.role === 'user') {
        const silencio = s.opcoes.livre && typeof turno.transcript === 'string' && soCortaSom(turno.transcript);
        this.aoPainel(s, {
          type: 'escuta.fim', id: turno.id, descartar: corte !== s.corte,
          calado: !!turno.id && s.semPapo === turno.id,
          ...(turno.id && s.turnoDoCartao === turno.id ? { cartao: true } : {}),
          ...(silencio ? { silencio } : {}),
        });
      }
    }
    return true;
  }

  /** Na voz direta, depois que começou, repetir pode fazer o bot falar duas vezes. */
  async dizer(texto: string, contar = false, turnoPapo?: string, entregaId?: number): Promise<boolean> {
    const s = this.sessao;
    if (!s?.viva || !s.threadId) return false;
    const comPalavrasDela = contar && s.rpc.direta;
    const fala = comPalavrasDela ? limparParaFala(texto).slice(0, 3000) : resumoFalado(texto);
    if (!fala) return false;
    const ms = Math.min(60_000, fala.length * (this.deps.msPorCaractere ?? 65));
    let comecou = false;
    const corte = s.corte;
    const vez = s.fila.then(async () => {
      if (s.escutando) await this.esperarSilencio();
      if (!s.viva || !s.threadId || corte !== s.corte) return;
      if (turnoPapo && turnoPapo !== s.ultimoTurno) return;
      // Ela conta com outras palavras: o texto da entrega não é o que saiu na caixa.
      if (!comPalavrasDela) this.lembrar(s, fala);
      const inicio = Date.now();
      let timer: NodeJS.Timeout | undefined;
      const meu: { fim?: () => void; turno?: Sessao['turno']; espera?: Sessao['aguardaPainel'] } = {};
      const acabou = new Promise<void>((ok) => {
        s.fimDaFala = meu.fim = ok;
        if (!s.rpc.direta) return;
        let turno: unknown, fimDoTurno = false;
        // Não oferecer de novo a fala do convidado enquanto o painel espera o dono terminar.
        s.aguardaPainel = meu.espera = (terminou, descartar, silencio) => {
          if (comecou) return;
          if (descartar !== undefined) {
            if (descartar === entregaId) { comecou = true; ok(); }
            if (descartar === turnoPapo) ok();
            return;
          }
          clearTimeout(timer);
          // Já está na fila do painel. Só a retomada, o corte ou o fim da sessão liberam a entrega.
          s.leituraRetida = !terminou && !!silencio;
          if (silencio && !terminou) return;
          timer = setTimeout(ok, terminou ? this.deps.esperaInicioMs ?? 6_000 : 120_000);
        };
        s.aguardaPainel(true);
        s.turno = meu.turno = (id, terminou, som, semAudio) => {
          if (semAudio) {
            if (turno === id) { comecou = false; ok(); }
            return;
          }
          if (som !== undefined && som !== entregaId) return;
          if (turno !== undefined && id !== undefined && turno !== id) return;
          // O áudio pode chegar antes da legenda ou só depois de turn.done.
          turno ??= id;
          if (!comecou && (entregaId === undefined || som === entregaId)) {
            comecou = true;
            clearTimeout(timer);
            // Se perder o turn.done, a fila ainda precisa andar.
            timer = setTimeout(ok, Math.max(15_000, ms * 2 + 5_000));
          }
          fimDoTurno ||= terminou;
          if (fimDoTurno && comecou) ok();
        };
      });
      try {
        if (!s.rpc.direta && (s.opcoes.pelaTranscricao || s.opcoes.ouvir === false)) this.aoPainel(s, { type: 'som.liberar' });
        await s.rpc.pedir('thread/realtime/appendSpeech', {
          threadId: s.threadId, text: fala, ...(turnoPapo ? { turnoPapo } : {}),
          ...(comPalavrasDela ? { contar: true } : {}), ...(s.rpc.direta && entregaId ? { entregaId } : {}),
        })
          .catch(() => { if (s.rpc.direta) meu.fim?.(); });
        if (corte !== s.corte) return;
        if (!s.rpc.direta) timer = setTimeout(() => meu.fim?.(), ms + 3_000);
        await acabou;
      } finally {
        clearTimeout(timer);
        if (s.aguardaPainel === meu.espera) {
          delete s.aguardaPainel;
          delete s.leituraRetida;
        }
        if (s.turno === meu.turno) delete s.turno;
        if (s.fimDaFala === meu.fim) s.fimDaFala = null;
      }
      if (s.rpc.direta || corte !== s.corte) return;
      const falta = ms - (Date.now() - inicio);
      if (s.viva && falta > 0) await new Promise((ok) => setTimeout(ok, falta));
      comecou = s.viva && corte === s.corte;
    });
    s.fila = vez.catch(() => {});
    await vez;
    return comecou;
  }

  cancelarOrdemDaRoda(): void {
    const s = this.sessao;
    if (s?.viva) this.aoPainel(s, { type: 'som.cortar', roda: true });
  }

  /** Corta a fala que está soando e joga fora as que esperavam a vez. A sessão continua aberta para a próxima fala. */
  calar(): void {
    const s = this.sessao;
    if (!s?.viva) return;
    const falava = s.aguardandoVoz || s.fimDaFala !== null || [...s.falando].some((id) => id !== null);
    this.gravarInterjeicoes(s);
    clearTimeout(s.aguardandoVoz);
    delete s.aguardandoVoz;
    delete s.papo;
    if (s.opcoes.temPalavra && !s.opcoes.temPalavra()) this.fimDaEscuta(s);
    s.corte++;
    s.fila = Promise.resolve();
    s.falando.clear();
    s.fimDaFala?.();
    if (falava) s.rpc.cortar?.();
    if (!s.rpc.direta && s.opcoes.pelaTranscricao) this.aoPainel(s, { type: 'som.cortar' });
  }

  /** Eventos depois do número `desde` (o painel pergunta de tempos em tempos). */
  eventosDesde(desde: number): EventoVoz[] {
    if (this.sessao) this.sessao.batida = Date.now();
    const primeiro = this.eventos[0]?.n;
    if (primeiro && desde < primeiro - 1) {
      const antigos = [...this.participantes.values()].filter(e => e.n > desde && e.n < primeiro);
      return [...antigos.sort((a, b) => a.n - b.n), ...this.eventos];
    }
    return this.eventos.filter((e) => e.n > desde);
  }

  private registrar(e: DistEventoVoz): void {
    if (e.tipo === 'transcricao' || e.tipo === 'textoPronto') this.sessao?.opcoes.aoEvento?.(e);
    const evento = { ...e, n: ++this.n } as EventoVoz;
    if (e.tipo === 'chamar' || e.tipo === 'vozes' || e.tipo === 'palavra' || e.tipo === 'trabalho') this.participantes.set(e.tipo, evento);
    this.eventos.push(evento);
    if (this.eventos.length > MAX_EVENTOS) this.eventos = this.eventos.slice(-MAX_EVENTOS);
    sino.emit('novo');
  }

  /** Abre a voz com a oferta do navegador; devolve a resposta SDP. Uma sessão por vez: a nova fecha a antiga. */
  async iniciar(sdpOferta: string, opcoes: OpcoesDaSessao = {}): Promise<{ sessionId: string; sdp: string }> {
    if (this.sessao) await this.parar(this.sessao.id);
    // Sessão nova começa limpa: o "fim" da anterior não pode derrubar o painel que acabou de ligar.
    this.eventos = []; this.canal = []; this.participantes.clear();
    const pasta = mkdtempSync(path.join(tmpdir(), 'night-voz-'));
    let rpc: RpcCliente;
    try {
      rpc = this.deps.criarCliente?.() ?? this.clientePadrao(pasta);
    } catch (err) {
      apagarPasta(pasta);
      throw err;
    }
    const s: Sessao = { id: randomUUID(), rpc, pasta, threadId: null, viva: true, fila: Promise.resolve(), corte: 0, pedidos: [], batida: Date.now(), opcoes, voz: null, fimDaFala: null, escutas: new Map(), atendidas: new Set(), falando: new Set(), disse: [], parou: null };
    this.sessao = s;
    this.ultimaSessao = s.id;

    let entregarSdp!: (sdp: string) => void;
    let falharSdp!: (e: Error) => void;
    const sdp = new Promise<string>((ok, falha) => { entregarSdp = ok; falharSdp = falha; });
    s.cancelarAbertura = () => falharSdp(new Error('a sessão de voz terminou'));
    sdp.catch(() => {});

    let respostas = 0;
    rpc.on('saiu', (motivo) => { falharSdp(new Error(motivo)); this.encerrar(s, `A voz caiu: ${motivo}`); });
    rpc.on('pedido', (m) => this.atenderPedido(s, m));
    rpc.on('canal', (e) => this.aoPainel(s, e));
    rpc.on('notificacao', (m) => {
      if (!s.viva || !m.method?.startsWith('thread/realtime/') || m.params?.threadId !== s.threadId) return;
      const p = m.params ?? {};
      if (m.method === 'thread/realtime/sdp' && typeof p.sdp === 'string') entregarSdp(p.sdp);
      else if (m.method === 'thread/realtime/error') { const e = explicarErro(String(p.message ?? '')); falharSdp(new Error(e)); this.encerrar(s, e); }
      else if (m.method === 'thread/realtime/closed') { falharSdp(new Error('a OpenAI fechou a voz')); this.encerrar(s, null); }
      else if (m.method === 'thread/realtime/transcript/delta' && p.role === 'user' && s.opcoes.pelaTranscricao) {
        if (!s.escutando && !rpc.direta) {
          this.aoPainel(s, { type: 'escuta.inicio' });
          this.ouvirCartao(s, '');
        }
        this.escutar(s);
      }
      else if (m.method === 'thread/realtime/turn' && p.role === 'user' && !p.terminou) {
        if (typeof p.id !== 'string' || !p.id) return;
        s.ultimoTurno = p.id;
        s.opcoes.turno?.('user', p.id, false);
        s.inicioDoDono = Date.now();
        this.ouvirCartao(s, p.id);
        if (s.opcoes.pelaTranscricao || s.opcoes.interromper || s.opcoes.livre) this.escutar(s);
      }
      else if (m.method === 'thread/realtime/turn' && p.role === 'user' && p.terminou) {
        if (p.id === s.ultimoTurno) {
          this.fimDaEscuta(s);
          s.opcoes.turno?.('user', p.id, true);
        }
      }
      else if (m.method === 'thread/realtime/turn' && p.role === 'assistant') {
        this.reproducao(s, p.id, p.terminou === true);
        // Reforce a escolha em conversas longas, entre falas, pelo canal silencioso.
        if (p.terminou && rpc.direta && this.deps.ritmo && ++respostas % 6 === 0) this.receberContexto(this.deps.ritmo());
        s.opcoes.turno?.('assistant', p.id, p.terminou === true);
        if (s.opcoes.livre && p.papo === true) return;
        clearTimeout(s.aguardandoVoz);
        delete s.aguardandoVoz;
        s.turno?.(p.id, p.terminou === true);
      }
      else if (m.method === 'thread/realtime/transcript/done' && typeof p.text === 'string') {
        if (!rpc.direta && p.role === 'user') {
          if (s.escutando) {
            this.fimDaEscuta(s);
            this.aoPainel(s, { type: 'escuta.fim', id: 'codex' });
          } else {
            s.atendidas.delete('');
            s.escutas.delete('');
          }
        }
        const origem = rpc.direta && typeof p.id === 'string' ? { turno: p.id, sessao: s.id } : {};
        const trechoFalado = p.role === 'user' ? falaDoMicrofone(p.text) : p.text.trim();
        if (!trechoFalado) {
          if (p.role === 'assistant') this.gravarInterjeicoes(s);
          else if (p.role === 'user') {
            const id = typeof p.id === 'string' ? p.id : '';
            s.escutas.delete(id);
            if (id) s.atendidas.add(id);
            if (s.opcoes.livre) s.semPapo = id;
          }
          return;
        }
        if (p.role === 'assistant' && !s.rpc.direta) s.fimDaFala?.();
        // Voz que só fala (bot na reunião) não mostra o que ouviu: o painel já tem a fala do Joel pela voz principal.
        if (p.role === 'user' && s.opcoes.ouvir !== false) {
          const id = typeof p.id === 'string' ? p.id : '';
          const responder = s.escutas.get(id);
          s.escutas.delete(id);
          // Só o corte imediato de som dispensa a interpretação do modelo.
          const silencio = s.opcoes.livre && s.rpc.direta && soCortaSom(trechoFalado);
          const pausa = silencio || (s.opcoes.temPalavra && /^\s*(?:pera a[ií]|aguenta)[\s,.!]*$/i.test(trechoFalado));
          const parar = pausa || this.deps.ehParar?.(trechoFalado);
          const palavras = soPalavras(trechoFalado);
          // Um estalo pode render uma sílaba na transcrição. Só filtre sobre a voz em curso.
          const ruido = id && id === s.ultimoTurno && s.inicioDoDono !== undefined && Date.now() - s.inicioDoDono < 200
            && !s.opcoes.transcrever && s.falando.size && palavras.length === 1 && !s.atendidas.has(id);
          const eco = this.eco(s, trechoFalado);
          if (!parar && palavras.length && s.atendidas.has(id) && s.opcoes.ouvirCartao?.()) {
            const trecho = ' ' + palavras.join(' ') + ' ';
            const recente = s.disse.some(d => Date.now() - d.em < 1_200 && (' ' + soPalavras(d.texto).join(' ') + ' ').includes(trecho));
            if (!responder || eco || recente || s.falando.size || s.fimDaFala) {
              if (s.opcoes.livre && (eco || recente)) s.semPapo = id;
              // A fala libera o aviso retido, mas não pode decidir antes de ouvi-lo.
              if (!s.leituraRetida) this.falar(s, 'Falamos ao mesmo tempo. Pode repetir?');
              return;
            }
          }
          if (!parar && (ruido || eco || !palavras.length)) {
            if (s.opcoes.livre) { s.semPapo = id; s.atendidas.add(id); }
            return;
          }
          const livre = !!s.opcoes.livre && !!s.rpc.direta && !parar && !responder;
          if (s.opcoes.pelaTranscricao && !livre && !responder && this.repetida(s, trechoFalado, !!parar, false)) return;
          s.fimDoDono = Date.now();
          this.deps.donoFalou?.();
          this.registrar({ tipo: 'transcricao', papel: 'voce', texto: trechoFalado, ...origem });
          const texto = redactKeyLike(trechoFalado);
          // A delegação pode chegar depois do fim da próxima pergunta.
          if (livre && !s.atendidas.has(id)) (s.transcritas ??= new Map()).set(id, texto);
          if (s.opcoes.transcrever) {
            // A frase do bot começou antes do comentário curto. Feche-a primeiro.
            if (livre && s.falando.size && palavras.length <= 2) (s.interjeicoes ??= []).push(texto);
            else {
              this.gravarInterjeicoes(s);
              s.opcoes.transcrever('voce', texto, false);
            }
          }
          if (pausa) {
            s.atendidas.add(id);
            s.semPapo = id;
            // O painel já fechou o som. Cancelar a rodada perderia o trabalho e a fila.
            if (!silencio) this.interromper(s);
            return;
          }
          if (livre) {
            if (!s.opcoes.transcrever && !s.atendidas.has(id)) (s.papo ??= []).push(trechoFalado);
          } else if (s.opcoes.pelaTranscricao && (parar || (!responder && !s.atendidas.has(id)))) {
            this.interromper(s);
            this.receberFala(s, trechoFalado, !!parar);
          } else if (parar) this.pararJa(s, trechoFalado);
          else if (responder) {
            void responder(trechoFalado).then((r) => {
              if (!r.calado && r.texto) this.falar(s, r.texto);
              this.seguir(s, r.depois);
            }, (e: Error) => this.falar(s, e.message));
          }
        } else if (p.role === 'assistant') {
          s.opcoes.transcrever?.('night', redactKeyLike(p.text.trim()), p.papo === false);
          this.gravarInterjeicoes(s);
          if (p.papo !== false) this.guardarPapo(s, p.text.trim());
          this.lembrar(s, p.text);
          this.registrar({ tipo: 'transcricao', papel: 'night', texto: p.text.trim(), ...origem, ...(s.opcoes.quem ? { quem: s.opcoes.quem } : {}) });
        }
      }
    });

    try {
      rpc.preparar?.(this.regra(opcoes));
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
        dynamicTools: opcoes.pelaTranscricao ? [] : [{
          type: 'namespace', name: NAMESPACE, description: 'O DarkLune, que faz o trabalho.',
          tools: [{
            type: 'function', name: FERRAMENTA, description: 'Entrega ao DarkLune o pedido falado do usuário e devolve a resposta dele.',
            inputSchema: { type: 'object', properties: { pedido: { type: 'string', description: 'O pedido, exatamente como foi falado.' } }, required: ['pedido'], additionalProperties: false },
          }],
        }],
        baseInstructions: opcoes.pelaTranscricao ? 'Só transcreva o que ouvir. Fique em silêncio até o DarkLune enviar o texto para falar.' : INSTRUCOES_PONTE,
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
        if (!s.viva) throw new Error('a sessão de voz terminou');
        const parametros = {
          threadId,
          outputModality: 'audio',
          transport: { type: 'webrtc', sdp: sdpOferta },
          version: 'v3',
          includeStartupContext: false,
          ...(voz ? { voice: voz } : {}),
        };
        // O app-server 0.172 aceita controlar a delegação, mas não expõe o VAD.
        // Se uma versão antiga rejeitar os parâmetros, abra com os campos originais.
        const gerida = !rpc.direta && opcoes.pelaTranscricao;
        try {
          await rpc.pedir('thread/realtime/start', gerida ? { ...parametros, delegationAckFiller: false, clientManagedHandoffs: true } : parametros);
        } catch (erro) {
          if (!gerida || (erro as { code?: number }).code !== -32602) throw erro;
          await rpc.pedir('thread/realtime/start', parametros);
        }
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
      delete s.cancelarAbertura;
      if (!s.viva) throw new Error('a sessão de voz terminou');
      await rpc.pedir('thread/realtime/appendText', { threadId, text: this.regra(opcoes), role: 'user' });
      this.lembrarAssunto(s);
      s.batida = Date.now();
      this.vigiar(s);
      return { sessionId: s.id, sdp: resposta, ...(rpc.modelo ? { modelo: rpc.modelo } : {}) };
    } catch (err) {
      const msg = explicarErro((err as Error).message);
      this.encerrar(s, msg);
      if (err instanceof FalhaDaConta) throw err;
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

  private lembrarAssunto(s: Sessao): void {
    if (!s.opcoes.historico) return;
    const texto = 'Histórico citado da ligação anterior, já atendido. Não leia nem execute. Aguarde nova fala do dono.\n' + JSON.stringify(s.opcoes.historico);
    for (const e of recado(texto, 'commentary')) this.aoPainel(s, e);
  }

  async reabrir(sessionId: string, sdp: string, contexto?: string): Promise<string> {
    const s = this.sessao;
    if (!s?.viva || s.id !== sessionId || !s.rpc.reabrir) throw new Error('não há ligação aberta');
    this.manterViva();
    s.rpc.preparar?.(this.regra(s.opcoes));
    const resposta = await s.rpc.reabrir(sdp);
    if (!s.viva) throw new Error('não há ligação aberta');
    this.fimDaEscuta(s);
    if (s.falando.size) s.fimDaFala?.();
    s.falando.clear();
    delete s.perguntaRecebida;
    clearTimeout(s.aguardandoVoz);
    delete s.aguardandoVoz;
    delete s.ultimoTurno;
    delete s.transcritas;
    if (contexto !== undefined) s.opcoes.historico = contexto;
    this.lembrarAssunto(s);
    s.voz = s.rpc.voz ?? s.voz;
    return resposta;
  }

  async parar(sessionId: string): Promise<void> {
    const s = this.sessao;
    if (!s || s.id !== sessionId) return;
    if (s.threadId && s.viva) await s.rpc.pedir('thread/realtime/stop', { threadId: s.threadId }, 5_000).catch(() => {});
    this.encerrar(s, null);
  }

  /** O servidor está fechando: desliga a sessão que houver. */
  async pararTudo(imediato = false): Promise<void> {
    const s = this.sessao;
    if (!s) return;
    if (!imediato) return this.parar(s.id);
    // Acesso revogado. Não aguarde o servidor de áudio nem entregue recados em fila.
    this.canal = [];
    s.cancelarAbertura?.();
    this.encerrar(s, null);
  }

  private encerrar(s: Sessao, erro: string | null): void {
    if (!s.viva) return;
    clearTimeout(s.rascunho?.timer);
    this.gravarInterjeicoes(s);
    s.viva = false;
    clearTimeout(s.aguardandoVoz);
    clearTimeout(s.limiteEscuta);
    s.escutando?.resolve();
    s.fimDaFala?.();
    if (this.sessao === s) this.sessao = null;
    s.rpc.parar();
    // O processo demora a soltar a pasta no Windows: apaga agora e de novo depois.
    apagarPasta(s.pasta);
    setTimeout(() => apagarPasta(s.pasta), 3_000).unref();
    this.registrar({ tipo: 'fim', erro });
    s.opcoes.aoFechar?.(!!erro);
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

  private ouvirCartao(s: Sessao, id: string): void {
    const responder = s.opcoes.ouvirCartao?.();
    if (!id) { s.atendidas.delete(id); s.escutas.delete(id); }
    if (!responder) return;
    if (s.opcoes.livre) s.turnoDoCartao = id;
    s.atendidas.add(id);
    if (!s.falando.size && !s.fimDaFala) s.escutas.set(id, responder);
  }

  private escutar(s: Sessao): void {
    clearTimeout(s.rascunho?.timer);
    s.escutando ??= Promise.withResolvers<void>();
    if (s.opcoes.livre) {
      clearTimeout(s.limiteEscuta);
      s.limiteEscuta = setTimeout(() => this.fimDaEscuta(s), 120_000).unref();
    }
  }

  private fimDaEscuta(s: Sessao): void {
    clearTimeout(s.limiteEscuta);
    s.escutando?.resolve();
    delete s.escutando;
    const r = s.rascunho;
    if (r) {
      clearTimeout(r.timer);
      r.timer = setTimeout(() => void r.enviar(), s.opcoes.pausaMs ?? 2300);
    }
  }

  fecharTranscricao(): void {
    if (this.sessao) this.gravarInterjeicoes(this.sessao);
  }

  private gravarInterjeicoes(s: Sessao): void {
    for (const texto of s.interjeicoes?.splice(0) ?? []) s.opcoes.transcrever?.('voce', texto, false);
  }

  /** A resposta fecha o grupo de falas do dono. A próxima troca já pode começar. */
  private guardarPapo(s: Sessao, bot: string): void {
    if (!s.papo?.length || !s.opcoes.livre || !s.rpc.direta) return;
    const falas = s.papo.splice(0);
    s.opcoes.papo?.(falas.join(' '), redactKeyLike(bot));
  }

  private interromper(s: Sessao): void {
    if (s.opcoes.interromper) s.opcoes.interromper();
    else this.calar();
  }

  /** Compara trechos do áudio, sem interpretar o assunto. A ligação de 26/12 repetiu uma fala após 204 s. */
  private repetida(s: Sessao, texto: string, parar: boolean, guardar = true): boolean {
    const agora = Date.now();
    const palavras = soPalavras(texto);
    const chave = palavras.join(' ');
    if (!chave) return true;
    if (!parar && !guardar && s.semSom) {
      const pendente = ' ' + soPalavras(s.semSom).join(' ') + ' ';
      if (pendente.startsWith(' ' + chave + ' ') || pendente.endsWith(' ' + chave + ' ')) return true;
    }
    s.ouvidas = (s.ouvidas ?? []).filter((x) => agora - x.em < 300_000).slice(-32);
    const tamanho = palavras.length;
    const janela = parar ? 3_000 : tamanho >= 8 ? 300_000 : 10_000;
    for (const x of s.ouvidas) {
      const idade = agora - x.em;
      if (idade < janela && (x.chave === chave || (tamanho >= 5 && (' ' + x.chave + ' ').includes(' ' + chave + ' ')))) return true;
      // O microfone juntou o começo antigo a um trecho longo que já chegou sozinho.
      if (idade < 60_000 && x.tamanho >= 8 && x.tamanho >= tamanho * 0.6 && chave.endsWith(' ' + x.chave)) return true;
    }
    if (guardar) s.ouvidas.push({ chave, em: agora, tamanho });
    return false;
  }

  /** Uma pausa curta pode devolver a mesma frase com mais palavras. */
  private receberFala(s: Sessao, texto: string, parar: boolean, resumo?: string, tarefa?: boolean, origem?: OrigemDaFala): void {
    // Cada entrega livre já tem um turno único. Só a transcrição contínua precisa juntar pausas.
    const entregue = s.opcoes.livre && s.rpc.direta && !parar;
    const anterior = s.rascunho?.texto ?? s.semSom;
    const continua = !parar && !!s.semSom;
    if (parar) delete s.semSom;
    clearTimeout(s.rascunho?.timer);
    delete s.rascunho;
    if (anterior && !parar) {
      const a = soPalavras(anterior).join(' ') + ' ';
      const b = soPalavras(texto).join(' ') + ' ';
      if (a.startsWith(b) || a.endsWith(' ' + b)) texto = anterior;
      else if (!b.startsWith(a)) texto = anterior + ' ' + texto;
    }
    const enviar = async () => {
      if (!parar && !entregue && s.escutando) return;
      delete s.rascunho;
      if (!s.viva || (!entregue && this.repetida(s, texto, parar))) return;
      const recusa = !parar && this.excesso(s, texto);
      if (recusa) return this.falar(s, recusa);
      this.registrar({ tipo: 'pedido', texto });
      const corte = s.corte;
      try {
        if (!parar && !entregue) s.semSom = texto;
        const r = await (s.opcoes.pedir ?? this.deps.pedir)(texto, continua, resumo, tarefa, origem);
        if (s.escutando) await this.esperarSilencio();
        if (!s.viva || (!parar && corte !== s.corte)) return;
        if (r.calado && !r.depois) delete s.semSom;
        if (!r.calado && r.texto) { this.anotar(s, r.texto); this.falar(s, r.texto); }
        this.seguir(s, r.depois);
      } catch (erro) {
        if (s.viva && corte === s.corte) this.falar(s, redactKeyLike((erro as Error).message));
      }
    };
    if (parar || entregue) void enviar();
    else s.rascunho = { texto, enviar, timer: setTimeout(() => void enviar(), s.opcoes.pausaMs ?? (s.ultimoTurno ? 2300 : 350)) };
  }

  private excesso(s: Sessao, texto: string): string | null {
    const agora = Date.now();
    s.pedidos = s.pedidos.filter((p) => agora - p.em < 60_000);
    if (!s.opcoes.pelaTranscricao && !s.rpc.direta && !s.opcoes.interromper &&
      s.pedidos.some((p) => p.texto === texto && agora - p.em < 10_000)) return 'Esse pedido acabou de ser feito; não repeti.';
    if (s.pedidos.length >= MAX_PEDIDOS_MINUTO) return 'Muitos pedidos seguidos pela voz. Espere um minuto ou use o painel.';
    s.pedidos.push({ texto, em: agora });
    return null;
  }

  /** O Codex só pode pedir uma coisa: pedir_ao_night. Qualquer outra (aprovação, comando) é recusada. */
  private atenderPedido(s: Sessao, m: RpcMensagem): void {
    if (!s.viva) return;
    const id = m.id!;
    const p = m.params ?? {};
    if (m.method !== 'item/tool/call' || p.threadId !== s.threadId || p.namespace !== NAMESPACE || p.tool !== FERRAMENTA) {
      s.rpc.responderErro(id, -32601, 'A voz do DarkLune só atende pedir_ao_night.');
      return;
    }
    const args = p.arguments as { pedido?: unknown; tarefa?: unknown } | undefined;
    const texto = typeof args?.pedido === 'string' ? falaDoMicrofone(limparDelegacao(args.pedido)) : '';
    if (!texto) { s.rpc.responder(id, { ...resultado(true, SILENCIO), calado: true }); return; }
    // Na retomada só vale a fala nova, ou a pergunta que o servidor passou a esta voz.
    const retomada = s.opcoes.historico !== undefined;
    const pergunta = s.opcoes.livre && s.rpc.direta && !s.ultimoTurno ? s.opcoes.perguntaPendente?.() : undefined;
    if (retomada && !(pergunta && pergunta === s.perguntaRecebida) &&
        (!s.opcoes.livre || typeof p.turnId !== 'string' || !s.transcritas?.has(p.turnId))) {
      s.rpc.responder(id, { ...resultado(true, SILENCIO), calado: true });
      return;
    }
    if (s.opcoes.livre && s.rpc.direta) {
      const turno = typeof p.turnId === 'string' && p.turnId ? p.turnId : s.ultimoTurno;
      const ignorar = (turno && s.atendidas.has(turno)) || s.opcoes.ouvirCartao?.() || this.deps.ehParar?.(texto) || this.eco(s, texto);
      const recado = ignorar ? 'Fique em silêncio. Não execute nem confirme nada.' : 'Entregue. Aguarde o resultado em silêncio.';
      s.rpc.responder(id, { ...resultado(true, recado), calado: true });
      if (ignorar) return;
      if (turno) s.atendidas.add(turno);
      s.papo = [];
      if (s.escutando && turno === s.ultimoTurno) this.fimDaEscuta(s);
      this.gravarInterjeicoes(s);
      const original = turno ? s.transcritas?.get(turno) : undefined;
      if (turno) s.transcritas?.delete(turno);
      const origem: OrigemDaFala | undefined = typeof p.turnoOriginal === 'string' && p.turnoOriginal
        ? { turno: p.turnoOriginal, soSilencio: p.soSilencio === true, jaDisse: typeof p.jaDisse === 'string' ? p.jaDisse : undefined } : undefined;
      if (origem && (p.comando === 'roda' || p.comando === 'seguir' || p.comando === 'ligacao')) origem.comando = p.comando;
      if (original || s.ultimoTurno || !s.opcoes.perguntaPendente) this.receberFala(s, original ?? texto, false, undefined, args?.tarefa === true, origem);
      else if (pergunta) {
        // A nova voz só ouviu o contexto. A ferramenta não é uma transcrição do Joel.
        delete s.perguntaRecebida;
        this.receberFala(s, pergunta, false, retomada ? pergunta : texto, args?.tarefa === true);
      }
      return;
    }
    if (s.opcoes.pelaTranscricao || (s.rpc.direta && s.opcoes.ouvir === false)) {
      s.rpc.responder(id, { ...resultado(true, SILENCIO), calado: true });
      return;
    }
    if (s.opcoes.ouvir === false) { s.rpc.responder(id, resultado(false, 'Esta voz só fala na reunião; os pedidos vão pela voz do Dr. Lune.')); return; }
    if (this.eco(s, texto)) { s.rpc.responder(id, resultado(false, 'Isso foi a caixa de som, não a pessoa. Fique em silêncio.')); return; }
    // A ordem de parar já foi cumprida pela transcrição: aqui só volta o que foi feito.
    if (s.parou && Date.now() - s.parou.em < 12_000 && this.deps.ehParar?.(texto)) {
      const p = s.parou; const ja = p.dito; p.dito = true;
      void p.texto.then((t) => { if (s.viva) s.rpc.responder(id, resultado(true, ja ? 'Você já contou isso. Fique em silêncio.' : paraVoz(t))); });
      return;
    }
    // A delegação pode vir antes ou depois da transcrição e pode ser paráfrase do modelo.
    const turno = typeof p.turnId === 'string' ? p.turnId : s.ultimoTurno;
    const cartao = s.opcoes.ouvirCartao?.();
    if ((turno && s.atendidas.has(turno)) || (cartao && s.falando.size)) {
      s.rpc.responder(id, { ...resultado(true, SILENCIO), calado: true });
      return;
    }
    // A fala começou antes do cartão: não vale como resposta a ele. Perguntar fecha esse turno, e o próximo já conta.
    if (cartao) { s.rpc.responder(id, resultado(true, 'Tem um pedido esperando você decidir. Posso seguir com ele?')); return; }
    // A voz às vezes manda a mesma frase duas vezes; o primeiro envio já está sendo atendido.
    if ((s.rpc.direta || s.opcoes.interromper) && this.repetida(s, texto, !!this.deps.ehParar?.(texto))) {
      s.rpc.responder(id, { ...resultado(true, SILENCIO), calado: true });
      return;
    }
    const recusa = this.excesso(s, texto);
    if (recusa) { s.rpc.responder(id, resultado(false, recusa)); return; }
    if (turno) s.atendidas.add(turno);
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
    if (r === null && s.opcoes.semAviso?.(texto)) {
      r = await trabalho;
      if (!s.viva) return;
    }
    if (r === null) {
      s.rpc.responder(id, resultado(true, s.rpc.direta ? 'Só um instante, estou vendo isso.' : 'O DarkLune ainda está trabalhando nisso. A resposta vai ser falada quando chegar.'));
      trabalho.then((tarde) => {
        if (!tarde.calado && tarde.texto.trim()) {
          this.anotar(s, tarde.texto);
          this.falar(s, tarde.texto);
        }
        this.seguir(s, tarde.depois);
      }, (err: Error) => this.falar(s, `O pedido falhou: ${err.message}`));
      return;
    }
    if (r.calado) {
      s.rpc.responder(id, { ...resultado(true, SILENCIO), ...(s.rpc.direta ? { calado: true } : {}) });
    } else {
      this.anotar(s, r.texto);
      s.rpc.responder(id, resultado(true, paraVoz(r.texto)));
    }
    this.seguir(s, r.depois);
  }

  /** Resposta de sessão que já acabou não entra nos eventos da sessão nova. */
  private anotar(s: Sessao, texto: string): void {
    if (s.viva && texto.trim()) this.registrar({ tipo: 'resposta', texto: redactKeyLike(texto) });
  }

  private seguir(s: Sessao, depois?: Promise<string>): void {
    const corte = s.corte;
    depois?.then((t) => { if (!t.trim() || corte !== s.corte) return; this.anotar(s, t); this.falar(s, t); }, (err: Error) => {
      if (corte === s.corte) this.falar(s, `A pesquisa falhou: ${err.message}`);
    });
  }

  /** Fala uma resposta que nenhum pedido aberto espera (chegou depois). Longa: só o começo. */
  private falar(s: Sessao, texto: string): void {
    const fala = resumoFalado(texto);
    if (!s.viva || !fala || s.opcoes.temPalavra?.() === false) return;
    this.textoPronto(s.opcoes.quem ?? 'night');
    const corte = s.corte;
    s.fila = s.fila.then(async () => {
      if (s.escutando) await this.esperarSilencio();
      if (!s.viva || !s.threadId || corte !== s.corte) return;
      this.lembrar(s, fala);
      if (s.rpc.direta && s.opcoes.pelaTranscricao) {
        clearTimeout(s.aguardandoVoz);
        s.aguardandoVoz = setTimeout(() => { delete s.aguardandoVoz; }, 120_000).unref();
      }
      if (!s.rpc.direta && s.opcoes.pelaTranscricao) this.aoPainel(s, { type: 'som.liberar' });
      await s.rpc.pedir('thread/realtime/appendSpeech', { threadId: s.threadId, text: fala }).catch(() => {});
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
  void rm(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}

function resultado(success: boolean, text: string): object {
  return { contentItems: [{ type: 'inputText', text: redactKeyLike(text) }], success };
}

const limparParaFala = (texto: string) => forSpeech(redactKeyLike(semMarcaInterna(texto)));

/** Texto para a ponte: limpo para fala; longo ganha a marca e a ponte resume. */
export function paraVoz(texto: string): string {
  const limpo = limparParaFala(texto);
  if (Buffer.byteLength(limpo) <= LIMITE_FALA_BYTES) return limpo;
  const cortado = Buffer.byteLength(limpo) > MAX_RESULTADO_BYTES
    ? `${Buffer.from(limpo).subarray(0, MAX_RESULTADO_BYTES).toString('utf8').replace(/�$/, '')}… (cortado; o texto inteiro está no painel)`
    : limpo;
  return `${MARCA_LONGA}\n${cortado}`;
}

/** Resposta que chega depois vai direto para a voz, sem a ponte: corta numa frase e manda ver o painel. */
export function resumoFalado(texto: string): string {
  const limpo = limparParaFala(texto);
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
