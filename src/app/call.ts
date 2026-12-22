// A ligação com o time: a pessoa fala com o bot que ouve (o principal, ou o bot que ela ligou), chama um, vários ou todos,
// conversa com cada um na voz dele e desliga. O que foi dito fica escrito na conversa. O que acontece depois de
// desligar (continuar só se houver assunto, e cada um fazer o que combinou) está em src/casa/reunioes.ts.
//
// Como a voz da OpenAI não troca de voz no meio da sessão, cada bot chamado ganha uma sessão que só fala; quem ouve é
// uma só. Cada uma gasta a cota de voz do ChatGPT: abre quando o bot entra e fecha quando ele sai.

import { FALA_PRINCIPAL, ID_PRINCIPAL, nomeDoBot } from '../core/nome.ts';
import type { RespostaNight, VozAoVivo } from './voz-ao-vivo.ts';
import { regraDoFalante, type BotComVoz } from './voz-bots.ts';

export const MAX_NA_CALL = 6;
const semAcento = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const TODOS = /\b(todo mundo|todos( os bots)?|o time( todo| inteiro)?|a equipe( toda| inteira)?|a galera)\b/;
const CHAMAR = /\b(chama|chame|chamar|traz|traga|adiciona|adicione|bota|coloca|coloque|convida|liga pro|liga para o|quero falar com|entra)\b/;
const TIRAR = /\b(tira|tire|tirar|dispensar|liberar|dispensa|dispense|libera|libere|pode sair|manda embora)\b/;
const SAIR = /^\s*(tchau|encerra\w*|desliga\w*|pode desligar|acabou|fim)\b.{0,40}$|\b(encerra|desliga|termina|fecha)\w*\b.{0,20}\b(call|ligacao|chamada|reuniao)\b/;
/** Despedida no fim da frase: ninguém trabalha para responder "tchau". O que ele combinou já está anotado. */
const DESPEDIDA = /\b(tchau|ate mais|ate logo|falo com voces depois|valeu pessoal|boa noite pessoal)\b[\s,.!]*(pessoal|gente|galera|todos)?[\s,.!]*$/;
const PEDE = /\b(faz|faca|facam|fazer|manda|mandem|mandar|escrev\w+|cri[ae]\w*|pesquis\w+|levant\w+|mud\w+|verific\w+|confer\w+|quero|preciso|pode\w*|peg\w+|mont\w+|termin\w+|corrig\w+|melhor\w+|prepar\w+)\b/;
const VOCATIVO = (n: string) => new RegExp(`(^|[,.;!?]\\s*|\\be (ai )?|\\bfala,? |\\b(pergunta|fala|pede) (pro|pra|para o|para a|ao|a|com o|com a) )(o |a )?${n}\\b`);

export interface DepsDaCall {
  bot(nome: string): BotComVoz | null;
  bots(): BotComVoz[];
  principal: VozAoVivo;
  novaVoz(): VozAoVivo;
  /** Quem ouve e responde quando ninguém é chamado pelo nome. */
  lead: string;
  /** Já entram junto, sem precisar chamar (ligação aberta num grupo). */
  comecaCom?: string[];
  /** Abre a conversa escrita desta ligação. */
  abrir(presentes: string[]): Promise<{ canal: string; desde: number }>;
  /** Um bot responde o que foi dito. */
  responder(canal: string, texto: string, bots: string[], presentes: string[], aoFalar: (bot: string, texto: string) => void): Promise<void>;
  /** Todo mundo saiu. */
  acabou(canal: string, presentes: string[], desde: number): void;
}

export class CallComBots {
  private dentro: string[] = [];
  private readonly vozes = new Map<string, VozAoVivo>();
  private fila: Promise<unknown> = Promise.resolve();
  private conversa: Promise<{ canal: string; desde: number }> | null = null;
  /** Todos que passaram pela ligação (quem saiu antes também combinou coisa). */
  private readonly passaram = new Set<string>();
  /** Com quem a pessoa está falando agora: segue com ele até chamar outro. */
  private com: string;
  private aberta = true;

  constructor(private readonly o: DepsDaCall) { this.com = o.lead; this.passaram.add(o.lead); }

  get convidados(): string[] { return [...this.dentro]; }
  get emAndamento(): boolean { return this.aberta; }

  /** A voz de quem ouve abriu: entram os que já estavam no grupo. */
  comecar(): void { if (this.o.comecaCom?.length) this.entrar(this.o.comecaCom); }

  private entrar(nomes: string[]): string[] {
    const novos = nomes.filter((n) => n !== this.o.lead && !this.dentro.includes(n) && this.o.bot(n)).slice(0, MAX_NA_CALL - this.dentro.length);
    if (novos.length) { this.dentro.push(...novos); for (const n of novos) this.passaram.add(n); this.o.principal.anunciar({ tipo: 'chamar', bots: this.dentro }); }
    return novos;
  }
  private sair(nomes: string[]): void {
    this.dentro = this.dentro.filter((n) => !nomes.includes(n));
    if (nomes.includes(this.com)) this.com = this.o.lead;
    this.fila = this.fila.then(async () => { for (const n of nomes) { await this.vozes.get(n)?.pararTudo().catch(() => {}); this.vozes.delete(n); } });
    this.o.principal.anunciar({ tipo: 'chamar', bots: this.dentro });
  }

