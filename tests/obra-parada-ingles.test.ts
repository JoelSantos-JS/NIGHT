import assert from 'node:assert/strict';
import { test } from 'node:test';

test('obra parada traduz o motivo técnico sem alterar o pedido nem a saída do teste', async t => {
  const textos: string[] = [];
  class Elemento {
    append(f: unknown) { if (typeof f === 'string') textos.push(f); }
    replaceChildren() {}
    setAttribute() {}
    addEventListener() {}
  }
  Object.assign(globalThis, {
    Node: Elemento, localStorage: { getItem: () => 'en' }, location: { origin: 'http://localhost' },
    document: { documentElement: {}, querySelector: () => ({ content: 'teste' }), createElement: () => new Elemento() },
  });
  const pedido = '2 de 87 arquivos de teste falharam: Parar';
  const motivos = [pedido, 'o verificador de tipos reclamou: tela.ts(8)'];
  t.mock.method(globalThis, 'setInterval', () => 0);
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    obras: [], parada: { id: 'ultima', pedido, motivo: motivos.shift() },
  }));
  // @ts-expect-error A tela é JS puro.
  const { linhaDaObra } = await import('../src/app/tela/nucleo.js');
  for (const motivo of ['2 of 87 test files failed: Parar', 'Type check failed: tela.ts(8)']) {
    linhaDaObra();
    await new Promise(ok => setImmediate(ok));
    assert.deepEqual(textos.splice(0), ['Stopped improvement', pedido, motivo, 'Continue']);
  }
});
