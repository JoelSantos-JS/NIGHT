import assert from 'node:assert/strict';
import { test } from 'node:test';
import { join } from 'node:path';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { Miniaturas } from '../src/casa/miniaturas.ts';
import { binFfmpeg } from '../src/transcricao/midia.ts';
import { Arquivos } from '../src/casa/arquivos.ts';
import type { Casa } from '../src/casa/casa.ts';
import { rotaDaCasa, rotaDeFora } from '../src/casa/http.ts';

test('cache em disco, troca do arquivo, teto, fila de um e concorrência', async t => {
  const data = mkdtempSync(join(process.cwd(), '.teste-cache-'));
  t.after(() => rmSync(data, { recursive: true, force: true }));
  const caminho = join(data, 'teste.jpg');
  writeFileSync(caminho, Buffer.alloc(100));
  let vezes = 0, ativas = 0;
  const gerar = async () => {
    assert.equal(++ativas, 1);
    const id = ++vezes;
    await new Promise(ok => setTimeout(ok, 20));
    ativas--;
    return Buffer.alloc(32, id);
  };
  const minis = new Miniaturas(data, gerar, 64);
  const l = await Promise.all(Array.from({ length: 12 }, () => minis.obter(caminho, 480)));
  assert.equal(vezes, 1);
  assert.ok(l.every(x => x?.equals(l[0]!)));
  const novo = new Miniaturas(data, gerar, 64);
  assert.deepEqual(await novo.obter(caminho, 480), l[0]);
  assert.equal(vezes, 1);
  await Promise.all([novo.obter(caminho, 160), novo.obter(caminho, 960)]);
  assert.equal(vezes, 3);
  assert.equal(readdirSync(join(data, 'miniaturas')).length, 2);
  assert.notDeepEqual(await novo.obter(caminho, 480), l[0]);
  assert.equal(vezes, 4);
  writeFileSync(caminho, Buffer.alloc(101));
  await novo.obter(caminho, 480);
  assert.equal(vezes, 5);
});

test('rotas de imagens do painel, miniatura WebP e original intacto', async t => {
  const data = mkdtempSync(join(process.cwd(), '.teste-webp-'));
  t.after(() => rmSync(data, { recursive: true, force: true }));
  const jpg = join(data, 'print.jpg');
  execFileSync(binFfmpeg(), ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1920x1280', '-frames:v', '1', '-q:v', '2', '-threads', '1', jpg],
    { windowsHide: true, stdio: 'inherit', timeout: 10000 });
  const bytes = readFileSync(jpg);
  const arquivos = new Arquivos(data, () => data);
  const casa = { arquivos, pecaVale: (s: string) => s === 'teste', garimpo: { foto: (id: string) => id === 'capa' ? bytes : null } } as unknown as Casa;
  const servidor = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://127.0.0.1');
    if (!await rotaDeFora(casa, req, res, url, () => ''))
      await rotaDaCasa(casa, req, res, url, { local: true, endereco: '', tokenVale: () => false });
  });
  await new Promise<void>(ok => servidor.listen(0, '127.0.0.1', ok));
  t.after(() => { servidor.close(); servidor.closeAllConnections(); });
  const endereco = servidor.address();
  assert.ok(endereco && typeof endereco === 'object');
  const get = (url: string) => fetch('http://127.0.0.1:' + endereco.port + url);
  const corpo = async (r: Response) => Buffer.from(await r.arrayBuffer());
  const anexo = (nome: string, b: Buffer) => '/api/casa/anexo?arquivo=' + encodeURIComponent(arquivos.guardarAnexo(nome, b).arquivo);
  const a = anexo('anexo.jpg', bytes);
  const p = '/peca/teste/estudio/print.jpg';
  const g = '/api/casa/garimpo-foto?id=capa';
  for (const [nome, url, largura] of [['anexo', a, 640], ['print', p, 640], ['capa', g, 480]] as const) {
    const original = await get(url);
    assert.equal(original.headers.get('content-type'), 'image/jpeg');
    assert.deepEqual(await corpo(original), bytes);
    const previa = await get(url + (url.includes('?') ? '&' : '?') + 'largura=' + largura);
    assert.equal(previa.status, 200);
    assert.equal(previa.headers.get('content-type'), 'image/webp');
    const b = await corpo(previa);
    assert.equal(b.toString('ascii', 8, 16), 'WEBPVP8 ');
    assert.equal(b.readUInt16LE(26) & 0x3fff, largura);
    assert.equal(b.readUInt16LE(28) & 0x3fff, Math.round(largura * 2 / 3));
    assert.ok(b.length < bytes.length);
    t.diagnostic(nome + ': ' + bytes.length + ' -> ' + b.length + ' bytes');
  }
  assert.deepEqual(readFileSync(jpg), bytes);
  assert.deepEqual(await corpo(await get(a + '&baixar=1&largura=480')), bytes);
  assert.deepEqual(await corpo(await get(a)), bytes);
  for (const q of ['', '0', '480.0', '32', '480&largura=160', '-1', '640px']) {
    assert.equal((await get(a + '&largura=' + q)).status, 400);
    assert.equal((await get(p + '?largura=' + q)).status, 400);
    assert.equal((await get(g + '&largura=' + q)).status, 400);
  }
  assert.equal((await get('/api/casa/anexo?arquivo=..%2Fprint.jpg&largura=160')).status, 400);
  assert.equal((await get('/peca/teste/estudio/..%2Fprint.jpg?largura=160')).status, 404);
  assert.equal((await get('/peca/expirada/estudio/print.jpg?largura=640')).status, 403);
  assert.equal((await get(g + 'x&largura=480')).status, 404);
  const webp = await corpo(await get(p + '?largura=160'));
  assert.equal(webp.readUInt16LE(26) & 0x3fff, 160);
  const vp8x = Buffer.alloc(32);
  vp8x.write('RIFF'); vp8x.write('WEBPVP8X', 8); vp8x[20] = 2; vp8x.writeUInt16LE(1000, 24);
  const png = readFileSync('src/app/tela/icone-512.png');
  const animado = Buffer.concat([png.subarray(0, 33), Buffer.from([0, 0, 0, 8]), Buffer.from('acTL'), png.subarray(33)]);
  for (const [nome, b] of [['pequena.webp', webp], ['animada.webp', vp8x], ['animada.png', animado],
    ['desenho.svg', Buffer.from('<svg/>')], ['animada.gif', Buffer.from('GIF89a')]] as const) {
    assert.deepEqual(await corpo(await get(anexo(nome, b) + '&largura=480')), b);
  }
  const icone = await get(anexo('icone.png', png) + '&largura=160');
  assert.equal(icone.headers.get('content-type'), 'image/webp');
});
