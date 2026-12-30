import assert from 'node:assert/strict';
import { channel } from 'node:diagnostics_channel';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { runInNewContext } from 'node:vm';
import { monitorar, recuperacao, saude } from '../src/app/saude.ts';
import type { Casa } from '../src/casa/casa.ts';
import { rotaDaCasa, rotasDoLider } from '../src/casa/http.ts';
import { CasaStore } from '../src/casa/store.ts';

function pasta(t: TestContext) {
  const dir = mkdtempSync(join(process.cwd(), '.saude-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const segredo = 'cliente de teste, conversa privada, token=segredo';
function casaCom(store: unknown) {
  return { o: {}, store, ocupada: () => false, emLigacao: () => false } as Casa;
}

test('saúde local e painel do líder contam as filas no PGlite sem expor o conteúdo', async t => {
  const store = await CasaStore.open('pglite:' + join(pasta(t), 'banco'));
  const casa = casaCom(store);
  const url = new URL('http://localhost/api/casa/saude');
  async function consultar(local: boolean) {
    let codigo = 0, dados: any;
    const res = { writeHead(n: number) { codigo = n; }, end(v: string) { dados = JSON.parse(v); } };
    await rotaDaCasa(casa, { method: 'GET' } as IncomingMessage, res as unknown as ServerResponse, url,
      { local, endereco: url.origin, tokenVale: () => false });
    assert.ok(!JSON.stringify(dados).includes('segredo'));
    return { codigo, dados };
  }
  try {
    await store.garantirCanal({ id: 'teste', tipo: 'direto', nome: segredo, bots: [] });
    await store.criarMensagem({ canal: 'teste', autor: 'teste', texto: segredo, estado: 'fila' });
    assert.equal((await consultar(false)).codigo, 403);
    const { codigo, dados } = await consultar(true);
    assert.equal(codigo, 200);
    assert.ok(dados.banco && dados.vivo && dados.ocupada && dados.memoriaMB && dados.atrasoMs >= 0);
    assert.equal(dados.filas.conversas, 1);
    const d = await rotasDoLider(casa).ler('saude', new URLSearchParams()) as any;
    assert.match(d.diagnostico, /banco OK.*conversas na fila 1/);
  } finally { await store.close(); }
  t.mock.method(store, 'filas', async () => { throw new Error(segredo); });
  const falha = await consultar(true);
  assert.equal(falha.codigo, 503);
  assert.match(falha.dados.diagnostico, /banco indisponível/);
  assert.equal((await saude(casaCom({ filas: () => new Promise(() => {}) }), 5)).banco, false);
});

test('Ajustes copia o diagnóstico mesmo com falha no banco', async () => {
  const js = readFileSync('src/app/tela/ajustes.js', 'utf8');
  const trecho = js.slice(js.indexOf("acao('b', 'Copiar diagnóstico'"), js.indexOf('codigo.impede && !codigo.lista.length')).trim();
  let copia = '';
  const clicar = runInNewContext(trecho.slice(0, -1), {
    acao: (_: string, nome: string, f: Function) => f,
    fetch: (url: string) => { assert.equal(url, '/api/casa/saude'); return Response.json({ diagnostico: 'banco indisponível' }, { status: 503 }); },
    copiar: (texto: string) => { copia = texto; },
  });
  await clicar();
  assert.equal(copia, 'banco indisponível');
  assert.match(readFileSync('src/app/tela/en.js', 'utf8'), /"Copiar diagnóstico": "Copy diagnostics"/);
});

test('a frase da retomada diferencia o que voltou e o que precisa de conferência', () => {
  assert.match(recuperacao(3, 2, 1, 4, true)!, /interrompidas 3.*fila 2.*retomados 4.*código 1 para conferir.*garimpo parado/);
});

test('erros, atraso com atividade e queda de filho não gravam a mensagem nem a saída', t => {
  const dir = pasta(t);
  let pulso!: () => void;
  t.mock.method(globalThis, 'setInterval', (fn: () => void) => { pulso = fn; return { unref() { return this; } }; });
  const registro = monitorar(dir);
  registro.pronto({ emLigacao: () => true, conversas: { ocupada: () => false }, o: { orquestra: { rodando: () => [segredo] } },
    garimpo: {}, meet: {} } as unknown as Casa, () => false);
  t.mock.method(performance, 'now', () => 100000 + process.uptime() * 1000);
  pulso();
  const erro = process.listeners('uncaughtExceptionMonitor').at(-1)!;
  erro(new Error(segredo), 'uncaughtException');
  erro(new Error(segredo), 'unhandledRejection');
  const filho = Object.assign(new EventEmitter(), { spawnargs: [segredo] });
  channel('child_process').publish({ process: filho });
  filho.emit('close', 42);
  const encerrado = Object.assign(new EventEmitter(), { killed: true }); channel('child_process').publish({ process: encerrado }); encerrado.emit('close', 77);
  registro.log('fechar');
  registro.parar();
  const texto = readFileSync(join(dir, 'servidor.log'), 'utf8');
  assert.doesNotMatch(texto, /filho 77/, 'quem o próprio programa encerra não é queda');
  assert.match(texto, /abrindo.*pronto.*atraso .*ligação bots.*erro.*rejeição.*filho 42.*fechar/s);
  assert.doesNotMatch(texto, /cliente|token|segredo|privada/);
});
