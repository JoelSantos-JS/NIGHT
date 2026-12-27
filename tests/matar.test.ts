import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { matarArvore } from '../src/agents/matar.ts';

test('encerra o processo e o filho sem parar o servidor', async () => {
  const p = spawn(process.execPath, ['-e', "const f=require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1e3)']);console.log(f.pid);setInterval(()=>{},1e3)"], { stdio: ['ignore', 'pipe', 'ignore'], detached: process.platform !== 'win32' });
  const filho = Number(await new Promise<string>((ok) => p.stdout.once('data', (d) => ok(String(d)))));
  const saiu = new Promise((ok) => p.once('exit', ok));
  const antes = performance.now();
  const fim = matarArvore(p.pid!, 60_000);
  assert.ok(performance.now() - antes < 500, 'quem chama não espera o taskkill');
  assert.equal(await fim, true);
  await saiu;
  await new Promise((ok) => setTimeout(ok, 300));
  assert.throws(() => process.kill(filho, 0));
});

test('nenhum taskkill síncrono no servidor', () => {
  const src = path.join(import.meta.dirname, '../src');
  for (const f of readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((x) => /\.(ts|mjs)$/.test(x)))
    assert.doesNotMatch(readFileSync(path.join(src, f), 'utf8'), /Sync\('taskkill'/, f);
});
