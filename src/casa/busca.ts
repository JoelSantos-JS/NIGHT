// Procurar no que já existe: conversas, documentos, memórias e arquivos de texto dos bots, por sentido de palavras e não
// pela frase exata, sempre com a fonte. É BM25 em JavaScript puro: nenhum modelo, nenhum programa a instalar, nada sai
// do computador. Custo: uns 2 KB de memória por trecho; 5 mil trechos abrem em menos de 1 segundo.

export interface Trecho { id: string; fonte: string; onde: string; texto: string; quando: string; bot?: string | null }
/** `cobre`: quanto das palavras da pergunta aparece no trecho, de 0 a 1. */
export interface Achado extends Trecho { nota: number; cobre: number }

const VAZIAS = new Set('a o e de da do das dos em no na nos nas um uma uns umas que com por para pra pro se ao aos as os eu ele ela eles elas voce me te meu minha seu sua isso isto esse essa este esta aquele ja mais mas ou como quando onde qual quais foi ser era sao tem ter vai vou fazer faz fez ai la aqui the of to and is in it for on nao sim muito bem so ate sobre entre sem cara tipo coisa algo'.split(' '));
/** Raiz bem simples do português: junta plural, gênero e tempo do verbo sem dicionário. */
export function raiz(p: string): string {
  let x = p;
  if (x.length > 5) x = x.replace(/(amento|imento|acao|acoes|icoes|icao|adores|ador|adora|idades|idade|mente)$/, '');
  if (x.length > 4) x = x.replace(/(ando|endo|indo|aram|eram|iram|ado|ada|ados|adas|ido|ida|idos|idas|ar|er|ir|ou|ei|am|em)$/, '');
  if (x.length > 3) x = x.replace(/(oes|aes|ais|eis|ns)$/, (m) => ({ oes: 'ao', aes: 'ao', ais: 'al', eis: 'el', ns: 'm' })[m]!);
  if (x.length > 3) x = x.replace(/s$/, '');
  if (x.length > 3) x = x.replace(/[aeo]$/, '');
  return x.length >= 2 ? x : p;
}
export const termos = (t: string): string[] => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((p) => p.length > 1 && !VAZIAS.has(p)).map(raiz);

/** Corta um texto em trechos que se leem sozinhos, sem partir parágrafo. */
export function cortar(texto: string, max = 900): { texto: string; linha: number }[] {
  const out: { texto: string; linha: number }[] = []; let atual = ''; let inicio = 1; let linha = 1;
  const fecha = () => { if (atual.trim().length > 20) out.push({ texto: atual.trim(), linha: inicio }); atual = ''; };
  for (const l of texto.split('\n')) {
    if ((!l.trim() && atual.length > max / 2) || atual.length + l.length > max || (/^#{1,3} /.test(l) && atual.length > 200)) { fecha(); inicio = linha; }
    if (!atual) inicio = linha;
    for (let i = 0; i < l.length || i === 0; i += max) { atual += `${l.slice(i, i + max)}\n`; if (l.length > i + max) { fecha(); inicio = linha; } }
    linha += 1;
  }
  fecha(); return out;
}

export class Indice {
  private readonly trechos: { t: Trecho; n: number }[] = [];
  private readonly onde = new Map<string, Map<number, number>>();
  private total = 0;
  get tamanho(): number { return this.trechos.length; }
  por(t: Trecho): void {
    const p = [...termos(t.texto), ...termos(t.onde)]; const i = this.trechos.length;
    this.trechos.push({ t, n: p.length }); this.total += p.length;
    for (const x of p) { let m = this.onde.get(x); if (!m) this.onde.set(x, m = new Map()); m.set(i, (m.get(i) ?? 0) + 1); }
  }
  procurar(pergunta: string, limite = 8, agora = Date.now()): Achado[] {
    const q = [...new Set(termos(pergunta))]; if (!q.length || !this.trechos.length) return [];
    const media = this.total / this.trechos.length; const notas = new Map<number, { nota: number; tem: number }>();
    for (const x of q) {
      const m = this.onde.get(x); if (!m) continue;
      const idf = Math.log(1 + (this.trechos.length - m.size + 0.5) / (m.size + 0.5));
      for (const [i, f] of m) { const a = notas.get(i) ?? { nota: 0, tem: 0 }; a.nota += idf * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * this.trechos[i]!.n / media)); a.tem += 1; notas.set(i, a); }
    }
    const porFonte = new Map<string, number>();
    return [...notas].map(([i, a]) => { const t = this.trechos[i]!.t; const dias = Math.max(0, (agora - Date.parse(t.quando)) / 864e5) || 0; return { ...t, cobre: a.tem / q.length, nota: a.nota * (0.4 + 0.6 * a.tem / q.length) * (1 + 0.25 / (1 + dias / 14)) }; })
      .sort((a, b) => b.nota - a.nota)
      // Um arquivo só não toma a lista inteira.
      .filter((a) => { const n = (porFonte.get(a.fonte + a.onde) ?? 0) + 1; porFonte.set(a.fonte + a.onde, n); return n <= 2; }).slice(0, limite);
  }
}
