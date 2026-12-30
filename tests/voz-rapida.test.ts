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
  respostas: { success: boolean; contentItems: { text: string }[] }[] = [];
  responder(_: number, r: { success: boolean; contentItems: { text: string }[] }) { this.respostas.push(r); this.emit('respondeu'); }
  responderErro(id: number) { this.negados.push(id); }
  async pedir(method: string, p: Record<string, unknown>) {
    if (method === 'config/read') {
      if (!this.config) throw new Error('Sem configuração');
      return { config: this.config };
    }
    if (method === 'thread/start') {
      this.fios.push(p);
      return { thread: { id: 'fio' + this.fios.length }, isolatedDynamicTools: this.isolado, modelProvider: 'openai',
        approvalPolicy: p.approvalPolicy, sandbox: { type: 'readOnly', networkAccess: false }, instructionSources: [] };
    }
    if (method === 'turn/interrupt') this.cortes.push(p);
    if (method !== 'turn/start') return {};
    const threadId = String(p.threadId);
    const n = this.rodadas.push(threadId);
    const turnId = 'vez' + n;
    const texto = (p.input as { text: string }[])[0]!.text;
    const evento = (method: string, dados: object, id?: number) =>
      this.emit(id ? 'pedido' : 'notificacao', { method, id, params: { threadId, turnId, ...dados } });
    setImmediate(async () => {
      this.iniciou.resolve();
      if (texto.includes('demora')) return;
      if (texto.includes('falha antes')) return this.emit('saiu');
      if (texto.includes('instale')) {
        const respondeu = new Promise(ok => this.once('respondeu', ok));
        evento('item/tool/call', { tool: 'habilidade_criar', callId: turnId, arguments: { nome: 'cores', estudo: 'abc', prova: 'doc-1' } }, 17);
        await respondeu;
      }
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
      if (texto.includes('pesquise')) {
        const respondeu = new Promise(ok => this.once('respondeu', ok));
        if (texto.includes('e corte')) setTimeout(() => evento('turn/completed', { turn: { id: turnId, status: 'interrupted' } }), 20);
        evento('item/tool/call', { tool: 'pesquisar', callId: turnId, arguments: { pergunta: texto.includes('e corte') ? 'demora' : 'museus de Lisboa' } }, 15);
        await respondeu;
      }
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
      porta: async (_bot, _id, op) => {
        const token = 'teste-' + ++seq;
        return { url: 'local', token, ferramentas: [], fechar: () => fechados.push(token),
          leuDeFora: () => op?.aprendizado?.fontes.add('pesquisa') };
      },
      mcpVoz: async (token, m) => {
        if (m.method === 'tools/list') return { result: { tools: ['ligacao', 'habilidade_criar'].map(name => ({ name, inputSchema: { type: 'object' } })) } };
        if (m.params?.name === 'habilidade_criar') return { result: { structuredContent: {
          nome: 'cores', estudo: 'abc', versao: 'a'.repeat(64), prova: 'doc-1', decisao: 'aprovada',
        }, content: [{ type: 'text', text: 'Pronto.' }] } };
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

test('quem pesquisa tem a busca própria na ligação, e quem não pesquisa segue sem ela', async t => {
  const bots = carregarBots('bots').bots;
  const com = [...bots.values()].find(b => b.web && b.motor === 'codex')!, sem = [...bots.values()].find(b => !b.web && b.motor === 'codex');
  const c = montar(t);
  const r = await c.falar('pesquise os museus', com.nome);
  assert.deepEqual(r.transcricao.ferramentas.map(f => [f.nome, f.alvo]), [['web_search', 'museus de Lisboa']]);
  assert.deepEqual(r.transcricao.tokens, { entrada: 60, saida: 15, cache: 30 });
  const rpc = c.servidores[0]!;
  assert.deepEqual(rpc.respostas, [{ success: true, contentItems: [{ type: 'inputText', text: 'Tudo certo.' }] }]);
  const tem = (n: number) => (rpc.fios[n]!.dynamicTools as { name: string }[]).some(f => f.name === 'pesquisar');
  const busca = (n: number) => (rpc.fios[n]!.config as { web_search: string }).web_search;
  // Quem fala fica isolado e sem busca. Quem busca não vê ferramenta nem instrução da casa.
  assert.deepEqual([rpc.fios[0]!.isolatedDynamicTools, tem(0), busca(0)], [true, true, 'disabled']);
  assert.deepEqual([rpc.fios[1]!.dynamicTools, busca(1), rpc.fios[1]!.sandbox], [[], 'live', 'read-only']);
  assert.ok(!String(rpc.fios[1]!.baseInstructions).includes('Joel'));
  assert.deepEqual(c.tokens, []);
  await c.falar('oi', com.nome);
  assert.equal(rpc.rodadas.at(-1), 'fio3', 'a sessão que pesquisou não pode voltar sem a marca externa');
  if (sem) { await c.falar('oi', sem.nome); assert.equal(tem(3), false); }
  assert.deepEqual(c.exec, []);
});

test('a busca em curso acaba junto com a fala que a pediu', async t => {
  const c = montar(t);
  await c.falar('pesquise e corte');
  const rpc = c.servidores[0]!;
  assert.deepEqual(rpc.rodadas, ['fio1', 'fio2']);
  assert.deepEqual(rpc.cortes, [{ threadId: 'fio2', turnId: 'vez2' }]);
  assert.deepEqual(rpc.respostas, []);
});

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

test('desligar espera a última rodada, recusa outra no servidor e mantém o exec', async t => {
  const { falar, servidores, vida, exec } = montar(t);
  const rpc = servidores[0]!;
  const rodada = falar('demora');
  await rpc.iniciou.promise;
  vida.abort();
  assert.equal(rpc.fim, false);
  assert.equal((await falar('outro pedido')).transcricao.resultado, 'Pelo exec.');
  assert.deepEqual(rpc.rodadas, ['fio1']);
  const emitir = (method: string, dados: object) => rpc.emit('notificacao', { method, params: { threadId: 'fio1', turnId: 'vez1', ...dados } });
  emitir('item/completed', { item: { type: 'agentMessage', text: 'Terminei.' } });
  emitir('turn/completed', { turn: { id: 'vez1', status: 'completed' } });
  assert.equal((await rodada).transcricao.resultado, 'Terminei.');
  assert.equal(rpc.fim, true);
  assert.equal(exec.length, 1);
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

test('3.3 voz rápida guarda o recibo devolvido e termina sem outra volta', async t => {
  const c = montar(t);
  const r = await c.falar('instale cores');
  assert.equal(r.transcricao.ferramentas[0]?.aprendizado?.instalada, 'a'.repeat(64));
  assert.equal(r.rodada.veredito, 'pronto');
  assert.equal(c.servidores[0]!.rodadas.length, 1);
});
