import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { carregarBots } from '../src/bots/registry.ts';
import { BotRunner, type CasaDoBot, type Comando } from '../src/bots/runner.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';
import { juizPara } from '../src/bots/checagem.ts';
import { escolherIA } from '../src/bots/quem-faz.ts';
import * as processo from '../src/agents/processo.ts';
import { PortaDeFerramentas } from '../src/casa/porta-de-ferramentas.ts';
import { Obras } from '../src/casa/obras.ts';
import type { Melhorias } from '../src/casa/melhorias.ts';

const nome = 'dr-night';
const conversa = { modo: 'conversa' } as const;
const voz = { ...conversa, voz: true };
const contas = { codex: true, claude: true };
function montar(t: TestContext, casa: CasaDoBot = {}, falhas: string[] = []) {
  const pastaTrabalho = mkdtempSync(join(tmpdir(), 'fala-teste-'));
  t.after(() => rmSync(pastaTrabalho, { recursive: true, force: true }));
  const chamadas: Comando[] = [];
  const registro = carregarBots('bots');
  registro.bots.get(nome)!.skills = [];
  const prompts: string[] = [];
  const runner = new BotRunner({
    registro, pastaTrabalho, pastaSkills: [], store: new MemoriaBotStore(), juiz: () => null,
    codexBin: 'codex', claudeBin: 'claude', casa: { contas: async () => contas, ...casa },
    executar: async (cmd) => {
      chamadas.push(cmd);
      const codex = cmd.bin === 'codex';
      prompts.push(codex ? cmd.args.find(a => a.startsWith('developer_instructions='))! :
        readFileSync(cmd.args[cmd.args.indexOf('--append-system-prompt-file') + 1]!, 'utf8'));
      const erro = falhas.shift();
      const stdout = erro || (codex ? JSON.stringify({ type: 'thread.started', thread_id: 'fio-' + chamadas.length }) + '\n' +
        JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: cmd.args.includes('--ephemeral') ? 'Status: pronto\nResultado: Tudo certo.\nProva: consultei a fonte.' : 'Tudo certo.' } }) :
        JSON.stringify({ type: 'result', subtype: 'success', result: 'Status: pronto\nResultado: Tudo certo.\nProva: consultei a fonte.' }));
      cmd.aoSair?.(stdout + '\n');
      return { stdout, stderr: '', code: erro ? 1 : 0, morto: false };
    },
  });
  return { runner, chamadas, prompts };
}

test('o modelo decide se precisa de pesquisa, a conversa sempre começa no Codex', async t => {
  const { runner, chamadas } = montar(t);
  for (const texto of ['oi', 'não pesquise nem modele oferta']) {
    assert.equal(escolherIA(runner.bot(nome)!, texto, contas, 'claude').motor, 'codex');
    await runner.rodar(nome, texto, conversa);
  }
  assert.deepEqual(chamadas.map(c => c.bin), ['codex', 'codex']);
});

test('voz leve retoma só o fio da mesma ligação e dispensa o mapa e as memórias', async t => {
  let call = new AbortController().signal;
  let leituras = 0;
  const casa = { ligacao: () => call, mapa: async () => { leituras++; return ''; }, memorias: async () => { leituras++; return []; } };
  const { runner, chamadas, prompts } = montar(t, casa);
  await runner.rodar(nome, 'oi', { ...voz, dados: 'x'.repeat(20000) });
  await runner.rodar(nome, 'e agora?', voz);
  call = new AbortController().signal;
  await runner.rodar(nome, 'nova', voz);
  assert.equal(leituras, 0);
  assert.equal(chamadas[0]!.bin, 'codex');
  assert.ok(chamadas[0]!.args.includes('read-only'));
  assert.ok(chamadas[0]!.args.includes(process.env.NIGHT_VOZ_CODEX_MODEL || 'gpt-6.2-sol'));
  assert.ok(chamadas[0]!.args.includes('model_reasoning_effort="low"'));
  assert.ok(chamadas[0]!.args.at(-1)!.length < 6000);
  assert.ok(prompts[0]!.length < 5000);
  assert.ok(chamadas[1]!.args.includes('fio-1'));
  assert.ok(!chamadas[2]!.args.includes('resume'));
});

