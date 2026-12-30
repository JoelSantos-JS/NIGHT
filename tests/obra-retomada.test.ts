import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { test } from 'node:test';
import { startNightServer, type ServerDeps } from '../src/app/server.ts';
import type { Casa } from '../src/casa/casa.ts';
import { Obras } from '../src/casa/obras.ts';
import { PortaDeFerramentas } from '../src/casa/porta-de-ferramentas.ts';

for (const via of ['tela', 'conversa']) test(`retomar pela ${via} consome o id nas duas entradas mesmo após reabrir`, async t => {
  mkdirSync('.tmp', { recursive: true });
  const melhorias = { pasta: mkdtempSync('.tmp/retomada-'), impede: (): string | null => null };
  const origem = { bot: 'lider', canal: 'bot:lider', fio: null };
  async function abrir() {
    const obras = new Obras({ melhorias } as ConstructorParameters<typeof Obras>[0]);
    t.mock.method(obras, 'iniciar', () => {}); // Exercita a fila real sem acionar IA.
    const casa = {
      obras, melhorias, o: { data: melhorias.pasta, orquestra: { botsCompletos: () => [] } },
      contaDaVoz: {}, servidorSubiu() {},
      principal: { bot: () => ({ nome: origem.bot }) }, conversas: { pausado: () => false },
    } as unknown as Casa;
    const servidor = await startNightServer({ casa } as ServerDeps, { port: 0 });
    const endereco = new URL(servidor.painelUrl).origin;
    const pagina = await (await fetch(servidor.painelUrl)).text();
    const token = /name="night-token" content="([0-9a-f]+)"/.exec(pagina)?.[1];
    assert.ok(token);
    const porta = new PortaDeFerramentas({
      base: () => endereco, melhorias, obras, origem: () => origem, autorizou: async () => true,
      comando: { pedidoDele: () => 'continue a obra', falando: () => true }, conectores: { listar: () => [] },
    } as unknown as ConstructorParameters<typeof PortaDeFerramentas>[0]);
    const s = (await porta.abrir({ nome: origem.bot, comanda: true, conectores: [] } as any, 'conversa'))!;
    return {
      obras,
      fechar: async () => { s.fechar(); await obras.fechar(); await servidor.close(); },
      parada: async () => (await (await fetch(endereco + '/api/casa/obras')).json() as any).parada,
      tela: async (id: string) => (await fetch(endereco + '/api/casa/obra-continuar', {
        method: 'POST', headers: { Origin: endereco, 'X-Night': token }, body: JSON.stringify({ id }),
      })).status,
      conversa: async (id: string) => JSON.stringify(await porta.atender(s.token, {
        id: 1, method: 'tools/call', params: { name: 'obra_comecar', arguments: { continuar: id } },
      })),
    };
  }
  let c = await abrir();
  t.after(() => c.fechar());
  const { id } = c.obras.comecar(origem, 'Corrigir busca', 'pequena', Promise.resolve(true));
  c.obras.parar(id);
  if (via === 'tela') assert.equal(await c.tela(id), 200);
  else assert.match(await c.conversa(id), /na fila/);
  assert.equal(await c.parada(), null);
  await c.fechar();
  c = await abrir();
  assert.equal(await c.parada(), null);
  assert.equal(await c.tela(id), 409);
  assert.match(await c.conversa(id), /Obra parada não encontrada/);
  assert.equal(c.obras.ver().length, 1);
  const novo = c.obras.ver()[0]!.id;
  c.obras.parar(novo);
  const bloqueio = t.mock.method(melhorias, 'impede', () => 'Obra indisponível.');
  assert.match(await c.conversa(novo), /Obra indisponível/);
  bloqueio.mock.restore();
  assert.equal((await c.parada()).id, novo);
  assert.equal(await c.tela(novo), 200);
  assert.match(await c.conversa(id), /Obra parada não encontrada/);
});

test('parar, continuar e parar de novo antes de a primeira parada guardar não perde as alterações', async t => {
  mkdirSync('.tmp', { recursive: true });
  const pasta = mkdtempSync('.tmp/retomada-');
  let soltar!: (v: { diferenca: string }) => void;
  const melhorias = { pasta, impede: () => null, copia: () => pasta, largar() {}, comparar: () => new Promise(ok => { soltar = ok; }) };
  const obras = new Obras({ melhorias } as unknown as ConstructorParameters<typeof Obras>[0]);
  t.mock.method(obras, 'iniciar', () => {});
  const origem = { bot: 'lider', canal: 'bot:lider', fio: null };
  const um = obras.comecar(origem, 'Corrigir busca', 'pequena', Promise.resolve(true));
  (obras as unknown as { fila: { copia?: string }[] }).fila[0]!.copia = 'c1';
  obras.parar(um.id);
  const dois = obras.comecar(origem, '', '', Promise.resolve(true), um.id);
  obras.parar(dois.id);
  await new Promise(ok => setTimeout(ok, 5));
  soltar({ diferenca: 'diff --git a/src/x.ts b/src/x.ts\n+conserto\n' });
  await obras.fechar();
  const historico = (new Obras({ melhorias } as unknown as ConstructorParameters<typeof Obras>[0]) as unknown as { historico: { id: string; antiga?: string }[] }).historico;
  assert.match(historico.find(p => p.id === dois.id)?.antiga ?? '', /conserto/);
});

test('a linha em inglês traduz os dois motivos de reversão sem traduzir o pedido', async t => {
  class Elemento {
    filhos: (Elemento | string)[] = [];
    append(f: Elemento | string) { this.filhos.push(f); }
    replaceChildren() { this.filhos = []; }
    setAttribute() {}
    addEventListener() {}
    toString(): string { return this.filhos.join(' '); }
  }
  Object.assign(globalThis, {
    Node: Elemento, localStorage: { getItem: () => 'en' }, location: { origin: 'http://localhost' },
    document: { documentElement: {}, querySelector: () => ({ content: 'teste' }), createElement: () => new Elemento() },
  });
  t.mock.method(globalThis, 'setInterval', () => 0);
  const motivos = ['a instalação foi interrompida', 'o DarkLune não abriu com ela, então voltou sozinho'];
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    obras: [], parada: { id: 'ultima', pedido: 'Parar', motivo: motivos.shift() },
  }));
  // @ts-expect-error A tela é JS puro.
  const { linhaDaObra } = await import('../src/app/tela/nucleo.js');
  const linhas = [linhaDaObra(), linhaDaObra()];
  await new Promise(ok => setImmediate(ok));
  assert.deepEqual(linhas.map(String), [
    'Stopped improvement Parar Installation was interrupted. Continue',
    'Stopped improvement Parar DarkLune failed to start and automatically rolled back the improvement. Continue',
  ]);
});
