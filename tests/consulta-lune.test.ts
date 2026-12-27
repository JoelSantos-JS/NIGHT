import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { aoUsar, type UsoDeTokens } from '../src/agents/uso.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { BotRunner, type Comando } from '../src/bots/runner.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';

const nome = 'dr-night';
const pergunta = 'Quais são os preços públicos dos planos A e B?';
function montar(t: TestContext, limite?: string, aoExecutar?: (cmd: Comando) => Promise<void>) {
  const pastaTrabalho = mkdtempSync(join(tmpdir(), 'consulta-'));
  t.after(() => rmSync(pastaTrabalho, { recursive: true, force: true }));
  const chamadas: Comando[] = [];
  const usos: UsoDeTokens[] = [];
  const passos: string[] = [];
  t.after(aoUsar(u => usos.push(u)));
  let sistema = '';
  const registro = carregarBots('bots');
  registro.bots.get(nome)!.skills = [];
  const runner = new BotRunner({
    registro, pastaTrabalho, pastaSkills: [], store: new MemoriaBotStore(), juiz: () => null,
    codexBin: 'codex', claudeBin: 'claude', mcpConfig: 'privado.json', raizNight: 'privado',
    casa: {
      contas: async () => ({ claude: true, codex: true }),
      memorias: async () => ['privado'], passoNaVoz: (_, f) => passos.push(f),
      volta: m => limite === 'antes' && m === 'claude' ? Date.now() + 60000 : null,
    },
    executar: async cmd => {
      chamadas.push(cmd);
      await aoExecutar?.(cmd);
      if (cmd.bin === 'claude') sistema = readFileSync(cmd.args[cmd.args.indexOf('--append-system-prompt-file') + 1]!, 'utf8');
      if (limite === cmd.bin) return { code: 1, stdout: '', morto: false, stderr: 'usage limit reached' };
      const resposta = 'Status: pronto\nResultado: Plano A custa 10.\nProva: https://exemplo.test/precos';
      const stdout = JSON.stringify(cmd.bin === 'claude'
        ? { type: 'result', subtype: 'success', result: resposta, usage: { input_tokens: 12, output_tokens: 8 } }
        : { type: 'item.completed', item: { type: 'agent_message', text: resposta } });
      return { code: 0, stdout, stderr: '', morto: false };
    },
  });
  return { runner, chamadas, usos, passos, sistema: () => sistema };
}

test('fala e chat ficam no Codex mesmo se ele atingir o limite', async t => {
  const { runner, chamadas } = montar(t, 'codex');
  for (const voz of [true, false]) await runner.rodar(nome, 'Tudo bem?', { voz, modo: 'conversa', dados: 'privado' });
  assert.deepEqual(chamadas.map(c => c.bin), ['codex', 'codex']);
});

test('uma pesquisa curta, isolada, com fonte e motivo no uso', async t => {
  const { runner, chamadas, usos, sistema } = montar(t);
  await runner.rodar(nome, 'Veja isso para mim', { modo: 'conversa', dados: 'privado', sessao: { id: 'privado', motor: 'codex:' } });
  const r = await runner.parte(nome, 'pesquisa', pergunta);
  assert.deepEqual(chamadas.map(c => c.bin), ['codex', 'claude']);
  const c = chamadas[1]!;
  assert.equal(c.args[1], pergunta);
  assert.equal(c.args[c.args.indexOf('--tools') + 1], 'WebSearch,WebFetch');
  assert.ok(c.args.includes('--no-session-persistence'));
  assert.doesNotMatch(c.args.join(' ') + sistema(), /privado|--add-dir|--resume|--mcp-config/);
  assert.equal(c.env.NIGHT_ROOT, undefined);
  assert.notEqual(c.cwd, chamadas[0]!.cwd);
  assert.ok(!c.cwd.includes(nome));
  assert.match(r.texto, /https:\/\/exemplo.test/);
  assert.equal(usos.length, 1);
  assert.match(usos[0]!.origem, /dr-night/);
  assert.match(usos[0]!.origem, /pesquisa/);
  assert.equal(usos[0]!.entrada, 12);
});

test('segunda opinião sem ferramentas e sem repetir a consulta', async t => {
  const { runner, chamadas, usos } = montar(t);
  assert.equal((await runner.juntas(nome, 'x'.repeat(1201))).ok, false);
  const r = await runner.juntas(nome, 'Qual o risco de trocar o plano anual por mensal?');
  assert.equal(r.ok, true);
  assert.deepEqual(chamadas.map(c => c.bin), ['claude']);
  assert.equal(chamadas[0]!.args[chamadas[0]!.args.indexOf('--tools') + 1], '');
  assert.match(usos[0]!.origem, /opinião/);
});

test('a voz avisa, aceita outra fala e recebe a pesquisa quando ela termina', async t => {
  const iniciou = Promise.withResolvers<void>();
  const liberar = Promise.withResolvers<void>();
  const { runner, chamadas, passos } = montar(t, undefined, async cmd => {
    if (cmd.bin === 'claude') { iniciou.resolve(); await liberar.promise; }
  });
  const pesquisa = runner.parte(nome, 'pesquisa', pergunta);
  await iniciou.promise;
  try {
    assert.deepEqual(passos, ['consulta']);
    const fala = await runner.rodar(nome, 'Você me ouve?', { voz: true, modo: 'conversa' });
    assert.equal(fala.rodada.estado, 'terminou');
    assert.deepEqual(chamadas.map(c => c.bin), ['claude', 'codex']);
  } finally { liberar.resolve(); }
  assert.match((await pesquisa).texto, /Plano A/);
});

test('um pedido direto de opinião descarta anexos, dados, sessão e pastas', async t => {
  const { runner, chamadas, sistema } = montar(t);
  await runner.rodar(nome, pergunta, {
    parteDe: 'claude', modo: 'opiniao', dados: 'privado', imagens: ['privado'],
    pastas: ['privado'], sessao: { id: 'privado', motor: 'claude:' },
  });
  assert.equal(chamadas.length, 1);
  assert.doesNotMatch(chamadas[0]!.args.join(' ') + sistema(), /privado|--add-dir|--resume/);
});

test('Claude no limite para opinião deixa o Codex seguir sem outra chamada', async t => {
  const { runner, chamadas } = montar(t, 'claude');
  const r = await runner.juntas(nome, 'Que risco ficou de fora desta decisão?');
  assert.equal(r.ok, false);
  assert.match(r.texto, /limite/);
  assert.deepEqual(chamadas.map(c => c.bin), ['claude']);
});

for (const limite of ['antes', 'claude']) test('Claude no limite ' + (limite === 'antes' ? 'antes da' : 'durante a') + ' pesquisa, Codex responde e avisa', async t => {
  const { runner, chamadas, usos } = montar(t, limite);
  const r = await runner.parte(nome, 'pesquisa', pergunta);
  assert.deepEqual(chamadas.map(c => c.bin), limite === 'antes' ? ['codex'] : ['claude', 'codex']);
  assert.equal(r.ok, true);
  assert.match(r.texto, /limite/);
  assert.match(r.texto, /Plano A/);
  assert.ok(chamadas.at(-1)!.args.includes('web_search="live"'));
  assert.equal(usos.filter(u => u.modelo === 'claude').length, limite === 'antes' ? 0 : 1);
});
