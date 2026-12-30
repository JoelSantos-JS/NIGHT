// A ronda do Dr. Lune: uma vez por dia, o programa olha o que ficou parado e o que o dono pede sempre. Isso não usa
// modelo nenhum. Não achou nada: silêncio, zero token. Achou pedido repetido: um cartão oferece a rotina pronta. Achou
// trabalho parado: aí sim o Dr. Lune acorda, uma vez, para resolver o que dá e contar em poucas linhas.
// Nada é ligado sozinho, e o que foi dispensado não volta.

import { createHash, randomUUID } from 'node:crypto';
import { pareceCorrecao } from '../bots/regras-do-dono.ts';
import { termos } from './busca.ts';
import { Guarda } from './guarda.ts';
import type { Memoria } from './store.ts';

const DIA = 864e5;
export interface Sugestao {
  id: string; chave: string; titulo: string; porque: string; bot: string; criadoEm: string; estado: 'aberta' | 'aceita' | 'dispensada';
  rotina?: { nome: string; quando: string; hora: string; pedido: string };
  vigia?: { url: string; pedido: string; minutos: number };
  /** Um pedido pronto, para mandar com um toque. */
  pedido?: string;
  /** Da revisão da semana: as falas ou anotações que provam, e o que passa a valer. */
  falas?: string[]; acerto?: Acerto;
}
/** Bot vazio = todos. Sem `sai`, é regra nova; com `sai`, `fica` toma o lugar delas; com habilidade, troca a linha. */
export interface Acerto {
  para: string; fica: string; correcao: string;
  sai: { tipo: 'regra' | 'memoria'; id: string; texto: string }[];
  habilidade?: { nome: string; de: string; regra: { id: string; texto: string } };
}
interface Guardado { dia: string | null; vistos: string[]; sugestoes: Sugestao[]; guardadas: { em: string; memoria: Memoria }[] }
export interface Fala { texto: string; quando: string; bot: string }
export interface Parado { id: string; texto: string; pergunta?: boolean }

const iguais = (a: Set<string>, b: Set<string>) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n / (a.size + b.size - n || 1); };
const NOMES = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];
const LONGE = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
export const quandoPorExtenso = (q: string): string => (q === 'todo-dia' ? 'todo dia' : q === 'seg-sex' ? 'de segunda a sexta' : `toda ${LONGE[NOMES.indexOf(q)] ?? q}`);
const nomeCurto = (t: string) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/https?:\S+/g, '').replace(/[^a-z\s-]/g, ' ').split(/\s+/).filter((p) => p.length > 3).slice(0, 3).join('-').slice(0, 28).replace(/-+$/, '') || 'pedido-repetido';

/** Pedidos parecidos em 3 dias diferentes das últimas 3 semanas viram uma sugestão, no dia e na hora em que ele costuma pedir. */
export function habitos(falas: Fala[], agora: number): Omit<Sugestao, 'id' | 'criadoEm' | 'estado'>[] {
  const servem = falas.filter((f) => agora - Date.parse(f.quando) < 21 * DIA && f.texto.length >= 10 && f.texto.length <= 400 && !f.texto.startsWith('⚡') && !pareceCorrecao(f.texto)).map((f) => ({ ...f, t: new Set(termos(f.texto.replace(/https?:\S+/g, ''))), url: /https:\/\/[^\s)]+/.exec(f.texto)?.[0] ?? null })).filter((f) => f.t.size >= 2 || f.url);
  const out: Omit<Sugestao, 'id' | 'criadoEm' | 'estado'>[] = []; const usado = new Set<number>();
  for (let i = servem.length - 1; i >= 0; i--) {
    if (usado.has(i)) continue;
    const a = servem[i]!; const grupo = servem.map((b, j) => ({ b, j })).filter(({ b, j }) => !usado.has(j) && b.bot === a.bot && ((a.url && a.url === b.url) || (a.t.size >= 2 && iguais(a.t, b.t) >= 0.55)));
    const dias = [...new Set(grupo.map(({ b }) => new Date(b.quando).toDateString()))].map((d) => new Date(d)).sort((x, y) => x.getTime() - y.getTime());
    if (dias.length < 3) continue;
    for (const g of grupo) usado.add(g.j);
    const vaos = dias.slice(1).map((d, k) => Math.round((d.getTime() - dias[k]!.getTime()) / DIA)).sort((x, y) => x - y);
    const horas = grupo.map(({ b }) => new Date(b.quando)).map((d) => d.getHours() * 60 + d.getMinutes()).sort((x, y) => x - y); const h = Math.floor(horas[Math.floor(horas.length / 2)]! / 30) * 30;
    const hora = `${String(Math.floor(h / 60)).padStart(2, '0')}:${String(h % 60).padStart(2, '0')}`;
    const conta = NOMES.map((_, d) => dias.filter((x) => x.getDay() === d).length); const forte = conta.indexOf(Math.max(...conta));
    const quando = vaos[Math.floor(vaos.length / 2)]! >= 5 ? NOMES[forte]! : dias.some((d) => d.getDay() === 0 || d.getDay() === 6) ? 'todo-dia' : 'seg-sex';
    const pedido = a.texto.replace(/\s+/g, ' ').trim(); const chave = createHash('sha1').update(`${a.bot}|${a.url ?? [...a.t].sort().slice(0, 6).join(' ')}`).digest('hex').slice(0, 16);
    out.push(a.url && grupo.every(({ b }) => b.url === a.url)
      ? { chave, bot: a.bot, titulo: `Avisar só quando ${new URL(a.url).hostname.replace(/^www\./, '')} mudar`, porque: `Você pediu para olhar essa página em ${dias.length} dias diferentes. O programa pode olhar sem gastar nada e só chamar o bot quando tiver novidade.`, vigia: { url: a.url, pedido, minutos: 60 } }
      : { chave, bot: a.bot, titulo: `Fazer isto ${quandoPorExtenso(quando)}, às ${hora}`, porque: `Você pediu "${pedido.length > 110 ? `${pedido.slice(0, 107)}...` : pedido}" em ${dias.length} dias diferentes.`, rotina: { nome: nomeCurto(pedido), quando, hora, pedido: pedido.slice(0, 600) } });
  }
  return out;
}

