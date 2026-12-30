import assert from 'node:assert/strict';
import fs, { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
import { Casa } from '../src/casa/casa.ts';
import { Celular } from '../src/casa/celular.ts';
import { lerVersaoExtensao } from '../src/casa/chrome.ts';
import { avisosDaGuarda, Guarda } from '../src/casa/guarda.ts';

function pasta(t: TestContext) {
  const dir = mkdtempSync(join(process.cwd(), 'teste-guarda-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('corte ao meio recupera a gravação mais recente, guarda os bytes ruins e avisa uma vez', t => {
  const dir = pasta(t), a = join(dir, 'metas.json');
  const avisos: string[] = [], log = t.mock.method(console, 'error', () => {});
  t.after(avisosDaGuarda(async texto => { avisos.push(texto); }));
  const g = new Guarda<string[]>(a, () => []);
  g.gravar(['antes']);
  const ultima = ['última', 'ação'.repeat(5000)];
  g.gravar(ultima);
  const bytes = readFileSync(a), metade = bytes.subarray(0, bytes.length / 2);
  writeFileSync(a, metade);
  assert.deepEqual(new Guarda(a, () => []).ler(), ultima);
  assert.deepEqual(readFileSync(a), bytes);
  assert.deepEqual(g.ler(), ultima);
  const ruins = readdirSync(dir).filter(n => n.includes('.estragado-'));
  assert.equal(ruins.length, 1);
  assert.deepEqual(readFileSync(join(dir, ruins[0]!)), metade);
  assert.equal(log.mock.callCount(), 1);
  assert.equal(avisos.length, 1);
  assert.ok(avisos[0]!.includes(ruins[0]!));
  mkdirSync(a + '.novo');
  assert.throws(() => g.gravar(['falhou']));
  assert.deepEqual(g.ler(), ultima);
});

test('null vale para uma ficha opcional, mas não substitui uma lista', t => {
  const a = join(pasta(t), 'lista.json');
  t.mock.method(console, 'error', () => {});
  const g = new Guarda<number[]>(a, () => []);
  g.gravar([1]);
  writeFileSync(a, 'null');
  assert.equal(new Guarda(a, () => null).ler(), null);
  assert.deepEqual(g.ler(), [1]);
});

test('a primeira leitura protege dados antigos e a restauração pode esperar até o disco aceitar a escrita', t => {
  const dir = pasta(t), a = join(dir, 'antigo.json');
  const log = t.mock.method(console, 'error', () => {});
  const g = new Guarda(a, () => []);
  writeFileSync(a, '[1]');
  assert.deepEqual(g.ler(), [1]);
  writeFileSync(a, '[');
  mkdirSync(a + '.novo');
  assert.deepEqual(g.ler(), [1]);
  assert.deepEqual(g.ler(), [1]);
  assert.equal(readFileSync(a, 'utf8'), '[');
  rmdirSync(a + '.novo');
  assert.deepEqual(g.ler(), [1]);
  assert.equal(readFileSync(a, 'utf8'), '[1]');
  assert.equal(log.mock.callCount(), 1);
  assert.equal(readdirSync(dir).filter(n => n.includes('.estragado-')).length, 1);
});

test('a casa abre com dados cortados, sem cópia ou com cópia ruim, e avisa só no painel local e no log', async t => {
  const data = pasta(t), log = t.mock.method(console, 'error', () => {});
  const avisos: { local: boolean; texto: string }[] = [];
  mkdirSync(join(data, '.melhorias'));
  const arquivos = ['comeco.json', 'pausas.json', '.melhorias/obras.json', 'celular.json'];
  for (const a of arquivos) writeFileSync(join(data, a), '{"x":');
  writeFileSync(join(data, 'pausas.json.bak'), '{');
  const casa = new Casa({ data, raizDoPrograma: data, pastaBots: data, habilidadesProntas: [], navegador: false,
    orquestra: { rodarObra() {}, botsCompletos: () => [] },
    store: { avisar: async (a: typeof avisos[number]) => avisos.push(a), close() {} },
  } as unknown as ConstructorParameters<typeof Casa>[0]);
  try {
    assert.equal(casa.comeco.nome(), '');
    assert.deepEqual(casa.obras!.ver(), []);
    assert.equal(casa.conversas.pausado('teste'), false);
    assert.equal(new Celular(data, async () => assert.fail()).estado().ligado, false);
    const manifesto = join(data, 'manifest.json');
    writeFileSync(manifesto, '{');
    assert.equal(lerVersaoExtensao(pathToFileURL(manifesto)), '');
    assert.equal(readFileSync(manifesto, 'utf8'), '{');
    assert.equal(avisos.length, 5);
    assert.equal(log.mock.callCount(), 5);
    assert.ok(avisos.every(a => a.local));
    for (const { texto } of avisos.slice(0, 4)) {
      assert.match(texto, /vazio/);
      const nome = texto.split(' ').at(-1)!;
      assert.equal(readFileSync(join(data, nome.startsWith('obras') ? '.melhorias' : '', nome), 'utf8'), '{"x":');
    }
  } finally { await casa.fechar(); }
});

test('cópia boa que não abre agora não vira vazio, e o arquivo sem conserto se declara estragado', t => {
  const dir = pasta(t), a = join(dir, 'metas.json');
  t.mock.method(console, 'error', () => {});
  const g = new Guarda<string[]>(a, () => []);
  g.gravar(['bom']);
  writeFileSync(a, '{');
  const real = fs.readFileSync;
  const ler = t.mock.method(fs, 'readFileSync', ((p: string, ...r: []) => {
    if (String(p).endsWith('.bak')) throw Object.assign(new Error(), { code: 'EBUSY' });
    return real(p, ...r);
  }) as typeof fs.readFileSync);
  syncBuiltinESMExports();
  try { assert.throws(() => g.mudar(x => { x.push('novo'); })); }
  finally { ler.mock.restore(); syncBuiltinESMExports(); }
  assert.deepEqual(g.ler(), ['bom']);
  assert.equal(g.estragado, false);

  const b = join(dir, 'outro.json'), h = new Guarda<string[]>(b, () => []);
  writeFileSync(b, '{');
  const mover = t.mock.method(fs, 'renameSync', () => { throw Object.assign(new Error(), { code: 'EPERM' }); });
  syncBuiltinESMExports();
  try { assert.deepEqual(h.ler(), []); } finally { mover.mock.restore(); syncBuiltinESMExports(); }
  assert.equal(h.estragado, true);
});
