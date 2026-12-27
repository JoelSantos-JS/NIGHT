import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Melhorias } from '../src/casa/melhorias.ts';
import { ficha, fim, montarCasa } from './casa-ajuda.ts';
// @ts-expect-error a guarda roda sem TypeScript
import { conferirAoAbrir } from '../src/app/melhoria-guarda.mjs';

const ler = (p: string) => readFileSync(p, 'utf8');
const falha = "not ok 1 - metade\n  failureType: 'testCodeFailure'\n# fail 1";
async function preparar(code: number | null = 1, saida = falha) {
  const raiz = mkdtempSync(join(tmpdir(), 'revisao-'));
  mkdirSync(join(raiz, 'src'));
  mkdirSync(join(raiz, 'tests'));
  symlinkSync(join(import.meta.dirname, '..', 'node_modules'), join(raiz, 'node_modules'), 'junction');
  const alvo = join(raiz, 'src/a.ts');
  writeFileSync(alvo, 'antes');
  const m = new Melhorias({ raiz, oficina: () => join(raiz, 'oficina'), rodar: async (_, { cwd }) =>
    ler(join(cwd, 'src/a.ts')) === 'antes' ? { code, saida } : { code: 0, saida: '# pass 1' } });
  const { id } = await m.abrirObra('chefe', 'metade', new AbortController().signal);
  writeFileSync(join(m.copia(id), 'src/a.ts'), 'depois');
  mkdirSync(join(m.copia(id), 'tests/sub'));
  writeFileSync(join(m.copia(id), 'tests/sub/a.test.ts'), 'teste');
  const r = await m.conferir(id, true);
  return { raiz, m, id, alvo, r, instalar: () => m.porNoLugar(id, r.chave, 'metade', true) };
}

test('a guarda salva edições posteriores em arquivo substituído e novo', async () => {
  const { raiz, m, id, alvo, instalar } = await preparar();
  instalar();
  const novo = join(raiz, 'tests/sub/a.test.ts');
  writeFileSync(alvo, 'edição');
  writeFileSync(novo, 'outra');
  conferirAoAbrir(raiz);
  conferirAoAbrir(raiz);
  assert.equal(ler(alvo), 'antes');
  assert.equal(existsSync(novo), false);
  assert.equal(ler(join(m.pasta, id, 'posteriores/src/a.ts')), 'edição');
  assert.equal(ler(join(m.pasta, id, 'posteriores/tests/sub/a.test.ts')), 'outra');
});

test('falha na segunda cópia desfaz a primeira imediatamente', async () => {
  const { raiz, m, id, alvo, instalar } = await preparar();
  writeFileSync(join(raiz, 'tests/sub'), 'bloqueio');
  assert.throws(instalar);
  assert.equal(ler(alvo), 'antes');
  assert.equal(ler(join(raiz, 'tests/sub')), 'bloqueio');
  assert.equal(m.achar(id).estado, 'desfeita');
  assert.equal(existsSync(join(m.pasta, 'pendente.json')), false);
});

test('edição durante a instalação impede no-ar e fica guardada', async (t) => {
  const { raiz, m, id, alvo, instalar } = await preparar();
  const renomear = fs.renameSync;
  const troca = t.mock.method(fs, 'renameSync', (de: string, para: string) => {
    renomear(de, para);
    if (para === alvo) writeFileSync(alvo, 'edição');
  });
  syncBuiltinESMExports();
  try { assert.throws(instalar, /falha ao instalar/); }
  finally { troca.mock.restore(); syncBuiltinESMExports(); }
  assert.equal(ler(alvo), 'antes');
  assert.equal(ler(join(m.pasta, id, 'posteriores/src/a.ts')), 'edição');
  assert.equal(existsSync(join(raiz, 'tests/sub/a.test.ts')), false);
  assert.equal(m.achar(id).estado, 'desfeita');
});

test('queda durante a aplicação volta já na primeira abertura', async () => {
  const { raiz, m, id, alvo, instalar } = await preparar();
  writeFileSync(join(m.pasta, id, 'melhoria.json'), JSON.stringify({ ...instalar(), estado: 'aplicando' }));
  conferirAoAbrir(raiz);
  assert.equal(ler(alvo), 'antes');
  assert.equal(m.achar(id).estado, 'desfeita');
});

test('contraprova rejeita interrupção e erro ao iniciar o arquivo', async () => {
  const resultados = [await preparar(null), await preparar(1, 'spawn error'),
    await preparar(1, "not ok 1 - tests/a.test.ts\n  failureType: 'testCodeFailure'\n  error: 'test failed'\n  exitCode: 1\n# fail 1")];
  assert.deepEqual(resultados.map(({ r }) => r.ok), [false, false, false]);
});

test('reabrir mantém o pedido, a correção e as ações anteriores ao limite', async (t) => {
  const c = await montarCasa(() => fim('feito'));
  t.after(c.fechar);
  const { store, conversas } = c.casa;
  const canal = 'bot:chefe';
  const pedido = await conversas.dizer(canal, 'voce', 'faça o relatório');
  const passos = [{ nome: 'Write', alvo: 'feito.txt' }];
  const erro = await store.criarMensagem({ canal, autor: 'chefe', texto: '', estado: 'falhou', meta: { pedido: pedido.id, esperaAte: Date.now(), passos } });
  const mais = await conversas.dizer(canal, 'voce', 'somente dezembro');
  const vez = await store.continuarEspera(erro.id, mais.id);
  await store.pegarDaFila(vez!.id);
  await conversas.abrir();
  assert.equal(await conversas.retomar(), 1);
  const resposta = await c.ate(async () => (await store.mensagens(canal)).find((m) => m.meta.retomou && m.estado === 'feita'));
  assert.equal(resposta.meta.pedido, pedido.id);
  assert.deepEqual(resposta.meta.juntos, [mais.id]);
  assert.deepEqual(resposta.meta.anteriores, passos);
  assert.equal(resposta.meta.aposLimite, true);
  assert.match(c.chamadas.at(-1)!.pedido, /somente dezembro/);
  assert.match(c.chamadas.at(-1)!.pedido, /feito.txt/);
});

test('grupos apagado e arquivado entregam no privado do líder e liberam a fila', async (t) => {
  const raiz = mkdtempSync(join(tmpdir(), 'fila-'));
  mkdirSync(join(raiz, '.melhorias'));
  const fila = ['grupo:sumiu', 'grupo:arquivado'].map((canal, i) => ({ id: String(i), canal, fio: 'antigo', bot: 'outro', pedido: 'obra ' + i, falha: 'parou', tamanho: 'pequena' }));
  writeFileSync(join(raiz, '.melhorias/obras.json'), JSON.stringify({ fila, tempos: { pequena: [] } }));
  const c = await montarCasa(() => fim('feito'), [ficha('chefe', { comanda: true })], { raizDoPrograma: raiz });
  t.after(c.fechar);
  await c.casa.store.garantirCanal({ id: 'grupo:arquivado', tipo: 'grupo', nome: 'Antigo', bots: ['chefe'] });
  await c.casa.store.mudarCanal('grupo:arquivado', { arquivado: true });
  c.casa.obras!.iniciar();
  await c.ate(() => !c.casa.obras!.ver().length || c.casa.obras!.ver()[0]?.ate);
  assert.deepEqual(c.casa.obras!.ver(), []);
  await c.ate(async () => (await c.casa.store.mensagens('bot:chefe')).filter((m) => m.texto.includes('⚡ Obra')).length === 2);
  await c.ate(() => !c.casa.conversas.ocupada());
});
