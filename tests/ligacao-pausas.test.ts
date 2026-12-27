import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import { runInNewContext } from 'node:vm';
import { VozAoVivo, type RespostaNight } from '../src/app/voz-ao-vivo.ts';
import { VozDireta } from '../src/app/voz-direta.ts';
import { ordemDeParar } from '../src/bots/intencao.ts';
import { CallComBots, conversaDaEquipe } from '../src/app/call.ts';
import { startNightServer, type ServerDeps } from '../src/app/server.ts';
import type { Casa } from '../src/casa/casa.ts';

const ciclo = () => new Promise<void>((ok) => setImmediate(ok));

test('parar só o Radar preserva o vídeo, lista vazia preserva os dois e sem lista para ambos', async (t) => {
  const casa = { contaDaVoz: {}, servidorSubiu() {}, o: { data: 'tests/sem-casa-' + crypto.randomUUID() } };
  const cancelados: string[] = [];
  const servidor = await startNightServer({
    casa,
    memory: { listJobs: async ({ kind }: { kind: string }) => [{ kind, status: 'running', number: 1 }, { kind, status: 'succeeded', number: 2 }] },
    makeCoordinator: () => ({ decidir: async (d: { kind: string; numero: number }) => {
      cancelados.push(d.kind + d.numero); return { text: 'Parei.' };
    } }),
  } as unknown as ServerDeps, { port: 0, redes: () => [] });
  t.after(() => servidor.close());
  const { pararDeFora } = casa as unknown as { pararDeFora(quais?: string[]): Promise<string[]> };
  await pararDeFora(['radar']);
  assert.deepEqual(cancelados, ['radar1']);
  await pararDeFora([]);
  assert.deepEqual(cancelados, ['radar1']);
  await pararDeFora();
  assert.deepEqual(cancelados, ['radar1', 'radar1', 'video1']);
});
const direta = () => new VozDireta({ abrirVoz: async (_s, _r, voz) => ({ sdp: 'v=0', voz }) });
const turno = (id: string, transcript?: string, role = 'user') => ({
  type: transcript === undefined ? 'turn.created' : 'turn.done', turn: { id, role, transcript },
});

async function montar(t: TestContext, responder?: (texto: string) => Promise<RespostaNight>) {
  const pedidos: string[] = [];
  const voz = new VozAoVivo({
    criarCliente: direta, ehParar: (texto) => !!ordemDeParar(texto),
    pedir: async (texto) => { pedidos.push(texto); return responder?.(texto) ?? { texto: 'Recebi.' }; },
  });
  const { sessionId } = await voz.iniciar('v=0', { pelaTranscricao: true });
  t.after(() => voz.pararTudo());
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 10000 });
  const passar = async (ms: number) => { t.mock.timers.tick(ms); await ciclo(); };
  const enviar = (...e: Record<string, unknown>[]) => voz.receberCanal(sessionId, e);
  const canal = () => voz.canalDesde(0).map((x) => x.e);
  const som = () => canal().filter((e) => e.channel === 'speakable');
  return { pedidos, voz, passar, enviar, canal, som };
}

test('a pausa de dois segundos da ligação conserva um único pedido', async (t) => {
  const { pedidos, passar, enviar } = await montar(t);
  enviar(turno('a'), turno('a', 'E criar toda a estrutura, entendeu'));
  await passar(2000);
  assert.deepEqual(pedidos, []);
  enviar(turno('b'));
  await passar(4000);
  assert.deepEqual(pedidos, []);
  enviar(turno('b', 'Entendeu qual é a tarefa'));
  await passar(2300);
  assert.deepEqual(pedidos, ['E criar toda a estrutura, entendeu Entendeu qual é a tarefa']);
});

test('a réplica não começa enquanto Joel fala, mesmo se já ficou pronta', async (t) => {
  const { enviar, som, voz } = await montar(t);
  enviar(turno('a'));
  const fala = voz.dizer('Já preparei a resposta.');
  await ciclo();
  assert.equal(som().length, 0);
  enviar(turno('a', 'Mudei de ideia'));
  assert.equal(await fala, false);
  assert.equal(som().length, 0);
});

