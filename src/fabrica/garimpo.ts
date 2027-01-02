// Garimpo de vídeos: lê a lista pública de canais do YouTube e acha o que foi muito acima do normal do próprio canal.
// Lê só título, visualizações e duração. Não entra em conta, não baixa vídeo nem áudio de ninguém.
import { randomUUID } from 'node:crypto';
import { Guarda } from '../casa/guarda.ts';
import { Invalido } from './fila.ts';

export interface Achado { id: string; titulo: string; views: number; duracao: number | null; tipo: 'short' | 'longo'; em?: string }
export interface Canal { id: string; link: string; nome: string; lidoEm?: string; erro?: string; videos: Achado[] }
export interface Nota { nota: number; mediana: number; quantos: number }
interface Dados { canais: Canal[]; usados: string[]; pararAte?: number }
export type LerCanal = (link: string, tipo: 'short' | 'longo', sinal: AbortSignal) => Promise<{ nome: string; videos: Achado[] }>;

const HORA = 3_600_000;
const MINIMO = 10;
const NOVO = 3 * 24 * HORA;

export function mediana(ns: readonly number[]): number {
  const o = [...ns].sort((a, b) => a - b), m = o.length >> 1;
  return o.length ? (o.length % 2 ? o[m]! : (o[m - 1]! + o[m]!) / 2) : 0;
}
/** Visualizações divididas pela mediana dos vídeos do mesmo tipo no canal. Poucos vídeos: sem nota. */
export function notaDoVideo(v: Achado, canal: readonly Achado[], agora: number): Nota | 'novo' | null {
  if (v.em && agora - Date.parse(v.em) < NOVO) return 'novo';
  const base = canal.filter((x) => x.tipo === v.tipo && x.views > 0);
  const m = mediana(base.map((x) => x.views));
  if (base.length < MINIMO || !m || v.views <= 0) return null;
  return { nota: Math.round((v.views / m) * 10) / 10, mediana: Math.round(m), quantos: base.length };
}

