import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import type { Casa } from '../src/casa/casa.ts';
import { rotasDoLider } from '../src/casa/http.ts';
import { Obras } from '../src/casa/obras.ts';

const origem = { bot: 'lider', canal: 'bot:lider', fio: null };
const sim = async () => true;

async function preparar(t: TestContext, pedido = 'Corrigir busca') {
  mkdirSync('.tmp', { recursive: true });
  const pasta = mkdtempSync('.tmp/retomar-');
  const melhorias = { pasta, impede: () => null };
  const abrir = () => {
    const obras = new Obras({ melhorias } as ConstructorParameters<typeof Obras>[0]);
    t.mock.method(obras, 'iniciar', () => {});
    return obras;
  };
  const obras = abrir();
  const { id } = obras.comecar(origem, pedido, 'pequena', sim());
  obras.parar(id);
  const casa = { obras, o: { data: pasta, orquestra: { botsCompletos: () => [] } } } as unknown as Casa;
  const { parada } = await rotasDoLider(casa).ler('obras', new URLSearchParams()) as { parada: { id: string; pedido: string } };
  // Confira o ID oferecido pela tela antes de carregar o módulo novo, ausente na contraprova.
  assert.equal(parada?.id, id);
  const { paradasDaObra, retomarObra } = await import('../src/casa/retomadas.ts');
  return { pasta, abrir, obras, id, parada, paradasDaObra, retomarObra };
}

test('ao reabrir antes de gravar a fila, a parada ainda está disponível', async t => {
  const { obras, pasta, abrir, id, paradasDaObra, retomarObra } = await preparar(t);
  retomarObra(obras, pasta, id, origem, () => {
    const antes = abrir();
    assert.deepEqual(antes.ver(), []);
    assert.equal(paradasDaObra(antes, pasta)[0]?.retomada, false);
    return sim();
  });
  const depois = abrir();
  assert.equal(depois.ver().length, 1);
  assert.equal(retomarObra(depois, pasta, id, origem, sim), null);
});

test('falha de escrita desfaz a inclusão em memória e permite tentar de novo uma só vez', async t => {
  const { obras, pasta, abrir, id, paradasDaObra, retomarObra } = await preparar(t);
  const ativa = obras.comecar(origem, 'Em curso', 'media', sim());
  const temporario = join(pasta, 'obras.json.novo');
  mkdirSync(temporario);
  assert.throws(() => retomarObra(obras, pasta, id, origem, sim), /EISDIR|EPERM|EACCES/);
  renameSync(temporario, join(pasta, 'desbloqueado'));
  assert.deepEqual(obras.ver().map(x => x.id), [ativa.id]);
  assert.equal(paradasDaObra(abrir(), pasta)[0]?.retomada, false);
  assert.ok(retomarObra(obras, pasta, id, origem, sim));
  assert.equal(retomarObra(obras, pasta, id, origem, sim), null);
  assert.deepEqual(abrir().ver().map(x => x.pedido), ['Em curso', 'Corrigir busca']);
});

test('erro ao iniciar depois de salvar não libera o mesmo id', async t => {
  const { obras, pasta, abrir, id, retomarObra } = await preparar(t);
  t.mock.method(obras, 'iniciar', () => { throw new Error('falha ao iniciar'); });
  assert.throws(() => retomarObra(obras, pasta, id, origem, sim), /falha ao iniciar/);
  for (const fila of [obras, abrir()]) {
    assert.equal(fila.ver().length, 1);
    assert.equal(retomarObra(fila, pasta, id, origem, sim), null);
  }
});

test('o resumo ocupa no máximo 120 caracteres contando as reticências', async t => {
  const limite = 'a'.repeat(118) + ' b';
  for (const extra of ['', 'c']) {
    const { parada } = await preparar(t, 'a'.repeat(118) + '\n  b' + extra);
    assert.equal(parada.pedido, extra ? limite.slice(0, 119) + '…' : limite);
  }
});

test('a linha em inglês traduz os motivos de revisão e preserva o pedido', async t => {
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
  const motivos = ['A revisão recusou a diferença sem explicar.', 'O programa mudou de novo durante a revisão.'];
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    obras: [], parada: { id: 'ultima', pedido: 'Parar', motivo: motivos.shift() },
  }));
  // @ts-expect-error A tela é JS puro.
  const { linhaDaObra } = await import('../src/app/tela/nucleo.js');
  const linhas = [linhaDaObra(), linhaDaObra()];
  await new Promise(ok => setImmediate(ok));
  assert.deepEqual(linhas.map(String), [
    'Stopped improvement Parar The review rejected the changes without explanation. Continue',
    'Stopped improvement Parar The program changed again during the review. Continue',
  ]);
});

test('histórico antigo danificado só retira a retomada da obra', async t => {
  const { obras, pasta, id, paradasDaObra, retomarObra } = await preparar(t);
  for (const dados of ['[', '{}']) {
    writeFileSync(join(pasta, 'obras-retomadas.json'), dados);
    assert.deepEqual(paradasDaObra(obras, pasta), []);
    assert.equal(retomarObra(obras, pasta, id, origem, sim), null);
  }
  writeFileSync(join(pasta, 'obras-retomadas.json'), '[]');
  assert.equal(paradasDaObra(obras, pasta)[0]?.id, id);
});
