import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { PgBotStore } from '../src/bots/store.ts';
import { PgUsoStore } from '../src/agents/uso-store.ts';
import type { ConsumoDaConta } from '../src/agents/consumo.ts';
import { CasaStore } from '../src/casa/store.ts';
import { clienteDeTeste, resetTestDb, TEST_URL } from './helpers.ts';

test('abertura com a migração 030 e histórico grande no PGlite', { skip: !TEST_URL.startsWith('pglite:') }, async t => {
  await resetTestDb();
  const db = clienteDeTeste();
  try {
    await db.query('CREATE TABLE schema_migrations(version text PRIMARY KEY, applied_at timestamptz DEFAULT now())');
    const pasta = 'src/memory/migrations';
    for (const f of readdirSync(pasta).sort().filter(f => f.endsWith('.sql') && f < '030')) {
      await db.query(readFileSync(pasta + '/' + f, 'utf8'));
      await db.query('INSERT INTO schema_migrations(version) VALUES($1)', [f]);
    }
    await db.query("INSERT INTO bots(nome,titulo,motor,arquivo,hash) VALUES ('design','Design','codex','teste','v1')");
    for (let n = 0; n < 200000; n += 10000) {
      await db.query(`INSERT INTO bots_rodadas(id,bot,bot_hash,motor,pedido,estado,inicio)
        SELECT 'r'||i,'design','v1','codex',repeat('Teste ',16),'terminou',now()-(200000-i)*interval '30 seconds'
        FROM generate_series($1::int,$2::int) i`, [n + 1, n + 10000]);
    }
  } finally { await db.end(); }
  const inicio = performance.now();
  const bots = await PgBotStore.open(TEST_URL);
  t.after(() => bots.close());
  const ms = performance.now() - inicio;
  t.diagnostic('Abertura e migração de 200 mil rodadas em ' + ms.toFixed(1) + ' ms');
  assert.ok(ms < 2000);
  const casa = await CasaStore.open(TEST_URL);
  t.after(() => casa.close());
  const banco = clienteDeTeste();
  t.after(() => banco.end());
  await banco.query(`INSERT INTO casa_memorias(id,bot,origem,texto)
    SELECT 'm'||n,'design','joel','Use a cor do cartão '||n FROM generate_series(1,40) n`);
  await banco.query(`UPDATE bots_rodadas SET contexto=$1 WHERE inicio>now()-interval '7 days'`,
    [{ memorias: Array.from({ length: 40 }, (_, i) => 'm' + (i + 1)) }]);
  const tempos = [];
  for (let i = 0; i < 11; i++) {
    const a = performance.now();
    const ms = await casa.memoriasDoPainel('design');
    tempos.push(performance.now() - a);
    assert.equal(ms.length, 40);
  }
  const mediana = tempos.sort((a, b) => a - b)[5]!;
  t.diagnostic('Mediana do painel em ' + mediana.toFixed(1) + ' ms');
  assert.ok(mediana < 30);
});

test('busca a mensagem apenas da última alteração válida da habilidade', async t => {
  await resetTestDb();
  const casa = await CasaStore.open(TEST_URL);
  t.after(() => casa.close());
  const db = clienteDeTeste();
  t.after(() => db.end());
  const canal = 'bot:editor';
  await casa.garantirCanal({ id: canal, nome: 'editor', tipo: 'direto', bots: ['editor'] });
  await db.query(`INSERT INTO casa_mensagens(id, canal, autor, texto)
    SELECT 'm'||n,'bot:editor','editor','Exemplo' FROM generate_series(1,10000) n`);
  await db.query(`INSERT INTO casa_mudancas(id,quem,tipo,alvo,resumo,depois,criado_em)
    SELECT 'd'||n,'editor','habilidade','cores','Teste','Nova',now()-(21-n)*interval '1 minute'
    FROM generate_series(1,20) n`);
  await casa.desfazerMudanca('d20');
  await casa.criarMensagem({ canal, autor: 'editor', texto: 'Última válida', meta: { mudancas: [{ id: 'd19' }] } });
  const consulta = t.mock.method(casa as any, 'q');
  const fontes = await casa.fontesDasHabilidades(['cores'], new Date(Date.now() + 1000).toISOString());
  assert.equal(fontes.get('cores').canal, canal);
  const [sql, parametros] = consulta.mock.calls[0]!.arguments as [string, unknown[]];
  const plano = await db.query('EXPLAIN (ANALYZE, FORMAT JSON) ' + sql, parametros);
  const raiz = plano.rows[0]!['QUERY PLAN'][0].Plan;
  function visitas(no: any): number {
    const leituras = no['Actual Loops'] * (no['Actual Rows'] + (no['Rows Removed by Filter'] ?? 0));
    return Math.max(leituras, no['Rows Removed by Join Filter'] ?? 0, ...(no.Plans ?? []).map(visitas));
  }
  assert.ok(visitas(raiz) <= 10001, 'no máximo uma passagem pelas mensagens');
});

