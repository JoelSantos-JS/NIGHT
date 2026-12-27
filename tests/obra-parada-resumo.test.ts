import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Casa } from '../src/casa/casa.ts';
import { rotasDoLider } from '../src/casa/http.ts';
import { Obras } from '../src/casa/obras.ts';

test('a última parada limita pedido e motivo a 120 sem deixar meio emoji na linha', async () => {
  mkdirSync('.tmp', { recursive: true });
  const pasta = mkdtempSync('.tmp/resumo-');
  const inicio = 'a'.repeat(118);
  const pedido = inicio + '🌙 detalhe'.repeat(50);
  const motivo = 'Erro\n  ' + 'b'.repeat(200);
  writeFileSync(join(pasta, 'obras.json'), JSON.stringify({
    fila: [], tempos: {}, historico: [{ id: 'ultima', pedido, motivo, tamanho: 'media' }],
  }));
  const obras = new Obras({ melhorias: { pasta } } as ConstructorParameters<typeof Obras>[0]);
  const casa = { obras, o: { data: pasta, orquestra: { botsCompletos: () => [] } } } as unknown as Casa;
  const { parada } = await rotasDoLider(casa).ler('obras', new URLSearchParams()) as { parada: unknown };
  assert.deepEqual(parada, { id: 'ultima', pedido: inicio + '…', motivo: 'Erro ' + 'b'.repeat(114) + '…' });
  assert.equal(obras.paradas()[0]?.pedido, pedido);
});

test('a linha em inglês reconhece os motivos sem acento em revisão e mantém texto livre', async t => {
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
  t.mock.method(globalThis, 'setInterval', () => 0);
  const motivos = ['A revisao recusou a diferença sem explicar.', 'O programa mudou de novo durante a revisao.',
    'nada mudou na cópia', 'Parar'];
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    obras: [], parada: { id: 'ultima', pedido: 'Parar', motivo: motivos.shift() },
  }));
  // @ts-expect-error A tela é JS puro.
  const { linhaDaObra } = await import('../src/app/tela/nucleo.js');
  for (const esperado of ['The review rejected the changes without explanation.',
    'The program changed again during the review.', 'Nothing changed in the copy.', 'Parar']) {
    linhaDaObra();
    await new Promise(ok => setImmediate(ok));
    assert.deepEqual(textos.splice(0), ['Stopped improvement', 'Parar', esperado, 'Continue']);
  }
});