/** "Quer" e "não quer", ou R$ 19 e R$ 27, têm quase as mesmas palavras e dizem o contrário: a busca joga a negação fora, aqui ela vale. */
const avesso = (t: string) => { const p = t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase(); return [...new Set(p.match(/\d+(?:[.,]\d+)*|\b(?:nao|nunca|jamais|nem|sem|menos|exceto|evite|evitar|pare|parar|not|never|no|without)\b/g) ?? [])].sort().join(' '); };

/** Memórias que dizem a mesma coisa: fica a mais nova. O que o dono ensinou não sai. */
export function repetidas(ms: Memoria[]): Memoria[] {
  const l = ms.map((m) => ({ m, t: new Set(termos(m.texto)) })).sort((a, b) => b.m.criadoEm.localeCompare(a.m.criadoEm)); const sai: Memoria[] = [];
  l.forEach((a, i) => { if (a.m.origem !== 'joel' && a.t.size >= 3 && l.some((b, j) => j !== i && b.m.bot === a.m.bot && !sai.includes(b.m) && (b.m.origem === 'joel' || j < i) && iguais(a.t, b.t) >= 0.75 && avesso(a.m.texto) === avesso(b.m.texto))) sai.push(a.m); });
  return sai;
}

export interface OpcoesDaRonda {
  arquivo: string;
  falas: (desde: string) => Promise<Fala[]>;
  parados: () => Promise<Parado[]>;
  /** Já existe rotina parecida deste bot? */
  temRotina: (bot: string, pedido: string) => Promise<boolean>;
  criarRotina: (bot: string, r: NonNullable<Sugestao['rotina']>) => Promise<string>;
  criarVigia: (bot: string, v: NonNullable<Sugestao['vigia']>) => Promise<string>;
  mandar: (bot: string, pedido: string) => Promise<void>;
  acertar: (a: Acerto) => Promise<string>;
  /** Acorda o principal com o que ficou parado. */
  acordar: (pedido: string, dados: string) => Promise<void>;
  impede: () => Promise<string | null>;
  memorias: () => Promise<Memoria[]>; esquecer: (id: string, texto?: string) => Promise<unknown>; lembrar: (m: Memoria) => Promise<unknown>;
  avisar: (titulo: string, texto: string, onde: string) => void;
  aoMudar?: () => void;
  hora?: number; agora?: () => Date;
}

export class Ronda {
  private readonly processando = new Set<string>();
  private readonly g: Guarda<Guardado>; private timer: NodeJS.Timeout | null = null; private andando = false;
  constructor(private readonly o: OpcoesDaRonda) { this.g = new Guarda(o.arquivo, () => ({ dia: null, vistos: [], sugestoes: [], guardadas: [] })); }
  private agora() { return this.o.agora?.() ?? new Date(); }
  sugestoes(): Sugestao[] { return this.g.ler().sugestoes.filter((s) => s.estado === 'aberta'); }

