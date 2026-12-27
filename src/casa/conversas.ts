// Conversas com os bots: uma própria com cada bot, uma com o DarkLune e grupos com vários. Cada mensagem fica no banco;
// a de um bot nasce na fila, aparece trabalhando com o passo de agora e fecha com o texto dele.
//
// - Quem responde num grupo: quem foi chamado com @; num fio, quem já fala nele; senão o modelo escolhe pelo papel dos bots.
//   Escolher quem responde nunca dá permissão a ninguém.
// - Cada bot tem uma fila de texto e outra de voz. Só o trabalho recente do chat pode retomar após reinício.

import { AsyncLocalStorage } from 'node:async_hooks';
import { aborted } from 'node:util';
import { createHash } from 'node:crypto';
import type { RespostaMcp } from './mcp-cliente.ts';
import type { ControleDaLigacao } from '../app/call.ts';
import { apelidoDoPrincipal, ID_PRINCIPAL, nomeDoBot } from '../core/nome.ts';
import { conferirAcao, conferirPromessa, passoDaFerramenta, regraDaAcao, seJaFeito, semMarcaInterna, semNovidade, type Comprovante } from './comprovantes.ts';
import { Guarda } from './guarda.ts';
import path from 'node:path';
import type { AoVivo } from '../bots/runner.ts';
import type { Bot } from '../bots/registry.ts';
import { PARADO_PELO_JOEL, type DaConversa, type RelatorioDoPedido, type Trabalho, type TrabalhoSolto } from '../bots/orquestra.ts';
import { semBlocos } from '../bots/mensagens.ts';
import { lerBlocoFinal } from '../bots/transcricao.ts';
import { jaMexeu, CHEGOU_NO_LIMITE, type SessaoDoBot } from '../bots/runner.ts';
import { pareceCorrecao } from '../bots/regras-do-dono.ts';
import type { Aprovacoes } from './aprovacoes.ts';
import { marca, medirChat } from '../bots/preparo-chat.ts';
import type { Ajuda, Mostra, Eventos } from './eventos.ts';
import type { Anexo, Aprovacao, Canal, CasaStore, MensagemCasa } from './store.ts';

/** Autor das mensagens do Joel e do DarkLune (nome de bot nunca é um destes). */
export const VOCE = 'voce';
export const CANAL_NIGHT = 'night';
export const MAX_TEXTO = 20_000;
const CONTEXTO_LETRAS = 9_000;
const COMBINADO = /^\s*\**Depois da call\**\s*:\s*(.+)$/im;
const PARADO = 'parado antes de começar';
const EMOJIS = new Set(['👍', '❤️', '😂', '🎉', '👀', '✅', '👎']);

export interface TimeDeBots {
  botsCompletos(): Bot[];
  rodando(): string[];
  aoVivo?(): AoVivo[];
  executar(nome: string, pedido: string, rotina?: string, dados?: string, existente?: undefined, conversa?: DaConversa): Promise<RelatorioDoPedido>;
  cancelar(nome: string): string;
  mudarRota(nome: string, nota: string, imagens?: string[], pastas?: string[]): string;
  /** Para o time inteiro, inclusive o que ia começar depois. Devolve quem trabalhava. */
  pararTudo?(): string[];
}

export interface OpcoesDasConversas {
  leuDeFora?: (bot: string) => void;
  store: CasaStore;
  time: TimeDeBots;
  eventos: Eventos;
  data?: string;
  conferirAcao?: (pedido: string) => Promise<string>;
  arquivoDoBot?: (bot: string, arquivo: string) => string;
  situacao?: (nome: string, voz?: boolean) => string;
  pararOutros?: (quais?: string[] | null) => Promise<string[]>;
  /** Quando o programa ou a ficha deste bot mudou pela última vez (ms): sessão mais velha que isso não é retomada. */
  mudouEm?: (bot: string) => number;
  /** Bot que saiu do time por erro no arquivo dele: o motivo, para não deixar ninguém falando sozinho. */
  porQueFora?: (bot: string) => string;
  night?: (texto: string) => Promise<{ texto: string; depois?: Promise<string> }>;
  /** Caminho no disco de um anexo guardado. */
  caminhoDoAnexo?: (a: Anexo) => string;
  /** Modelo que escolhe quem responde no grupo. Recebe os candidatos; devolve nomes. */
  escolher?: (texto: string, bots: Bot[]) => Promise<string[]>;
  /** Resposta de bot pronta: aviso e notificação. */
  /** Há trabalho parecido guardado? Uma linha com as fontes, sem modelo. */
  jaExiste?: (texto: string, bot: string, canal: string) => Promise<string | null>;
  /** Ele corrigiu a entrega desta rodada: fica gravado para a leitura do Dr. Lune. */
  aoCorrigir?: (rodada: string, correcao: string) => Promise<void>;
  aoResponder?: (canal: Canal, m: MensagemCasa) => void;
  aoConcluir?: (trabalho: Trabalho, pedido: string, resposta: MensagemCasa, guardou: boolean) => void;
  /** Pedidos de aprovação que esperam: a resposta escrita na conversa também decide. */
  aprovacoes?: Pick<Aprovacoes, 'doBot' | 'decidir'>;
  esperaMs?: number;
  agora?: () => number;
  volta?: () => number | null;
  confirmaClaude?: (resposta: string) => Promise<boolean | undefined>;
  mesmaLigacao?: (canal: string, desde: number) => boolean;
  claudeUmaVez?: (bot: string, pedido: string) => Promise<{ texto: string; ok: boolean }>;
  intervaloLimiteMs?: number;
  /** Quanto o bot espera por mais uma mensagem antes de começar (quem escreve em pedaços manda um pedido só). */
  juntarMs?: number;
  adiantarContas?(): Promise<unknown>;
}

/** Uma pergunta com as respostas prontas: a pessoa toca numa em vez de escrever. */
export interface Pergunta { pergunta: string; opcoes: { texto: string; detalhe?: string }[] }

/** O que está acontecendo na resposta que um bot escreve agora. */
interface EmCurso {
  rascunho?: string;
  conferindo?: boolean;
  /** Quando o dono deu a ordem que este curso atende. */ ordemEm?: number;
  controle?: AbortController;
  vida?: AbortSignal;
  resultado?: (texto: string) => void;
  anteriores?: Comprovante[];
  /** A fala do dono que este curso atende. */ pedido?: string;
  ferramentas?: Map<string, Promise<RespostaMcp>>;
  provas?: Comprovante[]; fundoDesde?: number; aoUsar?: () => void; aoDesligar?: () => void; fala?: AbortController; canal: string; id: string; fio: string | null; pessoaId: string | null; falas: string[]; usou: boolean; ajuda: Ajuda[]; guardou: { id: string; texto: string }[]; perguntas: Pergunta[]; mudancas: { id: string; texto: string }[]; partes: { motor: string; tipo: string }[]; mostras: Mostra[]; aprendeu: { id: string; texto: string }[]; parar?: boolean; solto?: TrabalhoSolto; entregue?: boolean; /** O que a pessoa escreveu ou falou neste pedido. */ dele?: string; inicioPedido?: number; /** Na ligação, ele falou com outro bot, que passou a palavra a este. */ passado?: boolean }

/** Quantas vezes seguidas o trabalho pode voltar, seguir para outro bot e voltar de novo num pedido só. */
const MAX_ELOS = 12;

const SIM = /^(sim|pode|pode sim|pode ir|pode mandar|pode fazer|pode enviar|pode rodar|pode criar|ok|okay|beleza|blz|manda|manda ver|manda bala|vai|vai la|bora|isso|isso ai|aprovo|aprovado|aprovada|aprova|ta aprovado|autorizo|autorizado|confirmo|confirmado|fechado|yes|go|approved)([,! .]+(pode|sim|mandar|manda|ir|ver|tudo|enviar|fazer|rodar|criar|todos|todas))*[.! ]*$/;
const NAO = /^(nao|nao pode|recuso|recusado|negativo|nope|no|nao aprovo|nao manda|nao faz)[.! ]*$/;
/** O que a mensagem diz de um pedido de aprovação: só frase curta e clara decide; o resto é conversa. */
export function decisaoEm(texto: string): 'sim' | 'nao' | null { const t = simples(texto).trim(); return SIM.test(t) ? 'sim' : NAO.test(t) ? 'nao' : null; }

/** O erro nas palavras de quem usa. O original fica nos detalhes. */
export function erroSimples(bruto: string, motor?: string, limite = CHEGOU_NO_LIMITE.test(bruto)): string {
  const ia = motor === 'codex' ? 'ChatGPT' : 'Claude';
  if (/limite do mês/.test(bruto)) return bruto;
  if (limite) return `O seu plano do ${ia} chegou no limite por agora.`;
  if (/not logged in|log ?in|unauthorized|\b401\b|authentication|invalid api key|oauth/i.test(bruto)) return `O ${ia} não está conectado neste computador. Entre na sua conta e toque em Continuar.`;
  if (/ENOENT|não encontrado|not found.*(claude|codex)/i.test(bruto)) return `Não achei o programa do ${ia} neste computador. Instale ou escolha outra IA na minha página.`;
  if (/ECONN|ENOTFOUND|network|fetch failed|timed? ?out|\b5\d\d\b/i.test(bruto)) return `A conexão com o ${ia} caiu no meio. Toque em Continuar para eu seguir de onde parei.`;
  if (/tempo máximo/.test(bruto)) return 'Passei do tempo máximo e parei. O que eu já fiz está guardado: toque em Continuar para eu seguir.';
  return 'Não consegui terminar. Toque em Continuar para eu tentar de onde parei.';
}

const simples = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** Bots chamados com @, na ordem em que aparecem. "@todos" chama o grupo inteiro. */
export function chamados(texto: string, bots: readonly string[]): string[] {
  const out: string[] = [];
  for (const m of simples(texto).matchAll(/(?:^|[^\w@])@([a-z][a-z0-9-]*)/g)) {
    if (m[1] === 'todos') return [...bots];
    const n = !bots.includes(m[1]!) && bots.includes(ID_PRINCIPAL) && apelidoDoPrincipal(m[1]!) ? ID_PRINCIPAL : m[1]!;
    if (bots.includes(n) && !out.includes(n)) out.push(n);
  }
  return out;
}

const VAZIAS = new Set('para como quando onde quero queria preciso pode fazer faz isso esse essa este esta mais menos muito sobre tudo todo toda cada pela pelo dele dela voce seu sua meu minha uma uns com sem que por dos das nos nas ele ela bot bots joel night eclibot status pronto resposta trabalho arquivo pedido papel'.split(' '));
const palavras = (s: string) => new Set(simples(s).split(/[^a-z0-9]+/).filter((p) => p.length > 3 && !VAZIAS.has(p)));

/** Nota de cada bot pelo quanto o texto fala do papel dele. O nome do bot no texto vale mais que tudo. */
export function notaPorPapel(texto: string, bots: readonly Pick<Bot, 'nome' | 'titulo' | 'skills' | 'secoes'>[]): { nome: string; nota: number }[] {
  const t = palavras(texto);
  return bots.map((b) => {
    const titulo = palavras(`${b.titulo} ${b.skills.join(' ')}`);
    const papel = palavras(`${b.secoes.Papel} ${b.secoes.Entradas}`);
    let nota = new RegExp(`\\b${b.nome}\\b`).test(simples(texto)) ? 10 : 0;
    for (const p of t) nota += titulo.has(p) ? 3 : papel.has(p) ? 1 : 0;
    return { nome: b.nome, nota };
  }).sort((a, b) => b.nota - a.nota);
}

/** Tira do começo o plano (Objetivo e Checagens): ele já aparece nos detalhes da resposta. */
export function semAbertura(texto: string): string {
  const linhas = texto.split('\n');
  if (!/^\s*\**Objetivo\**\s*:/i.test(linhas[0] ?? '')) return texto;
  let i = 1;
  while (i < linhas.length && linhas[i]!.trim() && !/^\s*\**Checagens\**\s*:/i.test(linhas[i]!)) i++;
  let j = i;
  while (j < linhas.length && !linhas[j]!.trim()) j++;
  if (/^\s*\**Checagens\**\s*:/i.test(linhas[j] ?? '')) { i = j + 1; while (i < linhas.length && (!linhas[i]!.trim() || /^\s*(?:\d+[.)]|-)\s+/.test(linhas[i]!)) && !/^\s*---+\s*$/.test(linhas[i]!)) { if (!linhas[i]!.trim() && linhas.slice(i).find((l) => l.trim())?.match(/^\s*(?:1[.)]|-)\s/) && i > j + 1) break; i++; } }
  while (i < linhas.length && (!linhas[i]!.trim() || /^\s*---+\s*$/.test(linhas[i]!))) i++;
  return linhas.slice(i).join('\n').trim();
}

