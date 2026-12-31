import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pedidoComEstado } from '../src/bots/prompt.ts';
import { PgBotStore } from '../src/bots/store.ts';
import { chaves, tentativas, textoDasTentativas } from '../src/bots/tentativas.ts';
import { CasaStore } from '../src/casa/store.ts';
import { clienteDeTeste, resetTestDb, TEST_URL } from './helpers.ts';

test('tempo do contexto com 200 mil rodadas e 20 mil falhas no PGlite', { skip: !TEST_URL.startsWith('pglite:') }, async t => {
  await resetTestDb();
  const bots = await PgBotStore.open(TEST_URL);
  t.after(() => bots.close());
  const casa = await CasaStore.open(TEST_URL);
  t.after(() => casa.close());
  const db = clienteDeTeste();
  t.after(() => db.end());
  await db.query("INSERT INTO bots(nome,titulo,motor,arquivo,hash) VALUES ('editor','Editor','codex','teste','v1')");
  for (let n = 0; n < 200000; n += 10000) {
    await db.query(`INSERT INTO bots_rodadas(id,bot,bot_hash,motor,pedido,estado,inicio)
      SELECT 'r'||i,'editor','v1','codex','Organizar agenda semanal', 'terminou',now()-i*interval '30 seconds'
      FROM generate_series($1::int,$2::int) i`, [n + 1, n + 10000]);
  }
  await db.query(`INSERT INTO casa_memorias(id,bot,origem,texto)
    SELECT 'm'||i,'editor','bot','Modelo de exemplo '||i FROM generate_series(1,40) i`);
  await db.query(`WITH lote AS (
    INSERT INTO bots_tentativas(rodada,bot,pedido,falha,desfecho,em)
    SELECT 'r'||i,'editor','Organizar agenda semanal','Faltou o dia','Adicionado',now()-i*interval '30 seconds'
    FROM generate_series(1,20000) i RETURNING *
  ) INSERT INTO bots_tentativas_termos SELECT rodada,bot,unnest($1::text[]),em FROM lote`,
  [chaves('Organizar agenda semanal')]);
  const r = { rodada: 'r20001', pedido: 'Organizar catálogo de plantas', falha: 'Faltou agrupar', desfecho: 'Agrupei por categoria' };
  await bots.guardarTentativa('editor', r, []);
  await db.query('ANALYZE bots_rodadas; ANALYZE bots_tentativas; ANALYZE bots_tentativas_termos');
  const pedido = 'Organizar outro catálogo de plantas';
  // Mesma leitura das memórias e mesma montagem do estado, alternando antes e depois.
  const tempos: number[][] = [[], [], []];
  let letras = 0;
  for (let i = 0; i < 22; i++) {
    const depois = i % 2;
    const inicio = performance.now();
    const [ms, lista] = await Promise.all([casa.paraContexto('editor'), depois ? tentativas(bots, 'editor', pedido, []) : []]);
    const estado = { memorias: ms.map(m => '- ' + m.texto).join('\n') };
    const texto = pedidoComEstado(pedido, depois ? { ...estado, tentativas: textoDasTentativas(lista) } : estado);
    tempos[depois]!.push(performance.now() - inicio);
    if (depois) {
      await bots.guardarTentativa('editor', { ...r, rodada: 'r' + (21000 + i), pedido: 'Ordenar agenda semanal' }, []);
      tempos[2]!.push(performance.now() - inicio);
      assert.deepEqual(lista.map(x => x.rodada), [r.rodada]);
      letras = texto.length - pedidoComEstado(pedido, estado).length;
      assert.ok(letras <= 600);
    }
  }
  for (const [i, serie] of tempos.entries()) {
    const ordenados = serie.toSorted((a, b) => a - b);
    t.diagnostic(`${['Antes', 'Depois', 'Depois com gravação'][i]}: primeira ${serie[0]!.toFixed(2)} ms, mediana ${ordenados[5]!.toFixed(2)} ms, máximo ${ordenados[10]!.toFixed(2)} ms, +${i ? letras : 0} caracteres`);
  }
  assert.ok(Math.max(...tempos[2]!) < 50);
  await bots.guardarTentativa('editor', { ...r, rodada: 'r20002', desfecho: 'Agrupei por espécie' }, [r.rodada]);
  assert.deepEqual((await tentativas(bots, 'editor', pedido, [])).map(x => x.rodada), ['r20002']);
  assert.deepEqual(await tentativas(bots, 'outro', pedido, []), []);
  await bots.corrigir('r20002', 'Agrupe por região');
  assert.deepEqual(await tentativas(bots, 'editor', pedido, []), []);
  // A versão anterior só marcava a rodada, mesmo com a migração 035 já aplicada.
  await bots.guardarTentativa('editor', { ...r, rodada: 'r20003' }, []);
  assert.deepEqual((await tentativas(bots, 'editor', pedido, [])).map(x => x.rodada), ['r20003']);
  await db.query('UPDATE bots_rodadas SET correcao_do_dono = $2 WHERE id = $1', ['r20003', 'Agrupe por região']);
  assert.deepEqual(await tentativas(bots, 'editor', pedido, []), []);
});
