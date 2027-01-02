// O que a fábrica lê de fora, pelo yt-dlp, sem conta: a lista de um canal e os números de um vídeo postado.
import type { Executar } from '../bots/runner.ts';
import { binYtDlp, conferirLimite, explicar, FalhaDoYtDlp } from '../transcricao/ytdlp.ts';
import type { Achado, LerCanal } from './garimpo.ts';

const inteiro = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);

async function json(executar: Executar, args: string[], pasta: string, sinal: AbortSignal): Promise<Record<string, unknown>> {
  const s = await executar({ bin: binYtDlp(), args: ['--ignore-config', '--retries', '0', '--extractor-retries', '0', '--no-warnings', '--skip-download', '-J', ...args], cwd: pasta, env: process.env }, sinal);
  conferirLimite(s.stderr);
  if (s.code !== 0) throw explicar(s.stderr, s.code);
  try { return JSON.parse(s.stdout); } catch { throw new FalhaDoYtDlp('outro', 'O yt-dlp não devolveu os dados.'); }
}

export function lerListaDoCanal(d: Record<string, unknown>, tipo: 'short' | 'longo'): { nome: string; videos: Achado[] } {
  const videos = (Array.isArray(d.entries) ? d.entries : []).flatMap((e: Record<string, unknown> | null): Achado[] => {
    const views = inteiro(e?.view_count);
    if (!e || typeof e.id !== 'string' || !/^[\w-]{6,20}$/.test(e.id) || typeof e.title !== 'string' || views === null) return [];
    const quando = inteiro(e.timestamp);
    return [{ id: e.id, titulo: e.title.replace(/\s+/g, ' ').trim().slice(0, 200), views, duracao: inteiro(e.duration), tipo, ...(quando ? { em: new Date(quando * 1000).toISOString() } : {}) }];
  });
  return { nome: String(d.channel ?? d.uploader ?? '').slice(0, 80), videos };
}
export const lerCanalDoYouTube = (executar: Executar, pasta: string): LerCanal => async (link, tipo, sinal) =>
  lerListaDoCanal(await json(executar, ['--flat-playlist', '--extractor-args', 'youtubetab:approximate_date', '--playlist-end', '60', '--', `${link}/${tipo === 'short' ? 'shorts' : 'videos'}`], pasta, sinal), tipo);

export interface Numeros { views: number | null; curtidas: number | null; comentarios: number | null }
/** O que a página pública mostra. O que não veio fica null, nunca zero. */
export const lerNumeros = (executar: Executar, pasta: string) => async (link: string, sinal: AbortSignal): Promise<Numeros> => {
  const d = await json(executar, ['--no-playlist', '--', link], pasta, sinal);
  return { views: inteiro(d.view_count), curtidas: inteiro(d.like_count), comentarios: inteiro(d.comment_count) };
};
