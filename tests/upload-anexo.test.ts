import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Arquivos, LIMITE_ANEXOS, MAX_ANEXO_FLUXO } from '../src/casa/arquivos.ts';
import type { Casa } from '../src/casa/casa.ts';
import { lerAnexos, rotaDaCasa } from '../src/casa/http.ts';

const MiB = 1024 * 1024;
function bancada(t: TestContext) {
  const tmp = join(process.cwd(), '.tmp-frente');
  mkdirSync(tmp, { recursive: true });
  const pasta = mkdtempSync(join(tmp, 'upload-'));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const arquivos = new Arquivos(pasta, () => null);
  const casa = { arquivos } as Casa;
  const raiz = join(pasta, 'anexos');
  const listar = () => existsSync(raiz) ? readdirSync(raiz) : [];
  async function enviar(partes: AsyncIterable<Buffer> | Buffer[], tamanho?: number) {
    const headers = { origin: 'local', 'content-length': tamanho?.toString() };
    const req = Object.assign(Readable.from(partes, { objectMode: false, highWaterMark: 0 }), { headers, method: 'POST' });
    let status = 0, dados: any;
    const res = { writeHead(n: number) { status = n; }, end(s: string) { dados = JSON.parse(s); } };
    await rotaDaCasa(casa, req as unknown as IncomingMessage, res as ServerResponse,
      new URL('http://teste.invalid/api/casa/anexo?nome=..%2Fpasta%2Fcena.mp4'), { local: true, endereco: '', tokenVale: () => true });
    return { status, dados };
  }
  return { casa, arquivos, enviar, raiz, listar };
}

test('a rota grava 25, 60 e 100 MiB por partes e só publica o nome final depois do último bloco', async t => {
  const { arquivos, enviar, listar, raiz } = bancada(t);
  const bloco = Buffer.alloc(MiB, 7);
  for (const n of [25, 60, 100]) {
    const antes = listar();
    const inicio = performance.now();
    const rss = process.memoryUsage.rss();
    let pico = rss;
    let parcial = 0;
    async function* partes() {
      for (let i = 0; i < n; i++) {
        if (i === 5) {
          const dir = join(raiz, listar().find(a => !antes.includes(a))!);
          assert.equal(existsSync(join(dir, 'cena.mp4')), false);
          parcial = statSync(join(dir, '.parcial')).size;
          assert.ok(parcial > 0 && parcial < n * MiB);
        }
        pico = Math.max(pico, process.memoryUsage.rss());
        yield bloco;
      }
    }
    const { status, dados } = await enviar(partes(), n === 60 ? undefined : n * MiB);
    assert.equal(status, 200, JSON.stringify(dados));
    assert.equal(dados.nome, 'cena.mp4');
    assert.equal(dados.bytes, n * MiB);
    assert.equal(statSync(arquivos.caminhoDoAnexo(dados.arquivo)).size, n * MiB);
    assert.deepEqual(readdirSync(join(raiz, dados.arquivo.split('/')[0])), ['cena.mp4']);
    pico = Math.max(pico, process.memoryUsage.rss());
    t.diagnostic(`${n} MiB em ${Math.round(performance.now() - inicio)} ms, ${parcial / MiB} MiB no disco antes do sexto bloco, variação máxima de RSS observada ${((pico - rss) / MiB).toFixed(1)} MiB`);
  }
});

test('limite com e sem Content-Length, corpo vazio, tamanho divergente e interrupção limpam o temporário', async t => {
  const { enviar, listar } = bancada(t);
  const bloco = Buffer.alloc(MiB);
  async function* grande() {
    for (let i = 0; i < 100; i++) yield bloco;
    yield Buffer.alloc(1);
  }
  async function* interrompido() { yield bloco; throw new Error('conexão interrompida'); }
  for (const r of [await enviar([], MAX_ANEXO_FLUXO + 1), await enviar(grande())]) {
    assert.equal(r.status, 413);
    assert.equal(r.dados.texto, LIMITE_ANEXOS);
  }
  for (const r of [await enviar([]), await enviar([bloco], MiB + 1), await enviar(interrompido())]) assert.equal(r.status, 400);
  assert.deepEqual(listar(), []);
});

test('orçamento por mensagem usa o tamanho em disco e recusa o 11º anexo sem truncar', t => {
  const { casa, arquivos } = bancada(t);
  const a = arquivos.guardarAnexo('exemplo.txt', Buffer.alloc(1024));
  const falso = { ...a, bytes: 0 };
  assert.equal(lerAnexos(casa, Array(10).fill(falso)).length, 10);
  assert.throws(() => lerAnexos(casa, Array(11).fill(falso)), { message: LIMITE_ANEXOS });
  const b = arquivos.guardarAnexo('outro.txt', Buffer.alloc(10 * MiB));
  assert.equal(lerAnexos(casa, Array(10).fill(b)).length, 10);
  const c = arquivos.guardarAnexo('maior.txt', Buffer.alloc(10 * MiB + 1));
  assert.throws(() => lerAnexos(casa, [...Array(9).fill(b), { ...c, bytes: 0 }]), { message: LIMITE_ANEXOS });
});

test('tela conta anexos pendentes, reserva o recado e devolve o mesmo erro antes de subir', async t => {
  const ambiente = { localStorage: { getItem: () => null }, document: { querySelector: () => ({ content: '' }) }, addEventListener() {} };
  for (const [nome, value] of Object.entries(ambiente)) {
    const antigo = Object.getOwnPropertyDescriptor(globalThis, nome);
    Object.defineProperty(globalThis, nome, { value, configurable: true });
    t.after(() => { if (antigo) Object.defineProperty(globalThis, nome, antigo); else Reflect.deleteProperty(globalThis, nome); });
  }
  const tela = await import('../src/app/tela/' + 'recado.js');
  const itens = [{ bytes: 60 * MiB }];
  assert.equal(tela.erroDosAnexos(itens, [{ size: 40 * MiB }]), undefined);
  assert.equal(tela.erroDosAnexos(itens, [{ size: 40 * MiB + 1 }]), LIMITE_ANEXOS);
  assert.equal(tela.erroDosAnexos(Array(10).fill({ bytes: 1 }), [], 1), LIMITE_ANEXOS);
  assert.equal(tela.prepararAnexo({ size: MAX_ANEXO_FLUXO + 1 }).erro, LIMITE_ANEXOS);
});
