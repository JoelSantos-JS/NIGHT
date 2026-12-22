import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { PgDrStore } from '../src/bots/dr/store.ts';
import { resetTestDb, TEST_URL } from './helpers.ts';

describe('Dr. Eclipse no PostgreSQL (migração 017)', () => {
  let store: PgDrStore;
  before(async () => { await resetTestDb(); store = await PgDrStore.open(TEST_URL); });
  after(async () => { await store.close(); });

  test('proposta com número, filtro por estado e classe, atualização e leituras', async () => {
    const corpo = { problema: 'design sem skill', provas: ['r1', 'r2'], mudanca: { arquivo: 'bots/design/BOT.md', acao: 'acrescentar' as const, secao: 'Nunca', texto: '- x' } };
    const a = await store.criar({ tipo: 'regra_bot', bot: 'design', classe: 'c1', casos: ['r1', 'r2'], proposta: corpo });
    const b = await store.criar({ tipo: 'rotina', bot: null, classe: 'c2', casos: [], proposta: { ...corpo, mudanca: null }, estado: 'recusada', motivo: 'trava' });
    assert.equal(a.numero + 1, b.numero);
    assert.equal(a.arquivo, 'bots/design/BOT.md');
    assert.deepEqual((await store.propostas({ estados: ['no_painel'] })).map((p) => p.numero), [a.numero]);
    assert.equal((await store.propostas({ classe: 'c2' }))[0]!.motivo, 'trava');
    const at = await store.atualizar(a.id, { estado: 'aplicada', aprovadaPor: 'joel', conteudoAntes: 'velho', conteudoDepois: 'novo', versaoAntes: 'h1', versaoDepois: 'h2', teste: { casos: 3, antes: 1, depois: 3, motores: ['claude', 'codex'] }, decidido: true });
    assert.equal(at.estado, 'aplicada');
    assert.equal(at.conteudoAntes, 'velho');
    assert.deepEqual(at.teste, { casos: 3, antes: 1, depois: 3, motores: ['claude', 'codex'] });
    assert.ok(at.decididoEm);
    await assert.rejects(store.atualizar(a.id, { numero: 9 } as never), /não muda/);
    assert.equal((await store.proposta(a.numero))!.aprovadaPor, 'joel');
    await store.registrarLeitura({ rotina: 'leitura', desde: '2026-12-01T00:00:00Z', ate: '2026-12-02T00:00:00Z', rodadasLidas: 3, achou: 1, tokens: null, pulou: false });
    await store.registrarLeitura({ rotina: 'leitura', desde: '2026-12-02T00:00:00Z', ate: '2026-12-03T00:00:00Z', rodadasLidas: 0, achou: 0, tokens: null, pulou: true, resumo: 'nada' });
    const u = await store.ultimaLeitura('leitura');
    assert.equal(u!.ate, '2026-12-03T00:00:00.000Z');
    assert.equal(u!.resumo, 'nada');
    assert.equal((await store.leituras({ rotina: 'leitura' })).length, 2);
    assert.equal(await store.ultimaLeitura('semana'), null);
  });
});
