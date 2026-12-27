import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { test } from 'node:test';
import { startNightServer, type ServerDeps } from '../src/app/server.ts';
import type { Casa } from '../src/casa/casa.ts';
import { rotasDoLider } from '../src/casa/http.ts';
import { Obras } from '../src/casa/obras.ts';

test('a tela mostra só a última parada junto da fila e continua pelo id, com o pedido inteiro', async t => {
  mkdirSync('.tmp', { recursive: true });
  const melhorias = { pasta: mkdtempSync('.tmp/parada-'), impede: () => null };
  const obras = new Obras({ melhorias } as ConstructorParameters<typeof Obras>[0]);
  t.mock.method(obras, 'iniciar', () => {}); // Só enfileira, sem chamar IA.
  const casa = {
    obras, o: { data: melhorias.pasta, orquestra: { botsCompletos: () => [] } },
    contaDaVoz: {}, servidorSubiu() {},
    principal: { bot: () => ({ nome: 'lider' }) }, conversas: { pausado: () => false },
  } as unknown as Casa;
  const servidor = await startNightServer({ casa } as ServerDeps, { port: 0, redes: () => [] });
  t.after(() => servidor.close());
  const endereco = new URL(servidor.painelUrl).origin;
  const pagina = await (await fetch(servidor.painelUrl)).text();
  const token = /name="night-token" content="([0-9a-f]+)"/.exec(pagina)?.[1];
  assert.ok(token);
  const ler = async () => (await fetch(endereco + '/api/casa/obras')).json() as Promise<any>;
  const continuar = (id: string) => fetch(endereco + '/api/casa/obra-continuar', {
    method: 'POST', headers: { Origin: endereco, 'X-Night': token }, body: JSON.stringify({ id }),
  });
  const iniciar = (pedido: string) => obras.comecar({ bot: 'lider', canal: 'bot:lider', fio: null },
    pedido, 'pequena', Promise.resolve(true)).id;
  assert.equal((await ler()).parada, null);
  const ativa = iniciar('Em curso');
  const antiga = iniciar('Antiga');
  obras.parar(antiga);
  const pedido = 'Consertar\n  a tela ' + 'detalhe '.repeat(50);
  const id = iniciar(pedido);
  obras.parar(id);
  const dados = await ler();
  assert.equal(dados.obras[0].id, ativa);
  assert.equal(dados.parada?.id, id);
  assert.match(dados.parada.pedido, /^Consertar a tela .*…$/);
  assert.equal(dados.parada.motivo, 'Parada pelo dono.');
  await assert.rejects(rotasDoLider(casa).fazer('obra-continuar', { id }), /autorizar/);
  for (const invalido of ['', antiga, ativa, 'desconhecida']) assert.equal((await continuar(invalido)).ok, false);
  assert.equal((await continuar(dados.parada.id)).status, 200);
  assert.deepEqual(obras.ver().map(x => x.pedido), ['Em curso', pedido]);
  assert.equal((await ler()).parada, null);
  assert.equal((await continuar(id)).ok, false);
});

test('a linha em inglês mantém o pedido original e Continuar envia só o id exibido', async t => {
  class Elemento {
    filhos: (Elemento | string)[] = [];
    onclick?: (e: object) => Promise<void>;
    append(f: Elemento | string) { this.filhos.push(f); }
    replaceChildren() { this.filhos = []; }
    setAttribute() {}
    addEventListener(_: string, fn: Elemento['onclick']) { this.onclick = fn; }
    toString(): string { return this.filhos.join(' '); }
  }
  Object.assign(globalThis, {
    Node: Elemento, localStorage: { getItem: () => 'en' }, location: { origin: 'http://localhost' },
    document: { documentElement: {}, querySelector: () => ({ content: 'teste' }), createElement: () => new Elemento() },
  });
  t.mock.method(globalThis, 'setInterval', () => 0);
  const posts: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, op: RequestInit) => {
    if (op.method === 'POST') posts.push([url, JSON.parse(String(op.body))]);
    return Response.json({ obras: [{ id: 'ativa', pedido: 'Atual', etapa: 'fila' }],
      parada: posts.length ? null : { id: 'ultima', pedido: 'Parar', motivo: 'Parada pelo dono.' } });
  });
  // @ts-expect-error A tela é JS puro.
  const { linhaDaObra } = await import('../src/app/tela/nucleo.js');
  const linha: Elemento = linhaDaObra();
  await new Promise(ok => setImmediate(ok));
  assert.match(String(linha), /Atual.*Stop.*Parar.*Stopped by the owner.*Continue/);
  const parada = linha.filhos[1] as Elemento;
  const botao = parada.filhos.at(-1) as Elemento;
  await botao.onclick!({ stopPropagation() {} });
  assert.deepEqual(posts, [['/api/casa/obra-continuar', { id: 'ultima' }]]);
  assert.doesNotMatch(String(linha), /Continue/);
});