  /** Põe um cartão de sugestão. O mesmo assunto nunca volta, aceito ou dispensado. */
  sugerir(s: Omit<Sugestao, 'id' | 'criadoEm' | 'estado'>): boolean {
    let nova = false;
    this.g.mudar((x) => { if (x.sugestoes.some((y) => y.chave === s.chave) || x.sugestoes.filter((y) => y.estado === 'aberta').length >= 4) return; nova = true; x.sugestoes.push({ ...s, id: randomUUID().slice(0, 8), criadoEm: this.agora().toISOString(), estado: 'aberta' }); x.sugestoes = x.sugestoes.slice(-200); });
    if (nova) this.o.aoMudar?.();
    return nova;
  }
  async decidir(id: string, aceita: boolean): Promise<string> {
    const s = this.sugestoes().find((x) => x.id === id);
    if (!s || this.processando.has(id)) return 'Essa sugestão já foi decidida.';
    this.processando.add(id);
    try {
      const r = !aceita ? 'Dispensada. Não sugiro isso de novo.' : s.acerto ? await this.o.acertar(s.acerto) : s.rotina ? await this.o.criarRotina(s.bot, s.rotina) :
        s.vigia ? await this.o.criarVigia(s.bot, s.vigia) : (await this.o.mandar(s.bot, s.pedido!), 'Mandei. A resposta chega na conversa.');
      this.g.mudar(x => { const y = x.sugestoes.find(z => z.id === id); if (y) y.estado = aceita ? 'aceita' : 'dispensada'; });
      this.o.aoMudar?.();
      return r;
    } finally { this.processando.delete(id); }
  }

  /** A ronda inteira. Só acorda o Dr. Lune se há algo parado que ele ainda não viu. */
  async rodar(): Promise<{ sugestoes: number; acordou: boolean; memorias: number }> {
    const agora = this.agora(); let sugestoes = 0;
    for (const h of habitos(await this.o.falas(new Date(agora.getTime() - 21 * DIA).toISOString()), agora.getTime()).slice(0, 2)) if (!await this.o.temRotina(h.bot, h.rotina?.pedido ?? h.vigia!.url) && this.sugerir(h)) sugestoes++;
    const sai = repetidas(await this.o.memorias()).slice(0, 30);
    for (const m of sai) await this.o.esquecer(m.id);
    if (sai.length) this.g.mudar((x) => { x.guardadas = [...sai.map((memoria) => ({ em: agora.toISOString(), memoria })), ...x.guardadas].slice(0, 200); });
    const vistos = new Set(this.g.ler().vistos); const novos = (await this.o.parados()).filter((p) => !vistos.has(p.id));
    const perguntas = novos.filter((p) => p.pergunta); const travados = novos.filter((p) => !p.pergunta);
    let acordou = false;
    if (travados.length && !await this.o.impede()) {
      acordou = true;
      await this.o.acordar('Ronda do dia: isto ficou parado. Resolva o que dá sem o Joel (tente de outro jeito, passe a quem é bom nisso, conserte a causa) e deixe pronto. Gastar, publicar, mandar para fora e apagar continuam esperando o sim dele. No fim, até 5 linhas: o que você destravou, e o que só ele pode destravar. Se um item não importa mais, deixe quieto.', travados.slice(0, 12).map((p) => `- ${p.texto}`).join('\n'));
    }
    if (perguntas.length) this.o.avisar(perguntas.length > 1 ? `${perguntas.length} perguntas esperam a sua resposta` : 'Uma pergunta espera a sua resposta', perguntas.slice(0, 3).map((p) => p.texto).join('; ').slice(0, 280), 'inicio');
    if (sugestoes) this.o.avisar('O Dr. Lune tem uma sugestão', this.sugestoes().at(-1)!.titulo, 'inicio');
    this.g.mudar((x) => { x.vistos = [...x.vistos, ...perguntas.map((p) => p.id), ...(acordou ? travados.slice(0, 12).map((p) => p.id) : [])].slice(-500); });
    return { sugestoes, acordou, memorias: sai.length };
  }
  /** Guarda antes de tirar, para poder voltar. */
  async tirar(memoria: Memoria): Promise<void> {
    this.g.mudar(x => { x.guardadas = [{ em: this.agora().toISOString(), memoria }, ...x.guardadas].slice(0, 200); });
    await this.o.esquecer(memoria.id, memoria.texto);
  }
  /** O que a arrumação juntou, para devolver se fizer falta. */
  guardadas(): Guardado['guardadas'] { return this.g.ler().guardadas; }
  async devolver(id: string): Promise<string> { const m = this.guardadas().find((x) => x.memoria.id === id); if (!m) return 'Isso já não está guardado.'; await this.o.lembrar(m.memoria); this.g.mudar((x) => { x.guardadas = x.guardadas.filter((y) => y.memoria.id !== id); }); return 'Voltou para a memória.'; }

  async tick(): Promise<void> {
    const agora = this.agora(); const hoje = agora.toLocaleDateString('sv');
    if (this.andando || agora.getHours() < (this.o.hora ?? 8) || this.g.ler().dia === hoje) return;
    this.andando = true;
    try { this.g.mudar((x) => { x.dia = hoje; }); await this.rodar(); } finally { this.andando = false; }
  }
  iniciar(ms = 300_000): void { if (this.timer) return; this.timer = setInterval(() => { void this.tick().catch((e: Error) => console.error(`[ronda] ${e.message}`)); }, ms); this.timer.unref(); }
  parar(): void { if (this.timer) clearInterval(this.timer); this.timer = null; }
}