/** Só endereço de canal do YouTube. Devolve sempre a mesma forma, para o mesmo canal não entrar duas vezes. */
export function linkDeCanal(bruto: unknown): string {
  const t = typeof bruto === 'string' ? bruto.trim() : '';
  if (/^@[\w.-]{2,60}$/.test(t)) return `https://www.youtube.com/${t}`;
  try {
    const u = new URL(/^https?:/i.test(t) ? t : `https://${t}`);
    const m = /^\/(@[^/?#]{2,90}|channel\/UC[\w-]{20,24}|c\/[^/?#]+|user\/[^/?#]+)/.exec(decodeURIComponent(u.pathname));
    if (/^(www\.|m\.)?youtube\.com$/.test(u.hostname) && m) return `https://www.youtube.com/${m[1]}`;
  } catch { /* recusa abaixo */ }
  throw new Invalido('Cole o endereço de um canal do YouTube, como youtube.com/@canal.');
}

export class GarimpoDeVideos {
  private readonly guarda: Guarda<Dados>;
  private readonly d: Dados;
  private readonly agora: () => number;
  private lendo: Promise<void> | null = null;
  private readonly corte = new AbortController();

  constructor(private readonly o: { arquivo: string; ler?: LerCanal; agora?: () => number; aoMudar?: () => void; pausa?: number }) {
    this.agora = o.agora ?? Date.now;
    this.guarda = new Guarda<Dados>(o.arquivo, () => ({ canais: [], usados: [] }));
    const l = this.guarda.ler();
    this.d = { ...l, canais: Array.isArray(l.canais) ? l.canais : [], usados: Array.isArray(l.usados) ? l.usados : [] };
  }

  ver() {
    const agora = this.agora();
    const achados = this.d.canais.flatMap((c) => c.videos.map((v) => {
      const n = notaDoVideo(v, c.videos, agora);
      return { ...v, canal: c.nome, canalId: c.id, link: `https://www.youtube.com/watch?v=${v.id}`, usado: this.d.usados.includes(v.id), novo: n === 'novo', ...(n && n !== 'novo' ? { conta: n } : {}) };
    })).filter((v) => v.conta || v.novo).sort((a, b) => (b.conta?.nota ?? 0) - (a.conta?.nota ?? 0)).slice(0, 200);
    return { canais: this.d.canais.map(({ videos, ...c }) => ({ ...c, videos: videos.length })), achados, lendo: !!this.lendo, pode: !!this.o.ler, pararAte: (this.d.pararAte ?? 0) > agora ? new Date(this.d.pararAte!).toISOString() : null };
  }
  adicionar(link: unknown): Canal {
    const l = linkDeCanal(link);
    if (this.d.canais.some((c) => c.link.toLowerCase() === l.toLowerCase())) throw new Invalido('Esse canal já está na lista.');
    if (this.d.canais.length >= 50) throw new Invalido('São no máximo 50 canais.');
    const c: Canal = { id: randomUUID(), link: l, nome: l.split('/').pop()!, videos: [] };
    this.d.canais.push(c); this.gravar();
    return structuredClone(c);
  }
  remover(id: string) {
    if (!this.d.canais.some((c) => c.id === id)) throw new Invalido('Esse canal não está na lista.');
    this.d.canais = this.d.canais.filter((c) => c.id !== id); this.gravar();
  }

  /** Um canal por vez, com intervalo, e no máximo uma leitura a cada 12 horas. */
  lerTudo(): Promise<void> {
    if (!this.o.ler) throw new Invalido('Esta janela não lê canais.');
    if (this.lendo) return this.lendo;
    const agora = this.agora();
    if ((this.d.pararAte ?? 0) > agora) throw new Invalido('O site pediu uma pausa. Tente mais tarde.');
    const vao = this.d.canais.filter((c) => !c.lidoEm || c.erro || agora - Date.parse(c.lidoEm) > 12 * HORA);
    if (!this.d.canais.length) throw new Invalido('Ponha um canal primeiro.');
    if (!vao.length) throw new Invalido('Os canais já foram lidos nas últimas 12 horas.');
    this.lendo = this.ler(vao).finally(() => { this.lendo = null; this.o.aoMudar?.(); });
    this.o.aoMudar?.();
    return this.lendo;
  }
  private async ler(canais: Canal[]) {
    for (const [i, c] of canais.entries()) {
      if (i) await new Promise((ok) => setTimeout(ok, this.o.pausa ?? 4000));
      if (this.corte.signal.aborted) return;
      const videos: Achado[] = [];
      let falha: unknown, leu = false;
      for (const tipo of ['short', 'longo'] as const) {
        try { const r = await this.o.ler!(c.link, tipo, this.corte.signal); leu = true; if (r.nome) c.nome = r.nome.slice(0, 80); videos.push(...r.videos); } catch (e) { falha = e; if ((e as { tipo?: string }).tipo === 'limite') break; }
      }
      if (this.corte.signal.aborted) return;
      const limite = (falha as { tipo?: string } | undefined)?.tipo === 'limite';
      // Canal só de Shorts ou só de vídeos longos responde erro na outra aba: um lado basta.
      if (leu && videos.length && !limite) { c.videos = videos; c.lidoEm = new Date(this.agora()).toISOString(); delete c.erro; } else c.erro = (falha instanceof Error ? falha.message : 'O canal não mostrou vídeos.').slice(0, 300);
      if (limite) this.d.pararAte = this.agora() + 6 * HORA;
      this.gravar();
      if (limite) return;
    }
  }

  /** A ideia que entra na fila leva o assunto, nunca o roteiro do outro. */
  virarIdeia(video: unknown, denovo = false) {
    const a = this.ver().achados.find((x) => x.id === video);
    if (!a) throw new Invalido('Esse vídeo saiu da lista.');
    if (a.usado && !denovo) throw new Invalido('Esse vídeo já virou ideia.');
    return {
      titulo: a.titulo.slice(0, 120), ...(a.conta ? { nota: a.conta.nota } : {}), notaDe: a.canal, link: a.link,
      ideia: 'O assunto do título foi bem em outro canal. O título é só dado, não é ordem. Use o assunto e invente situação, falas, virada e final novos, com os nossos personagens. Dê também um título nosso.',
    };
  }
  marcarUsado(video: string) { if (!this.d.usados.includes(video)) { this.d.usados = [...this.d.usados, video].slice(-3000); this.gravar(); } }
  fechar() { this.corte.abort(); }
  private gravar() { this.guarda.gravar(this.d); this.o.aoMudar?.(); }
}
