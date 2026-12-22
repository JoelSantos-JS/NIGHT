import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { avisoDasConexoes, conexoesComCache, verConexoes, type RespostaDaCli } from '../src/agents/conexoes.ts';
import { abrirCli, MAX_PEDIDO_NO_ARGUMENTO, pedidoPelaEntrada } from '../src/agents/processo.ts';
import { ClassificadorEmOrdem } from '../src/router/classificador.ts';
import { OlhoClaude } from '../src/transcricao/visao.ts';

const r = (saida: string, code: number | null = 0, naoExiste = false): RespostaDaCli => ({ saida, code, naoExiste });

describe('conexões com o Claude e o Codex', () => {
  test('logado, sem login e não instalado, lendo a resposta das CLIs de verdade (2.1.355 e 0.179.0)', async () => {
    const pronto = await verConexoes({ claudeBin: 'claude', codexBin: 'codex', perguntar: async (bin, a) =>
      a[0] === '--version' ? r(bin === 'claude' ? '2.1.355 (Claude Code)' : 'codex-cli 0.179.0') : bin === 'claude' ? r('{\n  "loggedIn": true,\n  "authMethod": "claude.ai"\n}') : r('Logged in using ChatGPT') });
    assert.deepEqual(pronto.map((c) => [c.agente, c.estado, c.versao]), [['claude', 'pronto', '2.1.355'], ['codex', 'pronto', '0.179.0']]);
    assert.equal(avisoDasConexoes(pronto), null);

    const semLogin = await verConexoes({ claudeBin: 'claude', codexBin: 'codex', perguntar: async (bin, a) =>
      a[0] === '--version' ? r('1.2.3') : bin === 'claude' ? r('{\n  "loggedIn": false\n}', 1) : r('WARNING: proceeding\nNot logged in', 1) });
    assert.deepEqual(semLogin.map((c) => c.estado), ['sem-login', 'sem-login']);
    assert.match(avisoDasConexoes(semLogin)!, /claude auth login[\s\S]*codex login/);

    const falta = await verConexoes({ claudeBin: 'claude', codexBin: null, perguntar: async () => r('spawn claude ENOENT', null, true) });
    assert.deepEqual(falta.map((c) => c.estado), ['nao-instalado', 'nao-instalado']);
    // Um dos dois basta para conversar.
    assert.equal(avisoDasConexoes([falta[0]!, pronto[1]!]), null);
  });

  test('o painel pergunta toda hora, as CLIs abrem uma vez por minuto; erro não derruba o painel', async () => {
    let n = 0;
    const ver = conexoesComCache(async () => { n += 1; throw new Error('x'); });
    assert.deepEqual([await ver(), await ver()], [[], []]);
    assert.equal(n, 1);
  });

  test('classificador: usa a reserva quando o primeiro falha, e diz quem respondeu', async () => {
    const c = new ClassificadorEmOrdem([{ id: 'claude:haiku', perguntar: async () => { throw new Error('limite'); } }, { id: 'codex:luna', perguntar: async () => '{}' }]);
    assert.equal(c.id, 'claude:haiku');
    assert.equal(await c.perguntar('x'), '{}');
    assert.equal(c.id, 'codex:luna');
    await assert.rejects(new ClassificadorEmOrdem([]).perguntar('x'), /nenhum classificador/);
  });
});

describe('abrir as CLIs', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'night-proc-'));
  after(() => rmSync(dir, { recursive: true, force: true }));

  test('pedido grande sai dos argumentos (limite de 32.767 do Windows) e o pequeno fica', () => {
    const grande = 'x'.repeat(MAX_PEDIDO_NO_ARGUMENTO + 1);
    assert.deepEqual(pedidoPelaEntrada(['-p', grande, '--model', 'haiku']), { args: ['-p', '--model', 'haiku'], entrada: grande });
    assert.deepEqual(pedidoPelaEntrada(['exec', '--json', '-o', 'x.txt', grande]), { args: ['exec', '--json', '-o', 'x.txt', '-'], entrada: grande });
    assert.deepEqual(pedidoPelaEntrada(['-p', 'oi', '--model', 'haiku']), { args: ['-p', 'oi', '--model', 'haiku'], entrada: null });
    assert.deepEqual(pedidoPelaEntrada(['-i', 'a.mp4', grande]).entrada, null, 'ffmpeg e yt-dlp não mudam');
  });

  test('o pedido grande chega inteiro à CLI e acento cortado entre dois pedaços não quebra', async () => {
    const eco = path.join(dir, 'eco.mjs');
    // Lê o pedido e devolve byte a byte em dois pedaços, cortando o "ã" no meio.
    writeFileSync(eco, `let b=[];process.stdin.on('data',d=>b.push(d)).on('end',()=>{const t=Buffer.concat(b);const s=Buffer.from('são '+t.length);process.stdout.write(s.subarray(0,2));setTimeout(()=>process.stdout.write(s.subarray(2)),60)});`);
    const grande = 'é'.repeat(MAX_PEDIDO_NO_ARGUMENTO + 1);
    const child = abrirCli(process.execPath, [eco, '-p', grande], { cwd: dir, env: process.env });
    let saida = '';
    child.stdout.on('data', (d) => { saida += d; });
    await new Promise((ok) => child.on('close', ok));
    assert.equal(saida, `são ${Buffer.byteLength(grande)}`);
  });

  test('ver vídeo não leva chave de API para a CLI (cobraria por API em vez da assinatura)', async () => {
    process.env.ANTHROPIC_API_KEY = 'chave-de-teste';
    try {
      let env: NodeJS.ProcessEnv = {};
      const olho = new OlhoClaude(async (c) => { env = c.env; return { code: 0, stdout: '{"result":"[]"}', stderr: '', morto: false }; }, 'haiku', 'claude');
      await olho.ver([{ arquivo: path.join(dir, 'q1.jpg'), t: 0 }], 'x', new AbortController().signal);
      assert.equal(env.ANTHROPIC_API_KEY, undefined);
      assert.ok(env.PATH ?? env.Path);
    } finally {
      delete process.env.ANTHROPIC_API_KEY;
    }
  });
});
