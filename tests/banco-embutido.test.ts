import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import type pg from 'pg';
import { abrirPool } from '../src/memory/banco.ts';
import { PgMemory } from '../src/memory/pg-memory.ts';

describe('banco embutido (PGlite)', () => {
  const pasta = join(mkdtempSync(join(tmpdir(), 'night-pglite-')), 'banco');
  const url = `pglite:${pasta}`;
  let a: pg.Pool; let b: pg.Pool;
  before(async () => { a = abrirPool(url, 5); b = abrirPool(url, 2); await a.query('CREATE TABLE t (id int PRIMARY KEY, n bigint, j jsonb, quando timestamptz DEFAULT now())'); });
  after(async () => { await a.end(); await b.end(); });

  test('devolve os mesmos tipos do pg: rowCount, bigint em texto, json e data', async () => {
    const r = await a.query('INSERT INTO t (id, n, j) VALUES ($1, $2, $3) RETURNING *', [1, 9007199254740993n.toString(), JSON.stringify({ a: 1 })]);
    assert.equal(r.rowCount, 1);
    assert.equal(r.rows[0].n, '9007199254740993');
    assert.deepEqual(r.rows[0].j, { a: 1 });
    assert.ok(r.rows[0].quando instanceof Date);
    assert.equal((await b.query('SELECT * FROM t')).rowCount, 1);
    assert.equal((await b.query('UPDATE t SET n = $1 WHERE id = 99', [undefined])).rowCount, 0);
  });

  test('transação de um não mistura com a consulta de outro, e devolver o cliente sem fechar desfaz', async () => {
    const c = await a.connect();
    await c.query('BEGIN');
    await c.query('INSERT INTO t (id) VALUES (2)');
    let visto: number | null = null;
    const fora = b.query('SELECT count(*) AS n FROM t WHERE id = 2').then((r) => { visto = Number(r.rows[0].n); });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(visto, null, 'espera a transação acabar');
    await c.query('ROLLBACK');
    c.release();
    await fora;
    assert.equal(visto, 0);
    const d = await a.connect();
    await d.query('BEGIN');
    await d.query('INSERT INTO t (id) VALUES (3)');
    d.release();
    assert.equal((await b.query('SELECT 1 FROM t WHERE id = 3')).rowCount, 0);
  });

  test('trava de execução: só um tem', async () => {
    const [x, y] = [await a.connect(), await b.connect()];
    const pega = async (c: pg.PoolClient) => (await c.query('SELECT pg_try_advisory_lock($1) AS ok', [7])).rows[0].ok as boolean;
    assert.deepEqual([await pega(x), await pega(y), await pega(x)], [true, false, true]);
    x.release();
    assert.equal(await pega(y), true);
    y.release();
  });

  test('outro processo na mesma pasta é recusado; trava de processo morto não prende', async () => {
    const codigo = `import { abrirPool } from ${JSON.stringify(new URL('../src/memory/banco.ts', import.meta.url).href)}; await abrirPool(${JSON.stringify(url)}, 1).query('SELECT 1').then(() => console.log('abriu'), (e) => console.log(e.message)); process.exit(0);`;
    const r = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', codigo], { cwd: join(import.meta.dirname, '..'), encoding: 'utf8' });
    assert.match(r.stdout, /já está aberto/, r.stderr);
    const outra = join(mkdtempSync(join(tmpdir(), 'night-pglite-')), 'banco');
    writeFileSync(`${outra}.trava`, '999999999');
    const p = abrirPool(`pglite:${outra}`, 1);
    assert.equal((await p.query('SELECT 1 AS um')).rows[0].um, 1);
    await p.end();
    assert.equal(existsSync(`${outra}.trava`), false);
  });

  test('migrações, busca em português e dados que ficam depois de fechar', async () => {
    const u = `pglite:${join(mkdtempSync(join(tmpdir(), 'night-pglite-')), 'banco')}`;
    let m = await PgMemory.open(u);
    await m.saveIdea({ projectId: null, title: 'Receitas rápidas', transcript: 'um aplicativo de receitas', notes: '', tags: ['app'] } as never);
    await m.close();
    m = await PgMemory.open(u);
    assert.equal((await m.findIdeas({ text: 'receita' })).length, 1);
    await m.close();
  });
});