test('aviso compartilha o cálculo e traz só o resumo de 200 mil rodadas', { skip: !TEST_URL.startsWith('pglite:') }, async t => {
  await resetTestDb();
  const uso = await PgUsoStore.open(TEST_URL);
  t.after(() => uso.close());
  const db = clienteDeTeste();
  t.after(() => db.end());
  await db.query("INSERT INTO bots(nome,titulo,motor,arquivo,hash) SELECT b,b,'codex','teste','v' FROM unnest('{design,editor}'::text[]) b");
  for (let i = 0; i < 200000; i += 10000) {
    await db.query(`WITH lote AS (
      INSERT INTO bots_rodadas(id,bot,bot_hash,motor,pedido,pedido_bot,pedido_id)
      SELECT 'r'||n,CASE WHEN n<=3 THEN 'design' ELSE 'editor' END,'v','codex','Teste',
        CASE WHEN n<=4 THEN 'design' ELSE 'editor' END,'p'||n
      FROM generate_series($1::int,$2::int) n RETURNING id
    ) INSERT INTO uso_tokens(rodada_id,conta_id,origem,modelo,entrada,saida)
      SELECT id,'a','teste','codex',CASE WHEN id='r4' THEN 200000 ELSE 1 END,0 FROM lote`, [i + 1, i + 10000]);
  }
  await db.query('ANALYZE bots_rodadas');
  await db.query('ANALYZE uso_tokens');
  const conta = { id: 'a', nome: 'Teste', em: new Date().toISOString(),
    janelas: [{ nome: 'semana', minutos: 10080, usado: 80, volta: new Date(Date.now() + 3600000).toISOString() }] } as ConsumoDaConta;
  const q = t.mock.method((uso as any).pool, 'query');
  const consultar = () => uso.semana([conta], 'design');
  const inicio = performance.now();
  const a = await consultar();
  const meio = performance.now();
  const linhas = (await q.mock.calls[0]!.result as any).rows.length;
  const b = await consultar();
  t.diagnostic(`200 mil rodadas: ${(meio - inicio).toFixed(1)} ms, repetição ${(performance.now() - meio).toFixed(1)} ms, linhas recebidas ${linhas}`);
  assert.equal(Math.round(a.aviso!.parte), 40);
  assert.deepEqual(a, b);
  assert.equal(linhas, 1);
  assert.equal(q.mock.callCount(), 1);
  const [sql, args] = q.mock.calls[0]!.arguments as [string, unknown[]];
  const plano = await db.query('EXPLAIN (ANALYZE, FORMAT JSON) ' + sql, args);
  function conferir(no: any) {
    if (no['Relation Name'] === 'bots_rodadas') {
      const visitas = no['Actual Loops'] * (no['Actual Rows'] + (no['Rows Removed by Filter'] ?? 0));
      t.diagnostic('Rodadas: ' + no['Node Type'] + ', ' + visitas + ' visitadas');
      assert.equal(no['Actual Loops'], 1);
      assert.equal(visitas, 4);
    }
    no.Plans?.forEach(conferir);
  }
  conferir(plano.rows[0]!['QUERY PLAN'][0].Plan);
});
