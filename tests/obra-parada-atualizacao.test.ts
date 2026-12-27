import assert from 'node:assert/strict';
import { test } from 'node:test';

test('uma resposta atrasada não troca a última parada nem o ID de Continuar', async t => {
  class Elemento {
    isConnected = true;
    filhos: (Elemento | string)[] = [];
    onclick?: (e: object) => Promise<void>;
    append(f: Elemento | string) { this.filhos.push(f); }
    replaceChildren() { this.filhos = []; }
    setAttribute() {}
    addEventListener(_: string, fn: Elemento['onclick']) { this.onclick = fn; }
    toString(): string { return this.filhos.join(' '); }
  }
  Object.assign(globalThis, {
    Node: Elemento, localStorage: { getItem: () => 'pt' }, location: { origin: 'http://localhost' },
    document: { querySelector: () => ({ content: 'teste' }), createElement: () => new Elemento() },
  });
  let atualizar!: () => void;
  t.mock.method(globalThis, 'setInterval', (fn: () => void) => { atualizar = fn; return 1; });
  const antiga = Promise.withResolvers<Response>();
  const resposta = (id: string) => Response.json({ obras: [], parada: { id, pedido: id, motivo: 'Parada pelo dono.' } });
  const pedidos: unknown[] = [];
  let leituras = 0;
  t.mock.method(globalThis, 'fetch', async (url: string, op: RequestInit) => {
    if (op.method === 'POST') pedidos.push([url, JSON.parse(String(op.body))]);
    return ++leituras === 1 ? antiga.promise : resposta('nova');
  });
  // @ts-expect-error A tela é JS puro.
  const { linhaDaObra } = await import('../src/app/tela/nucleo.js');
  const linha: Elemento = linhaDaObra();
  atualizar();
  await new Promise(ok => setImmediate(ok));
  antiga.resolve(resposta('antiga'));
  await new Promise(ok => setImmediate(ok));
  assert.equal(String(linha), 'Obra parada nova Parada pelo dono. Continuar');
  const botao = (linha.filhos[0] as Elemento).filhos.at(-1) as Elemento;
  await botao.onclick!({ stopPropagation() {} });
  assert.deepEqual(pedidos, [['/api/casa/obra-continuar', { id: 'nova' }]]);
});