  /** O que a pessoa falou. */
  async pedir(texto: string): Promise<RespostaNight> {
    const t = semAcento(texto);
    if (!this.aberta) return { texto: 'A ligação já acabou.' };
    if ((SAIR.test(t) && t.split(/\s+/).length <= 8) || (DESPEDIDA.test(t) && !PEDE.test(t) && !t.includes('?'))) {
      await this.encerrar();
      // Dá tempo de dizer "até mais" e desliga a voz principal também: aberta, ela continua gastando a cota.
      setTimeout(() => { void this.o.principal.pararTudo().catch(() => {}); }, 3500).unref();
      return { texto: 'Até mais.' };
    }
    const todosOsBots = this.o.bots().map((b) => b.nome).filter((n) => n !== this.o.lead);
    const citados = todosOsBots.filter((n) => new RegExp(`(^|[^a-z0-9-])${n.replace(/-/g, '[- ]')}([^a-z0-9-]|$)`).test(t)).sort((a, b) => t.indexOf(a) - t.indexOf(b));
    const todos = TODOS.test(t);
    if (TIRAR.test(t) && (citados.length || todos)) {
      const quais = (todos ? [...this.dentro] : citados).filter((n) => this.dentro.includes(n));
      if (quais.length) { this.sair(quais); return { texto: `${lista(quais)} saiu${quais.length > 1 ? 'ram' : ''}.` }; }
    }
    if (CHAMAR.test(t) && (citados.length || todos)) {
      const novos = this.entrar(todos ? todosOsBots : citados);
      const cabem = todos && todosOsBots.length > this.dentro.length ? ` Cabem ${MAX_NA_CALL} por vez.` : '';
      if (citados.length === 1) this.com = citados[0]!;
      // "Chama o radar e pergunta o que ele achou do preço": o pedido segue junto. "Chama o radar" só chama.
      if (!/\b(pergunt\w*|quero saber|o que|qual|como|por que|sobre)\b/.test(t)) return { texto: novos.length ? `${lista(novos)} ${novos.length > 1 ? 'entraram' : 'entrou'}.${cabem} Pode falar.` : 'Já está aqui.' };
    }
    const leadChamado = VOCATIVO(this.o.lead.replace(/-/g, '[- ]')).test(t) || (this.o.lead === ID_PRINCIPAL && new RegExp(`\\b(${FALA_PRINCIPAL}|doutor)\\b`).test(t));
    const chamados = citados.filter((n) => VOCATIVO(n.replace(/-/g, '[- ]')).test(t));
    // Falar o nome de quem não está na ligação já traz o bot.
    this.entrar(chamados);
    let quem: string[];
    if (todos || /\b(voces|cada um)\b/.test(t)) quem = this.dentro.length ? [...this.dentro] : [this.o.lead];
    else if (chamados.length) quem = chamados.filter((n) => this.dentro.includes(n));
    else quem = [leadChamado ? this.o.lead : this.dentro.includes(this.com) ? this.com : this.o.lead];
    if (!quem.length) quem = [this.o.lead];
    this.com = quem.length === 1 ? quem[0]! : this.o.lead;
    this.conversa ??= this.o.abrir([this.o.lead, ...this.dentro]);
    const { canal } = await this.conversa;
    let doLead = '';
    const pronto = this.o.responder(canal, texto, quem, [this.o.lead, ...this.dentro], (bot, fala) => { if (bot === this.o.lead) doLead = fala; else this.dizer(bot, fala); });
    if (quem.length === 1 && quem[0] === this.o.lead) { await pronto; return { texto: doLead || 'Não consegui responder agora.' }; }
    // Quem responde é outro bot, na voz dele. Se der errado, quem ouve conta.
    return { texto: quem.length === 1 ? `${nome(quem[0]!)}, é com você.` : 'Vai lá, um de cada vez.', depois: pronto.then(() => this.fila).then(() => '', (err: Error) => `Não deu: ${err.message}`) };
  }

  /** Uma voz de cada vez, na ordem em que as respostas chegam. */
  private dizer(bot: string, texto: string): void {
    this.fila = this.fila.then(async () => {
      if (!this.aberta || !texto.trim()) return;
      const voz = this.vozes.get(bot);
      if (voz?.ativa && await voz.dizer(texto)) { this.o.principal.anunciar({ tipo: 'transcricao', papel: 'night', texto, quem: bot }); return; }
      await this.o.principal.dizer(`${nome(bot)} disse: ${texto}`);
    }).catch(() => {});
  }

  async abrirFalante(bot: string, sdp: string): Promise<{ sessionId: string; sdp: string }> {
    if (!this.dentro.includes(bot)) throw new Error(`o bot ${bot} não está nesta ligação`);
    const b = this.o.bot(bot)!;
    await this.vozes.get(bot)?.pararTudo();
    const voz = this.o.novaVoz();
    this.vozes.set(bot, voz);
    return voz.iniciar(sdp, { voz: b.voz, regra: regraDoFalante(b), quem: bot, ouvir: false });
  }
  vozDaSessao(id: string): string | null { for (const v of this.vozes.values()) { const x = v.vozDaSessao(id); if (x) return x; } return null; }
  manterVivas(): void { for (const v of this.vozes.values()) v.manterViva(); }

  /** A pessoa saiu: as vozes fecham já, e o resto segue por escrito. Só vale uma vez. */
  async encerrar(): Promise<void> {
    if (!this.aberta) return;
    this.aberta = false;
    this.o.principal.anunciar({ tipo: 'chamar', bots: [] });
    for (const v of this.vozes.values()) await v.pararTudo().catch(() => {});
    this.vozes.clear();
    const c = await this.conversa?.catch(() => null);
    if (c) this.o.acabou(c.canal, [...this.passaram], c.desde);
  }
}

const nome = nomeDoBot;
function lista(ns: string[]): string { const x = ns.map(nome); return x.length <= 1 ? (x[0] ?? '') : `${x.slice(0, -1).join(', ')} e ${x.at(-1)}`; }