test('a volta antes do som descarta a resposta antiga e usa a frase inteira', async (t) => {
  const espera = Promise.withResolvers<RespostaNight>();
  const { pedidos, enviar, passar, som } = await montar(t, async (x) => x === 'Eu sei' ? espera.promise : { texto: 'Nova' });
  enviar(turno('a'), turno('a', 'Eu sei'));
  await passar(2300);
  enviar(turno('b'));
  espera.resolve({ texto: 'Antiga' });
  await ciclo();
  assert.equal(som().length, 0);
  enviar(turno('b', 'Pausa por enquanto'));
  await passar(2300);
  assert.deepEqual(pedidos, ['Eu sei', 'Eu sei Pausa por enquanto']);
  assert.equal(som().length, 1);
  assert.match(JSON.stringify(som()), /Nova/);
});

test('gerar texto não é tocar som, depois do som começa outro pedido', async (t) => {
  const { pedidos, enviar, passar, canal } = await montar(t);
  enviar(turno('a'), turno('a', 'Quero um exemplo'));
  await passar(2300);
  enviar(turno('b'), turno('b', 'de receita'));
  assert.ok(canal().some((e) => e.type === 'som.cortar'));
  await passar(2300);
  enviar({ type: 'som.iniciou' }, turno('c'), turno('c', 'Outra dúvida'));
  await passar(2300);
  assert.deepEqual(pedidos, ['Quero um exemplo', 'Quero um exemplo de receita', 'Outra dúvida']);
});

test('repetir só o final do pedido não mata a resposta que ainda vai soar', async (t) => {
  const espera = Promise.withResolvers<RespostaNight>();
  const { pedidos, enviar, passar, som } = await montar(t, () => espera.promise);
  enviar(turno('a'), turno('a', 'Não, relaxa. Lune, assume'));
  await passar(4000);
  enviar(turno('b'), turno('b', 'Lune, assume'));
  await passar(2000);
  enviar(turno('c'), turno('c', 'Lune, assume'));
  espera.resolve({ texto: 'Assumi.' });
  await passar(3000);
  assert.equal(pedidos.length, 1);
  assert.equal(som().length, 1);
});

for (const [caso, texto] of [['ruído', ''], ['estalo transcrito', 'Ah'], ['eco', 'Aqui está a lista de opções'], ['eco curto', 'lista de opções']] as const) {
  test(caso + ' não corta a voz em andamento', async (t) => {
    const { voz, enviar, canal, pedidos, passar } = await montar(t);
    const fala = voz.dizer('Aqui está a lista de opções');
    await ciclo();
    enviar(turno('bot', undefined, 'assistant'), { type: 'som.iniciou' }, turno('x'));
    await passar(100);
    enviar(turno('x', texto));
    await passar(2500);
    assert.equal(canal().some((x) => x.type === 'som.cortar'), false);
    assert.deepEqual(pedidos, []);
    enviar(turno('bot', '', 'assistant'));
    assert.equal(await fala, true);
  });
}

test('Para corta na hora, sem passar o relógio', async (t) => {
  const { voz, enviar, canal, pedidos } = await montar(t);
  const fala = voz.dizer('A primeira opção é esta');
  await ciclo();
  enviar(turno('bot', undefined, 'assistant'), turno('x'), turno('x', 'Para!'));
  assert.ok(canal().some((x) => x.type === 'som.cortar'));
  assert.deepEqual(pedidos, ['Para!']);
  await fala;
});

