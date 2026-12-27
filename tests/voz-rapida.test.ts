import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BotRunner, VAR_PORTA } from '../src/bots/runner.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';

class Rpc extends EventEmitter {
  fios: Record<string, unknown>[] = [];
  rodadas: string[] = [];
  cortes: object[] = [];
  fim = false;
  isolado = true;
  config: object | null = { mcp_servers: { 'meu.mcp': { enabled: true }, night: {} } };
  negados: number[] = [];
  iniciou = Promise.withResolvers<void>();
  constructor(readonly op: { env: NodeJS.ProcessEnv; args: string[] }) { super(); }
  iniciar() {}
  parar() { this.fim = true; }
  avisar() {}
  responder() {}
  responderErro(id: number) { this.negados.push(id); }
  async pedir(method: string, p: Record<string, unknown>) {
    if (method === 'config/read') {
      if (!this.config) throw new Error('Sem configuração');
      return { config: this.config };
    }
    if (method === 'thread/start') {
      this.fios.push(p);
      return { thread: { id: 'fio' + this.fios.length }, isolatedDynamicTools: this.isolado, modelProvider: 'openai',
        approvalPolicy: 'never', sandbox: { type: 'readOnly', networkAccess: false }, instructionSources: [] };
    }
    if (method === 'turn/interrupt') this.cortes.push(p);
    if (method !== 'turn/start') return {};
    const threadId = String(p.threadId);
    const n = this.rodadas.push(threadId);
    const turnId = 'vez' + n;
    const texto = (p.input as { text: string }[])[0]!.text;
    const evento = (method: string, dados: object, id?: number) =>
      this.emit(id ? 'pedido' : 'notificacao', { method, id, params: { threadId, turnId, ...dados } });
    setImmediate(() => {
      this.iniciou.resolve();
      if (texto.includes('demora')) return;
      if (texto.includes('falha antes')) return this.emit('saiu');
      if (texto.includes('chame')) {
        evento('item/tool/call', { turnId: 'antigo', tool: 'ligacao', callId: 'x' }, 11);
        evento('item/tool/call', { tool: 'fora', callId: 'y' }, 12);
        evento('item/tool/call', { tool: 'ligacao', callId: turnId, arguments: { acao: 'trazer' } }, 13);
        evento('item/tool/call', { tool: 'ligacao', callId: turnId }, 14);
      }
      if (texto.includes('falha depois')) return this.emit('saiu');
      if (texto.includes('limite') && this.op.env.CODEX_HOME === 'a') {
        return evento('turn/completed', { turn: { id: turnId, status: 'failed', error: { codexErrorInfo: 'usageLimitExceeded' } } });
      }
      evento('thread/tokenUsage/updated', { tokenUsage: { total: { inputTokens: 30*n, cachedInputTokens: 10*n, outputTokens: 5*n } } });
      const resposta = texto.includes('objetivo longo') ? 'Vou pedir.\n```night_mandar\n' +
        JSON.stringify([{ para: 'radar', objetivo: 'x'.repeat(2400) }]) + '\n```' : 'Tudo certo.';
      evento('item/completed', { item: { type: 'agentMessage', text: resposta } });
      evento('turn/completed', { turn: { id: turnId, status: 'completed' } });
    });
    return { turn: { id: turnId } };
  }
}

