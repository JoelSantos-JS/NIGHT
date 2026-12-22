import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { destino } from '../lib/dono-do-link.mjs';
import { comandoDeEntrar } from '../lib/entrar-cli.mjs';
import { atualizarEquipe } from '../lib/equipe.mjs';
import { copiarBanco, gravarAjustes, lerAjustes, pastaPronta, prepararPasta } from '../lib/pasta.mjs';
import { ambienteDoServidor, criarAtalhoDoNode, Servidor } from '../lib/servidor.mjs';
import { conferirServidor, lerEndereco } from '../lib/servidores.mjs';

const temp = () => mkdtempSync(path.join(tmpdir(), 'night-desktop-'));
const por = (raiz, rel, t = 'x') => { mkdirSync(path.dirname(path.join(raiz, rel)), { recursive: true }); writeFileSync(path.join(raiz, rel), t); };

describe('pasta', () => {
  test('parou no meio: recomeça só com o que é do preparo; pronta: não mexe', () => {
    const r = temp(); por(r, 'meu-arquivo.txt');
    prepararPasta(r); por(r, 'banco/a');
    prepararPasta(r);
    assert.equal(existsSync(path.join(r, 'banco')), false);
    assert.ok(existsSync(path.join(r, 'meu-arquivo.txt')), 'o que já era da pessoa fica');
    por(r, 'banco/a'); pastaPronta(r); prepararPasta(r);
    assert.ok(existsSync(path.join(r, 'banco', 'a')));
  });
  test('cópia do banco: uma por dia, guarda 5, não copia com o banco aberto nem pela metade', () => {
    const r = temp(); prepararPasta(r); por(r, 'banco/a');
    assert.equal(copiarBanco(r), null);
    pastaPronta(r); por(r, 'banco.trava', '1');
    assert.equal(copiarBanco(r), null);
    rmSync(path.join(r, 'banco.trava'));
    for (let d = 1; d <= 7; d++) { copiarBanco(r, { agora: new Date(2026, 0, d) }); assert.equal(copiarBanco(r, { agora: new Date(2026, 0, d) }), null); }
    assert.deepEqual(readdirSync(path.join(r, 'copias')).sort(), ['2026-01-03', '2026-01-04', '2026-01-05', '2026-01-06', '2026-01-07']);
    assert.match(copiarBanco(r, { agora: new Date(2026, 0, 7, 9, 5), forcar: true }), /antes-de-atualizar$/);
  });
  test('ajustes juntam', () => { const r = temp(); gravarAjustes(r, { modo: 'aqui' }); gravarAjustes(r, { b: 1 }); assert.deepEqual(lerAjustes(r), { modo: 'aqui', b: 1 }); });
});

test('equipe: atualiza o que ninguém mexeu, guarda o que o dono mudou e não traz de volta o que ele apagou', () => {
  const p = temp(); const e = path.join(temp(), 'equipe');
  for (const b of ['a', 'b', 'c', 'd']) por(p, `bots/${b}/BOT.md`, `${b}1`);
  assert.equal(atualizarEquipe(p, e).novos, 4);
  writeFileSync(path.join(e, 'bots/b/BOT.md'), 'mudei'); rmSync(path.join(e, 'bots/c/BOT.md')); por(e, 'bots/meu/BOT.md', 'novo');
  for (const b of ['a', 'b', 'c']) por(p, `bots/${b}/BOT.md`, `${b}2`);
  rmSync(path.join(p, 'bots/d/BOT.md')); por(p, 'skills/x/SKILL.md');
  const r = atualizarEquipe(p, e);
  assert.deepEqual({ ...r, mantidos: r.mantidos.length }, { novos: 1, atualizados: 1, tirados: 1, mantidos: 2 });
  assert.equal(readFileSync(path.join(e, 'bots/a/BOT.md'), 'utf8'), 'a2');
  assert.equal(readFileSync(path.join(e, 'bots/b/BOT.md'), 'utf8'), 'mudei');
  assert.equal(existsSync(path.join(e, 'bots/c/BOT.md')), false);
  assert.ok(existsSync(path.join(e, 'bots/meu/BOT.md')));
});

