// Onde a medição de tokens fica (migração 019) e o resumo que o Joel pede ("quanto gastei de token essa semana?").

import pg from 'pg';
import { DEFAULT_DATABASE_URL, migrate } from '../memory/pg-memory.ts';
import type { UsoDeTokens } from './uso.ts';

export interface LinhaDeUso {
  origem: string;
  chamadas: number;
  entrada: number;
  saida: number;
  cache: number;
}

export interface UsoStore {
  gravar(u: UsoDeTokens): Promise<void>;
  resumo(dias: number): Promise<LinhaDeUso[]>;
}

/** Junta por origem (bot:design e bot:marketing ficam separados; o resto pelo nome). */
export function somar(usos: (UsoDeTokens & { em?: number })[]): LinhaDeUso[] {
  const m = new Map<string, LinhaDeUso>();
  for (const u of usos) {
    const l = m.get(u.origem) ?? { origem: u.origem, chamadas: 0, entrada: 0, saida: 0, cache: 0 };
    l.chamadas += 1; l.entrada += u.entrada; l.saida += u.saida; l.cache += u.cache;
    m.set(u.origem, l);
  }
  return [...m.values()].sort((a, b) => b.entrada + b.saida - (a.entrada + a.saida));
}

const umaCasa = (x: number) => x.toFixed(1).replace(/\.0$/, '').replace('.', ',');
const mil = (n: number) => (n >= 1_000_000 ? `${umaCasa(n / 1_000_000)} ${n >= 2_000_000 ? 'milhões' : 'milhão'}`
  : n >= 10_000 ? `${Math.round(n / 1000)} mil` : n >= 1000 ? `${umaCasa(n / 1000)} mil` : String(n));

/** Texto curto para a voz e o painel. */
export function textoDoUso(linhas: LinhaDeUso[], dias: number): string {
  if (!linhas.length) return `Nenhuma chamada medida nos últimos ${dias} dias.`;
  const total = linhas.reduce((a, l) => ({ e: a.e + l.entrada, s: a.s + l.saida, c: a.c + l.cache, n: a.n + l.chamadas }), { e: 0, s: 0, c: 0, n: 0 });
  const pct = (c: number, e: number) => (e ? Math.round((100 * c) / e) : 0);
  const partes = linhas.slice(0, 5).map((l) => `${l.origem} ${mil(l.entrada + l.saida)} em ${l.chamadas} chamada${l.chamadas > 1 ? 's' : ''} (${pct(l.cache, l.entrada)}% do cache)`);
  return `Nos últimos ${dias} dias: ${mil(total.e)} tokens de entrada e ${mil(total.s)} de saída em ${total.n} chamada${total.n > 1 ? 's' : ''}; ${pct(total.c, total.e)}% da entrada veio do cache. Maiores: ${partes.join('; ')}.`;
}

export class MemoriaUsoStore implements UsoStore {
  readonly usos: (UsoDeTokens & { em: number })[] = [];
  async gravar(u: UsoDeTokens) { this.usos.push({ ...u, em: Date.now() }); }
  async resumo(dias: number) { return somar(this.usos.filter((u) => u.em >= Date.now() - dias * 86_400_000)); }
}

export class PgUsoStore implements UsoStore {
  private constructor(private readonly pool: pg.Pool) {}
  static async open(connectionString = process.env.NIGHT_DATABASE_URL ?? DEFAULT_DATABASE_URL): Promise<PgUsoStore> {
    const pool = new pg.Pool({ connectionString, max: 2 });
    await migrate(pool);
    return new PgUsoStore(pool);
  }
  async close(): Promise<void> { await this.pool.end(); }
  async gravar(u: UsoDeTokens) {
    await this.pool.query('INSERT INTO uso_tokens (origem, modelo, entrada, saida, cache) VALUES ($1, $2, $3, $4, $5)',
      [u.origem.slice(0, 80), u.modelo.slice(0, 80), Math.round(u.entrada), Math.round(u.saida), Math.round(u.cache)]);
  }
  async resumo(dias: number) {
    const { rows } = await this.pool.query(
      `SELECT origem, count(*)::int AS chamadas, sum(entrada)::bigint AS entrada, sum(saida)::bigint AS saida, sum(cache)::bigint AS cache
       FROM uso_tokens WHERE criado_em > now() - make_interval(days => $1) GROUP BY origem`, [dias]);
    return rows.map((r) => ({ origem: r.origem, chamadas: r.chamadas, entrada: Number(r.entrada), saida: Number(r.saida), cache: Number(r.cache) }))
      .sort((a, b) => b.entrada + b.saida - (a.entrada + a.saida));
  }
}