function montar(t: TestContext, comConfig = false) {
  const vida = new AbortController();
  const pastaTrabalho = mkdtempSync(join(tmpdir(), 'teste-voz-'));
  const servidores: Rpc[] = [], tokens: string[] = [], fechados: string[] = [], exec: string[] = [];
  let conta = 'a', seq = 0;
  if (comConfig) {
    conta = pastaTrabalho;
    writeFileSync(join(pastaTrabalho, 'config.toml'), 'model_provider="outro"');
  }
  const runner = new BotRunner({
    registro: carregarBots('bots'), pastaTrabalho, pastaSkills: [], store: new MemoriaBotStore(), juiz: () => null,
    codexBin: 'codex-local', claudeBin: 'fora',
    criarRpcVoz: (bin, _, op) => {
      assert.equal(bin, 'codex-local');
      const r = new Rpc(op); servidores.push(r); return r;
    },
    casa: {
      ligacao: () => vida.signal,
      conta: () => ({ id: conta, env: { CODEX_HOME: conta } }),
      aoLimite: () => { conta = 'b'; return true; },
      porta: async () => {
        const token = 'teste-' + ++seq;
        return { url: 'local', token, ferramentas: [], fechar: () => fechados.push(token) };
      },
      mcpVoz: async (token, m) => {
        if (m.method === 'tools/list') return { result: { tools: [{ name: 'ligacao', inputSchema: { type: 'object' } }] } };
        tokens.push(token);
        return { result: { content: [{ type: 'text', text: 'ok' }] } };
      },
    },
    executar: async cmd => {
      exec.push(cmd.bin);
      return { stdout: JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Pelo exec.' } }), stderr: '', morto: false, code: 0 };
    },
  });
  t.after(() => { vida.abort(); rmSync(pastaTrabalho, { recursive: true, force: true }); });
  runner.aquecerVoz(vida.signal);
  const falar = (texto: string, bot = 'dr-night', fala?: AbortController) => runner.rodar(bot, texto, { voz: true, modo: 'conversa', fala });
  return { vida, servidores, tokens, fechados, exec, falar };
}

test('aquece uma vez, reusa o fio por bot e só aceita a ferramenta e o token da rodada', async t => {
  const c = montar(t);
  assert.equal(c.servidores.length, 1);
  const r = c.servidores[0]!;
  assert.equal(r.op.env.CODEX_HOME, 'a');
  assert.equal(r.op.env[VAR_PORTA], undefined);
  assert.ok(r.op.args.includes('windows.sandbox="unelevated"'));
  assert.equal((await c.falar('chame')).rodada.estado, 'terminou');
  const segunda = await c.falar('chame');
  assert.deepEqual(segunda.transcricao.tokens, { entrada: 20, saida: 5, cache: 10 });
  assert.equal(segunda.transcricao.ferramentas.length, 1);
  await c.falar('oi', 'radar');
  assert.deepEqual(r.rodadas, ['fio1', 'fio1', 'fio2']);
  assert.equal(r.fios[0]?.isolatedDynamicTools, true);
  assert.equal(r.fios[0]?.sandbox, 'read-only');
  assert.equal(r.fios[0]?.approvalPolicy, 'never');
  assert.ok(!JSON.stringify(r.fios).includes('teste-1'));
  assert.deepEqual(c.tokens, ['teste-1', 'teste-2']);
  assert.deepEqual(c.fechados, ['teste-1', 'teste-2', 'teste-3']);
  assert.deepEqual(r.negados, [11,12,14,11,12,14]);
  assert.deepEqual(c.exec, []);
  c.vida.abort();
  assert.ok(r.fim);
});

test('o bloco do mini agente chega inteiro mesmo sem o arquivo de saída do exec', async t => {
  const c = montar(t);
  const r = await c.falar('objetivo longo');
  assert.ok(r.transcricao.resultado.endsWith('\n```'));
  assert.ok(r.transcricao.resultado.includes('x'.repeat(2400)));
});

test('erro antes da ferramenta usa exec, depois dela não repete', async t => {
  const c = montar(t);
  assert.equal((await c.falar('falha antes')).resultado, 'Pelo exec.');
  assert.equal((await c.falar('chame e falha depois')).rodada.estado, 'falhou');
  assert.deepEqual(c.exec, ['codex-local']);
  assert.deepEqual(c.tokens, ['teste-2']);
});

test('sem confirmação de isolamento não manda a fala', async t => {
  const c = montar(t);
  const r = c.servidores[0]!;
  r.isolado = false;
  await c.falar('oi');
  assert.ok(r.fim);
  assert.deepEqual(r.rodadas, []);
  assert.equal(c.exec.length, 1);
});

test('com config da conta, desliga cada MCP por nome e usa o servidor aquecido', async t => {
  const c = montar(t, true);
  assert.equal((await c.falar('oi')).resultado, 'Tudo certo.');
  const r = c.servidores[0]!;
  assert.match(r.op.args.join(' '), /--disable apps --disable plugins/);
  assert.deepEqual((r.fios[0]?.config as { mcp_servers: object }).mcp_servers,
    { 'meu.mcp': { enabled: false }, night: { enabled: false } });
  assert.deepEqual(c.exec, []);
});

test('se não consegue listar os MCPs, fecha sem abrir fio e usa exec', async t => {
  const c = montar(t, true);
  const r = c.servidores[0]!;
  r.config = null;
  assert.equal((await c.falar('oi')).resultado, 'Pelo exec.');
  assert.ok(r.fim);
  assert.deepEqual(r.fios, []);
  assert.equal(c.exec.length, 1);
});

test('no limite abre outro servidor com a outra conta', async t => {
  const c = montar(t);
  assert.equal((await c.falar('limite')).rodada.estado, 'terminou');
  assert.deepEqual(c.servidores.map(s => s.op.env.CODEX_HOME), ['a', 'b']);
  assert.deepEqual(c.exec, []);
});

test('corta só a vez atual e fecha depois de dois minutos ocioso', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const c = montar(t);
  const r = c.servidores[0]!;
  const fala = new AbortController();
  const pendente = c.falar('demora', 'dr-night', fala);
  await r.iniciou.promise;
  t.mock.timers.tick(120_000);
  assert.ok(!r.fim);
  fala.abort();
  await pendente;
  assert.deepEqual(r.cortes, [{ threadId: 'fio1', turnId: 'vez1' }]);
  await c.falar('oi');
  assert.deepEqual(c.exec, []);
  t.mock.timers.tick(119_999);
  assert.ok(!r.fim);
  t.mock.timers.tick(1);
  assert.ok(r.fim);
});
