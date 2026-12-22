// Leva os dados de um banco do DarkLune para outro (do PostgreSQL do PC para o embutido do app, ou de volta para um
// servidor). Copia tudo de todas as tabelas; o destino precisa estar sem dados. A origem só é lida.

import type pg from 'pg';
import { migrate } from './pg-memory.ts';

const id = (s: string) => `"${s.replace(/"/g, '""')}"`;

export async function levarBanco(de: pg.Pool, para: pg.Pool, avisar: (t: string) => void = () => {}): Promise<Record<string, number>> {
  await migrate(para);
  const tabelas = async (p: pg.Pool) => (await p.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> 'schema_migrations' ORDER BY 1")).rows.map((r) => r.table_name as string);
  const versoes = async (p: pg.Pool) => (await p.query('SELECT version FROM schema_migrations ORDER BY 1')).rows.map((r) => r.version as string);
  const [va, vb] = [await versoes(de), await versoes(para)];
  if (va.join() !== vb.join()) throw new Error('Os dois bancos estão em versões diferentes. Abra o DarkLune uma vez na origem para ele se atualizar e tente de novo.');
  const nomes = await tabelas(de);
  // Tabela que já nasce com linhas pela migração não conta como dado do dono; qualquer outra linha impede.
  for (const t of nomes) {
    if (Number((await para.query(`SELECT count(*) AS n FROM ${id(t)}`)).rows[0].n) > 0) throw new Error(`O banco de destino já tem dados (${t}). Nada foi copiado.`);
  }
  const copiadas: Record<string, number> = {};
  const c = await para.connect();
  try {
    await c.query('BEGIN');
    // Sem conferir chave estrangeira linha a linha: a ordem das tabelas deixa de importar.
    await c.query("SET LOCAL session_replication_role = 'replica'");
    for (const t of nomes) {
      const colunas = (await de.query(
        "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND is_generated = 'NEVER' ORDER BY ordinal_position", [t])).rows.map((r) => id(r.column_name as string)).join(', ');
      const linhas = (await de.query(`SELECT to_jsonb(x)::text AS j FROM (SELECT ${colunas} FROM ${id(t)}) x`)).rows.map((r) => r.j as string);
      for (let i = 0; i < linhas.length; i += 200) {
        await c.query(`INSERT INTO ${id(t)} (${colunas}) OVERRIDING SYSTEM VALUE SELECT ${colunas} FROM jsonb_populate_recordset(NULL::${id(t)}, $1::jsonb)`, [`[${linhas.slice(i, i + 200).join(',')}]`]);
      }
      copiadas[t] = linhas.length;
      if (linhas.length) avisar(`${t}: ${linhas.length}`);
    }
    // Contadores continuam de onde pararam: a próxima oferta não repete número.
    for (const s of (await c.query("SELECT sequencename AS s FROM pg_sequences WHERE schemaname = 'public'")).rows as { s: string }[]) {
      const o = (await de.query(`SELECT last_value, is_called FROM ${id(s.s)}`)).rows[0] as { last_value: string; is_called: boolean };
      await c.query('SELECT setval($1::regclass, $2::bigint, $3::boolean)', [id(s.s), o.last_value, o.is_called]);
    }
    await c.query('COMMIT');
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
  }
  return copiadas;
}