test('app-server espera os trechos do dono sem mandar campos de VAD na abertura', async (t) => {
  const pedidos: string[] = [];
  let tentativas = 0;
  class Ponte extends EventEmitter {
    iniciar() {} avisar() {} parar() {} responder() {} responderErro() {}
    async pedir(method: string, params: object) {
      if (method === 'config/read') return { config: { mcp_servers: {} } };
      if (method === 'thread/start') return { thread: { id: 't' } };
      if (method === 'thread/realtime/start') {
        assert.doesNotMatch(JSON.stringify(params), /vad|turn_detection|turnDetection/i);
        tentativas++;
        if ('clientManagedHandoffs' in params) throw Object.assign(new Error('Parâmetros recusados'), { code: -32602 });
        setImmediate(() => this.avisarVoz('sdp', { sdp: 'v=0' }));
      }
      return {};
    }
    avisarVoz(tipo: string, dados: object) {
      this.emit('notificacao', { method: 'thread/realtime/' + tipo, params: { threadId: 't', role: 'user', ...dados } });
    }
  }
  const rpc = new Ponte();
  const voz = new VozAoVivo({ criarCliente: () => rpc, pedir: async (x) => { pedidos.push(x); return { texto: '' }; } });
  await voz.iniciar('v=0', { pelaTranscricao: true, pausaMs: 2300 });
  t.after(() => voz.pararTudo());
  assert.equal(tentativas, 2);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  rpc.avisarVoz('transcript/done', { text: 'Monte a página' });
  t.mock.timers.tick(2000);
  rpc.avisarVoz('transcript/delta', { delta: 'com' });
  t.mock.timers.tick(4000);
  assert.deepEqual(pedidos, []);
  rpc.avisarVoz('transcript/done', { text: 'com a receita' });
  t.mock.timers.tick(2300);
  assert.deepEqual(pedidos, ['Monte a página com a receita']);
});

test('a convidada pronta durante a escuta só começa se foi ruído', async (t) => {
  const nova = () => new VozAoVivo({ criarCliente: direta, pedir: async () => ({ texto: '' }) });
  const principal = nova();
  const bots = ['dr-night', 'produto'].map((nome) => ({ nome, titulo: nome, voz: null, personalidade: null }));
  const call = new CallComBots({
    principal, lead: 'dr-night', bots: () => bots, bot: (n) => bots.find((b) => b.nome === n) ?? null,
    novaVoz: nova, comecaCom: ['produto'], filaUnica: true,
    abrir: async () => ({ canal: 'g', desde: 1 }), acabou() {},
    responder: async (_c, _t, _q, _p, falar) => falar('produto', 'Aqui vai uma ideia'),
  });
  call.comecar();
  const { sessionId } = await principal.iniciar('v=0', { pelaTranscricao: true, interromper: () => call.interromper() });
  t.after(async () => { await call.encerrar(); await principal.pararTudo(); });
  const convidada = await call.abrirFalante('produto', 'v=0');
  call.receberCanal(convidada.sessionId, [{ type: 'canal.aberto' }]);
  const falas = () => call.canalDesde(0).filter(({ e }) => e.channel === 'speakable').length;
  principal.receberCanal(sessionId, [turno('a')]);
  const resposta = await call.pedir('Produto, fale');
  await ciclo();
  assert.equal(falas(), 0);
  principal.receberCanal(sessionId, [turno('a', '')]);
  await ciclo();
  assert.equal(falas(), 1);
  call.receberCanal(convidada.sessionId, [turno('bot', undefined, 'assistant')]);
  principal.receberCanal(sessionId, [turno('b'), turno('b', 'Aqui vai uma ideia')]);
  assert.ok(!call.canalDesde(0).some(({ e }) => e.type === 'som.cortar'));
  call.receberCanal(convidada.sessionId, [turno('bot', '', 'assistant')]);
  await resposta.depois;
});

test('a ligação reusa a mensagem mesmo se a primeira resposta já estava pronta', async (t) => {
  const mensagens: string[] = [], leituras: string[] = [];
  const guardar = (texto: string) => ({ id: '1', texto, criadoEm: new Date().toISOString() });
  const casa = {
    store: { lerCanal() {}, canal: () => null, mudarMensagem: (_: string, m: { texto: string }) => guardar(mensagens[0] = m.texto) },
    conversas: { paradoEm: 0, superar: (id: string) => assert.equal(id, '1'), dizer: async (_: string, _autor: string, texto: string) => { mensagens.push(texto); return guardar(texto); },
      vez: async (_: string, m: { texto: string }) => { leituras.push(m.texto); return { estado: 'feita', texto: 'Resposta ' + leituras.length }; } },
    eventos: { emitir() {} },
  } as unknown as Casa;
  const bot = { nome: 'dr-night', titulo: 'Lune', voz: null, personalidade: null };
  const voz = new VozAoVivo({ criarCliente: direta, pedir: async () => ({ texto: '' }) });
  const call = new CallComBots({ principal: voz, bot: () => bot, bots: () => [bot], novaVoz: () => voz,
    lead: bot.nome, filaUnica: true, abrir: async () => ({ canal: 'g', desde: 1 }), acabou() {}, responder: conversaDaEquipe(casa) });
  call.comecar();
  const { sessionId } = await voz.iniciar('v=0', { pelaTranscricao: true, pedir: (x, c) => call.pedir(x, c), interromper: () => call.interromper() });
  t.after(async () => { await call.encerrar(); await voz.pararTudo(); });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const texto of ['Lune, assume', 'a reunião']) {
    voz.receberCanal(sessionId, [turno(texto), turno(texto, texto)]);
    t.mock.timers.tick(2300);
    await ciclo();
  }
  assert.deepEqual(mensagens, ['Lune, assume a reunião']);
  assert.deepEqual(leituras, ['Lune, assume', 'Lune, assume a reunião']);
  assert.ok(voz.canalDesde(0).some(({ e }) => e.type === 'som.cortar'));
});