describe('servidor filho', () => {
  /** Um "programa" falso no lugar do servidor. */
  const falso = (codigo) => { const p = temp(); writeFileSync(path.join(p, 'package.json'), '{"type":"module"}'); por(p, 'src/app/server-main.js', codigo); return p; };
  const novo = (codigo, mais = {}) => new Servidor({ programa: falso(codigo), ambiente: process.env, execPath: process.execPath, ...mais });
  test('espera o pronto e fecha com calma', async () => {
    const f = path.join(temp(), 'fechou');
    const s = novo(`import{writeFileSync}from'node:fs';process.send({tipo:'pronto',painelUrl:'http://127.0.0.1:1/painel'});process.on('message',m=>{if(m==='fechar'){writeFileSync(${JSON.stringify(f)},'sim');process.exit(0)}});`);
    assert.equal(await s.iniciar(), 'http://127.0.0.1:1/painel');
    await s.parar();
    assert.ok(existsSync(f));
  });
  test('conta o motivo quando não liga', async () => {
    await assert.rejects(novo("process.send({tipo:'erro',motivo:'porta ocupada'},()=>process.exit(1));").iniciar(), /porta ocupada/);
    await assert.rejects(novo("console.error('quebrou feio');process.exit(3);").iniciar(), /quebrou feio/);
  });
  test('caiu depois de pronto: religa sozinho', async () => {
    const f = path.join(temp(), 'n');
    const estados = [];
    let voltou; const espera = new Promise((ok) => { voltou = ok; });
    const s = novo(`import{existsSync,writeFileSync}from'node:fs';process.send({tipo:'pronto',painelUrl:'http://x/'});if(!existsSync(${JSON.stringify(f)})){writeFileSync(${JSON.stringify(f)},'1');setTimeout(()=>process.exit(1),50)}process.on('message',()=>process.exit(0));`,
      { aoMudar: (m) => { estados.push(m.ligado); if (estados.length === 3) voltou(); } });
    await s.iniciar(); await espera; await s.parar();
    assert.deepEqual(estados, [true, false, true]);
  });
  test('ambiente: banco e equipe na pasta; o Node de verdade vem antes do atalho', () => {
    const a = ambienteDoServidor({ raiz: '/n', banco: '/n/banco', equipe: '/n/equipe', bin: '/n/bin' }, { Path: '/usr/bin' }, 4600);
    assert.equal(a.Path, ['/usr/bin', '/n/bin'].join(path.delimiter));
    assert.equal(a.NIGHT_DATABASE_URL, 'pglite:/n/banco'); assert.equal(a.NIGHT_PORT, '4600');
    const b = path.join(temp(), 'bin'); criarAtalhoDoNode(b, process.execPath);
    if (process.platform === 'win32') assert.match(execFileSync('cmd.exe', ['/d', '/c', path.join(b, 'node.cmd'), '-p', '1+1'], { encoding: 'utf8' }), /2/);
    else assert.equal(execFileSync(path.join(b, 'node'), ['-p', '1+1'], { encoding: 'utf8' }).trim(), '2');
  });
});

describe('endereços e links', () => {
  test('só https, este PC ou Tailscale', () => {
    assert.deepEqual(lerEndereco('night.exemplo.com/painel'), { origem: 'https://night.exemplo.com' });
    assert.deepEqual(lerEndereco('http://100.90.1.2:4517'), { origem: 'http://100.90.1.2:4517' });
    for (const x of ['', 'http://exemplo.com', 'http://192.168.0.2', 'https://a:b@x.com', 'javascript:alert(1)', 'ftp://x.com']) assert.ok(lerEndereco(x).erro, x);
  });
  test('confere se é um DarkLune', async () => {
    const r = (corpo, ok = true) => async () => ({ ok, json: async () => corpo });
    assert.deepEqual(await conferirServidor('https://x', r({ app: 'night', entrar: true })), { ok: true, entrar: true });
    assert.match((await conferirServidor('https://x', r({ app: 'outro' }))).motivo, /não é um DarkLune/);
    assert.match((await conferirServidor('https://x', async () => { throw new Error(); })).motivo, /Não consegui/);
  });
  test('janela só abre o DarkLune; o resto vai ao navegador ou a lugar nenhum', () => {
    const o = 'http://127.0.0.1:4517';
    assert.equal(destino(`${o}/painel`, o), 'app');
    assert.equal(destino('https://x.com', o), 'navegador');
    for (const u of ['file:///c:/x', 'javascript:1', 'ms-settings:x', 'nada']) assert.equal(destino(u, o), 'nada');
  });
  test('comando de entrar no Windows', () => {
    const c = comandoDeEntrar('claude', 'C:\\a b\\claude.exe', 'win32');
    assert.equal(c.args.at(-1), '"C:\\a b\\claude.exe" auth login');
    assert.throws(() => comandoDeEntrar('x', 'y', 'win32'));
  });
});
