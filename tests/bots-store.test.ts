import assert from 'node:assert/strict';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { carregarBots } from '../src/bots/registry.ts';
import { PgBotStore } from '../src/bots/store.ts';
import { lerStreamClaude } from '../src/bots/transcricao.ts';
import { clienteDeTeste, resetTestDb, TEST_URL } from './helpers.ts';

const RAIZ = join(import.meta.dirname, '..');

describe('bots no PostgreSQL (migração 014)', () => {
  let store: PgBotStore;
  before(async () => { await resetTestDb(); store = await PgBotStore.open(TEST_URL); });
  after(async () => { await store.close(); });

  test('rodada de quando o programa fechou no meio é encerrada ao abrir; a que ainda anda fica', async () => {
    const chefe = carregarBots(join(RAIZ, 'bots')).bots.get('chefe')!;
    await store.registrar(chefe);
    const velha = await store.iniciarRodada({ bot: chefe, pedido: 'antiga' }), nova = await store.iniciarRodada({ bot: chefe, pedido: 'de agora' });
    const c = clienteDeTeste(); await c.connect();
    try { await c.query("UPDATE bots_rodadas SET inicio = now() - interval '49 hours' WHERE id = $1", [velha.id]); } finally { await c.end(); }
    const outra = await PgBotStore.open(TEST_URL);
    try {
      assert.equal((await outra.rodada(velha.id))!.estado, 'falhou');
      assert.equal((await outra.rodada(nova.id))!.estado, 'rodando');
    } finally { await outra.close(); }
    const limpar = clienteDeTeste(); await limpar.connect();
    try { await limpar.query('DELETE FROM bots_rodadas'); } finally { await limpar.end(); }
  });

  test('registra, grava a rodada inteira, lista e guarda a correção do dono', async () => {
    const bots = carregarBots(join(RAIZ, 'bots')).bots;
    const design = bots.get('design')!;
    await store.registrar(design);
    await store.registrar({ ...design, hash: 'outro' });
    const c = clienteDeTeste();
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
    await store.terminarRodada(volta.id, { estado: 'terminou', transcricao: lerStreamClaude(''), resultado: 'Rodada interrompida.',
      veredito: null, conferencia: { veredito: null, por: 'interrompida', falta: [], semProva: false, skillIgnorada: null } });
    const parada = await store.rodada(volta.id);
    assert.equal(parada?.veredito, null);
    assert.equal(parada?.conferencia?.por, 'interrompida');
    assert.equal((await store.rodadas()).length, 2);
    assert.deepEqual((await store.rodadas({ bot: 'design' })).map((x) => x.id), [r.id]);
  });

  test('o índice de usos só cobre as rodadas elegíveis, em ordem de consulta', async () => {
    const c = clienteDeTeste();
    try {
      const { rows } = await c.query("SELECT indexdef FROM pg_indexes WHERE tablename='bots_rodadas' AND indexname='bots_rodadas_usos_skills'");
      const sql = rows[0]?.indexdef ?? '';
      assert.match(sql, /\(bot, inicio DESC\) WHERE/);
      for (const filtro of ["estado = 'terminou'", "veredito = 'pronto'", 'origem IS NULL', 'correcao_do_dono IS NULL', 'cardinality(skills_lidas) > 0'])
        assert.ok(sql.includes(filtro), sql);
    } finally { await c.end(); }
  });

  test('mover consulta a tarefa separadamente só para explicar uma recusa', async t => {
    const bot = carregarBots(join(RAIZ, 'bots')).bots.get('chefe')!;
    await store.registrar(bot);
    const { tarefa } = await store.criarTarefa({ titulo: 'Exemplo', dono: bot.nome });
    const ler = t.mock.method(store, 'tarefa');
    await store.moverTarefa(tarefa.id, 'working', bot.nome);
    await store.moverTarefa(tarefa.id, 'review', bot.nome);
    await store.moverTarefa(tarefa.id, 'done', 'checker');
    assert.equal(ler.mock.callCount(), 0);
    await assert.rejects(store.moverTarefa(tarefa.id, 'working', bot.nome), /não volta/);
    await assert.rejects(store.moverTarefa('ausente', 'working', bot.nome), /não existe/);
    assert.equal(ler.mock.callCount(), 2);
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