test('o painel aguenta recusa, segura a convidada e preserva som durante ruído', async () => {
  const js = readFileSync('src/app/tela/voz.js', 'utf8');
  const enviados: string[] = [];
  let medir = () => {};
  const c = { readyState: 'open', send: (x: string) => { enviados.push(x); }, onmessage: (_: { data: string }) => {} };
  const pc = { createDataChannel: () => c, getReceivers: () => [{ track: { kind: 'audio' }, getSynchronizationSources: () => [{ audioLevel: 0.04 }] }] };
  const { V, abrirCanal, porNoCanal } = runInNewContext(js.slice(js.indexOf('const V ='), js.indexOf('function aoSom')) + '\n({ V, abrirCanal, porNoCanal })', {
    setTimeout, clearTimeout, clearInterval, setInterval: (f: () => void) => { medir = f; }, performance, postar: async () => ({}),
  });
  const enviar = (e: object) => c.onmessage({ data: JSON.stringify(e) });
  const convidada = { sessao: 'b', audio: { muted: true }, pc };
  Object.assign(V, { direta: true, sessao: 'a', pc, audio: { muted: true }, falantes: { produto: convidada }, canais: { b: c } });
  abrirCanal(pc, V, () => 'dr-night');
  V.pronto(); V.pronto();
  assert.equal(enviados.length, 0);
  enviar({ type: 'error', error: { code: 'invalid_request_error' } });
  enviar(turno('a'));
  porNoCanal('b', { channel: 'speakable' });
  assert.equal(enviados.length, 0);
  enviar(turno('a', ''));
  porNoCanal('a', { type: 'escuta.fim', id: 'a', descartar: false });
  assert.equal(convidada.audio.muted, false);
  medir();
  enviar(turno('b'));
  assert.equal(convidada.audio.muted, false);
  enviar(turno('b', 'Para!'));
  assert.equal(convidada.audio.muted, true);
  await V.conta;
});

test('na ligação real o turno do dono nunca fecha: cada fala termina no pedido entregue, ou no silêncio', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const js = readFileSync('src/app/tela/voz.js', 'utf8');
  const contados: any[] = [];
  const c = { readyState: 'open', send() {}, onmessage: (_: { data: string }) => {} };
  const pc = { createDataChannel: () => c, getReceivers: () => [] };
  const { V, abrirCanal, porNoCanal } = runInNewContext(js.slice(js.indexOf('const V ='), js.indexOf('function aoSom')) + '\nfunction faixa() {}\n({ V, abrirCanal, porNoCanal })', {
    setTimeout, clearTimeout, clearInterval, setInterval: () => 0, performance,
    postar: async (_: string, d: any) => { contados.push(...d.eventos); return {}; },
  });
  Object.assign(V, { direta: true, pelaTranscricao: true, sessao: 'a', pc, audio: { muted: true }, falantes: {} });
  abrirCanal(pc, V, () => 'dr-night'); V.pronto();
  const enviar = (e: object) => c.onmessage({ data: JSON.stringify(e) });
  const palavra = (text: string) => enviar({ type: 'input_transcript.added', item: { text } });
  const falas = async () => { await V.conta; return JSON.parse(JSON.stringify(contados.filter((e) => e.type === 'turn.done').map((e) => [e.turn.id, e.turn.transcript]))); };
  // Ruído: a OpenAI abre o turno com um espaço e ninguém falou.
  enviar({ type: 'turn.created', turn: { id: 'r1', role: 'user', transcript: ' ' } });
  assert.equal(V.ouvindo ?? null, null);
  palavra(' Tá'); palavra(' me ouvindo');
  assert.equal(V.ouvindo, 'fala-1');
  enviar({ type: 'delegation.created', item: { id: 'd1', content: [{ text: 'Tá me ouvindo' }] } });
  assert.deepEqual(await falas(), [['fala-1', ' Tá me ouvindo']]);
  porNoCanal('a', { type: 'escuta.fim', id: 'fala-1' });
  // Sem pedido entregue, 2,5 s depois da última palavra a fala fecha sozinha.
  palavra(' Aham'); t.mock.timers.tick(2400); palavra(' sei');
  t.mock.timers.tick(2400);
  assert.equal((await falas()).length, 1);
  t.mock.timers.tick(200);
  assert.deepEqual((await falas())[1], ['fala-2', ' Aham sei']);
  // O fim tardio do turno inteiro não repete o que já foi.
  enviar({ type: 'turn.done', turn: { id: 'r1', role: 'user', transcript: 'Tá me ouvindo Aham sei' } });
  assert.equal((await falas()).length, 2);
});

