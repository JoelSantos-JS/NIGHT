import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentEnv, semConfigDoCodex, temporaria } from '../src/agents/env.ts';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

for (const [bin, pasta] of [['windows-x86_64', 'windows-x86_64/codex-path'], ['vendor/bin', 'vendor/path']] as const) {
  test(`agentes encontram o rg do Codex em ${pasta} sem duplicar Path`, t => {
    const raiz = mkdtempSync(join(tmpdir(), 'rg-'));
    t.after(() => rmSync(raiz, { recursive: true, force: true }));
    const exe = join(raiz, bin, 'codex.exe'), dir = join(raiz, pasta);
    mkdirSync(join(raiz, bin), { recursive: true });
    mkdirSync(dir, { recursive: true });
    writeFileSync(exe, '');
    const anterior = process.env.CODEX_BIN;
    t.after(() => { if (anterior === undefined) delete process.env.CODEX_BIN; else process.env.CODEX_BIN = anterior; });
    process.env.CODEX_BIN = exe;
    assert.deepEqual(agentEnv({ Path: 'base' }), { Path: 'base' });
    writeFileSync(join(dir, 'rg.exe'), '');
    const env = agentEnv({ Path: 'base' });
    assert.deepEqual(env, { Path: ['base', dir].join(delimiter) });
    assert.deepEqual(agentEnv(env), env);
  });
}

test('agentes não recebem chaves, senhas nem banco (revisão do Codex)', () => {
  const env = agentEnv({
    PATH: 'C:\Windows', USERPROFILE: 'C:\Users\Joel', APPDATA: 'C:\Users\Joel\AppData\Roaming', SystemRoot: 'C:\Windows',
    ANTHROPIC_API_KEY: 'sk-ant-xxx', OPENAI_API_KEY: 'sk-xxx', GITHUB_TOKEN: 'ghp_xxx', NIGHT_DATABASE_URL: 'postgres://night@x/night',
    PGPASSWORD: 'x', AWS_SECRET_ACCESS_KEY: 'x', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'x', RANDOM_THING: 'x',
  });
  assert.deepEqual(Object.keys(env).sort(), ['APPDATA', 'PATH', 'SystemRoot', 'USERPROFILE']);
});

test('no Windows as IAs usam uma pasta temporária só delas, para a caixa do Codex não varrer a do computador', t => {
  const base = mkdtempSync(join(tmpdir(), 'temp-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const pasta = join(base, 'darklune-ia');
  assert.equal(temporaria(base, 'linux'), base);
  assert.equal(temporaria(base, 'win32'), pasta);
  assert.ok(existsSync(pasta));
  assert.equal(temporaria(pasta, 'win32'), pasta, 'não cria uma dentro da outra');
  assert.equal(temporaria(join(base, 'nao', '\0'), 'win32'), join(base, 'nao', '\0'), 'sem permissão, segue com a de sempre');
});

test('a configuração do Codex só entra para quem usa outro provedor', t => {
  const pasta = mkdtempSync(join(tmpdir(), 'cfg-'));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  assert.deepEqual(semConfigDoCodex(pasta), ['--ignore-user-config']);
  writeFileSync(join(pasta, 'config.toml'), 'model = "x"\n# model_provider = "y"\n');
  assert.deepEqual(semConfigDoCodex(pasta), ['--ignore-user-config']);
  writeFileSync(join(pasta, 'config.toml'), 'model_provider = "meu"\n');
  assert.deepEqual(semConfigDoCodex(pasta), []);
});