/** O texto do bot para a conversa: sem as linhas de controle (Status, Prova, Checagem...), que viram detalhe. */
export function textoDaConversa(resposta: string): string {
  const linhas = semBlocos(resposta).replace(/^[ \t]*(?:-[ \t]*)?\**Prova\**[ \t]*:\**\s*\{/gim, 'Prova:{').split('\n');
  const fora = /^\s*(?:-\s*)?\**(Status|Prova|Checagem \d|Desbloqueia)\**\s*:/i;
  let nivel = 0, aspas = false;
  const texto = linhas.filter(l => {
    if (!nivel && !l.startsWith('Prova:{')) return !fora.test(l);
    // A última linha pode ser só um pedaço do JSON. Chaves dentro de strings não fecham o objeto.
    for (let i = 0; i < l.length; i++) {
      if (aspas && l[i] === '\\') i++;
      else if (l[i] === '"') aspas = !aspas;
      else if (!aspas && l[i] === '{') nivel++;
      else if (!aspas && l[i] === '}' && --nivel === 0) break;
    }
    return false;
  }).map((l) => l.replace(/^\s*\**Resultado\**\s*:\s*\**\s*/i, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return semMarcaInterna(semAbertura(texto) || texto);
}

// Não solte um prefixo que ainda possa virar bloco, rótulo ou marca interna.
export function rascunhoDaConversa(bruto: string): string {
  const bloco = '```night_mandar';
  let texto = semBlocos(bruto).split(bloco, 1)[0]!;
  for (let n = bloco.length - 1; n > 0; n--) {
    if (texto.endsWith(bloco.slice(0, n))) { texto = texto.slice(0, -n); break; }
  }
  if (/^\**Objetivo\**\s*:/i.test(texto)) return '';
  const inicio = texto.lastIndexOf('\n') + 1;
  const linha = texto.slice(inicio).trimStart().replace(/^-\s*/, '').replace(/^\*+/, '');
  const chave = linha.toLowerCase().trimEnd().replace(/\*+$/, '');
  if (['status', 'resultado', 'prova', 'desbloqueia', 'checagem', 'checagens', 'objetivo', 'depois da call'].some(k => k.startsWith(chave))
      || /^checagem\s*\d*$/i.test(chave) || /^depois da call\**\s*:/i.test(linha)
      || linha.replace(/^resultado\**\s*:\s*\**\s*/i, '').startsWith('{')) texto = texto.slice(0, inicio);
  const limpo = textoDaConversa(texto);
  return /^\**Objetivo\**\s*:/i.test(limpo) ? '' : limpo.replace(COMBINADO, '').trim();
}

const filhosDe = (t: Pick<Trabalho, 'filhos'>): { bot: string; status: string | null; texto: string }[] =>
  t.filhos.flatMap((f) => [{ bot: f.bot, status: f.status, texto: semMarcaInterna(f.resultado).slice(0, 600) }, ...filhosDe(f)]);

/** Ele mesmo escreveu ou falou isto (gatilho e rotina também entram como VOCE, com texto de fora). */
const dele = (m: MensagemCasa): boolean => m.autor === VOCE && !m.meta.pessoaId && (m.meta.digitou === true || m.meta.voz === true);
const digitada = (m: MensagemCasa): boolean => dele(m) && m.meta.digitou === true && !m.meta.voz;

export class Conversas {
  /** Mensagem que cada bot está respondendo agora. */
  private readonly agora = new Map<string, EmCurso>();
  private readonly falas = new Map<string, [string, EmCurso]>();
  private get falando() { return this.falas.values(); }
  private readonly liberar = new Map<string, () => void>();
  private readonly cartoesDaCall = new WeakSet<Aprovacao>();

  // O processo da IA pode parar antes da ferramenta. Espere também a resposta da porta.
  private readonly chamada = new AsyncLocalStorage<{ nome: string; chave: string }>();

  async ferramentaNaVoz(nome: string, args: Record<string, unknown>, executar: () => Promise<RespostaMcp>, leitura = false): Promise<RespostaMcp> {
    const curso = this.naFala.getStore();
    curso?.fala?.signal.throwIfAborted();
    // mudarRota só alcança a fila de texto. Na voz, devolva a nota na própria
    // chamada da ferramenta, sem abortar a ação nem atingir outro pedido do bot.
    const comNota = (r: RespostaMcp) => {
      const nota = curso && this.ligacoes.get(curso.id)?.notaNaVoz?.();
      return nota ? { ...r, content: [...(r.content ?? []), { type: 'text', text: nota }] } : r;
    };
    if (leitura) {
      const r = await executar();
      if (r.isError) r.content?.push({ type: 'text', text: 'Leitura falhou. Tente outra fonte ou ferramenta permitida agora, sem contornar permissões nem repetir ações.' });
      return comNota(r);
    }
    if (!curso?.fala) return executar();
    // A ordem das chaves do JSON pode mudar entre rodadas. Nunca grave os argumentos.
    // A descrição do gesto ou da captura pode mudar sem mudar a ação.
    const alvo = { ...args };
    if (nome === 'tela_usar') { delete alvo.oque; delete alvo.muda_fora; }
    if (nome === 'tela_ver') delete alvo.para;
    const dados = JSON.stringify(alvo, (campo, v) => {
      if (campo === 'bots' && Array.isArray(v)) return [...v].sort();
      if (v && typeof v === 'object' && !Array.isArray(v)) return Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]]));
      return v;
    });
    const chave = createHash('sha256').update(nome).update(dados).digest('hex');
    const feita = curso.anteriores?.find(p => p.nome === nome && (p.chave === chave || nome === 'obra_comecar'));
    if (feita) return comNota({ content: [{ type: 'text', text: 'Já atendido neste pedido. ' + (feita.resultado ?? 'Confira o resultado anterior.') }] });
    const pendentes = curso.ferramentas ??= new Map();
    const anterior = pendentes.get(chave);
    if (anterior) return comNota(structuredClone(await anterior));
    const tarefa = this.chamada.run({ nome, chave }, () => Promise.resolve().then(executar));
    pendentes.set(chave, tarefa);
    try { return comNota(await tarefa); }
    finally { pendentes.delete(chave); }
  }

  comprovante(bot: string, nome: string, arquivo?: string, bots?: string[], resultado?: string): void {
    const c = this.curso(bot);
    if (!c) return;
    const chamada = this.chamada.getStore();
    const chave = chamada?.nome === nome ? chamada.chave : undefined;
    (c.provas ??= []).push({ nome, arquivo, bots, resultado, chave });
  }

  /** O dono completou a mesma fala: a rodada anterior sai, mesmo em segundo plano, e a nova reaproveita o que ela fez. */
  superar(pedido: string): void {
    for (const [, c] of this.falando) if (c.pedido === pedido) c.fala?.abort('fala substituída');
    for (const { curso } of this.soltos.values()) if (curso.fala && curso.pedido === pedido) curso.solto?.parar();
  }

  passoNaVoz(bot: string, nome: string, fonte?: string): void {
    const c = this.curso(bot);
    if (c && fonte) this.contarVivo(bot, c, { ferramenta: fonte, texto: null, desde: new Date().toISOString(), chamadas: 1 });
    if (!c?.fala || c.fala.signal.aborted) return;
    c.aoUsar?.();
    // Consulta ao Claude demora: a ligação segue e o resultado vem depois.
    if (nome === 'consulta') this.liberar.get(c.id)?.();
    this.ligacoes.get(c.id)?.passo?.(bot, nome);
  }

  naLigacao(bot: string, pedido?: Aprovacao): ControleDaLigacao | undefined {
    const c = this.curso(bot);
    if (!c?.fala || c.fala.signal.aborted) return;
    if (pedido) { this.cartoesDaCall.add(pedido); this.liberar.get(c.id)?.(); }
    return this.ligacoes.get(c.id);
  }
  private readonly ligacoes = new Map<string, ControleDaLigacao>();
  private readonly naFala = new AsyncLocalStorage<EmCurso>();

  private curso(bot: string): EmCurso | undefined {
    const fala = this.naFala.getStore();
    return fala ? (this.falas.get(fala.id)?.[0] === bot ? fala : undefined) : this.agora.get(bot);
  }
  /** Respostas já entregues cujo trabalho passado a outros bots ainda anda, pelo id da mensagem. */
  private readonly soltos = new Map<string, { bot: string; curso: EmCurso }>();
  private readonly processando = new Set<string>();
  /** Alguma resposta sendo escrita ou na fila? */
  ocupada(): boolean { return this.processando.size > 0 || this.agora.size > 0 || this.falas.size > 0 || this.soltos.size > 0; }
  /** Chegou mensagem enquanto a fila daquele bot fechava: olha de novo antes de ir embora. */
  private readonly chegou = new Set<string>();
  private readonly timers = new Set<NodeJS.Timeout>();
  private fechado = false;
  private relogio?: NodeJS.Timeout;
  private retomando = false;
  private impede: () => Promise<string | null> = async () => null;
  private readonly cortados = new Set<string>();

  private readonly ultimaOrdem = new Map<string, number>();
  mudouPausaDesde(bot: string, inicio: number): boolean { return (this.ultimaOrdem.get(bot) ?? 0) > inicio; }

  private readonly disco?: Guarda<Record<string, { em: number; pausado: boolean }>>;
  private readonly pausas: Record<string, { em: number; pausado: boolean }>;

  constructor(private readonly o: OpcoesDasConversas) {
    if (o.data) this.disco = new Guarda(path.join(o.data, 'pausas.json'), () => ({}));
    this.pausas = this.disco?.ler() ?? {};
  }

  emConversaPrivada(bot: string): boolean { return !!this.agora.get(bot)?.pessoaId; }

  pausado(bot: string): boolean { return this.pausas[bot]?.pausado === true; }
  private depoisDaPausa(bot: string, desde: number): boolean {
    return desde > Math.max(this.pausas[bot]?.em ?? 0, this.paradoEm);
  }

  private novaDoDono(m: MensagemCasa): boolean {
    return typeof m.meta?.digitadaEm === 'string' && this.depoisDaPausa(m.autor, Date.parse(m.meta.digitadaEm));
  }

  podeSeguir(bot: string, desde: number): boolean {
    return !this.pausado(bot) && this.depoisDaPausa(bot, desde);
  }
  /** Ordem do dono dada depois da pausa vale para quem ela envolve. O que estava parado antes continua parado. */
  liberarPeloDono(bot: string, desde: number): boolean {
    if (!this.pausado(bot) || !this.depoisDaPausa(bot, desde)) return false;
    this.retomarBots([bot]);
    return true;
  }
  /** Pausado agora? Quem atende uma ordem nova do dono volta a trabalhar sem ele pedir duas vezes. */
  travado(bot: string): boolean {
    const c = this.curso(bot);
    return this.pausado(bot) && !(c?.ordemEm && this.liberarPeloDono(bot, c.ordemEm));
  }
  nomes(): string[] { return this.o.time.botsCompletos().map(b => b.nome); }
  private marcar(quais: string[] | null, pausado: boolean): string[] {
    const nomes = this.nomes().filter(b => !quais || quais.includes(b));
    for (const b of nomes) {
      this.ultimaOrdem.set(b, Date.now());
      this.pausas[b] = { em: pausado ? Date.now() : this.pausas[b]?.em ?? 0, pausado };
    }
    this.disco?.gravar(this.pausas);
    return nomes;
  }
  retomarBots(quais: string[] | null): string {
    const nomes = this.marcar(quais, false);
    return nomes.length ? `Pausa retirada de ${nomes.join(', ')}. A fila antiga não volta.` : 'Não encontrei esses bots.';
  }

  /** Cria a conversa do DarkLune e a de cada bot; marca como parado o que ficou no meio quando o DarkLune fechou. */
  async abrir(): Promise<void> {
    await this.o.store.garantirCanal({ id: CANAL_NIGHT, tipo: 'direto', nome: 'DarkLune', bots: [] });
    await this.conversasDosBots();
    // O que foi passado a outros bots parou junto. Tudo isto continua sozinho em retomar(), ou no botão Continuar.
    const interrompida = (m: MensagemCasa) => {
      if (!m.meta.fala && !m.meta.instrucao && !m.meta.fecho && Date.now() - Date.parse(m.criadoEm) < 12 * 3_600_000) this.cortados.add(m.id);
    };
    for (const m of await this.o.store.comAjudaAberta()) {
      interrompida(m);
      await this.o.store.mudarMensagem(m.id, { meta: { status: 'continuar', ajuda: (m.meta.ajuda as Ajuda[]).map((a) => (a.estado === 'trabalhando' ? { ...a, estado: 'parou', texto: 'o DarkLune fechou antes de terminar' } : a)) } });
    }
    for (const m of await this.o.store.emEstado('trabalhando')) {
      interrompida(m);
      await this.o.store.mudarMensagem(m.id, { estado: 'parada', meta: { motivo: 'o DarkLune fechou antes de terminar' } });
    }
    // O que só esperava a vez não tinha começado: segue na ordem. Pedido velho espera a pessoa dizer que ainda quer.
    const filas = new Set<string>();
    for (const m of await this.o.store.emEstado('fila')) {
      // Vez de reunião, entrevista ou ligação: quem esperava a resposta não existe mais.
      if (m.meta.fala || m.meta.instrucao || !this.podeSeguir(m.autor, Date.parse(m.criadoEm))) { await this.o.store.mudarMensagem(m.id, { estado: 'parada', meta: { motivo: 'o DarkLune fechou no meio' } }); continue; }
      if ((!m.meta.aposLimite && Date.now() - Date.parse(m.criadoEm) > 12 * 3_600_000) || !this.bot(m.autor)) await this.o.store.mudarMensagem(m.id, { estado: 'parada', meta: { motivo: 'o DarkLune ficou fechado antes de começar' } });
      else filas.add(m.autor);
    }
    for (const bot of filas) this.agendarFila(bot);
  }

  /**
   * O trabalho que o fechamento cortou continua sozinho, uma vez: ninguém precisa voltar para tocar em Continuar. Só o
   * de até 12 horas; cortado de novo, espera a pessoa, para um pedido que derruba o programa não ficar em círculo.
   */
  async retomar(impede: () => Promise<string | null> = async () => null): Promise<number> {
    this.impede = impede;
    this.agendar();
    const l = [...this.cortados]; this.cortados.clear(); let n = 0;
    for (const id of l) {
      const m = await this.o.store.mensagem(id); if (this.fechado || !m || !this.podeSeguir(m.autor, Date.parse(m.criadoEm)) || m.meta.seguiu || m.meta.retomou || !this.bot(m.autor)) continue;
      const pedido = await this.o.store.mensagem(String(m.meta.pedido ?? '')); if (!pedido || await impede()) continue;
      await this.o.store.mudarMensagem(id, { meta: { seguiu: true } }); this.contar(m);
      await this.porNaFila(m.autor, pedido, m, true); n++;
    }
    return n;
  }

  private agendar(ms = 0): void {
    if (this.fechado || this.retomando) return;
    clearTimeout(this.relogio);
    this.relogio = setTimeout(() => {
      void this.acordar().catch(() => this.agendar(15_000));
    }, Math.min(ms, 2_147_483_647)).unref();
  }

  private async acordar(): Promise<void> {
    this.retomando = true;
    try {
      for (;;) {
        const fila = await this.o.store.esperas();
        if (this.fechado || !fila.length) return;
        const agora = this.o.agora?.() ?? Date.now();
        const vez = fila.find((m) => Number(m.meta.esperaAte) <= agora);
        if (!vez || await this.impede()) {
          this.retomando = false;
          this.agendar(vez ? 60_000 : Math.min(...fila.map((m) => Number(m.meta.esperaAte))) - agora);
          return;
        }
        if (!this.bot(vez.autor) || !this.podeSeguir(vez.autor, Date.parse(vez.criadoEm))) await this.o.store.mudarMensagem(vez.id, { meta: { seguiu: true } });
        else if (!this.fechado) await this.seguirEspera(vez, true);
      }
    } finally { this.retomando = false; }
  }

  private async seguirEspera(m: MensagemCasa, aguardar = false): Promise<boolean> {
    if (!this.podeSeguir(m.autor, Date.parse(m.criadoEm))) return false;
    const nova = await this.o.store.continuarEspera(m.id);
    if (!nova) return false;
    this.contar(m); this.contar(nova);
    const fim = aguardar && new Promise<MensagemCasa>((ok) => this.aoFechar.set(nova.id, ok));
    void this.andarFila(nova.autor);
    if (fim) await fim;
    return true;
  }

  async conversasDosBots(): Promise<void> {
    for (const b of this.o.time.botsCompletos()) await this.o.store.garantirCanal({ id: `bot:${b.nome}`, tipo: 'direto', nome: b.nome, bots: [b.nome] });
  }

  parar(): void { this.fechado = true; clearTimeout(this.relogio); for (const t of this.timers) clearTimeout(t); this.timers.clear(); }

  private bot(nome: string): Bot | null { return this.o.time.botsCompletos().find((b) => b.nome === nome) ?? null; }
  private contar(m: { canal: string; id: string }): void { this.o.eventos.emitir({ tipo: 'mensagem', canal: m.canal, id: m.id }); }

  /** Grupo novo. O id sai do nome; nome repetido ganha número. */
  async criarGrupo(nome: string, bots: string[], topico = ''): Promise<Canal> {
    const limpo = nome.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!limpo) throw new Error('dê um nome ao grupo');
    const validos = [...new Set(bots)].filter((b) => this.bot(b));
    if (!validos.length) throw new Error('escolha pelo menos um bot');
    const base = `grupo:${simples(limpo).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'grupo'}`;
    let id = base;
    for (let i = 2; await this.o.store.canal(id); i++) id = `${base}-${i}`;
    const c = await this.o.store.garantirCanal({ id, tipo: 'grupo', nome: limpo, bots: validos, topico: topico.trim().slice(0, 500) });
    this.o.eventos.emitir({ tipo: 'mudou', o: 'canais' });
    return c;
  }

  /** O Joel manda uma mensagem. Devolve a mensagem e quem vai responder. */
  async enviar(canalId: string, e: { texto: string; fio?: string | null; anexos?: Anexo[]; para?: string[]; pessoa?: { id: string; nome: string }; /** Veio da caixa de escrever ou de uma resposta a uma pergunta. */ digitou?: boolean }): Promise<{ mensagem: MensagemCasa; quem: string[] }> {
    const chegada = performance.now();
    const canal = await this.o.store.canal(canalId);
    if (!canal || canal.arquivado) throw new Error('essa conversa não existe mais');
    const texto = e.texto.trim();
    const anexos = e.anexos ?? [];
    if (!texto && !anexos.length) throw new Error('escreva algo ou mande um arquivo');
    if (texto.length > MAX_TEXTO) throw new Error(`mensagem longa demais (máximo ${MAX_TEXTO} letras); mande como arquivo`);
    if (e.fio) {
      const raiz = await this.o.store.mensagem(e.fio);
      if (!raiz || raiz.canal !== canalId || raiz.fio) throw new Error('esse fio não existe');
    }
    const mensagem = await this.o.store.criarMensagem({ canal: canalId, autor: VOCE, texto, fio: e.fio ?? null, anexos, ...(e.pessoa ? { meta: { pessoa: e.pessoa.nome, pessoaId: e.pessoa.id } } : e.digitou ? { meta: { digitou: true } } : {}) });
    if (digitada(mensagem)) medirChat(mensagem.id, chegada, () => marca('banco.chegada', chegada));
    if (!e.pessoa) await this.o.store.lerCanal(canalId);
    this.contar(mensagem);
    if (canalId === CANAL_NIGHT) { void this.responderNight(mensagem); return { mensagem, quem: [CANAL_NIGHT] }; }
    const escolher = performance.now();
    const quem = e.para?.length ? e.para.filter((b) => canal.bots.includes(b)) : await this.quemResponde(canal, mensagem);
    if (digitada(mensagem)) medirChat(mensagem.id, chegada, () => marca('escolher', escolher));
    const enfileirar = performance.now();
    for (const b of quem) await this.entregar(b, mensagem);
    if (digitada(mensagem)) medirChat(mensagem.id, chegada, () => marca('banco.enfileirar', enfileirar));
    if (!quem.length && canal.tipo === 'direto') {
      const motivo = canal.bots.map((b) => this.o.porQueFora?.(b) ?? '').filter(Boolean).join('; ');
      this.contar(await this.o.store.criarMensagem({ canal: canalId, autor: CANAL_NIGHT, texto: `${canal.bots.map(nomeDoBot).join(', ') || 'Este bot'} está fora do time e não vai responder${motivo ? `: ${motivo}` : ''}. Peça ao Dr. Lune para arrumar, ou abra a página da Equipe.`, fio: e.fio ?? null, estado: 'feita' }));
    }
    return { mensagem, quem };
  }

  /** Quando ele mandou parar tudo: o que foi pedido antes disso não começa mais. */
  paradoEm = 0;

  /** Para tudo: quem responde, o que cada um passou adiante, a fila, o time e o que trabalha fora dele. Devolve o que parou de verdade. */
  async pararTudo(): Promise<{ parou: boolean; texto: string }> {
    this.paradoEm = Date.now();
    this.marcar(null, true);
    const bots = new Set<string>();
    for (const [b, c] of [...this.agora, ...this.falando]) { c.parar = true; c.controle?.abort(); bots.add(b); }
    for (const { bot, curso } of this.soltos.values()) { curso.solto!.parar(); bots.add(bot); for (const a of curso.ajuda) if (a.estado === 'trabalhando') bots.add(a.bot); }
    for (const b of this.o.time.pararTudo?.() ?? this.o.time.rodando()) { bots.add(b); if (!this.o.time.pararTudo) this.o.time.cancelar(b); }
    const fila = await this.esvaziar(m => !this.novaDoDono(m));
    const outros = await this.o.pararOutros?.().catch((err: Error) => { console.error(`[parar] ${err.message}`); return ['um trabalho de fora não confirmou que parou: olhe em Trabalho em andamento']; }) ?? [];
    const partes = [bots.size ? `${bots.size === 1 ? '1 bot' : `${bots.size} bots`} (${[...bots].map(nomeDoBot).join(', ')})` : '', fila ? `${fila} ${fila === 1 ? 'pedido que esperava' : 'pedidos que esperavam'} a vez` : '', ...outros].filter(Boolean);

    return partes.length ? { parou: true, texto: `Parei tudo: ${partes.join('; ')}. O que já estava pronto continua guardado.` } : { parou: false, texto: 'Pausa gravada. Não tem nada rodando agora.' };
  }

  async pararGrupo(id: string): Promise<void> {
    for (const [, c] of [...this.agora, ...this.falando]) if (c.canal === id) {
      c.parar = true;
      c.controle?.abort();
    }
    for (const { curso } of this.soltos.values()) if (curso.canal === id) curso.solto!.parar();
    await this.esvaziar((m) => m.canal === id);
  }

  /** Só esta conversa. null = não tinha nada andando aqui. */
  async pararAqui(canal: string): Promise<string | null> {
    const bots = new Set<string>();
    for (const [b, c] of [...this.agora, ...this.falando]) if (c.canal === canal && !c.pessoaId) { this.pararResposta(b, c); bots.add(b); }
    for (const { bot, curso } of this.soltos.values()) if (curso.canal === canal && !curso.pessoaId) { curso.solto!.parar(); bots.add(bot); }
    const fila = await this.esvaziar((m) => m.canal === canal);
    return bots.size || fila ? `Parei${bots.size ? ` ${[...bots].map(nomeDoBot).join(', ')}` : ' o que esperava a vez'}.` : null;
  }

  private async esvaziar(quais: (m: MensagemCasa) => boolean): Promise<number> {
    let n = 0;
    for (const m of await this.o.store.esperas()) {
      if (!quais(m)) continue;
      await this.o.store.mudarMensagem(m.id, { estado: 'parada', texto: 'Parei.', meta: { seguiu: true } });
      this.contar(m); n++;
    }
    for (const f of await this.o.store.emEstado('fila')) {
      if (!quais(f)) continue;
      this.fecharVez(await this.o.store.mudarMensagem(f.id, { estado: 'parada', texto: 'Tirada da fila.' }));
      this.contar(f); n++;
    }
    return n;
  }

  /** Um bot que comanda parou outros a pedido do dono (null = todos). Quem pediu segue, para contar o que fez. */
  async pararOutros(quem: string, quais: string[] | null, id?: string): Promise<string> {
    const bots = new Set<string>();
    const atual = this.naFala.getStore();
    if (atual && (!quais || quais.includes(quem))) {
      for (const [b, c] of this.falando) if (b === quem && c.fundoDesde && c.canal === atual.canal && c !== atual && !c.parar && (!id || c.id === id)) {
        c.parar = true;
        c.fala?.abort();
        bots.add(b);
      }
    }
    if (id && atual) {
      for (const { bot, curso } of this.soltos.values()) {
        if ((!curso.fala && !curso.solto?.pesquisa) || curso.canal !== atual.canal) continue;
        const a = curso.ajuda.find(a => a.id === id && a.estado === 'trabalhando');
        if (a && (!quais || quais.includes(a.bot) || quais.includes(bot))) {
          curso.solto!.pararMini?.(id, a.bot);
          bots.add(a.bot);
        }
      }
      const s = this.soltos.get(id);
      if (s?.curso.fala && s.curso.canal === atual.canal && (!quais || quais.includes(s.bot))) {
        s.curso.solto!.parar();
        bots.add(s.bot);
      }
    }
    if (id) return bots.size ? 'Parou o pedido.' : 'Esse pedido já não está em andamento.';
    const nomes = this.marcar(quais, true);
    if (!nomes.length) return 'Não encontrei esses bots.';
    const vale = (b: string) => nomes.includes(b);
    // A resposta que chamou a ferramenta pode terminar. A fila e o trabalho paralelo do próprio bot param.
    for (const [b, c] of [...this.agora, ...this.falando]) if (vale(b) && c !== atual && (b !== quem || atual || c.fala)) {
      c.parar = true;
      c.controle?.abort();
      bots.add(b);
    }
    for (const { bot, curso } of this.soltos.values()) if (vale(bot)) { curso.solto!.parar(); bots.add(bot); }
    const rodando = new Set(this.o.time.rodando());
    for (const v of this.o.time.aoVivo?.() ?? []) if (v.frentePropria) rodando.add(v.bot);
    for (const b of rodando) if (vale(b) && (b !== quem || atual)) { this.o.time.cancelar(b); bots.add(b); }
    const fila = await this.esvaziar((m) => vale(m.autor) && !this.novaDoDono(m));
    const outros = await this.o.pararOutros?.(quais).catch(() => ['um trabalho de fora não confirmou que parou']) ?? [];
    const partes = [[...bots].map(nomeDoBot).join(', '), fila ? `${fila} na fila` : '', ...outros].filter(Boolean);
    return partes.length ? `Parou: ${partes.join('; ')}. O que já estava pronto continua guardado.` : `Pausa gravada para ${nomes.join(', ')}. Nenhum deles estava trabalhando.`;
  }

  /** A espera pelo limite pertence ao pedido original. Outra mensagem segue separada. */
  private async entregar(bot: string, m: MensagemCasa): Promise<void> {
    if (dele(m) && this.o.volta?.()) {
      if (!await this.respostaDaOferta(bot, m)) await this.porNaFila(bot, m);
      return;
    }
    const pessoaId = (m.meta.pessoaId as string | undefined) ?? null;
    const c = this.agora.get(bot);
    if (c && !c.parar && c.canal === m.canal && c.fio === m.fio && c.pessoaId === pessoaId) {
      const nele = () => this.o.store.mudarMensagem(m.id, { meta: { mudanca: c.id } }).then(() => this.contar(m));
      // Parado esperando um sim: a resposta escrita decide, e o que não é sim volta para o bot como resposta.
      const pedidos = pessoaId || !dele(m) ? [] : (this.o.aprovacoes?.doBot(bot) ?? []).filter((a) => !this.cartoesDaCall.has(a) && a.ferramenta !== 'mudar o DarkLune' && a.criadoEm <= m.criadoEm);
      if (pedidos.length && !m.anexos.length) {
        await nele();
        const d = decisaoEm(m.texto);
        for (const a of pedidos) await this.o.aprovacoes!.decidir(a.id, d === 'sim', d ? '' : m.texto);
        return;
      }
      // Só gente muda a rota no meio: gatilho e rotina também entram como ele, com texto de fora, e esperam a vez.
      if ((pessoaId || dele(m)) && this.o.time.rodando().includes(bot)) {
        // Reserve a correção antes de esperar o banco. A resposta pode acabar nesse intervalo.
        if (!pessoaId) c.dele = `${c.dele ?? ''}\n${m.texto}`;
        const pastas = this.o.caminhoDoAnexo ? m.anexos.map(a => path.dirname(this.o.caminhoDoAnexo!(a))) : [];
        this.o.time.mudarRota(bot, this.pedidoComAnexos(m), this.imagens(m), pastas);
        await nele();
        return;
      }
    }
    for (const f of await this.o.store.emEstado('fila', bot)) {
      if (f.meta.fala || f.canal !== m.canal || f.fio !== m.fio || f.meta.continuar || f.meta.instrucao || f.meta.fecho) continue;
      const p = await this.o.store.mensagem(String(f.meta.pedido));
      if (!p || dele(p) !== dele(m) || (dele(p) && !this.depoisDaPausa(bot, Date.parse(p.criadoEm)))) continue;
      if (((p?.meta.pessoaId as string | undefined) ?? null) === pessoaId && await this.o.store.juntarNaFila(f.id, m.id)) return;
    }
    await this.porNaFila(bot, m);
  }

  private async quemResponde(canal: Canal, m: MensagemCasa): Promise<string[]> {
    const vivos = canal.bots.filter((b) => this.bot(b));
    if (canal.tipo === 'direto') return vivos;
    const citados = chamados(m.texto, vivos);
    if (citados.length) return citados;
    if (m.fio) {
      const noFio = (await this.o.store.mensagens(canal.id, { fio: m.fio, limite: 40 })).reverse().find((x) => vivos.includes(x.autor));
      if (noFio) return [noFio.autor];
    }
    if (vivos.length <= 1) return vivos;
    const bots = vivos.map((b) => this.bot(b)!);
    if (this.o.escolher) {
      const escolhidos = (await this.o.escolher(m.texto, bots).catch(() => [])).filter((n) => vivos.includes(n)).slice(0, 4);
      if (escolhidos.length) return escolhidos;
    }
    // Nada decidiu: segue quem falou por último; senão o chefe; senão o primeiro do grupo.
    const ultimo = (await this.o.store.mensagens(canal.id, { limite: 20 })).reverse().find((x) => vivos.includes(x.autor));
    return [ultimo?.autor ?? (vivos.includes('chefe') ? 'chefe' : vivos[0]!)];
  }

  private readonly ultimaFala = new Map<string, Promise<MensagemCasa>>();
  /** Quem espera uma resposta terminar (reunião, entrevista, ligação). */
  private readonly aoFechar = new Map<string, (m: MensagemCasa) => void>();

  private avisoDoCodex(ate: number, pedido: MensagemCasa | undefined, esperar: boolean) {
    const hora = new Date(ate).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const texto = `O Codex atingiu o limite e volta às ${hora}.` +
      (esperar ? ' Vou retomar o pedido nessa hora.' : '') +
      (pedido ? ' Quer que o Claude responda só a este pedido? ' +
        (pedido.meta.voz ? 'Confirme pelo botão na tela.' : 'Pode confirmar na conversa.') : '');
    return { texto, meta: { avisoLimite: true, ...(pedido ? {
      ofertaClaudeAte: ate, desdeCall: pedido.meta.desdeCall,
      textoOferecido: createHash('sha256').update(pedido.texto).digest('hex'),
    } : {}) } };
  }

  private async respostaDaOferta(bot: string, m: MensagemCasa, call?: ControleDaLigacao) {
    if (!this.o.confirmaClaude || !dele(m) || m.anexos.length || call?.continuacao) return;
    const [aviso] = await this.o.store.mensagens(m.canal, { fio: m.fio ?? undefined, antes: m.seq, limite: 1 });
    if (!aviso?.meta.ofertaClaudeAte || aviso.autor !== bot || aviso.meta.seguiu ||
      aviso.fio !== m.fio || aviso.meta.desdeCall !== m.meta.desdeCall || !!aviso.meta.fala !== !!m.meta.voz) return;
    const autorizou = await this.o.confirmaClaude(m.texto).catch(() => null);
    if (call?.sinal?.aborted) return;
    if (autorizou === null) return this.dizer(m.canal, bot,
      'Não consegui conferir sua resposta. Para usar o Claude, toque no botão do pedido anterior.',
      { avisoLimite: true, pedido: m.id }, m.fio);
    if (autorizou === false) {
      await this.o.store.mudarMensagem(aviso.id, { meta: { ofertaClaudeAte: null } });
      this.contar(aviso);
      return this.dizer(m.canal, bot, 'Tudo bem. Não vou usar o Claude.', { avisoLimite: true, pedido: m.id }, m.fio);
    }
    if (autorizou !== true) return;
    return this.usarClaude(aviso.id);
  }

  /** Apenas o texto deste pedido, sem histórico, ferramentas, sessão ou arquivos. */
  async usarClaude(id: string): Promise<MensagemCasa | undefined> {
    const aviso = await this.o.store.mensagem(id);
    if (!aviso || this.fechado || !this.o.claudeUmaVez || aviso.meta.seguiu ||
      !(Number(aviso.meta.ofertaClaudeAte) > (this.o.agora?.() ?? Date.now())) ||
      !this.podeSeguir(aviso.autor, Date.parse(aviso.criadoEm))) return;
    const p = await this.o.store.mensagem(String(aviso.meta.pedido));
    if (!p || !dele(p) || p.canal !== aviso.canal || p.fio !== aviso.fio || p.anexos.length ||
      (Array.isArray(aviso.meta.juntos) && aviso.meta.juntos.length) ||
      aviso.meta.textoOferecido !== createHash('sha256').update(p.texto).digest('hex') ||
      aviso.meta.desdeCall !== p.meta.desdeCall ||
      (p.meta.voz && this.o.mesmaLigacao && !this.o.mesmaLigacao(p.canal, Number(p.meta.desdeCall)))) return;
    const texto = p.texto;
    if (!await this.o.store.aceitarClaude(id)) return;
    this.contar(aviso);
    const r = await this.o.claudeUmaVez(aviso.autor, texto).catch(() => null);
    return this.dizer(aviso.canal, aviso.autor, r?.ok ? r.texto : 'O Claude não conseguiu responder a este pedido.',
      { pedido: aviso.meta.pedido, motor: 'claude', ...(r?.ok ? {} : { avisoLimite: true }) }, aviso.fio);
  }

  /** Dá a vez a um bot numa mensagem que já está na conversa e espera a resposta dele. `instrucao` vai só para ele. */
  async vez(bot: string, m: MensagemCasa, instrucao = '', passado = false, ligacao?: ControleDaLigacao): Promise<MensagemCasa> {
    if (!this.bot(bot)) throw new Error(`não tenho o bot ${bot}`);
    if (this.fechado) throw new Error('o DarkLune está fechando');
    // Reunião, entrevista ou ligação que começou antes do "para tudo" acaba aqui.
    if (!dele(m) && !this.podeSeguir(bot, Date.parse(m.criadoEm))) throw new Error(PARADO_PELO_JOEL);
    const ate = m.meta.voz && !m.meta.pessoa ? this.o.volta?.() : null;
    if (ate) {
      const resposta = !passado && await this.respostaDaOferta(bot, m, ligacao);
      if (resposta) return resposta;
      const aviso = this.avisoDoCodex(ate, !passado && dele(m) && !m.anexos.length ? m : undefined, false);
      return this.dizer(m.canal, bot, aviso.texto, { pedido: m.id, fala: true, ...aviso.meta }, m.fio);
    }
    const fala = m.meta.voz === true;
    const criar = () => this.o.store.criarMensagem({ canal: m.canal, autor: bot, texto: '', fio: m.fio, estado: 'fila', meta: { pedido: m.id, ...(digitada(m) && !passado ? { digitadaEm: m.criadoEm } : {}), ...(fala ? { fala, desdeCall: m.meta.desdeCall } : {}), ...(instrucao ? { instrucao } : {}), ...(passado ? { passado } : {}) } });
    let r: MensagemCasa;
    // A ligação com id de turno já agrupa os trechos. Juntar dois controles aqui
    // perderia as notas destinadas ao segundo pedido enquanto ele espera na fila.
    if (fala && ligacao && !ligacao.notaNaVoz && !passado && dele(m)) {
      // A próxima fala pode chegar antes mesmo de o banco devolver o id desta.
      const anterior = this.ultimaFala.get(bot);
      const nova = (async () => {
        const f = await anterior;
        const call = f && this.ligacoes.get(f.id);
        if (f && call?.aberta() && call.sinal === ligacao.sinal && f.canal === m.canal && f.fio === m.fio && await this.o.store.juntarNaFila(f.id, m.id)) return f;
        return criar();
      })();
      this.ultimaFala.set(bot, nova);
      try { r = await nova; }
      catch (e) { if (this.ultimaFala.get(bot) === nova) this.ultimaFala.delete(bot); throw e; }
      if (r.meta.pedido !== m.id) {
        ligacao.silenciar?.();
        return { ...r, estado: 'parada' };
      }
    } else r = await criar();
    this.contar(m);
    const fim = new Promise<MensagemCasa>((ok) => this.aoFechar.set(r.id, ok));
    if (ligacao) this.ligacoes.set(r.id, ligacao);
    void this.andarFila(bot, fala);
    return fim.finally(() => this.ligacoes.delete(r.id));
  }
  /** Fala de um bot (ou do DarkLune) na conversa, sem rodar ninguém. */
  async dizer(canal: string, autor: string, texto: string, meta: Record<string, unknown> = {}, fio: string | null = null): Promise<MensagemCasa> {
    const m = await this.o.store.criarMensagem({ canal, autor, texto, meta, fio });
    this.contar(m);
    return m;
  }

  private async porNaFila(bot: string, pedido: MensagemCasa, anterior?: MensagemCasa, retomou = false): Promise<void> {
    const { juntos, anteriores, passos, aposLimite, elo, correcaoAcao, refaz } = anterior?.meta ?? {};
    const meta = { pedido: pedido.id, ...(anterior ? { continuar: true, juntos, anteriores, passos, aposLimite, elo, correcaoAcao, refaz } : digitada(pedido) ? { digitadaEm: pedido.criadoEm } : {}), ...(retomou ? { retomou: true } : {}) };
    const m = await this.o.store.criarMensagem({ canal: pedido.canal, autor: bot, texto: '', fio: pedido.fio, estado: 'fila', meta });
    this.contar(m);
    void this.andarFila(bot);
  }

  private agendarFila(bot: string, fala = false): void {
    const t = setTimeout(() => { this.timers.delete(t); void this.andarFila(bot, fala); }, this.o.esperaMs ?? 1500);
    this.timers.add(t);
  }

  /** Roda a fila de um bot, uma por vez, na ordem em que chegou. */
  private async andarFila(bot: string, fala = false): Promise<void> {
    const vaga = fala ? `${bot}/voz` : bot;
    if (this.fechado) return;
    this.chegou.add(vaga);
    if (this.processando.has(vaga)) return;
    this.processando.add(vaga);
    try {
      for (;;) {
        if (this.fechado) return;
        this.chegou.delete(vaga);
        const m = (await this.o.store.emEstado('fila', bot)).find((x) => !!x.meta.fala === fala);
        if (!m) { if (this.chegou.has(vaga)) continue; return; }
        // Ocupado com outra coisa (rotina, pedido de outro bot): espera a vez.
        if (!fala && this.o.time.rodando().includes(bot)) {
          if (!this.novaDoDono(m) && !this.podeSeguir(bot, Date.parse(m.criadoEm))) {
            await this.pararMensagem(m.id);
            continue;
          }
          await new Promise<void>((ok) => { const t = setTimeout(() => { this.timers.delete(t); ok(); }, this.o.esperaMs ?? 1500); this.timers.add(t); });
          continue;
        }
        // Quem escreve em pedaços ("oi", "preciso de uma coisa") manda um pedido só: espera um instante pela próxima.
        // Mensagem com hora no futuro (o relógio do computador foi acertado para trás) não segura a fila.
        const junta = m.meta.digitadaEm ? this.o.juntarMs ?? 700 : 0;
        const falta = Date.parse(m.mudouEm) + junta - Date.now();
        if (falta > 0 && falta <= junta && !fala && !m.meta.continuar && !m.meta.instrucao && !m.meta.fecho) {
          const janela = new Promise<void>((ok) => { const t = setTimeout(() => { this.timers.delete(t); ok(); }, falta); this.timers.add(t); });
          // O mapa vai pedir a mesma lista. A consulta compartilha a promessa e invalida no login.
          if (this.o.adiantarContas && this.bot(bot)?.comanda) {
            const inicio = performance.now();
            medirChat(String(m.meta.pedido), inicio, () => {
              void this.o.adiantarContas!().catch(() => {}).finally(() => marca('contas.antecipadas', inicio));
            });
          }
          await janela;
          continue;
        }
        if (!(await this.o.store.pegarDaFila(m.id))) continue;
        const responder = async () => {
          try {
            const atual = await this.o.store.mensagem(m.id);
            if (atual?.estado === 'trabalhando') await this.responder(bot, atual);
            else this.fecharVez(atual ?? { ...m, estado: 'parada' });
          } catch (err) {
            // A ação pode ter saído. Nunca rode o pedido outra vez por falha ao guardar a resposta.
            const falha = { estado: 'falhou' as const, texto: 'Não consegui guardar a resposta. Confira o que já saiu antes de continuar.' };
            try {
              const atual = await this.o.store.mensagem(m.id);
              if (atual?.estado === 'trabalhando') await this.o.store.mudarMensagem(m.id, falha);
              this.contar(m);
            } finally { this.fecharVez({ ...m, ...falha }); }
            if (!this.fechado) console.error(`[conversas] resposta do ${bot}: ${(err as Error).message}`);
          }
        };
        if (m.meta.digitadaEm && !fala) {
          const inicio = performance.now() - (Date.now() - Date.parse(String(m.meta.digitadaEm)));
          await medirChat(String(m.meta.pedido), inicio, () => {
            marca('banco.fila', inicio);
            return responder();
          });
        } else if (!fala) await responder();
        else {
          // Tanto o cartão quanto a demora soltam a vaga sem reiniciar a rodada.
          const espera = new Promise<void>((ok) => this.liberar.set(m.id, () => {
            this.ligacoes.get(m.id)?.liberarAudio?.();
            ok();
          }));
          try { await Promise.race([responder(), espera]); }
          finally { this.liberar.delete(m.id); }
        }
      }
    } catch (err) {
      if (!this.fechado) {
        console.error(`[conversas] fila do ${bot}: ${(err as Error).message}`);
        this.agendarFila(bot, fala);
      }
    } finally {
      this.processando.delete(vaga);
    }
  }

  private async responder(nome: string, m: MensagemCasa): Promise<void> {
    const curso: EmCurso = { canal: m.canal, id: m.id, pedido: m.meta.pedido as string | undefined, fio: m.fio, pessoaId: null, falas: [], usou: false, ajuda: [], guardou: [], perguntas: [], mudancas: [], partes: [], mostras: [], aprendeu: [] };
    if (!m.meta.fala) return this.naFala.exit(() => this.responderEm(nome, m, curso));
    curso.fala = new AbortController();
    curso.vida = this.ligacoes.get(m.id)?.vida;
    curso.resultado = this.ligacoes.get(m.id)?.resultado;
    const sinal = this.ligacoes.get(m.id)?.sinal;
    const inicio = Date.now();
    const fundo = () => {
      curso.fundoDesde = inicio;
      this.ligacoes.get(m.id)?.silenciar?.();
      this.liberar.get(m.id)?.();
    };
    const desligar = curso.aoDesligar = () => {
      // Ainda não leu de quem é o pedido: responderEm chama de novo assim que souber.
      if (curso.inicioPedido === undefined || !(sinal?.aborted || curso.vida?.aborted)) return;
      if (!curso.dele || curso.passado) curso.fala!.abort('ligação encerrada');
      else if (!curso.fundoDesde) fundo();
    };
    sinal?.addEventListener('abort', desligar, { once: true });
    if (curso.vida !== sinal) curso.vida?.addEventListener('abort', desligar, { once: true });
    let demora: NodeJS.Timeout | undefined;
    curso.aoUsar = () => {
      demora ??= setTimeout(() => {
        if (!this.liberar.has(m.id) || curso.fala!.signal.aborted) return;
        fundo();
      }, Math.max(0, inicio + 15_000 - Date.now()));
    };
    try { await this.naFala.run(curso, () => this.responderEm(nome, m, curso)); }
    finally { clearTimeout(demora); sinal?.removeEventListener('abort', desligar); curso.vida?.removeEventListener('abort', desligar); }
  }

  /** Só dados locais. O texto de conversas privadas e o detalhe dos cartões ficam de fora. */
  private async retrato(curso: EmCurso, nome: string): Promise<string> {
    // Uma consulta que falha não apaga o resto do retrato.
    const ler = async <T>(buscar: () => Promise<T[]>): Promise<T[]> => { try { return await buscar(); } catch { return []; } };
    const [fila, ok] = await Promise.all([ler(() => this.o.store.emEstado('fila')), ler(() => this.o.store.aprovacoes('esperando'))]);
    const vivos = (this.o.time.aoVivo?.() ?? []).filter(v => !this.emConversaPrivada(v.bot));
    const ativos = vivos.map(v => v.bot + ': ' + v.pedido.slice(0, 100));
    const espera = fila.map(m => m.autor);
    for (const [bot, c] of this.falando) {
      if (c.fundoDesde && !c.fala?.signal.aborted && c.canal === curso.canal)
        ativos.push(bot + ' (id ' + c.id + '): ' + (c.dele ?? '').slice(0, 85));
    }
    for (const { bot, curso: c } of this.soltos.values()) {
      if ((!c.fala && !c.solto?.pesquisa) || curso.canal !== c.canal) continue;
      for (const a of c.ajuda) if (a.estado === 'trabalhando') {
        const i = vivos.findIndex(v => v.bot === a.bot && v.tarefaId === a.id);
        const linha = a.pesquisa && a.de === a.bot
          ? a.bot + ' (id ' + a.id + '): ' + a.objetivo.slice(0, 48)
          : a.bot + ' (pedido de ' + bot + ', id ' + a.id + '): ' + a.objetivo.slice(0, 85);
        if (i >= 0) ativos[i] = linha;
        else espera.push(linha);
      }
    }
    const outros = this.o.situacao?.(nome, true);
    if (outros) ativos.unshift(outros.slice(0, 145));
    const lista = (itens: string[], n: number) => {
      const texto = itens.join(' | ').replace(/\s+/g, ' ') || 'nenhum';
      return texto.length > n ? texto.slice(0, n - 1) + '…' : texto;
    };
    return [
      'Retrato atual da casa (dados):',
      'Trabalhando: ' + lista(ativos, 450),
      'Fila: ' + lista(espera, 215),
      'Pausados: ' + lista(this.nomes().filter(b => this.pausado(b)), 120),
      'Na ligação: ' + lista(this.ligacoes.get(curso.id)?.presentes() ?? [], 120),
      'Aprovações pendentes: ' + lista(ok.map(a => a.bot + ' (' + a.ferramenta + ')'), 160),
    ].join('\n').slice(0, 1200);
  }

  private async responderEm(nome: string, m: MensagemCasa, curso: EmCurso): Promise<void> {
    curso.controle = curso.fala ?? new AbortController();
    const acabou = () => curso.fala?.signal.aborted || (!curso.fundoDesde && this.ligacoes.get(m.id)?.aberta() === false);
    if (curso.fala) this.falas.set(m.id, [nome, curso]); else this.agora.set(nome, curso);
    curso.conferindo = !!(m.meta.refaz || m.meta.correcaoAcao);
    if (!curso.conferindo) this.contar(m);
    let fim: { texto: string; estado: 'feita' | 'falhou' | 'parada'; meta: Record<string, unknown> };
    let naoSaiu: string[] = [];
    let podeEsperar = false;
    let voz = false;
    let conferir: (() => Promise<string | null>) | undefined;
    let aprender: (() => void) | undefined;
    let limite = false;
    let oferecer: MensagemCasa | undefined;
    try {
      if (curso.controle.signal.aborted) throw new Error(PARADO);
      const banco = performance.now();
      const pedido = await this.o.store.mensagem(String(m.meta.pedido));
      if (!pedido) throw new Error('a mensagem que este bot ia responder não existe mais');
      if (curso.fala && Array.isArray(pedido.meta.comprovantes)) {
        curso.anteriores = pedido.meta.comprovantes;
        curso.provas = [...pedido.meta.comprovantes];
      }
      const juntos: MensagemCasa[] = [];
      for (const id of Array.isArray(m.meta.juntos) ? m.meta.juntos : []) { const j = await this.o.store.mensagem(String(id)); if (j) juntos.push(j); }
      const convidado = typeof pedido.meta.pessoa === 'string';
      voz = !!pedido.meta.voz;
      podeEsperar = !convidado && !voz && !m.meta.instrucao;
      curso.pessoaId = (pedido.meta.pessoaId as string | undefined) ?? null;
      const fio = m.fio ? { fio: m.fio } : {};
      const [canalLido, historico, anteriores] = await Promise.all([
        this.o.store.canal(m.canal),
        this.o.store.mensagens(m.canal, { ...fio, limite: convidado || curso.fala ? 40 : 60 }),
        this.o.caminhoDoAnexo && !convidado ? this.o.store.mensagens(m.canal, { ...fio, limite: 200, antes: m.seq }) : [],
      ]);
      const canal = canalLido!;
      marca('banco.historicoAnexos', banco, { mensagens: historico.length });
      const todos = [pedido, ...juntos];
      if (!convidado && !m.meta.passado && !m.meta.fecho && !juntos.length && dele(pedido) && !pedido.anexos.length) oferecer = pedido;
      curso.inicioPedido = Math.min(...todos.map((x) => x.seq));
      if (!convidado && !m.meta.retomou && !m.meta.aposLimite && typeof m.meta.fecho !== 'string') curso.dele = todos.filter(dele).map((x) => x.texto).join('\n');
      if (m.meta.passado === true) curso.passado = true;
      curso.aoDesligar?.();
      if (acabou()) throw new Error(PARADO);
      // O que ele passou a outros bots voltou: ele fecha com isso, na mesma conversa.
      const fecho = typeof m.meta.fecho === 'string' ? m.meta.fecho : '';
      const elo = Number(m.meta.elo ?? 0);
      const ate = fecho ? { ...pedido, seq: m.seq } : pedido;
      const antes = convidado || curso.fala ? null : this.sessaoDe(historico, m, nome);
      const instrucao = typeof m.meta.instrucao === 'string' ? m.meta.instrucao : '';
      const trabalho = curso.fala && !this.agora.get(nome)?.pessoaId ? this.o.time.aoVivo?.().find((v) => v.bot === nome && !v.frentePropria) : null;
      const ocupado = trabalho ? `Você está trabalhando há ${Math.max(0, Math.floor((Date.now() - Date.parse(trabalho.desde)) / 1000))} segundos neste pedido (só contexto, não o execute aqui): ${trabalho.pedido.replace(/\s+/g, ' ')}. Não invente progresso.` : '';
      const busca = performance.now();
      const existe = curso.fala || fecho || convidado || elo || m.meta.correcaoAcao ? null : await this.o.jaExiste?.(todos.map((x) => x.texto).join(' '), nome, m.canal).catch(() => null) ?? null;
      marca('acervo', busca);
      const fundo = curso.fala ? [...this.falando].flatMap(([b, c]) => b === nome && c.canal === m.canal && c.fundoDesde && !c.fala?.signal.aborted
        ? [`Em andamento há ${Math.floor((Date.now() - c.fundoDesde) / 1000)} segundos (id ${c.id}): ${c.dele}`] : []) : [];
      const andamento = fundo.length ? [...fundo, `O resultado virá sozinho. Não refaça. Se ele desistiu ou pediu para interromper, use parar com bots ["${nome}"] e o id do pedido.`].join('\n') : '';
      const prioridade = curso.fala ? 'Responda uma vez às falas do pedido atual, na ordem. A última vale mais e corrige as anteriores. Se ele mudou de assunto ou pediu para ligar ou desligar, atenda isso já, sem retomar o assunto anterior.' : '';
      const retrato = curso.fala && !convidado ? await this.retrato(curso, nome).catch(() => 'Estado da casa indisponível.') : '';
      const situar = performance.now();
      const situacao = convidado ? '' : [
        'A conversa e a transcrição da ligação ficam salvas no histórico.',
        'Se ele suspendeu ou cancelou trabalho, use parar agora mesmo se não há nada rodando. Para voltar, use retomar só se o Joel pediu. Sair da ligação não para trabalho.',
        curso.fala && 'Queixa de defeito no DarkLune é pedido de conserto. Ideia solta não é.',
        regraDaAcao,
        !curso.fala && 'Pausados até o Joel retomar: ' + (this.nomes().filter(b => this.pausado(b)).join(', ') || 'ninguém'),
        !curso.fala && this.o.situacao?.(nome),
        curso.provas?.length && 'Não repita estas ações do mesmo pedido. Faça só o que falta. Dados: ' +
          JSON.stringify(curso.provas, ['nome', 'bots', 'arquivo', 'resultado']),
      ].filter(Boolean).join('\n');
      marca('situacao', situar);
      const com = (x: string | undefined) => [x, existe, instrucao, ocupado, andamento, prioridade, situacao, retrato].filter(Boolean).join('\n\n') || undefined;
      const mudou = !antes && !convidado && (this.o.mudouEm?.(nome) ?? 0) > 0 ? '(Do DarkLune: o programa pode ter mudado depois das mensagens acima. O que alguém disse que não dava pode dar agora: valem as suas ferramentas e os seus contatos de hoje, não o que está escrito ali.)' : '';
      const conversa = this.contexto(historico, canal, ate, nome);
      const completo = com(conversa && mudou ? `${conversa}\n\n${mudou}` : conversa);
      const novidades = antes ? com(this.contexto(historico, canal, ate, nome, antes)) : completo;
      const em = new Date().toISOString();
      let texto = fecho && m.meta.pesquisa ? `(Do DarkLune, não do Joel.) Pedido original do Joel:\n${todos.map(x => x.texto).join('\n')}\n\n${fecho}`
        : fecho && m.meta.refaz ? `(Do DarkLune, não do Joel.) ${fecho}` : fecho ? `(Do DarkLune, não do Joel.) ${fecho}${canal.tipo === 'grupo' ? ' O Joel já leu o que cada um respondeu: não repita, junte e decida.' : ' O Joel não leu essas respostas: conte o resultado com as suas palavras, sem repetir o que você já tinha dito.'}${elo < MAX_ELOS ? ' Se o próximo passo é de outro bot, passe agora; se acabou, só feche.' : ' Não passe trabalho novo agora.'}` : m.meta.retomou ? `(Do DarkLune, não do Joel.) O programa fechou no meio deste pedido e abriu de novo. Veja primeiro o que você já deixou pronto na sua pasta. Algo que manda, publica ou muda fora daqui pode já ter saído: olhe lá antes de repetir. Depois termine, sem falar desta interrupção.\n\nO pedido:\n${todos.map((x) => this.pedidoComAnexos(x)).join('\n\n')}`
        : m.meta.continuar && antes && !m.meta.aposLimite ? 'Continue de onde você parou, até terminar o que eu pedi.' : todos.map((x) => `${x.autor === VOCE ? '' : `(Quem escreveu isto foi o ${x.autor === CANAL_NIGHT ? 'DarkLune' : `bot ${x.autor}`}, não o Joel.) `}${this.pedidoComAnexos(x)}`).join('\n\n');
      if (m.meta.aposLimite) texto = jaMexeu(`Continue este pedido de onde parou. Confira o que já saiu antes de repetir qualquer ação.\n${texto}`, Array.isArray(m.meta.anteriores) ? m.meta.anteriores : []);
      // Correção não é só para esta resposta: o bot conserta e guarda, e o Dr. Lune vê o caso na leitura dele.
      const corrigir = performance.now();
      const corrige = !m.meta.correcaoAcao && !fecho && !convidado && pedido.autor === VOCE && todos.some((x) => pareceCorrecao(x.texto)) ? await this.corrigida(nome) : null;
      if (corrige && typeof corrige.meta.rodada === 'string') await this.o.aoCorrigir?.(corrige.meta.rodada, todos.map((x) => x.texto).join(' ').slice(0, 400));
      if (m.meta.correcaoAcao) texto = 'Pedido original do Joel, só para conferir o que faltou:\n' + texto;
      const anexos = fecho ? [] : todos.flatMap((x) => x.anexos);
      const sessao: SessaoDoBot = { id: antes?.id ?? null, ...(antes ? { motor: antes.motor } : {}), completo: completo ?? '' };
      marca('banco.correcao', corrigir);
      // O arquivo mandado antes nesta conversa continua valendo ("e aquele que te mandei?"), para ele e para quem ele chamar.
      const comArquivo = this.o.caminhoDoAnexo ? [...anteriores, ...todos] : [];
      const pastas = [...new Set(comArquivo.flatMap((x) => x.anexos).map((a) => path.dirname(this.o.caminhoDoAnexo!(a))))].slice(-40);
      const direta = !!curso.dele && !m.meta.continuar;
      const desde = Date.parse(m.meta.continuar && !m.meta.retomou && !m.meta.aposLimite ? m.criadoEm : pedido.criadoEm);
      if (direta) curso.ordemEm = desde;
      if (acabou() || curso.parar || !this.depoisDaPausa(nome, desde) || (!direta && this.pausado(nome))) throw new Error(PARADO);
      const nota = this.ligacoes.get(m.id)?.notaNaVoz?.();
      if (nota) texto += '\n\n' + nota;
      marca('contexto', undefined, { retomada: !!antes, historicoChars: conversa?.length ?? 0, enviadosChars: novidades?.length ?? 0 });
      const execucao = this.o.time.executar(nome, corrige ? `${texto}\n\n(Do DarkLune: isto parece uma correção. Conserte agora e, se vale para as próximas vezes, guarde com aprender, na mesma resposta.)` : texto, undefined, undefined, undefined, {
        semChat: !todos.some(digitada),
        modo: 'conversa', direta, sinal: curso.controle.signal, ...(curso.fala ? { voz: true, fala: curso.fala } : convidado ? { convidado: true } : { sessao }), contexto: novidades, imagens: fecho ? [] : todos.flatMap((x) => this.imagens(x)),
        ...(pastas.length ? { pastas } : {}),
        ...(m.meta.pesquisa ? { antesDaSintese: Number(m.meta.rodadas ?? 0) } : {}),
        aoPassar: (p) => this.aoPassar(nome, curso, p),
        ...(curso.fala ? { foraDaFala: <T>(iniciar: () => T) => this.naFala.exit(iniciar) } : {}),
        ...(convidado || (curso.fala && curso.passado) || m.meta.pesquisa || elo >= MAX_ELOS
          ? { semPedidos: true } : { soltar: (s: TrabalhoSolto) => {
            curso.solto = s;
            if (curso.fala || s.pesquisa) {
              this.soltos.set(m.id, { bot: nome, curso });
              // A gravação da resposta pode falhar antes de acompanhar assumir a limpeza.
              const limpar = () => { if (!curso.entregue) this.soltos.delete(m.id); };
              void s.fim.then(limpar, limpar);
            }
          } }),
      });
      // O processo pode demorar para confirmar o cancelamento. A mensagem já pode sair de "trabalhando".
      const r = await Promise.race([execucao, aborted(curso.controle.signal, curso)]);
      if (curso.controle.signal.aborted || !r) throw new Error(PARADO);
      const raiz = r.raiz;
      const rod = raiz.rodada;
      const parado = raiz.tarefa.motivo === PARADO_PELO_JOEL;
      const falhou = !rod || rod.rodada.estado === 'falhou';
      const filhos = filhosDe(raiz);
      if (!m.meta.pesquisa && !rod?.rodada.origem && todos.every(x => dele(x) && !x.anexos.length) && !curso.pessoaId && !curso.solto && !curso.perguntas.length && !curso.passado) {
        const guardou = !!(curso.guardou.length || curso.aprendeu.length || curso.mudancas.length) ||
          historico.some(x => x.autor === nome && x.meta.pedido === pedido.id && (x.meta.guardou || x.meta.aprendeu || x.meta.mudancas));
        aprender = () => this.o.aoConcluir?.(raiz, todos.map(x => x.texto).join('\n'), m, guardou);
      }
      if (curso.fala && !parado && !curso.parar && raiz.recusados.length) {
        curso.resultado?.('Não consegui passar o pedido. ' + raiz.recusados.join('. '));
      }
      // Ele disse que passou e não saiu: tem uma chance de consertar sozinho; depois disso, a conversa mostra.
      if (!m.meta.pesquisa && !curso.fala && !convidado && !parado && !falhou && raiz.status !== 'bloqueado') naoSaiu = raiz.recusados;
      const desisto = naoSaiu.length > 0 && (!!m.meta.refaz || elo >= MAX_ELOS);
      const resposta = textoDaConversa(rod?.transcricao.resultado || raiz.resultado);
      const prefixo = this.ligacoes.get(m.id)?.complementoDe?.marca;
      const respostaNova = prefixo && resposta.startsWith(prefixo);
      const limpo = respostaNova ? resposta.slice(prefixo.length).trim() : resposta;
      const prova = semMarcaInterna(raiz.prova || '');
      // Um pedido já delegado não deve ser reiniciado no fim da ligação.
      const combinado = curso.solto ? null : COMBINADO.exec(limpo)?.[1]?.trim().replace(/^(nada|nenhum[ao]?|n\/a|[-–—])[^,;:]{0,20}$/i, '') || null;
      const cru = limpo.replace(COMBINADO, '').trim() || limpo;
      const erro = semMarcaInterna([rod?.transcricao.resultado ?? raiz.resultado, ...(rod?.transcricao.outros ?? [])].join('\n'));
      limite = falhou && !!rod?.limite && !rod.avisoCorrecao;
      const juiz = this.o.conferirAcao;
      if (cru && juiz && rod && !parado && !falhou && !convidado && !m.meta.correcaoAcao && !pedido.meta.acaoCorrigida && !naoSaiu.length && (direta || pedido.meta.daCall)) {
        const localizar = this.o.arquivoDoBot;
        conferir = () => conferirAcao(juiz, cru, rod.transcricao, curso.provas ?? [], localizar && (a => localizar(nome, a)));
        // A voz só entrega ao agente o que pede trabalho. Resposta sem nenhuma ação pode ser só promessa.
        if (voz && direta && !curso.passado && !rod.transcricao.ferramentas.length && !curso.provas?.length && !filhos.length && !curso.solto && raiz.status !== 'perguntar') {
          const acao = conferir;
          conferir = async () => await conferirPromessa(juiz, todos.map(x => x.texto).join('\n'), cru) ?? await acao();
        }
      }
      const respondeu = parado ? 'Parei. O que já estava pronto continua guardado.' : falhou ? rod?.avisoCorrecao ?? erroSimples(erro, rod?.rodada.motor, limite) : cru;
      const falas = curso.falas.filter((f) => f !== cru && !cru.startsWith(f));
      fim = {
        texto: respondeu,
        estado: parado ? 'parada' : falhou ? 'falhou' : 'feita',
        meta: {
          status: desisto ? 'continuar' : raiz.status,
          ...(respostaNova ? { respostaNova } : {}),
          ...(desisto ? { naoSaiu: true } : {}),
          ...(falas.length && curso.usou ? { falas } : {}),
          ...(curso.perguntas.length && !parado && !falhou ? { perguntas: curso.perguntas } : {}),
          ...(curso.guardou.length ? { guardou: curso.guardou } : {}),
          ...(curso.aprendeu.length ? { aprendeu: curso.aprendeu } : {}),
          ...(curso.mudancas.length ? { mudancas: curso.mudancas } : {}),
          ...(curso.partes.length ? { partes: curso.partes } : {}),
          ...(curso.mostras.length ? { mostras: curso.mostras } : {}),
          ...(voz && combinado ? { combinado } : {}),
          ...(falhou && !parado ? { erro: erro.slice(0, 600) } : {}),
          ...(rod?.sessao ? { sessao: { ...rod.sessao, em, seq: Math.max(antes?.seq ?? 0, todos.at(-1)!.seq) } } : {}),
          ...(prova ? { prova } : {}),
          ...(raiz.desbloqueia ? { desbloqueia: raiz.desbloqueia } : {}),
          ...(rod?.conferencia.prova?.length ? { gravado: rod.conferencia.prova } : {}),
          ...(raiz.status === 'bloqueado' && rod?.conferencia.falta.length ? { falta: rod.conferencia.falta } : {}),
          ...(rod?.transcricao.arquivosEscritos.length ? { arquivos: rod.transcricao.arquivosEscritos.slice(-20) } : {}),
          ...(rod?.transcricao.ferramentas.length ? { passos: rod.transcricao.ferramentas.slice(-60).map(passoDaFerramenta) } : {}),
          ...(rod?.transcricao.tokens ? { tokens: rod.transcricao.tokens.entrada + rod.transcricao.tokens.saida } : {}),
          ...(rod ? { motor: rod.rodada.motor, rodada: rod.rodada.id, segundos: Math.round((Date.now() - Date.parse(em)) / 1000) } : {}),
          ...(filhos.length ? { filhos } : {}),
          ...(curso.solto ? { ajuda: curso.ajuda } : {}),
          ...(curso.solto?.pesquisa ? { pediuSintese: true } : {}),
          ...(raiz.recusados.length ? { recusados: raiz.recusados } : {}),
        },
      };
    } catch (err) {
      const e = (err as Error).message;
      limite = CHEGOU_NO_LIMITE.test(e) && !e.includes('limite do mês');
      fim = e === PARADO ? { texto: 'Parei.', estado: 'parada', meta: {} } : { texto: erroSimples(e), estado: 'falhou', meta: { erro: e.slice(0, 600) } };
    } finally {
      if (curso.fala) {
        if (curso.ferramentas?.size) {
          // Uma fala nova precisa dos comprovantes da anterior. Outra ligação tem vida própria.
          const pendentes = Promise.allSettled(curso.ferramentas.values());
          if (curso.vida && !curso.fundoDesde) await Promise.race([pendentes, aborted(curso.vida, curso)]);
          else await pendentes;
        }
        this.falas.delete(m.id);
      } else this.agora.delete(nome);
    }
    if (acabou()) fim = { texto: '', estado: 'parada', meta: { ...fim.meta, combinado: null } };
    if (curso.fala && curso.provas?.length) {
      fim.meta.comprovantes = curso.provas;
      await this.o.store.mudarMensagem(String(m.meta.pedido), { meta: { comprovantes: curso.provas } });
    }
    if (limite && fim!.estado === 'falhou' && (podeEsperar || voz) && !curso.parar && this.podeSeguir(nome, Date.parse(m.criadoEm))) {
      const volta = this.o.volta?.();
      const ate = volta ?? (this.o.agora?.() ?? Date.now()) + (this.o.intervaloLimiteMs ?? 900_000);
      const aviso = this.avisoDoCodex(ate, volta ? oferecer : undefined, podeEsperar);
      Object.assign(fim.meta, aviso.meta);
      fim.texto = volta ? aviso.texto : 'O Codex atingiu o limite e ainda não informou a hora da volta.';
      if (podeEsperar) {
        fim!.meta.esperaAte = ate;
        const anteriores = Array.isArray(m.meta.anteriores) ? m.meta.anteriores : [];
        const passos = Array.isArray(fim!.meta.passos) ? fim!.meta.passos : [];
        fim!.meta.passos = [...anteriores, ...passos].slice(-60);
      }
    }
    if (curso.conferindo && fim.estado === 'feita' && fim.meta.status === 'pronto' && !naoSaiu.length && !curso.solto
      && !curso.perguntas.length && !curso.mostras.length && !fim.meta.arquivos && semNovidade(fim.texto)) {
      const silenciosa = await this.o.store.mudarMensagem(m.id, { estado: 'parada', texto: '', meta: { semNovidade: true } });
      this.fecharVez(silenciosa ?? { ...m, estado: 'parada' });
      return;
    }
    const pronta = await this.o.store.mudarMensagem(m.id, fim!);
    marca('entrega');
    if (fim!.meta.esperaAte) this.agendar();
    this.contar(m);
    this.fecharVez(pronta ?? { ...m, estado: 'parada' });
    if (pronta?.estado === 'feita' && conferir && !curso.parar) {
      // A conferência só pode gerar outra mensagem. Não segure a resposta nem a vaga do bot.
      const controle = this.ligacoes.get(m.id);
      const depois = conferir;
      const verificar = () => {
        if (this.fechado || controle?.sinal?.aborted || !this.podeSeguir(nome, Date.parse(m.criadoEm))) return;
        void depois().then(aviso => aviso ? this.corrigirAcao(nome, m, aviso, controle) : aprender?.())
          .catch(() => console.error('[conversas] Não consegui enfileirar a correção da resposta.'));
      };
      if (voz) setImmediate(verificar); else verificar();
    } else if (pronta?.estado === 'feita' && !curso.parar) aprender?.();
    if (curso.solto) { this.acompanhar(nome, m, curso); if (curso.parar) curso.solto.parar(); }
    if (naoSaiu.length && !curso.parar && !fim!.meta.naoSaiu && !acabou()) await this.refazer(nome, m, naoSaiu);
    const canal = await this.o.store.canal(m.canal);
    if (pronta && canal && !acabou()) this.o.aoResponder?.(canal, pronta);
  }

  private readonly corrigindo = new Set<string>();

  private async donoVoltou(pedido: MensagemCasa, m: MensagemCasa): Promise<boolean> {
    // O cartão da resposta pode nascer antes do último pedaço do próprio pedido.
    const juntos = new Set(Array.isArray(m.meta.juntos) ? m.meta.juntos : []);
    let antes: number | undefined;
    for (;;) {
      const pagina = await this.o.store.mensagens(m.canal, { fio: m.fio ?? undefined, antes, limite: 60 });
      if (pagina.some(x => x.seq > pedido.seq && dele(x) && !juntos.has(x.id))) return true;
      if (pagina.length < 60 || pagina[0]!.seq <= pedido.seq) return false;
      antes = pagina[0]!.seq;
    }
  }

  /** O que a correção responde, e o que voltar do trabalho que ela passou, é dito na ligação. */
  private readonly correcaoNaVoz = new Map<string, (texto: string) => void>();
  private falarCorrecao(id: string, falar: (texto: string) => void): void {
    this.correcaoNaVoz.set(id, falar);
    this.aoFechar.set(id, pronta => {
      if (pronta.estado === 'feita') falar(pronta.texto);
      else if (pronta.estado === 'falhou' && pronta.meta.pesquisa) falar('Não consegui concluir a pesquisa.');
      if (!this.soltos.has(id)) setImmediate(() => { if (!this.soltos.has(id)) this.correcaoNaVoz.delete(id); });
    });
  }

  private async corrigirAcao(nome: string, m: MensagemCasa, instrucao: string, controle?: ControleDaLigacao & { corrigir?(bot: string, texto: string): void }): Promise<void> {
    const id = String(m.meta.pedido);
    if (this.fechado || this.corrigindo.has(id) || m.meta.correcaoAcao || !this.podeSeguir(nome, Date.parse(m.criadoEm))) return;
    this.corrigindo.add(id);
    try {
      const pedido = await this.o.store.mensagem(id);
      if (!pedido || pedido.meta.acaoCorrigida || pedido.meta.acaoDivergente || controle?.sinal?.aborted) return;
      if (await this.donoVoltou(pedido, m)) {
        await this.o.store.mudarMensagem(id, { meta: { acaoDivergente: true } });
        return;
      }
      if (this.fechado || controle?.sinal?.aborted || !this.podeSeguir(nome, Date.parse(m.criadoEm))) return;
      await this.o.store.mudarMensagem(id, { meta: { acaoCorrigida: true } });
      const r = await this.o.store.criarMensagem({ canal: m.canal, autor: nome, texto: '', fio: m.fio, estado: 'fila',
        meta: { pedido: id, juntos: m.meta.juntos, instrucao, correcaoAcao: true, elo: Number(m.meta.elo ?? 0), refaz: true } });
      if (controle?.corrigir) this.falarCorrecao(r.id, texto => controle.corrigir?.(nome, texto));
      void this.andarFila(nome);
    } finally { this.corrigindo.delete(id); }
  }

  /** Trabalho que ele disse que passou e o código recusou: ele fica sabendo já, uma vez, para passar certo ou fazer. */
  private async refazer(nome: string, m: MensagemCasa, motivos: string[]): Promise<void> {
    if (this.fechado || !this.podeSeguir(nome, Date.parse(m.criadoEm))) return;
    const fecho = `Parte do trabalho que você passou na sua última resposta não chegou a ninguém:\n${motivos.slice(0, 12).map((x) => `- ${x}`).join('\n')}\nO Joel acha que já começou. Conserte agora: passe de novo só o que não saiu, com o bloco certo e um bot da sua lista, ou faça você. O que não está nesta lista saiu: não passe de novo. Depois diga ao Joel, em uma ou duas frases, com quem ficou, sem repetir o resto.`;
    await this.o.store.criarMensagem({ canal: m.canal, autor: nome, texto: '', fio: m.fio, estado: 'fila', meta: { pedido: m.meta.pedido, correcaoAcao: m.meta.correcaoAcao, fecho: fecho + ' ' + seJaFeito, refaz: true, elo: Number(m.meta.elo ?? 0) + 1 } });
    void this.andarFila(nome);
  }

  /** O bot já respondeu e está livre; quando o que ele passou voltar, ele fecha com o resultado numa mensagem nova. */
  private acompanhar(nome: string, m: MensagemCasa, curso: EmCurso): void {
    curso.entregue = true;
    this.soltos.set(m.id, { bot: nome, curso });
    const falar = this.correcaoNaVoz.get(m.id);
    this.correcaoNaVoz.delete(m.id);
    void this.salvarAjuda(curso);
    void curso.solto!.fim.then(async ({ fecho, parado, filhos, rodadas }) => {
      this.soltos.delete(m.id);
      if (this.fechado) return;
      for (const a of curso.ajuda) if (a.estado === 'trabalhando') a.estado = 'parou';
      const deles = filhosDe({ filhos });
      await this.salvarAjuda(curso, { ...(deles.length ? { filhos: deles } : {}), ...(parado ? { status: 'continuar' } : {}) });
      if (curso.fala && !curso.solto?.pesquisa) return; // As outras entregas entram individualmente pelo aoPassar.
      if (!fecho || !this.bot(nome) || !this.podeSeguir(nome, Date.parse(m.criadoEm))) return;
      const r = await this.o.store.criarMensagem({ canal: m.canal, autor: nome, texto: '', fio: m.fio, estado: 'fila',
        meta: { pedido: m.meta.pedido, correcaoAcao: m.meta.correcaoAcao, fecho, elo: Number(m.meta.elo ?? 0) + 1,
          ...(curso.solto?.pesquisa ? { pesquisa: true, rodadas, juntos: m.meta.juntos } : {}) } });
      if (!m.meta.correcaoAcao) this.contar(r);
      if (falar) this.falarCorrecao(r.id, falar);
      else if (curso.fala && curso.resultado) this.falarCorrecao(r.id, texto => {
        if (!curso.vida?.aborted && !curso.fala?.signal.aborted && !curso.parar) curso.resultado?.(texto);
      });
      void this.andarFila(nome);
    }).catch((err: Error) => { this.soltos.delete(m.id); if (!this.fechado) console.error(`[conversas] volta do ${nome}: ${err.message}`); });
  }
  /** Uma gravação por vez: a última é sempre a mais nova. */
  private gravando: Promise<unknown> = Promise.resolve();
  private salvarAjuda(c: EmCurso, meta: Record<string, unknown> = {}): Promise<unknown> {
    this.gravando = this.gravando.then(async () => { if (this.fechado) return; await this.o.store.mudarMensagem(c.id, { meta: { ...meta, ajuda: c.ajuda } }); this.contar(c); }).catch((err: Error) => { if (!this.fechado) console.error(`[conversas] ajuda: ${err.message}`); });
    return this.gravando;
  }

  private fecharVez(m: MensagemCasa | null): void { if (!m) return; this.aoFechar.get(m.id)?.(m); this.aoFechar.delete(m.id); }

  /** A sessão em que este bot parou nesta conversa (ou neste fio), se ainda serve. Resposta a convidado nunca conta. */
  private sessaoDe(historico: MensagemCasa[], m: MensagemCasa, bot: string) {
    const ultima = historico.findLast((x) => x.autor === bot && x.id !== m.id && x.meta.sessao);
    const s = ultima?.meta.sessao as { id?: string; motor?: string; em?: string; seq?: number } | undefined;
    // O programa ou a ficha dele mudou depois: a sessão velha ainda acredita no que não dava. Começa outra, com a conversa escrita.
    if (s?.em && Date.parse(s.em) < (this.o.mudouEm?.(bot) ?? 0)) return null;
    return s?.id && s.motor && s.em && s.seq !== undefined ? { id: s.id, motor: s.motor, em: s.em, seq: s.seq, dela: ultima!.id } : null;
  }

  /** Um bot passou trabalho a outro no meio da resposta: quem conversa vê com quem está. */
  private aoPassar(raiz: string, c: EmCurso, p: Parameters<NonNullable<DaConversa['aoPassar']>>[0]): void {
    if (p.fim) p = { ...p, fim: { ...p.fim, texto: semMarcaInterna(p.fim.texto) } };
    const antes = c.ajuda.find((a) => a.id === p.id);
    const a: Ajuda = antes ?? { id: p.id, de: p.de, bot: p.para, pesquisa: p.pesquisa, objetivo: p.objetivo.slice(0, 300), estado: 'trabalhando', desde: new Date().toISOString() };
    if (p.pesquisa && p.fim) this.o.leuDeFora?.(raiz);
    if (!antes) c.ajuda.push(a);
    if (p.fim && !p.pesquisa && c.fala && p.fim.texto.trim() && p.fim.texto !== PARADO_PELO_JOEL) {
      const { texto, status } = p.fim;
      void this.entregarMini(c, p.para, texto, status).catch(() => {
        // Se a mensagem avulsa falhar, preserve a entrega inteira na resposta que a originou.
        a.texto = texto;
        void this.salvarAjuda(c);
        if (!this.fechado) console.error('[conversas] Não consegui guardar a entrega do mini agente.');
      });
    }
    if (p.fim && !p.pesquisa && !c.fala && c.canal.startsWith('grupo:') && p.fim.texto.trim() && p.fim.texto !== PARADO_PELO_JOEL) void this.dizer(c.canal, p.para, p.fim.texto.trim(), { status: p.fim.status, trabalhoDe: p.de, objetivo: p.objetivo.slice(0, 300) }, c.fio).catch(() => undefined);
    if (p.fim) { a.estado = p.fim.status === 'pronto' ? 'feito' : 'parou'; a.texto = p.fim.texto.slice(0, 600); a.ferramenta = null; }
    if (c.entregue) void this.salvarAjuda(c); else this.contarVivo(raiz, c, { ferramenta: null, texto: null, desde: a.desde, chamadas: 0 });
  }
  private async entregarMini(c: EmCurso, bot: string, texto: string, status: string | null) {
    const { prova, desbloqueia } = lerBlocoFinal(texto);
    const entrega = textoDaConversa(texto);
    if (!entrega) return;
    const m = await this.dizer(c.canal, bot, entrega, { pedido: c.pedido, status, mini: c.id, desligou: c.vida?.aborted, prova, desbloqueia }, c.fio);
    const canal = await this.o.store.canal(c.canal);
    if (canal) this.o.aoResponder?.(canal, m);
    if (c.vida?.aborted || c.parar || !c.resultado) return;
    // A voz recebe a entrega e conta com as palavras dela. O texto inteiro já está no painel.
    if (entrega.trim()) c.resultado(`${nomeDoBot(bot)} entregou:\n${entrega.trim()}`);
  }

  private contarVivo(bot: string, c: EmCurso, v: { ferramenta: string | null; texto: string | null; desde: string; chamadas: number }): void {
    if (c.conferindo) return;
    this.o.eventos.emitir({ tipo: 'vivo', canal: c.canal, id: c.id, bot, ferramenta: v.ferramenta,
      texto: v.texto ? textoDaConversa(v.texto) : null, desde: v.desde, chamadas: v.chamadas, rascunho: c.rascunho, falas: c.falas, ajuda: c.ajuda, mostras: c.mostras });
  }
  /** O que a tela mostra de quem está respondendo, para quem abre a conversa no meio. */
  emCurso(bot: string): { rascunho?: string; canal: string; id: string; falas: string[]; ajuda: Ajuda[]; mostras: Mostra[] } | null { const c = this.curso(bot); return c ? { canal: c.canal, id: c.id, rascunho: c.conferindo ? undefined : c.rascunho, falas: c.falas, ajuda: c.ajuda, mostras: c.mostras } : null; }
  /** No meio do trabalho, o bot mostra o que já dá para ver. Quem está ajudando mostra na conversa de quem pediu. Devolve o canal, ou null se ninguém está vendo. */
  async mostrar(bot: string, texto: string, arquivos: string[], destino?: 'atual' | 'privado', tarefaId?: string): Promise<string | null> {
    const ajuda = (x: EmCurso) => x.ajuda.some(a => a.bot === bot && a.estado === 'trabalhando' && (!tarefaId || a.id === tarefaId));
    const solto = [...this.soltos.values()].find(x => ajuda(x.curso));
    const pedido = solto ? undefined : [...this.agora].find(([, x]) => ajuda(x));
    const dono = solto ? undefined : pedido?.[0] ?? bot;
    const c = solto?.curso ?? pedido?.[1] ?? this.curso(bot);
    if (!c || c.pessoaId) return null;
    const mostra = { bot, texto, arquivos, em: new Date().toISOString(), ...(destino ? { print: true } : {}) };
    if (destino) {
      if (c.parar || dono !== bot) return null;
      const direto = `bot:${bot}`;
      if (destino === 'privado' && c.canal !== direto) {
        await this.dizer(direto, bot, texto, { mostras: [mostra] });
        return direto;
      }
      if (!await this.o.store.mudarMensagem(c.id, { meta: { mostras: [...c.mostras, mostra] } })) return null;
    }
    c.mostras.push(mostra);
    if (solto) await this.salvarAjuda(c, { mostras: c.mostras });
    else this.contarVivo(dono!, c, { ferramenta: null, texto: null, desde: new Date().toISOString(), chamadas: 0 });
    return c.canal;
  }
  /** O bot guardou algo na memória: aparece embaixo da resposta, com desfazer. */
  guardou(bot: string, memoria: { id: string; texto: string }): void { this.curso(bot)?.guardou.push(memoria); }
  /** Aprendeu com uma correção: aparece embaixo da resposta, com desfazer. */
  aprendeu(bot: string, m: { id: string; texto: string }): void { this.curso(bot)?.aprendeu.push(m); }
  /** A resposta que o Joel está corrigindo agora: a última deste bot nesta conversa. */
  async corrigida(bot: string): Promise<MensagemCasa | null> {
    const c = this.curso(bot); if (!c) return null;
    const l = await this.o.store.mensagens(c.canal, { limite: 40, ...(c.fio ? { fio: c.fio } : {}) });
    return l.reverse().find((m) => m.autor === bot && m.id !== c.id && m.estado === 'feita' && !!m.texto) ?? null;
  }
  /** O bot fechou a resposta com perguntas de tocar. false = ele não está numa conversa. */
  /** O principal mudou o time no meio da resposta: aparece embaixo dela, com desfazer. false = ninguém está vendo. */
  mudou(bot: string, m: { id: string; texto: string }): boolean { const c = this.curso(bot); c?.mudancas.push(m); return !!c; }
  /** A outra IA fez uma parte: o crédito fica nos detalhes. */
  parte(bot: string, p: { motor: string; tipo: string }): void { this.curso(bot)?.partes.push(p); }
  /** O que o bot disse por último nesta conversa, antes do pedido de agora: é a isso que um "sim, pode" responde. */
  async falaAntes(bot: string, tela = false) {
    const c = this.curso(bot);
    const anteriores: string[] = [];
    let proposta = '';
    const inicio = c ? this.ligacoes.get(c.id)?.desde ?? 0 : 0;
    if (c?.inicioPedido) {
      let antes = c.inicioPedido;
      const corte = Date.now() - 10 * 60_000;
      do {
        const l = await this.o.store.mensagens(c.canal, { antes, limite: 40, ...(c.fio ? { fio: c.fio } : {}) });
        for (const m of l.reverse()) {
          if (tela && Date.parse(m.criadoEm) < corte) return { proposta, anteriores };
          if (!proposta && m.seq >= inicio && m.autor === bot && m.estado === 'feita') proposta = m.texto;
          if (tela && dele(m)) anteriores.unshift(m.texto);
          if (anteriores.length === 4) return { proposta, anteriores };
          antes = m.seq;
        }
        if (l.length < 40) break;
      } while (tela);
    }
    return { proposta, anteriores };
  }
  /** As palavras do Joel no pedido que este bot responde agora. Vazio quando quem pediu foi outro bot, um gatilho ou o programa. */
  pedidoDele(bot: string): string { return this.curso(bot)?.dele ?? ''; }
  /** O Joel falou com outro, que passou a palavra a este bot: ele comenta, mas não mexe na ligação nem no time por conta disso. */
  passado(bot: string): boolean { return this.curso(bot)?.passado === true; }
  /** Em que conversa este bot está respondendo agora. */
  fioAtual(bot: string): string | null { return this.curso(bot)?.fio ?? null; }
  ondeEsta(bot: string): string | null { return this.curso(bot)?.canal ?? null; }
  perguntou(bot: string, perguntas: Pergunta[]): boolean { const c = this.curso(bot); if (c) c.perguntas = perguntas; return !!c; }

  /** A pessoa tocou nas respostas: vira a mensagem dela, uma vez só. */
  async responderPerguntas(id: string, respostas: string[]): Promise<void> {
    const m = await this.o.store.mensagem(id);
    const ps = (m?.meta.perguntas ?? []) as Pergunta[];
    if (!m || !ps.length) throw new Error('essa pergunta não existe mais');
    if (m.meta.respondida) throw new Error('você já respondeu');
    const dadas = ps.map((_, i) => String(respostas[i] ?? '').replace(/\s+/g, ' ').trim().slice(0, 1000));
    if (!dadas.some(Boolean)) throw new Error('escolha uma resposta');
    await this.o.store.mudarMensagem(id, { meta: { respondida: dadas } });
    this.contar(m);
    const texto = ps.length === 1 ? dadas[0]! : ps.map((p, i) => (dadas[i] ? `${p.pergunta} ${dadas[i]}` : '')).filter(Boolean).join('\n');
    await this.enviar(m.canal, { texto, fio: m.fio, para: [m.autor], digitou: true });
  }

  private async responderNight(pedido: MensagemCasa): Promise<void> {
    const m = await this.o.store.criarMensagem({ canal: CANAL_NIGHT, autor: CANAL_NIGHT, texto: '', fio: pedido.fio, estado: 'trabalhando', meta: { pedido: pedido.id } });
    this.contar(m);
    const fechar = async (id: string, texto: string, estado: 'feita' | 'falhou') => {
      const p = await this.o.store.mudarMensagem(id, { texto, estado });
      this.contar(m);
      const canal = await this.o.store.canal(CANAL_NIGHT);
      if (p && canal) this.o.aoResponder?.(canal, p);
    };
    try {
      if (!this.o.night) throw new Error('o DarkLune não está ligado nesta janela');
      const r = await this.o.night(this.pedidoComAnexos(pedido));
      await fechar(m.id, r.texto, 'feita');
      if (r.depois) {
        const t = await this.o.store.criarMensagem({ canal: CANAL_NIGHT, autor: CANAL_NIGHT, texto: '', fio: pedido.fio, estado: 'trabalhando', meta: { pedido: pedido.id } });
        this.contar(t);
        await r.depois.then((x) => fechar(t.id, x, 'feita'), (err: Error) => fechar(t.id, `Falhou: ${err.message}`, 'falhou'));
      }
    } catch (err) {
      await fechar(m.id, `Não consegui responder: ${(err as Error).message}`, 'falhou').catch(() => undefined);
    }
  }

  private pedidoComAnexos(m: MensagemCasa): string {
    if (!m.anexos.length || !this.o.caminhoDoAnexo) return m.texto;
    const lista = m.anexos.map((a) => `- ${a.nome}: ${this.o.caminhoDoAnexo!(a)}`).join('\n');
    return `${m.texto || 'Veja o que mandei.'}\n\nArquivos que o Joel mandou junto (abra com a ferramenta de ler):\n${lista}`;
  }
  private imagens(m: MensagemCasa): string[] {
    return this.o.caminhoDoAnexo ? m.anexos.filter((a) => /^image\/(png|jpeg|webp|gif)$/.test(a.tipo)).map((a) => this.o.caminhoDoAnexo!(a)) : [];
  }

  /** As últimas mensagens antes do pedido, da mais velha para a mais nova, até caber. */
  private contexto(historico: MensagemCasa[], canal: Canal, pedido: MensagemCasa, bot: string, desde?: { em: string; seq: number; dela: string }): string | undefined {
    const todas = historico.slice(-40)
      .filter((m) => (canal.id !== 'grupo:voz:ligacoes' || m.seq >= Number(pedido.meta.desdeCall ?? 0)) && m.seq < pedido.seq && m.texto && m.meta.trabalhoDe !== bot && m.estado !== 'fila' && m.estado !== 'trabalhando')
      // Na mesma sessão ele já sabe o que veio antes: vai só o que apareceu depois e não foi para ele.
      .filter((m) => !desde || (m.autor !== bot && m.meta.mudanca !== desde.dela && (m.seq > desde.seq || (m.autor !== VOCE && m.mudouEm > desde.em))));
    const linhas: string[] = [];
    let total = 0;
    for (const m of todas.reverse()) {
      const quem = m.autor === VOCE ? (typeof m.meta.pessoa === 'string' ? `${m.meta.pessoa} (convidado)` : 'Joel') : m.autor === bot ? `${bot} (você)` : m.autor;
      const l = `${quem}: ${m.texto.length > 2500 ? `${m.texto.slice(0, 2500)}...` : m.texto}${m.anexos.length ? ` [arquivos: ${m.anexos.map((a) => a.nome).join(', ')}]` : ''}`;
      if (total + l.length > CONTEXTO_LETRAS) break;
      total += l.length;
      linhas.unshift(l);
    }
    const convidado = typeof pedido.meta.pessoa === 'string' ? `Quem escreveu este pedido foi ${pedido.meta.pessoa}, que o Joel convidou para este grupo. Responda a essa pessoa pelo nome dela, só com o que está nesta conversa e na sua pasta. Se ela pedir algo que só o Joel decide (dinheiro, publicar, mudar um bot), diga que é com ele.\n` : '';
    const fora = [...this.soltos.values()].filter((x) => x.bot === bot && x.curso.canal === canal.id).flatMap((x) => x.curso.ajuda.filter((a) => a.estado === 'trabalhando'));
    const andando = fora.length ? `Trabalho que você passou e ainda não voltou (volta sozinho: não refaça nem peça de novo):\n${fora.map((a) => `- ${a.bot}: ${a.objetivo.slice(0, 200)}`).join('\n')}\n` : '';
    const cabeca = andando + convidado + (canal.tipo === 'grupo' ? `Grupo "${canal.nome}"${canal.topico ? ` (${canal.topico})` : ''}, com ${canal.bots.join(', ')}.\n` : '');
    if (desde) return linhas.length || andando ? `${andando}${linhas.length ? `O que apareceu na conversa desde a sua última resposta:\n${linhas.join('\n')}` : ''}` : undefined;
    return cabeca || linhas.length ? `${cabeca}Conversa até aqui:\n${linhas.join('\n') || '(começou agora)'}` : undefined;
  }

  /** O runner avisa cada passo do bot: vira o "trabalhando" da mensagem dele. */
  aoVivo(v: AoVivo): void {
    for (const { bot, curso } of this.soltos.values()) {
      const frente = curso.ajuda.find(a => a.pesquisa && a.id === v.tarefaId && a.estado === 'trabalhando');
      if (!frente) continue;
      frente.ferramenta = v.ferramenta;
      this.contarVivo(bot, curso, { ferramenta: v.ferramenta, texto: null, desde: frente.desde, chamadas: v.chamadas });
      return;
    }
    if (v.frentePropria) return;
    const c = this.agora.get(v.bot);
    if (c) {
      if ((c.parar || c.controle?.signal.aborted) && v.parcial !== '') return;
      if (v.parcial !== undefined) {
        const texto = rascunhoDaConversa(v.parcial);
        if (texto === (c.rascunho ?? '') || (v.parcial && !texto.startsWith(c.rascunho ?? ''))) return;
        if (texto && !c.rascunho) marca('primeiroTexto');
        c.rascunho = texto;
      } else if (!v.chamadas && !v.comecou && !v.texto) c.rascunho = undefined;
      if (v.chamadas) c.usou = true;
      const fala = v.volta === 0 && v.comecou ? textoDaConversa(v.comecou) : '';
      if (fala && fala !== c.falas.at(-1) && fala.length) { c.falas.push(fala.slice(0, 600)); if (c.falas.length > 12) c.falas.splice(1, 1); }
      this.contarVivo(v.bot, c, v);
      return;
    }
    for (const [raiz, x] of this.agora) {
      const a = x.ajuda.find((y) => y.bot === v.bot && y.estado === 'trabalhando');
      if (a) { a.ferramenta = v.ferramenta; this.contarVivo(raiz, x, { ferramenta: null, texto: null, desde: a.desde, chamadas: 0 }); return; }
    }
  }

  /** Para já; se a resposta ainda se preparava para começar, ela nem começa. */
  private pararResposta(bot: string, c: EmCurso): string {
    c.parar = true;
    c.controle?.abort();
    c.solto?.parar();
    return `Parei o ${bot}.`;
  }

  /** Para uma resposta: na fila, sai da fila; trabalhando, para o bot. */
  async pararMensagem(id: string): Promise<string> {
    const m = await this.o.store.mensagem(id);
    if (!m) return 'Essa mensagem não existe.';
    if (m.meta.esperaAte && !m.meta.seguiu) {
      await this.o.store.mudarMensagem(id, { estado: 'parada', texto: 'Parei.', meta: { seguiu: true } });
      this.contar(m);
      return 'Tirei da fila.';
    }
    if (m.estado === 'fila') {
      this.fecharVez(await this.o.store.mudarMensagem(id, { estado: 'parada', texto: 'Tirada da fila.' }));
      this.contar(m);
      return 'Tirei da fila.';
    }
    const solto = this.soltos.get(id);
    if (solto) { solto.curso.solto!.parar(); return 'Parei quem estava com o trabalho.'; }
    const curso = m.meta.fala ? this.falas.get(id)?.[1] : this.agora.get(m.autor);
    if (curso?.fundoDesde) { curso.parar = true; curso.fala!.abort(); return 'Parei o pedido.'; }
    if (m.estado === 'trabalhando' && curso?.id === id) return this.pararResposta(m.autor, curso);
    return 'Essa resposta já terminou.';
  }

  /** Muda o pedido no meio, sem perder o que já foi feito. */
  async mudarNoMeio(id: string, nota: string): Promise<string> {
    const m = await this.o.store.mensagem(id);
    const curso = m && this.agora.get(m.autor);
    if (!m || curso?.id !== id || curso.parar || !this.o.time.rodando().includes(m.autor)) return 'Essa resposta já terminou. Mande uma mensagem nova.';
    const texto = nota.trim();
    if (!texto) return 'Escreva o que muda.';
    const nova = await this.o.store.criarMensagem({ canal: m.canal, autor: VOCE, texto, fio: m.fio, meta: { mudanca: id, digitou: true } });
    this.contar(nova);
    if (curso.parar || curso.controle?.signal.aborted) return 'A resposta foi parada.';
    if (this.agora.get(m.autor)?.id !== id || !this.o.time.rodando().includes(m.autor)) {
      await this.porNaFila(m.autor, nova);
      return 'A resposta terminou. A mudança entrou na fila.';
    }
    curso.dele = `${curso.dele ?? ''}\n${texto}`;
    return this.o.time.mudarRota(m.autor, texto);
  }

  /** Segue de onde parou uma resposta que falhou, foi parada ou não terminou. */
  async deNovo(id: string): Promise<string> {
    const m = await this.o.store.mensagem(id);
    const inacabada = m?.estado === 'feita' && (m.meta.status === 'continuar' || m.meta.status === 'bloqueado');
    if (!m || (m.estado !== 'falhou' && m.estado !== 'parada' && !inacabada)) return 'Só dá para tentar de novo o que falhou ou parou.';
    const pedido = await this.o.store.mensagem(String(m.meta.pedido ?? ''));
    if (!pedido) return 'Não achei a mensagem original. Escreva de novo.';
    if (this.pausado(m.autor)) this.retomarBots([m.autor]);
    if (m.meta.esperaAte && this.podeSeguir(m.autor, Date.parse(m.criadoEm))) { await this.seguirEspera(m); return 'Continuando.'; }
    if (m.autor === CANAL_NIGHT) { void this.responderNight(pedido); return 'Tentando de novo.'; }
    if (!this.bot(m.autor)) return `O bot ${m.autor} não existe mais.`;
    await this.o.store.mudarMensagem(id, { meta: { seguiu: true } });
    this.contar(m);
    await this.porNaFila(m.autor, pedido, m);
    return 'Continuando.';
  }

  /** Reação do Joel. 👎 num bot vira lição para ele não repetir (quem ouve decide). */
  async reagir(id: string, emoji: string): Promise<MensagemCasa | null> {
    if (!EMOJIS.has(emoji)) throw new Error('reação desconhecida');
    const m = await this.o.store.mensagem(id);
    if (!m) return null;
    const tem = m.reacoes.some((r) => r.emoji === emoji && r.quem === VOCE);
    const reacoes = tem ? m.reacoes.filter((r) => !(r.emoji === emoji && r.quem === VOCE)) : [...m.reacoes, { emoji, quem: VOCE }];
    const n = await this.o.store.mudarMensagem(id, { reacoes });
    this.contar(m);
    return n;
  }
}
