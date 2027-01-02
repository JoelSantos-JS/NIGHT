// A agenda: qual vídeo sai em qual rede, quando, com que legenda, e o que ele rendeu depois.
// Aqui nada é postado. Na hora, o DarkLune avisa e entrega o pacote pronto; quem posta é o dono, que cola o link.
import { randomUUID } from 'node:crypto';
import { Guarda } from '../casa/guarda.ts';
import { Invalido, type Video } from './fila.ts';
import { mediana } from './garimpo.ts';
import type { Numeros } from './ler-youtube.ts';

export const REDES = ['youtube', 'instagram', 'facebook', 'tiktok'] as const;
export type Rede = (typeof REDES)[number];
export const NOME_DA_REDE: Record<Rede, string> = { youtube: 'YouTube', instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok' };
const SITES: Record<Rede, RegExp> = { youtube: /^((www|m)\.)?youtube\.com$|^youtu\.be$/, instagram: /^(www\.)?instagram\.com$/, facebook: /^((www|m|web)\.)?facebook\.com$|^fb\.watch$/, tiktok: /^((www|vm|vt|m)\.)?tiktok\.com$/ };

export interface Foto extends Numeros { em: string; de: 'lido' | 'digitado' }
export interface Post {
  id: string; video: string; rede: Rede; quando: string; titulo: string; legenda: string;
  estado: 'marcado' | 'na-hora' | 'perdido' | 'postado';
  link?: string; postadoEm?: string; numeros: Foto[]; erro?: string;
}
export interface Meta { ligada: boolean; horarios: string[] }
interface Dados { posts: Post[]; metas: Record<Rede, Meta>; pararAte?: number }
export interface Proposta { video: string; rede: Rede; quando: string; titulo: string; legenda: string }

const MIN = 60_000, DIA = 24 * 60 * MIN;
/** Passou disso com o programa fechado, a hora foi perdida: ele decide de novo, nada é remarcado sozinho. */
const TOLERANCIA = 2 * 60 * MIN;
/** O site pediu calma: nenhum número é lido neste tempo, de post nenhum. */
const PAUSA = 6 * 60 * MIN;
const MAX_DIAS = 14;
const LEITURAS = [1, 3, 7, 28];

const inicial = (): Dados => ({ posts: [], metas: Object.fromEntries(REDES.map((r) => [r, { ligada: r === 'youtube', horarios: ['18:00'] }])) as Record<Rede, Meta> });
const limpo = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const rede = (v: unknown): Rede => { if (!(REDES as readonly unknown[]).includes(v)) throw new Invalido('Escolha a rede.'); return v as Rede; };

/** O que impede ou atrapalha o vídeo nesta rede. Facebook conferido em 2/1/2027: developers.facebook.com/docs/video-api/guides/reels-publishing */
export function conferirNaRede(v: Pick<Video, 'formato' | 'segundos' | 'duracao'>, r: Rede): string | null {
  const s = v.duracao ?? v.segundos;
  if (r === 'facebook' && (s < 3 || s > 90)) return 'Reels do Facebook vão de 3 a 90 segundos.';
  if (r === 'facebook' && v.formato === 'deitado') return 'Reels do Facebook pedem vídeo em pé.';
  return null;
}
/** Legenda de partida. Ele muda à vontade. */
export const legendaInicial = (v: Pick<Video, 'titulo' | 'idioma' | 'formato'>, r: Rede) => {
  const marcas = v.idioma === 'en' ? ['#comedy', '#animation'] : ['#humor', '#animacao'];
  if (r === 'youtube' && v.formato === 'em-pe') marcas.push('#shorts');
  return `${v.titulo}\n\n${marcas.join(' ')}`;
};

export class Agenda {
  private readonly guarda: Guarda<Dados>;
  private readonly d: Dados;
  private readonly agora: () => number;
  private timer?: NodeJS.Timeout;
  private lendo = false;
  private readonly corte = new AbortController();
  constructor(private readonly o: {
    arquivo: string; prontos: () => Video[]; agora?: () => number; aoMudar?: () => void;
    avisar?: (p: Post, texto: string) => void; numeros?: (link: string, sinal: AbortSignal) => Promise<Numeros>;
  }) {
    this.agora = o.agora ?? Date.now;
    this.guarda = new Guarda<Dados>(o.arquivo, inicial);
    const l = this.guarda.ler();
    this.d = { posts: Array.isArray(l.posts) ? l.posts : [], metas: { ...inicial().metas, ...l.metas }, ...(l.pararAte ? { pararAte: l.pararAte } : {}) };
  }

  iniciar() { this.timer = setInterval(() => void this.tick(), MIN); this.timer.unref(); void this.tick(); }
  fechar() { clearInterval(this.timer); this.corte.abort(); }

  ver() {
    const agora = this.agora();
    const cobertura = REDES.map((r) => {
      const l = this.d.posts.filter((p) => p.rede === r && p.estado === 'marcado').map((p) => p.quando).sort();
      return { rede: r, ligada: this.d.metas[r].ligada, marcados: l.length, ate: l.at(-1) ?? null };
    });
    const posts = [...this.d.posts].sort((a, b) => a.quando.localeCompare(b.quando));
    return { posts: structuredClone(posts), metas: structuredClone(this.d.metas), cobertura, agora: new Date(agora).toISOString(), desempenho: this.desempenho(), leNumeros: !!this.o.numeros, pararAte: this.pausada() ? new Date(this.d.pararAte!).toISOString() : null };
  }

  metas(r: unknown, e: { ligada?: unknown; horarios?: unknown }) {
    const m = { ...this.d.metas[rede(r)] };
    if (e.ligada !== undefined) m.ligada = e.ligada === true;
    if (e.horarios !== undefined) {
      const h = [...new Set((Array.isArray(e.horarios) ? e.horarios : String(e.horarios).split(/[\s,]+/)).map((x) => limpo(x, 5)).filter(Boolean))].sort();
      if (!h.length || h.length > 6 || h.some((x) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(x))) throw new Invalido('Escreva de 1 a 6 horários, como 12:00, 18:30.');
      m.horarios = h;
    }
    this.d.metas[rede(r)] = m; this.gravar();
  }

  /** Próximos horários livres com os vídeos aprovados. Só propõe: quem grava é marcar(). */
  propor(dias = MAX_DIAS): Proposta[] {
    const agora = this.agora(), ate = Math.min(MAX_DIAS, Math.max(1, Math.round(dias))), saida: Proposta[] = [];
    for (const r of REDES) {
      const m = this.d.metas[r];
      if (!m.ligada) continue;
      const fila = alternar(this.o.prontos().filter((v) => v.arquivo && !this.d.posts.some((p) => p.video === v.id && p.rede === r) && !conferirNaRede(v, r)));
      const ocupados = new Set(this.d.posts.filter((p) => p.rede === r && p.estado === 'marcado').map((p) => Date.parse(p.quando)));
      for (let d = 0; d <= ate && fila.length; d++) for (const h of m.horarios) {
        const [hh, mm] = h.split(':').map(Number) as [number, number];
        // Hora do computador do dono, dia a dia: mudança de horário de verão não desloca o post.
        const q = new Date(agora); q.setDate(q.getDate() + d); q.setHours(hh, mm, 0, 0);
        if (q.getTime() < agora + 10 * MIN || q.getTime() > agora + ate * DIA || ocupados.has(q.getTime()) || !fila.length) continue;
        const v = fila.shift()!;
        saida.push({ video: v.id, rede: r, quando: q.toISOString(), titulo: v.titulo, legenda: legendaInicial(v, r) });
      }
    }
    return saida.sort((a, b) => a.quando.localeCompare(b.quando));
  }

  marcar(lista: unknown, repetir = false): Post[] {
    if (!Array.isArray(lista) || !lista.length || lista.length > 200) throw new Invalido('Nada para marcar.');
    const novos = lista.map((e: Record<string, unknown>): Post => {
      const r = rede(e.rede), v = this.o.prontos().find((x) => x.id === e.video);
      if (!v?.arquivo) throw new Invalido('Só vídeo aprovado entra na agenda.');
      const impede = conferirNaRede(v, r);
      if (impede) throw new Invalido(impede);
      return { id: randomUUID(), video: v.id, rede: r, quando: this.hora(e.quando), titulo: limpo(e.titulo, 100) || v.titulo.slice(0, 100), legenda: limpo(e.legenda, 2200) || legendaInicial(v, r), estado: 'marcado', numeros: [] };
    });
    const chaves = new Set(repetir ? [] : this.d.posts.map((p) => p.video + p.rede));
    for (const n of novos) { const k = n.video + n.rede; if (chaves.has(k)) throw new Invalido('Esse vídeo já está nessa rede.'); chaves.add(k); }
    this.d.posts.push(...novos); this.gravar();
    return structuredClone(novos);
  }
  mudar(id: string, e: Record<string, unknown>) {
    const p = this.achar(id);
    if (p.estado === 'postado') throw new Invalido('Este já foi postado.');
    const quando = e.quando === undefined ? p.quando : this.hora(e.quando);
    if (e.titulo !== undefined) p.titulo = limpo(e.titulo, 100) || p.titulo;
    if (e.legenda !== undefined) p.legenda = limpo(e.legenda, 2200);
    if (e.quando !== undefined) { p.quando = quando; p.estado = 'marcado'; }
    this.gravar();
  }
  desmarcar(id: string) {
    const p = this.achar(id);
    if (p.estado === 'postado') throw new Invalido('Este já foi postado.');
    this.d.posts = this.d.posts.filter((x) => x !== p); this.gravar();
  }
  postei(id: string, link: unknown) {
    const p = this.achar(id);
    let u: URL | null = null;
    try { u = new URL(limpo(link, 500)); } catch { /* recusa abaixo */ }
    if (!u || u.protocol !== 'https:' || !SITES[p.rede].test(u.hostname)) throw new Invalido(`Cole o link do post no ${NOME_DA_REDE[p.rede]}.`);
    p.link = u.href; p.postadoEm ??= new Date(this.agora()).toISOString(); p.estado = 'postado';
    this.gravar();
  }

  // Números

  digitar(id: string, e: Record<string, unknown>) {
    const p = this.postado(id);
    const n = (v: unknown) => { if (v === undefined || v === null || v === '') return null; const x = Number(v); if (!Number.isInteger(x) || x < 0) throw new Invalido('Use números inteiros.'); return x; };
    const f = { views: n(e.views), curtidas: n(e.curtidas), comentarios: n(e.comentarios) };
    if (f.views === null) throw new Invalido('Diga quantas visualizações.');
    this.foto(p, { ...f, de: 'digitado' });
  }
  async ler(id: string) {
    const p = this.postado(id);
    if (!this.o.numeros) throw new Invalido('Esta janela não lê números. Digite você.');
    if (this.pausada()) throw new Invalido('O site pediu uma pausa. Tente mais tarde.');
    try {
      const n = await this.o.numeros(p.link!, AbortSignal.any([this.corte.signal, AbortSignal.timeout(90_000)]));
      if (n.views === null) throw new Error('A página não mostrou as visualizações. Digite você.');
      delete p.erro;
      this.foto(p, { ...n, de: 'lido' });
    } catch (e) {
      if ((e as { tipo?: string }).tipo === 'limite') {
        // O limite é do site, não do post: pausa todos, e este volta a ser lido depois.
        this.d.pararAte = this.agora() + PAUSA;
        this.gravar();
        throw new Invalido('O site pediu uma pausa. Tente mais tarde.');
      }
      p.erro = (e instanceof Error ? e.message : String(e)).slice(0, 300); this.gravar(); throw new Invalido(p.erro);
    }
  }
  private pausada() { return (this.d.pararAte ?? 0) > this.agora(); }
  private foto(p: Post, f: Omit<Foto, 'em'>) { p.numeros = [...p.numeros, { em: new Date(this.agora()).toISOString(), ...f }].slice(-40); this.gravar(); }
  private postado(id: string) { const p = this.achar(id); if (p.estado !== 'postado' || !p.link) throw new Invalido('Este ainda não foi postado.'); return p; }

  /** Cada post contra a mediana dos nossos na mesma rede. Com menos de 5, só as visualizações. */
  desempenho(): Record<string, { views: number; nota: number | null; quantos: number }> {
    const saida: Record<string, { views: number; nota: number | null; quantos: number }> = {};
    for (const r of REDES) {
      const l = this.d.posts.flatMap((p) => { const views = p.rede === r ? p.numeros.findLast((n) => n.views !== null)?.views : undefined; return views === undefined || views === null ? [] : [{ p, views }]; });
      const m = mediana(l.map((x) => x.views));
      for (const { p, views } of l) saida[p.id] = { views, nota: l.length >= 5 && m ? Math.round((views / m) * 10) / 10 : null, quantos: l.length };
    }
    return saida;
  }
  /** Observação para o roteirista. Com menos de 5 vídeos medidos não há o que dizer. */
  aprendido(todos: readonly Video[]): string {
    const d = this.desempenho();
    const l = this.d.posts.flatMap((p) => { const n = d[p.id]?.nota, v = todos.find((x) => x.id === p.video); return n && v ? [{ n, v }] : []; }).sort((a, b) => b.n - a.n);
    if (l.length < 5) return '';
    const diz = ({ n, v }: (typeof l)[number]) => `- ${v.titulo} (${v.modelo}, ${v.duracao ?? v.segundos} s): ${String(n).replace('.', ',')}x o normal`;
    return `O que o canal mediu até agora, como observação e não como regra:\nForam melhor:\n${l.slice(0, 3).map(diz).join('\n')}\nForam pior:\n${l.slice(-2).map(diz).join('\n')}`;
  }

  /** Vira a hora, avisa e lê os números que estão no dia. */
  async tick(): Promise<void> {
    const agora = this.agora();
    let mudou = false;
    for (const p of this.d.posts) {
      const atraso = agora - Date.parse(p.quando);
      if (p.estado !== 'marcado' || atraso < 0) continue;
      p.estado = atraso > TOLERANCIA ? 'perdido' : 'na-hora';
      mudou = true;
      this.o.avisar?.(structuredClone(p), p.estado === 'perdido' ? `A hora de postar no ${NOME_DA_REDE[p.rede]} passou com o DarkLune fechado.` : `Está na hora de postar no ${NOME_DA_REDE[p.rede]}. O pacote está pronto.`);
    }
    if (mudou) this.gravar();
    if (!this.o.numeros || this.lendo || this.pausada()) return;
    const devido = this.d.posts.find((p) => {
      if (p.estado !== 'postado' || !p.postadoEm || p.erro) return false;
      const dias = (agora - Date.parse(p.postadoEm)) / DIA, marco = LEITURAS.findLast((x) => dias >= x);
      return marco !== undefined && !p.numeros.some((n) => (Date.parse(n.em) - Date.parse(p.postadoEm!)) / DIA >= marco);
    });
    if (!devido) return;
    this.lendo = true;
    try { await this.ler(devido.id); } catch { /* o motivo fica no post, e a tela mostra */ } finally { this.lendo = false; }
  }

  private hora(v: unknown): string {
    const t = typeof v === 'string' ? Date.parse(v) : NaN;
    if (!Number.isFinite(t)) throw new Invalido('Escolha o dia e a hora.');
    if (t < this.agora() - 5 * MIN) throw new Invalido('Essa hora já passou.');
    if (t > this.agora() + 90 * DIA) throw new Invalido('Marque no máximo 90 dias para a frente.');
    return new Date(t).toISOString();
  }
  private achar(id: string) { const p = this.d.posts.find((x) => x.id === id); if (!p) throw new Invalido('Esse post saiu da agenda.'); return p; }
  private gravar() { this.guarda.gravar(this.d); this.o.aoMudar?.(); }
}

/** Evita dois parecidos em seguida: quando dá, o próximo tem outro modelo ou outras pessoas. */
function alternar(videos: Video[]): Video[] {
  const cara = (v: Video) => v.modelo + (v.resumo?.quem.join() ?? '');
  const resto = [...videos], saida: Video[] = [];
  while (resto.length) {
    const ultimo = saida.at(-1), i = ultimo ? resto.findIndex((v) => cara(v) !== cara(ultimo)) : 0;
    saida.push(...resto.splice(Math.max(0, i), 1));
  }
  return saida;
}