test('a pesquisa só recebe a pergunta e devolve o resultado ao Codex', async t => {
  const { runner, chamadas, prompts } = montar(t, { memorias: async () => ['memória privada'] });
  await runner.rodar(nome, 'minha conversa privada', conversa);
  const r = await runner.parte(nome, 'pesquisa', 'Compare os preços dos dois planos.');
  assert.equal(r.ok, true);
  assert.match(r.texto, /Tudo certo/);
  assert.deepEqual(chamadas.map(c => c.bin), ['codex', 'claude']);
  assert.doesNotMatch(prompts[1]! + chamadas[1]!.args.join(' '), /privada/);
  assert.equal(chamadas[1]!.args[1], 'Compare os preços dos dois planos.');
  assert.equal((await runner.parte(nome, 'pesquisa', 'longo'.repeat(500))).ok, false);
  assert.equal(chamadas.length, 2);
});

test('limite estruturado do Claude sem texto e sem sessão passa para o Codex', async t => {
  const { runner, chamadas } = montar(t, {}, [JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected' } })]);
  const r = await runner.parte(nome, 'pesquisa', 'Confira a fonte deste dado.');
  assert.deepEqual(chamadas.map(c => c.bin), ['claude', 'codex']);
  assert.equal(r.ok, true);
});

test('limite do Codex tenta a outra conta', async t => {
  let conta = 1;
  const { runner, chamadas } = montar(t, { conta: () => ({ id: String(conta), env: {} }), aoLimite: () => ++conta === 2 },
    [JSON.stringify({ type: 'turn.failed', error: { code: 'usage_limit_reached' } })]);
  const r = await runner.rodar(nome, 'oi', conversa);
  assert.equal(r.rodada.estado, 'terminou');
  assert.deepEqual(chamadas.map(c => c.bin), ['codex', 'codex']);
});

test('voz com conta pronta não abre processos para listar contas', async t => {
  let consultas = 0;
  const { runner, chamadas } = montar(t, {
    conta: motor => motor === 'codex' ? { id: 'codex-padrao', env: {} } : null,
    contas: async () => { consultas++; return contas; },
  });
  await runner.rodar(nome, 'oi', voz);
  assert.equal(consultas, 0);
  assert.equal(chamadas[0]!.bin, 'codex');
});

test('o convidado não ganha terminal, escrita, porta nem sessão', async t => {
  const { runner, chamadas } = montar(t, { porta: async () => assert.fail() });
  await runner.rodar(nome, 'oi', { ...conversa, convidado: true });
  const c = chamadas[0]!;
  assert.equal(c.bin, 'claude');
  assert.doesNotMatch(c.args[c.args.indexOf('--tools') + 1]!, /Write|Edit|Bash/);
  assert.ok(c.args.includes('--no-session-persistence'));
});

test('o conferidor de entrega usa Codex e respeita o modo desligado', () => {
  assert.equal(juizPara('codex', 'cli')?.motor, 'codex');
  assert.equal(juizPara('claude', 'cli')?.motor, 'codex');
  assert.equal(juizPara('codex', 'off'), null);
});

test('Windows troca só a implementação do sandbox, inclusive ao retomar', () => {
  for (const modo of ['workspace-write', 'read-only']) {
    const args = ['exec', '--sandbox', modo, 'resume', 'id', 'pedido'];
    assert.deepEqual(processo.argumentosDaCli(args, 'win32'), ['exec', '-c', 'windows.sandbox="unelevated"', ...args.slice(1)]);
    assert.deepEqual(processo.argumentosDaCli(args, 'linux'), args);
  }
  assert.deepEqual(processo.argumentosDaCli(['-p', 'oi'], 'win32'), ['-p', 'oi']);
});

test('a ferramenta do Codex chama a pesquisa isolada e recebe a resposta', async t => {
  const { runner, chamadas } = montar(t);
  const porta = new PortaDeFerramentas({
    base: () => 'http://localhost', conectores: { listar: () => [] }, eventos: { emitir() {} }, parte: runner.parte.bind(runner),
  } as unknown as ConstructorParameters<typeof PortaDeFerramentas>[0]);
  const s = (await porta.abrir({ ...runner.bot(nome)!, motor: 'codex' }, 'teste'))!;
  t.after(s.fechar);
  const pedido = 'Confira as fontes da pesquisa.';
  const volta = await porta.atender(s.token, { id: 1, method: 'tools/call', params: { name: 'parte_com', arguments: { tipo: 'pesquisa', pedido } } });
  assert.match(JSON.stringify(volta), /Tudo certo/);
  assert.equal(chamadas[0]!.args[1], pedido);
});

test('limite do Claude não derruba a fala nem o chat com uma sessão antiga', async t => {
  const { runner, chamadas } = montar(t, { volta: motor => motor === 'claude' ? Date.now() + 60000 : null });
  const ficha = runner.bot(nome)!;
  ficha.modelo = 'modelo-do-claude';
  await runner.rodar(nome, 'oi', voz);
  await runner.rodar(nome, 'como vai?', { ...conversa, sessao: { id: 'antiga', motor: 'claude:', completo: 'contexto' } });
  assert.deepEqual(chamadas.map(c => c.bin), ['codex', 'codex']);
  assert.ok(!chamadas[1]!.args.includes('resume'));
  assert.match(chamadas[1]!.args.at(-1)!, /contexto/);
});

test('imagem não troca de motor mesmo se o limite chegar durante o pedido', async t => {
  const { runner, chamadas } = montar(t, {}, [JSON.stringify({ type: 'error', message: 'usage limit reached' })]);
  assert.equal((await runner.parte(nome, 'imagem', 'Crie a capa do guia.')).ok, false);
  assert.deepEqual(chamadas.map(c => c.bin), ['codex']);
});

test('a linha de comando comporta as memórias e as ferramentas do Dr. Lune', async t => {
  const memorias = Array.from({ length: 40 }, (_, i) => String(i).padStart(300, 'm'));
  const { runner, chamadas } = montar(t, {
    memorias: async () => memorias,
    porta: async () => ({ url: 'http://localhost', token: 'teste', ferramentas: Array(50).fill('f'.repeat(240)), fechar() {} }),
  });
  await runner.rodar(nome, 'Qual é a tarefa?', conversa);
  const { args, entrada } = processo.pedidoPelaEntrada(chamadas[0]!.args);
  assert.ok(args.join(' ').length < 30000);
  assert.match(entrada!, /Qual é a tarefa/);
  for (const memoria of memorias) assert.ok(entrada!.includes(memoria));
});

test('a conta fixada na obra chega ao processo, sem usar o login pessoal herdado se ela sumir', async t => {
  const { runner, chamadas } = montar(t, {
    conta: (_, id, obra) => obra && id === 'trabalho' ? { id, env: { CODEX_HOME: 'D:/trabalho' } } : null,
  });
  const obra = { pasta: mkdtempSync(join(tmpdir(), 'obra-')), contaId: 'trabalho', sinal: new AbortController().signal, escrevendo() {} };
  t.after(() => rmSync(obra.pasta, { recursive: true, force: true }));
  await runner.rodar(nome, 'pedido', { parteDe: 'codex', obra });
  assert.equal(chamadas[0]?.env.CODEX_HOME, 'D:/trabalho');
  obra.contaId = 'removida';
  await assert.rejects(runner.rodar(nome, 'pedido', { parteDe: 'codex', obra }), /Conta indisponível/);
  assert.equal(chamadas.length, 1);
});

test('obra e revisão usam Codex rápido sem passar ao Claude por limite', async t => {
  const pasta = mkdtempSync(join(tmpdir(), 'obra-teste-'));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const { runner, chamadas } = montar(t, {}, ['', '', JSON.stringify({ type: 'error', message: 'rate limit' })]);
  const obras = new Obras({
    melhorias: { pasta, copia: () => pasta } as unknown as Melhorias,
    contas: async () => [{ ia: 'claude', limiteAte: null }, { ia: 'codex', limiteAte: null }],
    rodar: (bot, pedido, parteDe, ler, obra) => runner.rodar(bot, pedido, { parteDe, obra, modo: ler ? 'opiniao' : 'entrega' }),
    aprovar: async () => false, reabrir: () => false, contar: async () => {},
  });
  const x = { bot: nome, pedido: 'Corrigir a soma' } as Parameters<Obras['rodada']>[0];
  for (const ler of [false, true, false]) await obras['rodada'](x, new AbortController().signal, ler);
  assert.deepEqual(chamadas.map(c => c.bin), ['codex', 'codex', 'codex']);
  assert.ok(chamadas.every(c => c.args.includes('service_tier="fast"')));
  assert.ok(chamadas[0]!.args.includes('workspace-write'));
  assert.ok(chamadas[1]!.args.includes('read-only'));
});
