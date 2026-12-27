// O espaço livre do disco dos dados, em Ajustes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { statfs } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import * as http from '../src/casa/http.ts';
import { fim, montarCasa } from './casa-ajuda.ts';

const GB = 1024 ** 3;
const tela = readFileSync(new URL('../src/app/tela/ajustes.js', import.meta.url), 'utf8');
const frase = (disco: { livre: number; total: number } | null, lingua = 'pt'): string => {
  const a = tela.indexOf('const emDisco =');
  const b = tela.indexOf('export async function ajustes');
  assert.ok(a >= 0 && b > a, 'a tela não mostra o espaço do disco');
  const contexto: any = { idioma: () => lingua, disco };
  runInNewContext(`${tela.slice(a, b)}\nglobalThis.r = espacoLivre(disco);`, contexto);
  return contexto.r;
};

test('Ajustes recebe o espaço livre e o total do disco onde ficam os dados', async () => {
  const c = await montarCasa(() => fim('ok'));
  try {
    const { disco } = await c.ler('ajustes');
    const real = await statfs(c.data);
    assert.equal(disco.total, real.blocks * real.bsize);
    assert.ok(disco.livre >= 0 && disco.livre <= disco.total);
    // O disco segue em uso durante o teste: a medida só precisa ser próxima.
    assert.ok(Math.abs(disco.livre - real.bavail * real.bsize) < 2 * GB);
  } finally { await c.fechar(); }
});

test('a medida é a do disco da pasta pedida', async () => {
  const d = await (http as any).espacoEmDisco(import.meta.dirname);
  const real = await statfs(import.meta.dirname);
  assert.equal(d.total, real.blocks * real.bsize);
  assert.ok(d.livre >= 0 && Math.abs(d.livre - real.bavail * real.bsize) < 2 * GB);
});

test('sem conseguir medir o disco,Ajustes abre do mesmo jeito', async () => {
  assert.equal(await (http as any).espacoEmDisco(join(import.meta.dirname, 'pasta-que-nao-existe')), null);
  assert.equal(frase(null), 'Não consegui ver o espaço livre do disco agora.');
});

test('a frase é simples, na unidade certa', () => {
  assert.ok(tela.includes("'Seus dados'), h('p', espacoLivre(d.disco))"), 'a frase fica em Seus dados');
  assert.equal(frase({ livre: 120 * GB, total: 500 * GB }), '120 GB livres de 500 GB no disco onde ficam os seus dados.');
  assert.equal(frase({ livre: 4.25 * GB, total: 1.8 * 1024 * GB }), '4,3 GB livres de 1,8 TB no disco onde ficam os seus dados.');
  assert.equal(frase({ livre: 300 * 1024 ** 2, total: 21 * GB }), '300 MB livres de 21 GB no disco onde ficam os seus dados.');
  assert.match(frase({ livre: 1, total: 1.8 * 1024 * GB }, 'en'), /1\.8 TB/);
});

test('em inglês a frase inteira é traduzida', async () => {
  (globalThis as any).localStorage = { getItem: () => 'en' };
  (globalThis as any).document = { documentElement: {} };
  // @ts-ignore módulo da tela, sem tipos
  const { traduzir } = await import('../src/app/tela/idioma.js') as { traduzir: (t: string) => string };
  assert.equal(traduzir(frase({ livre: 120 * GB, total: 500 * GB }, 'en')), '120 GB free of 500 GB on the disk where your data is stored.');
  assert.equal(traduzir(frase(null, 'en')), "I couldn't check the free disk space right now.");
});
