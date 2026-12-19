import assert from 'node:assert/strict';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import pg from 'pg';
import { carregarBots } from '../src/bots/registry.ts';
import { PgBotStore } from '../src/bots/store.ts';
import { lerStreamClaude } from '../src/bots/transcricao.ts';
import { resetTestDb, TEST_URL } from './helpers.ts';

const RAIZ = join(import.meta.dirname, '..');

describe('bots no PostgreSQL (migração 014)', () => {
  let store: PgBotStore;
  before(async () => { await resetTestDb(); store = await PgBotStore.open(TEST_URL); });
  after(async () => { await store.close(); });

  test('registra, grava a rodada inteira, lista e guarda a correção do dono', async () => {
    const bots = carregarBots(join(RAIZ, 'bots')).bots;
    const design = bots.get('design')!;
    await store.registrar(design);
    await store.registrar({ ...design, hash: 'outro' });
    const c = new pg.Client({ connectionString: TEST_URL });
    await c.connect();
    try {
      assert.equal((await c.query("SELECT hash FROM bots WHERE nome = 'design'")).rows[0].hash, 'outro', 'atualiza o hash');
    } finally {
      await c.end();
    }
    const r = await store.iniciarRodada({ bot: design, pedido: 'faz a landing' });
    assert.equal(r.estado, 'rodando');
    const t = lerStreamClaude(JSON.stringify({ type: 'result', subtype: 'success', result: 'ok', usage: { input_tokens: 3, output_tokens: 2 } }));
    t.skillsLidas = ['frontend-design'];
    const conferencia = { veredito: 'pronto' as const, falta: [], skillIgnorada: 'ui-ux-pro-max', semProva: false, por: 'regras' };
    const fim = await store.terminarRodada(r.id, { estado: 'terminou', transcricao: t, resultado: 'ok', veredito: 'pronto', conferencia });
    assert.deepEqual(fim.conferencia, conferencia);
    assert.equal(fim.volta, 0);
    assert.equal(fim.estado, 'terminou');
    assert.deepEqual(fim.skillsLidas, ['frontend-design']);
    assert.deepEqual(fim.tokens, { entrada: 3, saida: 2, cache: 0 });
    assert.equal(fim.transcricao.resultado, 'ok');
    await assert.rejects(store.terminarRodada(r.id, { estado: 'falhou', transcricao: t, resultado: 'x', veredito: null }), /já terminou/);
    await store.corrigir(r.id, 'o botão tinha que ser verde');
    assert.equal((await store.rodada(r.id))!.correcaoDoDono, 'o botão tinha que ser verde');
    await store.registrar(bots.get('chefe')!);
    const volta = await store.iniciarRodada({ bot: bots.get('chefe')!, pedido: 'organiza', tarefaId: 't1', volta: 2 });
    assert.equal(volta.volta, 2);
    assert.equal(volta.tarefaId, 't1');
    assert.equal((await store.rodadas()).length, 2);
    assert.deepEqual((await store.rodadas({ bot: 'design' })).map((x) => x.id), [r.id]);
  });

  test('quadro e caixa: id estável não duplica, done só pelo checker depois de review', async () => {
    const bots = carregarBots(join(RAIZ, 'bots')).bots;
    for (const b of bots.values()) await store.registrar(b);
    const { tarefa: pai } = await store.criarTarefa({ titulo: 'lança a oferta 2', dono: 'chefe' });
    const a = await store.criarTarefa({ id: 'p1', titulo: 'landing', dono: 'design', pai: pai.id });
    const b = await store.criarTarefa({ id: 'p1', titulo: 'outra coisa', dono: 'design', pai: pai.id });
    assert.equal(a.criada, true);
    assert.equal(b.criada, false);
    assert.equal(b.tarefa.titulo, 'landing');
    await store.moverTarefa('p1', 'working', 'design');
    await assert.rejects(store.moverTarefa('p1', 'done', 'design'), /só a conferência/);
    await assert.rejects(store.moverTarefa('p1', 'done', 'checker'), /review antes/);
    await store.moverTarefa('p1', 'review', 'design');
    const feita = await store.moverTarefa('p1', 'done', 'checker');
    assert.equal(feita.estado, 'done');
    await assert.rejects(store.moverTarefa('p1', 'working', 'design'), /não volta/);
    await store.moverTarefa(pai.id, 'blocked', 'freio', 'teto de rodadas');
    assert.deepEqual((await store.tarefas({ estados: ['blocked'] })).map((t) => [t.id, t.motivo]), [[pai.id, 'teto de rodadas']]);
    assert.deepEqual((await store.tarefas({ pai: pai.id })).map((t) => t.id), ['p1']);
    const m1 = await store.criarMensagem({ id: 'p1', tarefaId: 'p1', de: 'chefe', para: 'design', corpo: { objetivo: 'landing' } });
    const m2 = await store.criarMensagem({ id: 'p1', tarefaId: 'p1', de: 'chefe', para: 'design', corpo: { objetivo: 'repetido' } });
    assert.equal(m1.criada, true);
    assert.equal(m2.criada, false);
    assert.deepEqual(m2.mensagem.corpo, { objetivo: 'landing' });
    await store.responderMensagem('p1', { status: 'pronto', resultado: 'index.html', prova: 'relatorio.json' });
    const [m] = await store.mensagens({ bot: 'design' });
    assert.deepEqual(m!.resposta, { status: 'pronto', resultado: 'index.html', prova: 'relatorio.json' });
    assert.equal((await store.mensagens({ bot: 'radar' })).length, 0);
  });
});
