// Conversas com os bots: uma própria com cada bot, uma com o DarkLune e grupos com vários. Cada mensagem fica no banco;
// a de um bot nasce na fila, aparece trabalhando com o passo de agora e fecha com o texto dele.
//
// - Quem responde num grupo: quem foi chamado com @; num fio, quem já fala nele; senão a escolha por palavras do papel
//   de cada bot e, na dúvida, um modelo pequeno. Escolher quem responde nunca dá permissão a ninguém.
// - Um bot faz uma coisa por vez: o resto espera na fila, na ordem. Ao abrir o DarkLune, o que estava no meio fica
//   parado com "tentar de novo"; nada recomeça sozinho.

import { apelidoDoPrincipal, ID_PRINCIPAL, nomeDoBot } from '../core/nome.ts';
import { ordemDeParar, type OrdemDeParar } from '../bots/intencao.ts';
import path from 'node:path';
import type { AoVivo } from '../bots/runner.ts';
import type { Bot } from '../bots/registry.ts';
import { PARADO_PELO_JOEL, type DaConversa, type RelatorioDoPedido, type Trabalho, type TrabalhoSolto } from '../bots/orquestra.ts';
import { semBlocos } from '../bots/mensagens.ts';
import { CHEGOU_NO_LIMITE, type SessaoDoBot } from '../bots/runner.ts';
import { pareceCorrecao } from '../bots/regras-do-dono.ts';
import type { Aprovacoes } from './aprovacoes.ts';
import type { Ajuda, Mostra, Eventos } from './eventos.ts';
import type { Anexo, Canal, CasaStore, MensagemCasa } from './store.ts';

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
  executar(nome: string, pedido: string, rotina?: string, dados?: string, existente?: undefined, conversa?: DaConversa): Promise<RelatorioDoPedido>;
  cancelar(nome: string): string;
  mudarRota(nome: string, nota: string): string;
  /** Para o time inteiro, inclusive o que ia começar depois. Devolve quem trabalhava. */
  pararTudo?(): string[];
}

export interface OpcoesDasConversas {
  store: CasaStore;
  time: TimeDeBots;
  eventos: Eventos;
  /** A conversa com o DarkLune (o coordenador de sempre). */
  /** O que trabalha fora do time (garimpo, busca, vídeo): para e diz o que parou. */
  pararOutros?: () => Promise<string[]>;
  /** Há rotina, vigia ou gatilho que ainda pode começar sozinho? "Para tudo" não desliga isso, então avisa. */
  sozinhosLigados?: () => Promise<boolean>;
  /** Quando o programa ou a ficha deste bot mudou pela última vez (ms): sessão mais velha que isso não é retomada. */
  mudouEm?: (bot: string) => number;
  /** Bot que saiu do time por erro no arquivo dele: o motivo, para não deixar ninguém falando sozinho. */
  porQueFora?: (bot: string) => string;
  night?: (texto: string) => Promise<{ texto: string; depois?: Promise<string> }>;
  /** Caminho no disco de um anexo guardado. */
  caminhoDoAnexo?: (a: Anexo) => string;
  /** Modelo pequeno que escolhe quem responde quando as palavras não decidem. Recebe os candidatos; devolve nomes. */
  escolher?: (texto: string, bots: Bot[]) => Promise<string[]>;
  /** Resposta de bot pronta: aviso e notificação. */
  /** Há trabalho parecido guardado? Uma linha com as fontes, sem modelo. */
  jaExiste?: (texto: string, bot: string, canal: string) => Promise<string | null>;
  /** Ele corrigiu a entrega desta rodada: fica gravado para a leitura do Dr. Lune. */
  aoCorrigir?: (rodada: string, correcao: string) => Promise<void>;
  aoResponder?: (canal: Canal, m: MensagemCasa) => void;
  /** Pedidos de aprovação que esperam: a resposta escrita na conversa também decide. */
  aprovacoes?: Pick<Aprovacoes, 'doBot' | 'decidir'>;
  esperaMs?: number;
  /** Quanto o bot espera por mais uma mensagem antes de começar (quem escreve em pedaços manda um pedido só). */
  juntarMs?: number;
}

/** Uma pergunta com as respostas prontas: a pessoa toca numa em vez de escrever. */
export interface Pergunta { pergunta: string; opcoes: { texto: string; detalhe?: string }[] }

/** O que está acontecendo na resposta que um bot escreve agora. */
interface EmCurso { canal: string; id: string; fio: string | null; pessoaId: string | null; falas: string[]; usou: boolean; ajuda: Ajuda[]; guardou: { id: string; texto: string }[]; perguntas: Pergunta[]; mudancas: { id: string; texto: string }[]; partes: { motor: string; tipo: string }[]; mostras: Mostra[]; aprendeu: { id: string; texto: string }[]; parar?: boolean; solto?: TrabalhoSolto; entregue?: boolean; /** O que a pessoa escreveu ou falou neste pedido. */ dele?: string }

/** Quantas vezes seguidas o trabalho pode voltar, seguir para outro bot e voltar de novo num pedido só. */
const MAX_ELOS = 12;

const PARE = /^(por favor,? )?(para|pare|parar|stop|cancela|cancelar|chega|deixa pra la|esquece)( (ai|tudo|agora|ja|isso|com isso|por favor))*[.! ]*$/;
const SIM = /^(sim|pode|pode sim|pode ir|pode mandar|pode fazer|pode enviar|pode rodar|pode criar|ok|okay|beleza|blz|manda|manda ver|manda bala|vai|vai la|bora|isso|isso ai|aprovo|aprovado|aprovada|aprova|ta aprovado|autorizo|autorizado|confirmo|confirmado|fechado|yes|go|approved)([,! .]+(pode|sim|mandar|manda|ir|ver|tudo|enviar|fazer|rodar|criar|todos|todas))*[.! ]*$/;
const NAO = /^(nao|nao pode|recuso|recusado|negativo|nope|no|nao aprovo|nao manda|nao faz)[.! ]*$/;
/** O que a mensagem diz de um pedido de aprovação: só frase curta e clara decide; o resto é conversa. */
export function decisaoEm(texto: string): 'sim' | 'nao' | null { const t = simples(texto).trim(); return SIM.test(t) ? 'sim' : NAO.test(t) ? 'nao' : null; }

