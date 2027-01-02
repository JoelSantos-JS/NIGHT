// A trava de variedade: percebe ideia repetida e vídeo com a mesma cara. Só avisa; quem decide é o dono.
import type { Video } from './fila.ts';

const VAZIAS = new Set('a o as os um uma de do da dos das e em no na nos nas que por para com se ao sem seu sua como the of and to in on for with his her is an my your'.split(' '));
export function palavras(t: string): Set<string> {
  return new Set(t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter((p) => p.length > 2 && !VAZIAS.has(p)).map((p) => p.replace(/s$/, '')));
}
/** De 0 a 1: quanto do texto menor aparece no outro. */
export function semelhanca(a: string, b: string): number {
  const x = palavras(a), y = palavras(b);
  const menor = Math.min(x.size, y.size);
  if (menor < 2) return 0;
  let iguais = 0;
  for (const p of x) if (y.has(p)) iguais++;
  return iguais / menor;
}
const doCanal = (v: Pick<Video, 'canal'>, x: Pick<Video, 'canal'>) => (v.canal ?? '') === (x.canal ?? '');

export function ideiaParecida(v: { id?: string; titulo: string; canal?: string }, outros: readonly Video[]): Video | null {
  return outros.find((x) => x.id !== v.id && doCanal(v, x) && semelhanca(v.titulo, x.titulo) >= 0.66) ?? null;
}

const cara = (v: Video) => (v.resumo ? [v.modelo, [...v.resumo.quem].sort().join('+'), [...new Set(v.resumo.onde)].sort().join('+')].join('|') : null);
/** Três seguidos no mesmo canal com o mesmo modelo, as mesmas pessoas e os mesmos lugares. */
export function mesmaCara(v: Video, anteriores: readonly Video[]): boolean {
  const c = cara(v);
  if (!c) return false;
  const ultimos = anteriores.filter((x) => x.id !== v.id && doCanal(v, x) && x.resumo).sort((a, b) => b.resumo!.em.localeCompare(a.resumo!.em)).slice(0, 2);
  return ultimos.length === 2 && ultimos.every((x) => cara(x) === c);
}

/** O que o roteirista recebe para não se repetir. */
export function jaFeitos(v: Pick<Video, 'id' | 'canal'>, todos: readonly Video[], max = 8): string {
  const l = todos.filter((x) => x.id !== v.id && doCanal(v, x) && x.resumo).sort((a, b) => b.resumo!.em.localeCompare(a.resumo!.em)).slice(0, max);
  if (!l.length) return '';
  return `Vídeos que o canal já tem. Não repita a situação, o lugar principal nem o final deles:\n${l.map((x) => `- ${x.titulo} (${[...new Set(x.resumo!.onde)].join(', ') || x.modelo}). Terminou com: ${x.resumo!.final.slice(0, 140)}`).join('\n')}`;
}
