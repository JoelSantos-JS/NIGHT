// A conta de tokens: conversa retomada, rodada cortada, o dia explicado e o limite por dia.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { TotaisDoCodex } from '../src/agents/uso.ts';
import { lerStreamClaude } from '../src/bots/transcricao.ts';
import { ficha, fim, linha, montarCasa, type Roteiro } from './casa-ajuda.ts';

test('conversa retomada no Codex conta só o que a fala gastou, mesmo depois de reiniciar', () => {
  const arq = join(mkdtempSync(join(tmpdir(), 'gasto-')), 'x', 'totais.json'); const t = new TotaisDoCodex(arq);
  // Os números de verdade de 26/12: total de entrada 19.570, 39.339 e 59.308.
  assert.deepEqual(t.desta('s1', { entrada: 19570, saida: 17, cache: 0 }, false), { entrada: 19570, saida: 17, cache: 0 });
  assert.deepEqual(t.desta('s1', { entrada: 19772, saida: 35, cache: 19567 }, true), { entrada: 202, saida: 18, cache: 19567 });
  assert.deepEqual(new TotaisDoCodex(arq).desta('s1', { entrada: 19975, saida: 51, cache: 39333 }, true), { entrada: 203, saida: 16, cache: 19766 });
  assert.deepEqual(t.desta('s2', { entrada: 5, saida: 5, cache: 0 }, true), { entrada: 5, saida: 5, cache: 0 }, 'sem o total de antes, vale como veio');
  assert.deepEqual(t.desta('s2', { entrada: 3, saida: 2, cache: 0 }, true), { entrada: 3, saida: 2, cache: 0 }, 'menor que antes: é por fala');
});
test('rodada cortada no meio também gastou; com o total do fim, só ele conta', () => {
  const a = (id: string, e: number, s: number) => linha({ type: 'assistant', message: { id, content: [{ type: 'text', text: 'oi' }], usage: { input_tokens: e, cache_creation_input_tokens: 10, cache_read_input_tokens: 100, output_tokens: s } } });
  const cortada = [a('m1', 1, 2), a('m1', 1, 5), a('m2', 2, 7)].join('\n');
  assert.deepEqual(lerStreamClaude(cortada).tokens, { entrada: 23, saida: 12, cache: 200 });
  assert.deepEqual(lerStreamClaude(`${cortada}\n${linha({ type: 'result', subtype: 'success', result: 'x', usage: { input_tokens: 1, output_tokens: 1 } })}`).tokens, { entrada: 1, saida: 1, cache: 0 });
});
test('o dia explicado: o que ele pediu, o que rodou sozinho, e o limite que ele escolhe', async () => {
  const roteiro: Roteiro = () => fim('oi'); const c = await montarCasa((r) => roteiro(r), [ficha('dr-night', { comanda: true })]);
  try {
    await c.conversar('bot:dr-night', 'quanto é dois mais dois?');
    await c.casa.conversas.enviar('bot:dr-night', { texto: '⚡ Chegou um aviso\n\nveja' });
    const g = await c.ate(async () => { const x = await c.ler('gasto-hoje'); return x.sozinho > 0 && x.maiores.length === 2 ? x : null; });
    assert.ok(g.hoje > 0); assert.equal(g.pedido + g.sozinho + g.conferencias, g.hoje); assert.ok(g.pedido > 0); assert.equal(g.ontem, 0); assert.equal(g.teto, 0);
    assert.ok(g.maiores.some((m: any) => /dois mais dois/.test(m.texto)));
    await c.fazer('gasto-teto', { tokens: 500000 }); assert.equal((await c.ler('gasto-hoje')).teto, 500000); await c.fazer('gasto-teto', { tokens: 0 }); assert.equal((await c.ler('gasto-hoje')).teto, 0);
    await assert.rejects(c.fazer('gasto-teto', { tokens: -1 }));
  } finally { await c.fechar(); }
});
