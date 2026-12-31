import { createInterface } from 'node:readline';

const enviar = obj => process.stdout.write(JSON.stringify(obj) + '\n');
let threadId, turnId, texto, token, n = 0, ocupado = 0, lotado = 0;
const evento = (method, dados) => enviar({ method, params: { threadId, turnId, ...dados } });
const item = dados => evento('item/completed', { item: dados });
function fim(status, error) {
  evento('turn/completed', { turn: { id: turnId, status, error } });
}
function responder(text) {
  item({ type: 'agentMessage', phase: 'final_answer', text });
  fim('completed');
}

createInterface({ input: process.stdin }).on('line', linha => {
  const { id, method, params: p } = JSON.parse(linha);
  const ok = result => enviar({ id, result });
  const recusar = () => enviar({ id, error: { code: -32602, message: 'Recusado' } });
  if (method === 'initialized') return;
  if (method === 'initialize' && process.env.FALHA === 'abre devagar') return setTimeout(() => ok({}), 5500);
  if (method === 'teste/fim') {
    if (texto.includes('falhar')) return fim('failed', { message: 'sem resposta' });
    item({ type: 'agentMessage', id: 'final', phase: 'final_answer', text: 'Gato.\n```night_mandar\n[]\n```\nStatus: pronto\nProva: interna' });
    return fim('completed');
  }
  if (method === 'config/read') return ok({ config: { mcp_servers: { pessoal: { command: 'x' } } } });
  if (method === 'thread/loaded/list') return ok({ data: process.env.FALHA === 'segura' ? ['fio1', 'fio2'] : threadId ? [threadId] : [] });
  if (method === 'thread/unsubscribe') {
    // O Codex real continua listando o fio por um bom tempo depois de soltá-lo.
    if (process.env.FALHA !== 'preso' && p.threadId === threadId) threadId = undefined;
    return ok({ status: 'unsubscribed' });
  }
  if (method === 'thread/start' || method === 'thread/resume') {
    if (process.env.FALHA === 'antes') return process.exit(1);
    if (process.env.FALHA === 'preso' && p.threadId && !ocupado++) {
      return enviar({ id, error: { code: -32600, message: `thread ${p.threadId} already has an active writer` } });
    }
    threadId = p.threadId ?? 'fio' + (n + 1);
    token = p.config.mcp_servers.night.http_headers.Authorization;
    return ok({ thread: { id: threadId, ephemeral: p.ephemeral ?? false }, cwd: p.cwd,
      sandbox: { type: p.sandbox === 'read-only' ? 'readOnly' : 'workspaceWrite' }, approvalPolicy: p.approvalPolicy });
  }
  if (method === 'mcpServerStatus/list') {
    return ok({ data: [{ name: 'night', tools: { exemplo: {} }, recebido: token }] });
  }
  if (method === 'turn/start') {
    if (process.env.FALHA === 'recusar') return recusar();
    if (process.env.FALHA === 'sem recibo') return process.exit(1);
    turnId = 'vez' + ++n;
    texto = p.input[0].text;
    ok({ turn: { id: turnId } });
    evento('turn/started', { turn: { id: turnId } });
    item({ type: 'userMessage', clientId: 'eco' });
    if (process.env.FALHA === 'mudo') return;
    // A conexão caiu, e ele não responde nem ao pedido de parar.
    if (/surdo/.test(process.env.FALHA)) {
      if (process.env.FALHA === 'lotado surdo') item({ type: 'commandExecution', command: 'node uma-vez.mjs', exitCode: 0 });
      return evento('error', { willRetry: true, error: { message: 'Reconnecting... 1/5' } });
    }
    if (process.env.FALHA === 'lotado e mudo' && lotado++) return;
    if (process.env.FALHA === 'lotado e mudo') return evento('error', { willRetry: true, error: { codexErrorInfo: 'serverOverloaded' } });
    if (process.env.FALHA === 'lotado' && ++lotado < 3) {
      if (lotado === 2) item({ type: 'commandExecution', command: 'node uma-vez.mjs', exitCode: 0 });
      return evento('error', { willRetry: true, error: { message: 'Reconnecting... 1/5', codexErrorInfo: 'serverOverloaded' } });
    }
    item({ type: 'agentMessage', phase: 'commentary', text: 'Começando.' });
    if (texto.includes('rascunho')) {
      if (texto.includes('refazer')) {
        evento('item/started', { item: { id: 'velho', type: 'agentMessage', phase: 'final_answer' } });
        evento('item/agentMessage/delta', { itemId: 'velho', delta: 'Cachorro.' });
        evento('error', { willRetry: true });
        evento('item/agentMessage/delta', { itemId: 'velho', delta: 'interno' });
      }
      const delta = (itemId, delta) => evento('item/agentMessage/delta', { itemId, delta });
      evento('item/started', { item: { id: 'outro', type: 'agentMessage', phase: 'commentary' } });
      delta('outro', 'interno');
      evento('item/started', { item: { id: 'final', type: 'agentMessage', phase: 'final_answer' } });
      delta('outro', 'não mostrar');
      evento('item/reasoning/textDelta', { itemId: 'final', delta: 'interno' });
      delta('final', 'Ga');
      for (const parte of ['to.', '\n```night_', 'mandar\n[]\n```\nSta', 'tus: pronto\nProva: interna']) delta('final', parte);
      return;
    }
    if (texto.includes('aguarde') && process.env.CODEX_HOME === 'a') return;
    if (texto.includes('limite') && process.env.CODEX_HOME === 'a') {
      return fim('failed', { codexErrorInfo: 'usageLimitExceeded' });
    }
    if (texto.includes('ferramentas')) {
      item({ type: 'commandExecution', command: 'cat dados.md', exitCode: 2, aggregatedOutput: 'ENOENT' });
      item({ type: 'fileChange', changes: [{ path: 'nota.txt' }], status: 'completed' });
      item({ type: 'webSearch', action: { url: 'https://example.org/a' } });
      item({ type: 'mcpToolCall', server: 'night', tool: 'exemplo', arguments: { x: 1 } });
    }
    if (texto.includes('pedido 429')) item({ type: 'agentMessage', phase: 'final_answer', text: 'Concluí o envio do pedido 429.' });
    if (texto.includes('queda')) return process.stdout.write('', () => process.exit(1));
    evento('item/completed', { turnId: 'outro', item: { type: 'fileChange', changes: [{ path: 'errado' }] } });
    for (const v of [1, 2]) evento('thread/tokenUsage/updated', {
      tokenUsage: { total: { inputTokens: 30*n*v, cachedInputTokens: 10*n*v, outputTokens: 5*n*v } },
    });
    return responder(texto.includes('longo') ? 'a'.repeat(10000) + ' fim' : 'Tudo certo.');
  }
  if (method === 'turn/steer') {
    if (p.expectedTurnId !== turnId || p.threadId !== threadId || texto.includes('recuse')) return recusar();
    if (process.env.FALHA === 'mudo') return ok({ turnId });
    if (texto.includes('aceite e caia')) {
      ok({ turnId });
      return process.stdout.write('', () => process.exit(1));
    }
    if (texto.includes('caia')) return process.exit(1);
    if (texto.includes('limite')) {
      ok({ turnId });
      return fim('failed', { codexErrorInfo: 'rateLimitExceeded' });
    }
    if (texto.includes('acabou')) { responder('Sem a nota.'); return recusar(); }
    responder('Recebi ' + p.input[0].text);
    return ok({ turnId });
  }
  if (method === 'turn/interrupt') {
    if (/surdo/.test(process.env.FALHA)) return;
    ok({});
    if (!texto.includes('trave')) fim('interrupted');
    return;
  }
  ok({});
});
