import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fundo } from './em-fundo-ajuda.ts';

test('worker que morre no pedido ou parado não derruba o programa nem prende o próximo pedido', async () => {
  assert.equal(await fundo('eco', 'a'), 'a');
  await assert.rejects(fundo('morrer'), /interrompido/);
  assert.equal(await fundo('eco', 'b'), 'b');
  assert.equal(await fundo('cair'), 'ok');
  await new Promise(ok => setTimeout(ok, 200));
  assert.equal(await fundo('eco', 'c'), 'c');
});