test('cortar tira o som na hora e a resposta nova espera a sobra da antiga', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const js = readFileSync('src/app/tela/voz.js', 'utf8');
  const enviados: string[] = [];
  const c = { readyState: 'open', send: (x: string) => { enviados.push(JSON.parse(x).n); }, onmessage: (_: { data: string }) => {} };
  const pc = { createDataChannel: () => c, getReceivers: () => [] };
  const { V, abrirCanal, porNoCanal } = runInNewContext(js.slice(js.indexOf('const V ='), js.indexOf('function aoSom')) + '\nfunction faixa() {}\n({ V, abrirCanal, porNoCanal })', {
    setTimeout, clearTimeout, clearInterval, setInterval: () => 0, performance, postar: async () => ({}),
  });
  Object.assign(V, { direta: true, pelaTranscricao: true, sessao: 'a', pc, audio: { muted: true }, falantes: {} });
  abrirCanal(pc, V, () => 'dr-night'); V.pronto();
  const bot = (type: string, id: string) => c.onmessage({ data: JSON.stringify({ type, turn: { id, role: 'assistant' } }) });
  porNoCanal('a', { channel: 'speakable', n: 1 });
  bot('turn.created', 'x');
  assert.equal(V.audio.muted, false);
  porNoCanal('a', { type: 'som.cortar' });
  assert.equal(V.audio.muted, true);
  porNoCanal('a', { channel: 'speakable', n: 2 });
  assert.deepEqual(enviados, [1]);
  assert.equal(V.audio.muted, true);
  bot('turn.done', 'x');
  assert.deepEqual(enviados, [1, 2]);
  assert.equal(V.audio.muted, false);
  // A sobra que não acaba não prende a ligação.
  bot('turn.created', 'y'); porNoCanal('a', { type: 'som.cortar' }); porNoCanal('a', { channel: 'speakable', n: 3 });
  t.mock.timers.tick(4000);
  assert.deepEqual(enviados, [1, 2, 3]);
  assert.equal(V.audio.muted, true, 'a antiga ainda está saindo');
  bot('turn.done', 'y');
  assert.equal(V.audio.muted, false);
  t.mock.timers.tick(1000);
  assert.equal(V.audio.muted, false, 'o fim da antiga não cala a nova');
  // Resposta segurada durante a escuta e cortada depois não toca.
  bot('turn.created', 'z'); bot('turn.done', 'z'); t.mock.timers.tick(400);
  V.ouvindo = 'f'; porNoCanal('a', { channel: 'speakable', n: 4 }); porNoCanal('a', { type: 'som.cortar' }); porNoCanal('a', { type: 'escuta.fim', id: 'f' });
  assert.deepEqual(enviados, [1, 2, 3]);
  // Fala aberta quando desligou não vai para a ligação seguinte.
  let contou = 0; V.conta = { then: () => { contou++; return V.conta; }, catch: () => V.conta };
  c.onmessage({ data: JSON.stringify({ type: 'input_transcript.added', item: { text: ' Oi' } }) });
  const antes = contou; V.pc = null; t.mock.timers.tick(2600);
  assert.equal(contou, antes);
});