/** O erro nas palavras de quem usa. O original fica nos detalhes. */
export function erroSimples(bruto: string, motor?: string): string {
  const ia = motor === 'codex' ? 'ChatGPT' : 'Claude';
  if (/limite do mês/.test(bruto)) return bruto;
  if (CHEGOU_NO_LIMITE.test(bruto)) return `O seu plano do ${ia} chegou no limite por agora. O que eu já fiz está guardado: toque em Continuar quando ele voltar, ou escolha uma IA de reserva na minha página.`;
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
  const linhas = semBlocos(resposta).split('\n');
  const fora = /^\s*(?:-\s*)?\**(Status|Prova|Checagem \d|Desbloqueia)\**\s*:/i;
  const texto = linhas.filter((l) => !fora.test(l)).map((l) => l.replace(/^\s*\**Resultado\**\s*:\s*\**\s*/i, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return semAbertura(texto) || texto;
}

const filhosDe = (t: Trabalho): { bot: string; status: string | null; texto: string }[] =>
  t.filhos.flatMap((f) => [{ bot: f.bot, status: f.status, texto: f.resultado.slice(0, 600) }, ...filhosDe(f)]);

/** Ele mesmo escreveu ou falou isto (gatilho e rotina também entram como VOCE, com texto de fora). */
const dele = (m: MensagemCasa): boolean => m.autor === VOCE && !m.meta.pessoaId && (m.meta.digitou === true || m.meta.voz === true);

export class Conversas {
  /** Mensagem que cada bot está respondendo agora. */
  private readonly agora = new Map<string, EmCurso>();
  /** Respostas já entregues cujo trabalho passado a outros bots ainda anda, pelo id da mensagem. */
  private readonly soltos = new Map<string, { bot: string; curso: EmCurso }>();
  private readonly processando = new Set<string>();
  /** Alguma resposta sendo escrita ou na fila? */
  ocupada(): boolean { return this.processando.size > 0 || this.agora.size > 0; }
  /** Chegou mensagem enquanto a fila daquele bot fechava: olha de novo antes de ir embora. */
  private readonly chegou = new Set<string>();
  private readonly timers = new Set<NodeJS.Timeout>();
  private fechado = false;
  /** O que estava no meio quando o DarkLune fechou, para retomar. */
  private readonly cortados: string[] = [];

  constructor(private readonly o: OpcoesDasConversas) {}

  /** Cria a conversa do DarkLune e a de cada bot; marca como parado o que ficou no meio quando o DarkLune fechou. */
  async abrir(): Promise<void> {
    await this.o.store.garantirCanal({ id: CANAL_NIGHT, tipo: 'direto', nome: 'DarkLune', bots: [] });
    await this.conversasDosBots();
    // O que foi passado a outros bots parou junto. Tudo isto continua sozinho em retomar(), ou no botão Continuar.
    for (const m of await this.o.store.comAjudaAberta()) { if (Date.now() - Date.parse(m.criadoEm) < 12 * 3_600_000) this.cortados.push(m.id); await this.o.store.mudarMensagem(m.id, { meta: { status: 'continuar', ajuda: (m.meta.ajuda as Ajuda[]).map((a) => (a.estado === 'trabalhando' ? { ...a, estado: 'parou', texto: 'o DarkLune fechou antes de terminar' } : a)) } }); }
    for (const m of await this.o.store.emEstado('trabalhando')) {
      if (!m.meta.instrucao && !m.meta.fecho && Date.now() - Date.parse(m.criadoEm) < 12 * 3_600_000) this.cortados.push(m.id);
      await this.o.store.mudarMensagem(m.id, { estado: 'parada', meta: { motivo: 'o DarkLune fechou antes de terminar' } });
    }
    // O que só esperava a vez não tinha começado: segue na ordem. Pedido velho espera a pessoa dizer que ainda quer.
    for (const m of await this.o.store.emEstado('fila')) {
      // Vez de reunião, entrevista ou ligação: quem esperava a resposta não existe mais.
      if (m.meta.instrucao) { await this.o.store.mudarMensagem(m.id, { estado: 'parada', meta: { motivo: 'o DarkLune fechou no meio' } }); continue; }
      if (Date.now() - Date.parse(m.criadoEm) > 12 * 3_600_000 || !this.bot(m.autor)) await this.o.store.mudarMensagem(m.id, { estado: 'parada', meta: { motivo: 'o DarkLune ficou fechado antes de começar' } });
      else { const t = setTimeout(() => { this.timers.delete(t); void this.andarFila(m.autor); }, this.o.esperaMs ?? 1500); this.timers.add(t); }
    }
  }

  /**
   * O trabalho que o fechamento cortou continua sozinho, uma vez: ninguém precisa voltar para tocar em Continuar. Só o
   * de até 12 horas; cortado de novo, espera a pessoa, para um pedido que derruba o programa não ficar em círculo.
   */
  async retomar(impede: () => Promise<string | null> = async () => null): Promise<number> {
    const l = this.cortados.splice(0); let n = 0;
    for (const id of l) {
      const m = await this.o.store.mensagem(id); if (this.fechado || !m || m.meta.seguiu || m.meta.retomou || !this.bot(m.autor)) continue;
      const pedido = await this.o.store.mensagem(String(m.meta.pedido ?? '')); if (!pedido || await impede()) continue;
      await this.o.store.mudarMensagem(id, { meta: { seguiu: true } }); this.contar(m);
      await this.porNaFila(m.autor, pedido, true, true); n++;
    }
    return n;
  }

  async conversasDosBots(): Promise<void> {
    for (const b of this.o.time.botsCompletos()) await this.o.store.garantirCanal({ id: `bot:${b.nome}`, tipo: 'direto', nome: b.nome, bots: [b.nome] });
  }

  parar(): void { this.fechado = true; for (const t of this.timers) clearTimeout(t); this.timers.clear(); }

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
  async enviar(canalId: string, e: { texto: string; fio?: string | null; anexos?: Anexo[]; para?: string[]; pessoa?: { id: string; nome: string }; /** Veio da caixa de escrever dele, e não de gatilho, rotina ou botão. */ digitou?: boolean }): Promise<{ mensagem: MensagemCasa; quem: string[] }> {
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
    if (!e.pessoa) await this.o.store.lerCanal(canalId);
    this.contar(mensagem);
    // Parar é do programa: nenhum modelo precisa entender, nem pode repassar como tarefa.
    if (dele(mensagem) && !anexos.length) { const ordem = ordemDeParar(texto, this.o.time.botsCompletos().map((b) => b.nome)); if (ordem && await this.obedecer(canal, mensagem, ordem)) return { mensagem, quem: [] }; }
    if (canalId === CANAL_NIGHT) { void this.responderNight(mensagem); return { mensagem, quem: [CANAL_NIGHT] }; }
    const quem = e.para?.length ? e.para.filter((b) => canal.bots.includes(b)) : await this.quemResponde(canal, mensagem);
    for (const b of quem) await this.entregar(b, mensagem);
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
    const bots = new Set<string>();
    for (const [b, c] of this.agora) { c.parar = true; bots.add(b); }
    for (const { bot, curso } of this.soltos.values()) { curso.solto!.parar(); bots.add(bot); for (const a of curso.ajuda) if (a.estado === 'trabalhando') bots.add(a.bot); }
    for (const b of this.o.time.pararTudo?.() ?? this.o.time.rodando()) { bots.add(b); if (!this.o.time.pararTudo) this.o.time.cancelar(b); }
    const fila = await this.esvaziar(() => true);
    const outros = await this.o.pararOutros?.().catch((err: Error) => { console.error(`[parar] ${err.message}`); return ['um trabalho de fora não confirmou que parou: olhe em Trabalho em andamento']; }) ?? [];
    const partes = [bots.size ? `${bots.size === 1 ? '1 bot' : `${bots.size} bots`} (${[...bots].map(nomeDoBot).join(', ')})` : '', fila ? `${fila} ${fila === 1 ? 'pedido que esperava' : 'pedidos que esperavam'} a vez` : '', ...outros].filter(Boolean);
    const ligados = partes.length && await this.o.sozinhosLigados?.().catch(() => false) ? ' As rotinas seguem ligadas: para pausar, abra Rotinas.' : '';
    return partes.length ? { parou: true, texto: `Parei tudo: ${partes.join('; ')}. O que já estava pronto continua guardado.${ligados}` } : { parou: false, texto: 'Não tem nada rodando agora.' };
  }

  /** Só esta conversa. null = não tinha nada andando aqui. */
  async pararAqui(canal: string): Promise<string | null> {
    const bots = new Set<string>();
    for (const [b, c] of this.agora) if (c.canal === canal && !c.pessoaId) { this.pararResposta(b, c); bots.add(b); }
    for (const { bot, curso } of this.soltos.values()) if (curso.canal === canal && !curso.pessoaId) { curso.solto!.parar(); bots.add(bot); }
    const fila = await this.esvaziar((m) => m.canal === canal);
    return bots.size || fila ? `Parei${bots.size ? ` ${[...bots].map(nomeDoBot).join(', ')}` : ' o que esperava a vez'}.` : null;
  }

  private async esvaziar(quais: (m: MensagemCasa) => boolean): Promise<number> {
    let n = 0;
    for (const f of await this.o.store.emEstado('fila')) {
      if (!quais(f)) continue;
      this.fecharVez(await this.o.store.mudarMensagem(f.id, { estado: 'parada', texto: 'Tirada da fila.' }));
      this.contar(f); n++;
    }
    return n;
  }

  /** Um bot que comanda parou outros a pedido do dono (null = todos). Quem pediu segue, para contar o que fez. */
  async pararOutros(quem: string, quais: string[] | null): Promise<string> {
    const bots = new Set<string>(); const vale = (b: string) => b !== quem && (!quais || quais.includes(b));
    for (const [b, c] of this.agora) if (vale(b)) { this.pararResposta(b, c); bots.add(b); }
    for (const { bot, curso } of this.soltos.values()) if (vale(bot)) { curso.solto!.parar(); bots.add(bot); }
    for (const b of this.o.time.rodando()) if (vale(b)) { this.o.time.cancelar(b); bots.add(b); }
    const fila = await this.esvaziar((m) => vale(m.autor));
    const outros = quais ? [] : await this.o.pararOutros?.().catch(() => ['um trabalho de fora não confirmou que parou']) ?? [];
    const partes = [[...bots].map(nomeDoBot).join(', '), fila ? `${fila} na fila` : '', ...outros].filter(Boolean);
    return partes.length ? `Parou: ${partes.join('; ')}. O que já estava pronto continua guardado.` : 'Nenhum deles estava trabalhando.';
  }

  /** A ordem de parar dita na ligação ou na conversa. null = não tinha nada andando e podia ser outra coisa: o bot entende. */
  async mandarParar(ordem: OrdemDeParar, canal: string | null): Promise<string | null> {
    if (typeof ordem.alcance === 'object') {
      const b = ordem.alcance.bot; let parou = false;
      for (const [n, c] of this.agora) if (n === b) { this.pararResposta(b, c); parou = true; }
      for (const x of this.soltos.values()) if (x.bot === b) { x.curso.solto!.parar(); parou = true; }
      if (this.o.time.rodando().includes(b)) { this.o.time.cancelar(b); parou = true; }
      if (await this.esvaziar((m) => m.autor === b)) parou = true;
      return parou ? `Parei o ${nomeDoBot(b)}. O que já estava pronto continua guardado.` : `O ${nomeDoBot(b)} não está trabalhando agora.`;
    }
    if (ordem.alcance === 'aqui' && canal) {
      const aqui = await this.pararAqui(canal);
      // Na conversa com um bot comum, "para" é com ele. Com quem comanda, vale para o time.
      if (!aqui && !ordem.firme) return null;
      if (aqui || (canal.startsWith('bot:') && !this.bot(canal.slice(4))?.comanda) || canal.startsWith('grupo:')) return aqui ?? 'Não tem nada rodando aqui. Para parar o time inteiro, diga "para tudo".';
    }
    if (ordem.alcance === 'aqui' && !ordem.firme) return null;
    return (await this.pararTudo()).texto;
  }

  /** false = a mensagem segue o caminho normal. */
  private async obedecer(canal: Canal, m: MensagemCasa, ordem: OrdemDeParar): Promise<boolean> {
    // "Para" no meio da resposta deste bot: entregar() já para e escreve "Parei" na própria resposta.
    if (ordem.alcance === 'aqui' && !ordem.resto && canal.tipo === 'direto' && ([...this.agora.values()].some((c) => c.canal === canal.id && c.fio === m.fio && !c.pessoaId) || [...this.soltos.values()].some((x) => x.curso.canal === canal.id && x.curso.fio === m.fio)) && PARE.test(simples(m.texto).trim())) return false;
    const feito = await this.mandarParar(ordem, canal.id);
    if (feito === null) return false;
    // O resto vale a partir desta parada: se ele mandar parar de novo logo depois, este resto também não começa.
    const depois = new Date(this.paradoEm + 1).toISOString();
    const quem = canal.id === CANAL_NIGHT ? CANAL_NIGHT : canal.bots.find((b) => this.bot(b)?.comanda) ?? canal.bots.find((b) => this.bot(b)) ?? CANAL_NIGHT;
    await this.dizer(canal.id, quem, feito, { pedido: m.id, parou: true }, m.fio);
    if (!ordem.resto) return true;
    if (canal.id === CANAL_NIGHT) { void this.responderNight({ ...m, texto: ordem.resto }); return true; }
    for (const b of await this.quemResponde(canal, { ...m, texto: ordem.resto })) void this.vez(b, { ...m, criadoEm: depois }, `(Do DarkLune.) O programa já parou o que ele mandou parar: não passe isso a ninguém. Atenda só o resto: ${ordem.resto}`).catch((err: Error) => console.error(`[conversas] ${err.message}`));
    return true;
  }

  /** A mensagem chega ao bot: entra no que ele está fazendo nesta conversa, junta com a que espera, ou vai para a fila. */
  private async entregar(bot: string, m: MensagemCasa): Promise<void> {
    const pessoaId = (m.meta.pessoaId as string | undefined) ?? null;
    const c = this.agora.get(bot);
    if (c && c.canal === m.canal && c.fio === m.fio && c.pessoaId === pessoaId) {
      const nele = () => this.o.store.mudarMensagem(m.id, { meta: { mudanca: c.id } }).then(() => this.contar(m));
      if (!m.anexos.length && (pessoaId || dele(m)) && PARE.test(simples(m.texto).trim())) { await nele(); this.pararResposta(bot, c); return; }
      // Parado esperando um sim: a resposta escrita decide, e o que não é sim volta para o bot como resposta.
      const pedidos = pessoaId || !dele(m) ? [] : (this.o.aprovacoes?.doBot(bot) ?? []).filter((a) => a.criadoEm <= m.criadoEm);
      if (pedidos.length && !m.anexos.length) {
        await nele();
        const d = decisaoEm(m.texto);
        for (const a of pedidos) await this.o.aprovacoes!.decidir(a.id, d === 'sim', d ? '' : m.texto);
        return;
      }
      // Só gente muda a rota no meio: gatilho e rotina também entram como ele, com texto de fora, e esperam a vez.
      if ((pessoaId || dele(m)) && this.o.time.rodando().includes(bot)) { await nele(); if (!pessoaId) c.dele = `${c.dele ?? ''}\n${m.texto}`; this.o.time.mudarRota(bot, this.pedidoComAnexos(m)); return; }
    }
    // Ele já respondeu, mas o que passou adiante ainda anda: "para" vale para isso também.
    const andando = !m.anexos.length && dele(m) && PARE.test(simples(m.texto).trim()) ? [...this.soltos].filter(([, x]) => x.bot === bot && x.curso.canal === m.canal && x.curso.fio === m.fio) : [];
    if (andando.length) {
      await this.o.store.mudarMensagem(m.id, { meta: { mudanca: andando[0]![0] } });
      for (const [, x] of andando) x.curso.solto!.parar();
      await this.dizer(m.canal, bot, 'Parei todo mundo. O que já estava pronto continua guardado.', {}, m.fio);
      return;
    }
    for (const f of await this.o.store.emEstado('fila', bot)) {
      if (f.canal !== m.canal || f.fio !== m.fio || f.meta.continuar || f.meta.instrucao || f.meta.fecho) continue;
      const p = await this.o.store.mensagem(String(f.meta.pedido));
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
    const notas = notaPorPapel(m.texto, bots);
    const [a, b] = notas;
    if (a!.nota >= 3 && a!.nota >= b!.nota * 2) return [a!.nome];
    if (this.o.escolher) {
      const escolhidos = (await this.o.escolher(m.texto, bots).catch(() => [])).filter((n) => vivos.includes(n)).slice(0, 4);
      if (escolhidos.length) return escolhidos;
    }
    if (a!.nota > 0) return [a!.nome];
    // Nada decidiu: segue quem falou por último; senão o chefe; senão o primeiro do grupo.
    const ultimo = (await this.o.store.mensagens(canal.id, { limite: 20 })).reverse().find((x) => vivos.includes(x.autor));
    return [ultimo?.autor ?? (vivos.includes('chefe') ? 'chefe' : vivos[0]!)];
  }

  /** Quem espera uma resposta terminar (reunião, entrevista, ligação). */
  private readonly aoFechar = new Map<string, (m: MensagemCasa) => void>();

  /** Dá a vez a um bot numa mensagem que já está na conversa e espera a resposta dele. `instrucao` vai só para ele. */
  async vez(bot: string, m: MensagemCasa, instrucao = ''): Promise<MensagemCasa> {
    if (!this.bot(bot)) throw new Error(`não tenho o bot ${bot}`);
    if (this.fechado) throw new Error('o DarkLune está fechando');
    // Reunião, entrevista ou ligação que começou antes do "para tudo" acaba aqui.
    if (Date.parse(m.criadoEm) <= this.paradoEm) throw new Error(PARADO_PELO_JOEL);
    const r = await this.o.store.criarMensagem({ canal: m.canal, autor: bot, texto: '', fio: m.fio, estado: 'fila', meta: { pedido: m.id, ...(instrucao ? { instrucao } : {}) } });
    this.contar(m);
    const fim = new Promise<MensagemCasa>((ok) => this.aoFechar.set(r.id, ok));
    void this.andarFila(bot);
    return fim;
  }
  /** Fala de um bot (ou do DarkLune) na conversa, sem rodar ninguém. */
  async dizer(canal: string, autor: string, texto: string, meta: Record<string, unknown> = {}, fio: string | null = null): Promise<MensagemCasa> {
    const m = await this.o.store.criarMensagem({ canal, autor, texto, meta, fio });
    this.contar(m);
    return m;
  }

  private async porNaFila(bot: string, pedido: MensagemCasa, continuar = false, retomou = false): Promise<void> {
    const m = await this.o.store.criarMensagem({ canal: pedido.canal, autor: bot, texto: '', fio: pedido.fio, estado: 'fila', meta: { pedido: pedido.id, ...(continuar ? { continuar: true } : {}), ...(retomou ? { retomou: true } : {}) } });
    this.contar(m);
    void this.andarFila(bot);
  }

  /** Roda a fila de um bot, uma por vez, na ordem em que chegou. */
  private async andarFila(bot: string): Promise<void> {
    if (this.fechado) return;
    this.chegou.add(bot);
    if (this.processando.has(bot)) return;
    this.processando.add(bot);
    try {
      for (;;) {
        if (this.fechado) return;
        this.chegou.delete(bot);
        const [m] = await this.o.store.emEstado('fila', bot);
        if (!m) { if (this.chegou.has(bot)) continue; return; }
        // Ocupado com outra coisa (rotina, pedido de outro bot): espera a vez.
        if (this.o.time.rodando().includes(bot)) {
          await new Promise<void>((ok) => { const t = setTimeout(() => { this.timers.delete(t); ok(); }, this.o.esperaMs ?? 1500); this.timers.add(t); });
          continue;
        }
        // Quem escreve em pedaços ("oi", "preciso de uma coisa") manda um pedido só: espera um instante pela próxima.
        // Mensagem com hora no futuro (o relógio do computador foi acertado para trás) não segura a fila.
        const junta = this.o.juntarMs ?? 700; const falta = Date.parse(m.mudouEm) + junta - Date.now();
        if (falta > 0 && falta <= junta && !m.meta.continuar && !m.meta.instrucao && !m.meta.fecho) {
          await new Promise<void>((ok) => { const t = setTimeout(() => { this.timers.delete(t); ok(); }, falta); this.timers.add(t); });
          continue;
        }
        if (!(await this.o.store.pegarDaFila(m.id))) continue;
        await this.responder(bot, (await this.o.store.mensagem(m.id)) ?? m);
      }
    } catch (err) {
      if (!this.fechado) console.error(`[conversas] fila do ${bot}: ${(err as Error).message}`);
    } finally {
      this.processando.delete(bot);
    }
  }

  private async responder(nome: string, m: MensagemCasa): Promise<void> {
    const curso: EmCurso = { canal: m.canal, id: m.id, fio: m.fio, pessoaId: null, falas: [], usou: false, ajuda: [], guardou: [], perguntas: [], mudancas: [], partes: [], mostras: [], aprendeu: [] };
    this.agora.set(nome, curso);
    this.contar(m);
    let fim: { texto: string; estado: 'feita' | 'falhou' | 'parada'; meta: Record<string, unknown> };
    let naoSaiu: string[] = [];
    try {
      const pedido = await this.o.store.mensagem(String(m.meta.pedido));
      if (!pedido) throw new Error('a mensagem que este bot ia responder não existe mais');
      const juntos: MensagemCasa[] = [];
      for (const id of Array.isArray(m.meta.juntos) ? m.meta.juntos : []) { const j = await this.o.store.mensagem(String(id)); if (j) juntos.push(j); }
      const convidado = typeof pedido.meta.pessoa === 'string';
      curso.pessoaId = (pedido.meta.pessoaId as string | undefined) ?? null;
      const canal = (await this.o.store.canal(m.canal))!;
      const todos = [pedido, ...juntos];
      if (!convidado && typeof m.meta.fecho !== 'string') curso.dele = todos.filter(dele).map((x) => x.texto).join('\n');
      // O que ele passou a outros bots voltou: ele fecha com isso, na mesma conversa.
      const fecho = typeof m.meta.fecho === 'string' ? m.meta.fecho : '';
      const elo = Number(m.meta.elo ?? 0);
      const ate = fecho ? { ...pedido, seq: m.seq } : pedido;
      const antes = convidado ? null : await this.sessaoDe(canal, m, nome);
      const instrucao = typeof m.meta.instrucao === 'string' ? m.meta.instrucao : '';
      const existe = fecho || convidado || elo ? null : await this.o.jaExiste?.(todos.map((x) => x.texto).join(' '), nome, m.canal).catch(() => null) ?? null;
      const com = (x: string | undefined) => [x, existe, instrucao].filter(Boolean).join('\n\n') || undefined;
      const mudou = !antes && !convidado && (this.o.mudouEm?.(nome) ?? 0) > 0 ? '(Do DarkLune: o programa pode ter mudado depois das mensagens acima. O que alguém disse que não dava pode dar agora: valem as suas ferramentas e os seus contatos de hoje, não o que está escrito ali.)' : '';
      const conversa = await this.contexto(canal, ate, nome);
      const completo = com(conversa && mudou ? `${conversa}\n\n${mudou}` : conversa);
      const novidades = antes ? com(await this.contexto(canal, ate, nome, antes)) : completo;
      const em = new Date().toISOString();
      const texto = fecho && m.meta.refaz ? `(Do DarkLune, não do Joel.) ${fecho}` : fecho ? `(Do DarkLune, não do Joel.) ${fecho}${canal.tipo === 'grupo' ? ' O Joel já leu o que cada um respondeu: não repita, junte e decida.' : ' O Joel não leu essas respostas: conte o resultado com as suas palavras, sem repetir o que você já tinha dito.'}${elo < MAX_ELOS ? ' Se o próximo passo é de outro bot, passe agora; se acabou, só feche.' : ' Não passe trabalho novo agora.'}` : m.meta.retomou ? `(Do DarkLune, não do Joel.) O programa fechou no meio deste pedido e abriu de novo. Veja primeiro o que você já deixou pronto na sua pasta. Algo que manda, publica ou muda fora daqui pode já ter saído: olhe lá antes de repetir. Depois termine, sem falar desta interrupção.\n\nO pedido:\n${todos.map((x) => this.pedidoComAnexos(x)).join('\n\n')}`
        : m.meta.continuar && antes ? 'Continue de onde você parou, até terminar o que eu pedi.' : todos.map((x) => `${x.autor === VOCE ? '' : `(Quem escreveu isto foi o ${x.autor === CANAL_NIGHT ? 'DarkLune' : `bot ${x.autor}`}, não o Joel.) `}${this.pedidoComAnexos(x)}`).join('\n\n');
      // Correção não é só para esta resposta: o bot conserta e guarda, e o Dr. Lune vê o caso na leitura dele.
      const corrige = !fecho && !convidado && pedido.autor === VOCE && todos.some((x) => pareceCorrecao(x.texto)) ? await this.corrigida(nome) : null;
      if (corrige && typeof corrige.meta.rodada === 'string') await this.o.aoCorrigir?.(corrige.meta.rodada, todos.map((x) => x.texto).join(' ').slice(0, 400));
      const anexos = fecho ? [] : todos.flatMap((x) => x.anexos);
      const sessao: SessaoDoBot = { id: antes?.id ?? null, ...(antes ? { motor: antes.motor } : {}), completo: completo ?? '' };
      // O arquivo mandado antes nesta conversa continua valendo ("e aquele que te mandei?"), para ele e para quem ele chamar.
      const comArquivo = this.o.caminhoDoAnexo ? [...(convidado ? [] : await this.o.store.mensagens(m.canal, { limite: 200, antes: m.seq, ...(m.fio ? { fio: m.fio } : {}) })), ...todos] : [];
      const pastas = [...new Set(comArquivo.flatMap((x) => x.anexos).map((a) => path.dirname(this.o.caminhoDoAnexo!(a))))].slice(-40);
      if (curso.parar || Date.parse(m.criadoEm) <= this.paradoEm) throw new Error(PARADO);
      const r = await this.o.time.executar(nome, corrige ? `${texto}\n\n(Do DarkLune: isto parece uma correção. Conserte agora e, se vale para as próximas vezes, guarde com aprender, na mesma resposta.)` : texto, undefined, undefined, undefined, {
        modo: 'conversa', ...(pedido.meta.voz ? { voz: true } : {}), ...(convidado ? { convidado: true } : { sessao }), contexto: novidades, imagens: fecho ? [] : todos.flatMap((x) => this.imagens(x)),
        ...(pastas.length ? { pastas } : {}),
        aoPassar: (p) => this.aoPassar(nome, curso, p),
        ...(convidado ? {} : elo < MAX_ELOS ? { soltar: (s: TrabalhoSolto) => { curso.solto = s; } } : { semPedidos: true }),
      });
      const raiz = r.raiz;
      const rod = raiz.rodada;
      const parado = raiz.tarefa.motivo === PARADO_PELO_JOEL;
      const falhou = !rod || rod.rodada.estado === 'falhou';
      const filhos = filhosDe(raiz);
      // Ele disse que passou e não saiu: tem uma chance de consertar sozinho; depois disso, a conversa mostra.
      if (!convidado && !parado && !falhou && raiz.status !== 'bloqueado') naoSaiu = raiz.recusados;
      const desisto = naoSaiu.length > 0 && (!!m.meta.refaz || elo >= MAX_ELOS);
      const limpo = (rod ? textoDaConversa(rod.transcricao.resultado) : raiz.resultado) || raiz.resultado;
      // Na ligação, trabalho demorado fica combinado e começa quando a pessoa desliga (src/casa/reunioes.ts).
      const combinado = COMBINADO.exec(limpo)?.[1]?.trim().replace(/^(nada|nenhum[ao]?|n\/a|[-–—])[^,;:]{0,20}$/i, '') || null;
      const cru = limpo.replace(COMBINADO, '').trim() || limpo;
      const respondeu = parado ? 'Parei. O que já estava pronto continua guardado.' : falhou ? erroSimples([rod?.transcricao.resultado ?? raiz.resultado, ...(rod?.transcricao.outros ?? [])].join('\n'), rod?.rodada.motor) : cru;
      const falas = curso.falas.filter((f) => f !== cru && !cru.startsWith(f));
      fim = {
        texto: respondeu,
        estado: parado ? 'parada' : falhou ? 'falhou' : 'feita',
        meta: {
          status: desisto ? 'continuar' : raiz.status,
          ...(desisto ? { naoSaiu: true } : {}),
          ...(falas.length && curso.usou ? { falas } : {}),
          ...(curso.perguntas.length && !parado && !falhou ? { perguntas: curso.perguntas } : {}),
          ...(curso.guardou.length ? { guardou: curso.guardou } : {}),
          ...(curso.aprendeu.length ? { aprendeu: curso.aprendeu } : {}),
          ...(curso.mudancas.length ? { mudancas: curso.mudancas } : {}),
          ...(curso.partes.length ? { partes: curso.partes } : {}),
          ...(curso.mostras.length ? { mostras: curso.mostras } : {}),
          ...(combinado ? { combinado } : {}),
          ...(falhou && !parado ? { erro: cru.slice(0, 600) } : {}),
          ...(rod?.sessao ? { sessao: { ...rod.sessao, em, seq: Math.max(antes?.seq ?? 0, todos.at(-1)!.seq) } } : {}),
          ...(raiz.prova ? { prova: raiz.prova } : {}),
          ...(raiz.desbloqueia ? { desbloqueia: raiz.desbloqueia } : {}),
          ...(rod?.conferencia.prova?.length ? { gravado: rod.conferencia.prova } : {}),
          ...(raiz.status === 'bloqueado' && rod?.conferencia.falta.length ? { falta: rod.conferencia.falta } : {}),
          ...(rod?.transcricao.arquivosEscritos.length ? { arquivos: rod.transcricao.arquivosEscritos.slice(-20) } : {}),
          ...(rod?.transcricao.ferramentas.length ? { passos: rod.transcricao.ferramentas.slice(-60).map((f) => ({ nome: f.nome, alvo: f.alvo.slice(0, 160), ...(f.erro ? { erro: true } : {}) })) } : {}),
          ...(rod?.transcricao.tokens ? { tokens: rod.transcricao.tokens.entrada + rod.transcricao.tokens.saida } : {}),
          ...(rod ? { motor: rod.rodada.motor, rodada: rod.rodada.id, segundos: Math.round((Date.now() - Date.parse(em)) / 1000) } : {}),
          ...(filhos.length ? { filhos } : {}),
          ...(curso.solto ? { ajuda: curso.ajuda } : {}),
          ...(raiz.recusados.length ? { recusados: raiz.recusados } : {}),
        },
      };
    } catch (err) {
      const e = (err as Error).message;
      fim = e === PARADO ? { texto: 'Parei.', estado: 'parada', meta: {} } : { texto: erroSimples(e), estado: 'falhou', meta: { erro: e.slice(0, 600) } };
    } finally {
      this.agora.delete(nome);
    }
    const pronta = await this.o.store.mudarMensagem(m.id, fim!);
    this.contar(m);
    this.fecharVez(pronta);
    if (curso.solto) { this.acompanhar(nome, m, curso); if (curso.parar) curso.solto.parar(); }
    if (naoSaiu.length && !curso.parar && !fim!.meta.naoSaiu) await this.refazer(nome, m, naoSaiu);
    const canal = await this.o.store.canal(m.canal);
    if (pronta && canal) this.o.aoResponder?.(canal, pronta);
  }

  /** Trabalho que ele disse que passou e o código recusou: ele fica sabendo já, uma vez, para passar certo ou fazer. */
  private async refazer(nome: string, m: MensagemCasa, motivos: string[]): Promise<void> {
    if (this.fechado) return;
    const fecho = `Parte do trabalho que você passou na sua última resposta não chegou a ninguém:\n${motivos.slice(0, 12).map((x) => `- ${x}`).join('\n')}\nO Joel acha que já começou. Conserte agora: passe de novo só o que não saiu, com o bloco certo e um bot da sua lista, ou faça você. O que não está nesta lista saiu: não passe de novo. Depois diga ao Joel, em uma ou duas frases, com quem ficou, sem repetir o resto.`;
    const r = await this.o.store.criarMensagem({ canal: m.canal, autor: nome, texto: '', fio: m.fio, estado: 'fila', meta: { pedido: m.meta.pedido, fecho, refaz: true, elo: Number(m.meta.elo ?? 0) + 1 } });
    this.contar(r);
    void this.andarFila(nome);
  }

  /** O bot já respondeu e está livre; quando o que ele passou voltar, ele fecha com o resultado numa mensagem nova. */
  private acompanhar(nome: string, m: MensagemCasa, curso: EmCurso): void {
    curso.entregue = true;
    this.soltos.set(m.id, { bot: nome, curso });
    void this.salvarAjuda(curso);
    void curso.solto!.fim.then(async ({ fecho, parado, filhos }) => {
      this.soltos.delete(m.id);
      if (this.fechado) return;
      for (const a of curso.ajuda) if (a.estado === 'trabalhando') a.estado = 'parou';
      const deles = filhos.flatMap((f) => [{ bot: f.bot, status: f.status, texto: f.resultado.slice(0, 600) }, ...filhosDe(f)]);
      await this.salvarAjuda(curso, { ...(deles.length ? { filhos: deles } : {}), ...(parado ? { status: 'continuar' } : {}) });
      if (!fecho || !this.bot(nome)) return;
      const r = await this.o.store.criarMensagem({ canal: m.canal, autor: nome, texto: '', fio: m.fio, estado: 'fila', meta: { pedido: m.meta.pedido, fecho, elo: Number(m.meta.elo ?? 0) + 1 } });
      this.contar(r);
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
  private async sessaoDe(canal: Canal, m: MensagemCasa, bot: string): Promise<{ id: string; motor: string; em: string; seq: number; dela: string } | null> {
    const l = await this.o.store.mensagens(canal.id, { ...(m.fio ? { fio: m.fio } : {}), limite: 60 });
    const ultima = l.reverse().find((x) => x.autor === bot && x.id !== m.id && x.meta.sessao);
    const s = ultima?.meta.sessao as { id?: string; motor?: string; em?: string; seq?: number } | undefined;
    // O programa ou a ficha dele mudou depois: a sessão velha ainda acredita no que não dava. Começa outra, com a conversa escrita.
    if (s?.em && Date.parse(s.em) < (this.o.mudouEm?.(bot) ?? 0)) return null;
    return s?.id && s.motor && s.em && s.seq !== undefined ? { id: s.id, motor: s.motor, em: s.em, seq: s.seq, dela: ultima!.id } : null;
  }

  /** Um bot passou trabalho a outro no meio da resposta: quem conversa vê com quem está. */
  private aoPassar(raiz: string, c: EmCurso, p: { id: string; de: string; para: string; objetivo: string; fim?: { status: string | null; texto: string } }): void {
    const antes = c.ajuda.find((a) => a.id === p.id);
    const a: Ajuda = antes ?? { id: p.id, de: p.de, bot: p.para, objetivo: p.objetivo.slice(0, 300), estado: 'trabalhando', desde: new Date().toISOString() };
    if (!antes) c.ajuda.push(a);
    if (p.fim && c.canal.startsWith('grupo:') && p.fim.texto.trim() && p.fim.texto !== PARADO_PELO_JOEL) void this.dizer(c.canal, p.para, p.fim.texto.trim(), { status: p.fim.status, trabalhoDe: p.de, objetivo: p.objetivo.slice(0, 300) }, c.fio).catch(() => undefined);
    if (p.fim) { a.estado = p.fim.status === 'pronto' ? 'feito' : 'parou'; a.texto = p.fim.texto.slice(0, 600); a.ferramenta = null; }
    if (c.entregue) void this.salvarAjuda(c); else this.contarVivo(raiz, c, { ferramenta: null, texto: null, desde: a.desde, chamadas: 0 });
  }
  private contarVivo(bot: string, c: EmCurso, v: { ferramenta: string | null; texto: string | null; desde: string; chamadas: number }): void {
    this.o.eventos.emitir({ tipo: 'vivo', canal: c.canal, id: c.id, bot, ...v, falas: c.falas, ajuda: c.ajuda, mostras: c.mostras });
  }
  /** O que a tela mostra de quem está respondendo, para quem abre a conversa no meio. */
  emCurso(bot: string): { canal: string; id: string; falas: string[]; ajuda: Ajuda[]; mostras: Mostra[] } | null { const c = this.agora.get(bot); return c ? { canal: c.canal, id: c.id, falas: c.falas, ajuda: c.ajuda, mostras: c.mostras } : null; }
  /** No meio do trabalho, o bot mostra o que já dá para ver. Quem está ajudando mostra na conversa de quem pediu. Devolve o canal, ou null se ninguém está vendo. */
  async mostrar(bot: string, texto: string, arquivos: string[]): Promise<string | null> {
    const dono = this.agora.get(bot) ? bot : [...this.agora].find(([, x]) => x.ajuda.some((a) => a.bot === bot && a.estado === 'trabalhando'))?.[0];
    const solto = dono ? null : [...this.soltos.values()].find((x) => x.curso.ajuda.some((a) => a.bot === bot && a.estado === 'trabalhando'));
    const c = dono ? this.agora.get(dono)! : solto?.curso;
    if (!c || c.pessoaId) return null;
    c.mostras.push({ bot, texto, arquivos, em: new Date().toISOString() });
    if (solto) await this.salvarAjuda(c, { mostras: c.mostras });
    else this.contarVivo(dono!, c, { ferramenta: null, texto: null, desde: new Date().toISOString(), chamadas: 0 });
    return c.canal;
  }
  /** O bot guardou algo na memória: aparece embaixo da resposta, com desfazer. */
  guardou(bot: string, memoria: { id: string; texto: string }): void { this.agora.get(bot)?.guardou.push(memoria); }
  /** Aprendeu com uma correção: aparece embaixo da resposta, com desfazer. */
  aprendeu(bot: string, m: { id: string; texto: string }): void { this.agora.get(bot)?.aprendeu.push(m); }
  /** A resposta que o Joel está corrigindo agora: a última deste bot nesta conversa. */
  async corrigida(bot: string): Promise<MensagemCasa | null> {
    const c = this.agora.get(bot); if (!c) return null;
    const l = await this.o.store.mensagens(c.canal, { limite: 40, ...(c.fio ? { fio: c.fio } : {}) });
    return l.reverse().find((m) => m.autor === bot && m.id !== c.id && m.estado === 'feita' && !!m.texto) ?? null;
  }
  /** O bot fechou a resposta com perguntas de tocar. false = ele não está numa conversa. */
  /** O principal mudou o time no meio da resposta: aparece embaixo dela, com desfazer. false = ninguém está vendo. */
  mudou(bot: string, m: { id: string; texto: string }): boolean { const c = this.agora.get(bot); c?.mudancas.push(m); return !!c; }
  /** A outra IA fez uma parte: o crédito fica nos detalhes. */
  parte(bot: string, p: { motor: string; tipo: string }): void { this.agora.get(bot)?.partes.push(p); }
  /** O que o bot disse por último nesta conversa, antes do pedido de agora: é a isso que um "sim, pode" responde. */
  async falaAntes(bot: string): Promise<string> {
    const c = this.agora.get(bot); if (!c) return '';
    const l = await this.o.store.mensagens(c.canal, { limite: 12, ...(c.fio ? { fio: c.fio } : {}) });
    return l.reverse().find((m) => m.autor === bot && m.id !== c.id && m.estado === 'feita')?.texto ?? '';
  }
  /** As palavras do Joel no pedido que este bot responde agora. Vazio quando quem pediu foi outro bot, um gatilho ou o programa. */
  pedidoDele(bot: string): string { return this.agora.get(bot)?.dele ?? ''; }
  /** Em que conversa este bot está respondendo agora. */
  ondeEsta(bot: string): string | null { return this.agora.get(bot)?.canal ?? null; }
  perguntou(bot: string, perguntas: Pergunta[]): boolean { const c = this.agora.get(bot); if (c) c.perguntas = perguntas; return !!c; }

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
    await this.enviar(m.canal, { texto, fio: m.fio, para: [m.autor] });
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
  private async contexto(canal: Canal, pedido: MensagemCasa, bot: string, desde?: { em: string; seq: number; dela: string }): Promise<string | undefined> {
    const todas = (await this.o.store.mensagens(canal.id, { ...(pedido.fio ? { fio: pedido.fio } : {}), limite: 40 }))
      .filter((m) => m.seq < pedido.seq && m.texto && m.meta.trabalhoDe !== bot && m.estado !== 'fila' && m.estado !== 'trabalhando')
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
    const c = this.agora.get(v.bot);
    if (c) {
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
  private pararResposta(bot: string, c: EmCurso): string { c.parar = true; return this.o.time.rodando().includes(bot) ? this.o.time.cancelar(bot) : `Parei o ${bot}.`; }

  /** Para uma resposta: na fila, sai da fila; trabalhando, para o bot. */
  async pararMensagem(id: string): Promise<string> {
    const m = await this.o.store.mensagem(id);
    if (!m) return 'Essa mensagem não existe.';
    if (m.estado === 'fila') {
      this.fecharVez(await this.o.store.mudarMensagem(id, { estado: 'parada', texto: 'Tirada da fila.' }));
      this.contar(m);
      return 'Tirei da fila.';
    }
    const solto = this.soltos.get(id);
    if (solto) { solto.curso.solto!.parar(); return 'Parei quem estava com o trabalho.'; }
    if (m.estado === 'trabalhando' && this.agora.get(m.autor)?.id === id) return this.pararResposta(m.autor, this.agora.get(m.autor)!);
    return 'Essa resposta já terminou.';
  }

  /** Muda o pedido no meio, sem perder o que já foi feito. */
  async mudarNoMeio(id: string, nota: string): Promise<string> {
    const m = await this.o.store.mensagem(id);
    if (!m || this.agora.get(m.autor)?.id !== id || !this.o.time.rodando().includes(m.autor)) return 'Essa resposta já terminou. Mande uma mensagem nova.';
    const texto = nota.trim();
    if (!texto) return 'Escreva o que muda.';
    this.contar(await this.o.store.criarMensagem({ canal: m.canal, autor: VOCE, texto, fio: m.fio, meta: { mudanca: id } }));
    return this.o.time.mudarRota(m.autor, texto);
  }

  /** Segue de onde parou uma resposta que falhou, foi parada ou não terminou. */
  async deNovo(id: string): Promise<string> {
    const m = await this.o.store.mensagem(id);
    const inacabada = m?.estado === 'feita' && (m.meta.status === 'continuar' || m.meta.status === 'bloqueado');
    if (!m || (m.estado !== 'falhou' && m.estado !== 'parada' && !inacabada)) return 'Só dá para tentar de novo o que falhou ou parou.';
    const pedido = await this.o.store.mensagem(String(m.meta.pedido ?? ''));
    if (!pedido) return 'Não achei a mensagem original. Escreva de novo.';
    if (m.autor === CANAL_NIGHT) { void this.responderNight(pedido); return 'Tentando de novo.'; }
    if (!this.bot(m.autor)) return `O bot ${m.autor} não existe mais.`;
    await this.o.store.mudarMensagem(id, { meta: { seguiu: true } });
    this.contar(m);
    await this.porNaFila(m.autor, pedido, true);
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
