import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { ordemDeParar, soCortaSom } from '../src/bots/intencao.ts';
import { CallComBots, conversaDaEquipe } from '../src/app/call.ts';
import { VozAoVivo } from '../src/app/voz-ao-vivo.ts';
import { VozDireta } from '../src/app/voz-direta.ts';
import { regraDoBot } from '../src/app/voz-bots.ts';
import type { Casa } from '../src/casa/casa.ts';

const pausa = (ms = 0) => new Promise<void>((ok) => setTimeout(ok, ms));
const nomes = ['dr-night', 'produto', 'locutora'];
const bots = nomes.map((nome) => ({ nome, titulo: nome, voz: null, personalidade: null }));

test('a transcrição é a única fonte, mesmo com duas delegações e trechos acumulados', async () => {
  const pedidos: string[] = [];
  const v = new VozAoVivo({
    criarCliente: () => new VozDireta({ abrirVoz: async (_, regra, voz) => {
      assert.doesNotMatch(regra, /sozinho, do seu jeito/);
      return { sdp: 'v=0', voz };
    } }),
    pedir: async (t) => { pedidos.push(t); return { texto: '', calado: true }; },
  });
  const { sessionId } = await v.iniciar('v=0', { regra: regraDoBot(bots[0]!, '', true), pelaTranscricao: true });
  try {
    const fim = (id: string, transcript: string) => ({ type: 'turn.done', turn: { id, role: 'user', transcript } });
    const copia = (id: string) => ({ type: 'delegation.created', item: { id, turn_id: 'a', content: [{ text: 'chame a Produto' }] } });
    v.receberCanal(sessionId, [copia('x'), fim('a', 'Chama o produto pra cá'), copia('y'), fim('b', 'Chama o produto pra cá. Tá aí')]);
    await pausa(550);
    assert.deepEqual(pedidos, ['Chama o produto pra cá. Tá aí']);
    v.receberCanal(sessionId, [fim('c', 'Chama o produto pra cá, tá aí!'), fim('d', 'Dr. Lune')]);
    await pausa(550);
    assert.deepEqual(pedidos, ['Chama o produto pra cá. Tá aí', 'Dr. Lune']);
    assert.ok(!v.canalDesde(0).some(({ e }) => e.channel === 'speakable'));
  } finally { await v.pararTudo(); }
});

function montar(respostas: string[], esperar?: Promise<void>) {
  const pedidos: string[] = [], rodadas: string[] = [], instrucoes: string[] = [], som: string[] = [];
  const eventos: { tipo: string; bots: string[] }[] = [];
  let soltar = () => {};
  const travada = new Promise<void>((ok) => { soltar = ok; });
  const casa = {
    store: {
      canal: async () => null, lerCanal: async () => {},
      mudarMensagem: async (_: string, m: { texto: string }) => { pedidos[0] = m.texto; return { ...m, id: '1', criadoEm: new Date().toISOString() }; },
    },
    conversas: {
      paradoEm: 0, superar() {},
      dizer: async (_: string, autor: string, texto: string) => {
        assert.equal(autor, 'voce'); pedidos.push(texto);
        return { id: String(pedidos.length), criadoEm: new Date().toISOString() };
      },
      vez: async (bot: string, m: { id: string }, instrucao: string) => {
        rodadas.push(bot + '/' + m.id); instrucoes.push(instrucao);
        await esperar;
        return { estado: 'feita', texto: respostas.shift() ?? 'ok' };
      },
    },
    eventos: { emitir() {} },
  } as unknown as Casa;
  const voz = {
    ativa: true, anunciar: (e: typeof eventos[number]) => eventos.push(e),
    iniciar: async () => ({}), pararTudo: async () => {}, calar: () => soltar(),
    dizer: async (t: string) => { som.push(t); await travada; return true; },
  } as unknown as VozAoVivo;
  const call = new CallComBots({
    bot: (n) => bots.find((b) => b.nome === n) ?? null, bots: () => bots, lead: nomes[0]!,
    principal: voz, novaVoz: () => voz, comecaCom: nomes.slice(1), filaUnica: true,
    abrir: async () => ({ canal: 'g', desde: 1 }), acabou() {}, responder: conversaDaEquipe(casa),
  });
  call.comecar();
  return { call, pedidos, rodadas, instrucoes, som, eventos, soltar };
}

test('abre as vozes na entrada, prepara a réplica inteira e só toca uma por vez', async () => {
  const longa = 'A diferença está no final. '.repeat(36) + 'Último detalhe.';
  const m = montar([longa + ' @locutora', 'Discordo. @produto', 'Agora entendi.']);
  try {
    assert.deepEqual(m.eventos.filter((e) => e.tipo === 'vozes').at(-1)?.bots, nomes.slice(1));
    for (const bot of nomes.slice(1)) await m.call.abrirFalante(bot, 'v=0');
    const r = await m.call.pedir('Produto, discuta com o time');
    await pausa();
    assert.deepEqual(m.pedidos, ['Produto, discuta com o time']);
    assert.deepEqual(m.rodadas, ['produto/1', 'locutora/1']);
    assert.ok(m.instrucoes[1]!.includes(longa));
    assert.deepEqual(m.som, [longa]);
    m.soltar(); await r.depois;
    assert.deepEqual(m.rodadas, ['produto/1', 'locutora/1', 'produto/1']);
    assert.deepEqual(m.som, [longa, 'Discordo.', 'Agora entendi.']);
  } finally { m.soltar(); await m.call.encerrar(); }
});

test('Lune, o título e a dúvida levam ao principal, sem resposta dupla', async () => {
  const m = montar([]);
  try {
    m.soltar();
    await m.call.abrirFalante('produto', 'v=0');
    for (const t of ['Produto', 'Lune, assume', 'Produto, vem', 'Dr. Lune', 'Produto e Lune', 'E agora?']) await (await m.call.pedir(t)).depois;
    assert.deepEqual(m.rodadas, ['produto/1', 'dr-night/2', 'produto/3', 'dr-night/4', 'dr-night/5', 'dr-night/6']);
  } finally { await m.call.encerrar(); }
});

test('uma interrupção descarta a réplica já pronta', async () => {
  const m = montar(['Minha ideia. @locutora', 'Já preparei.']);
  try {
    for (const bot of nomes.slice(1)) await m.call.abrirFalante(bot, 'v=0');
    const r = await m.call.pedir('Produto, discuta');
    await pausa();
    m.call.interromper();
    m.soltar(); await r.depois;
    assert.deepEqual(m.som, ['Minha ideia.']);
  } finally { m.soltar(); await m.call.encerrar(); }
});

test('o trecho repetido da ligação não vira tarefa e o restante chega intacto', () => {
  const inicio = 'Para todo mundo, para todo mundo, psss, parou, parou, parou todo mundo';
  assert.equal(ordemDeParar(inicio)?.resto, '');
  assert.equal(ordemDeParar(inicio + ' É o seguinte, falem tudo de novo')?.resto, 'É o seguinte falem tudo de novo');
  assert.equal(soCortaSom('psss parou parou parou todo mundo'), true);
  assert.equal(ordemDeParar('psss'), null, 'silêncio não cancela tarefas');
  assert.equal(soCortaSom('o radar parou?'), false);
  assert.equal(soCortaSom('para tudo'), false);
});

test('sete entregas parciais e acumuladas geram um corte e uma pergunta', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 10000 });
  const pedidos: string[] = [];
  const voz = new VozAoVivo({
    criarCliente: () => new VozDireta({ abrirVoz: async (_, _r, voz) => ({ sdp: 'v=0', voz }) }),
    ehParar: (texto) => soCortaSom(texto) || !!ordemDeParar(texto),
    pedir: async (texto) => { pedidos.push(texto); return { texto: '', calado: true }; },
  });
  const { sessionId } = await voz.iniciar('v=0', { pelaTranscricao: true });
  const corte = 'Para todo mundo, para todo mundo, psss, parou, parou, parou todo mundo';
  const parte = 'psss parou parou parou todo mundo';
  const pedido = 'falem tudo de novo, eu não tava aqui ouvindo não, então se puderem repetir um de cada vez, eu ficaria grato, só isso, eu vou ficar mudo aqui de novo, ouvindo dessa vez, porque eu tinha saído';
  try {
    let id = 0;
    for (const [s, transcript] of [[0, corte], [0, parte], [16, pedido], [29, corte + ' É o seguinte, ' + pedido],
      [29, parte + ' É o seguinte ' + pedido], [51, pedido], [166, pedido]] as const) {
      t.mock.timers.setTime(10000 + s * 1000);
      voz.receberCanal(sessionId, [{ type: 'turn.done', turn: { id: String(++id), role: 'user', transcript } }]);
      if (s === 16) await pausa(400);
    }
    await pausa(400);
    assert.deepEqual(pedidos, [corte, pedido]);
  } finally { await voz.pararTudo(); }
});

test('a mesma fala em 4 rodadas durante 204 segundos só gera um pedido', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 10000 });
  const pedidos: string[] = [];
  const voz = new VozAoVivo({
    criarCliente: () => new VozDireta({ abrirVoz: async (_, _r, voz) => ({ sdp: 'v=0', voz }) }),
    pedir: async (texto) => { pedidos.push(texto); return { texto: '', calado: true }; },
  });
  const { sessionId } = await voz.iniciar('v=0', { pelaTranscricao: true });
  try {
    const transcript = 'Pera, pera, pera. Não é essa tarefa não. E vocês três discutam uma ideia aleatória.';
    for (const segundos of [0, 84, 138, 204]) {
      t.mock.timers.setTime(10000 + segundos * 1000);
      voz.receberCanal(sessionId, [{ type: 'turn.done', turn: { id: String(segundos), role: 'user', transcript } }]);
      await pausa(400);
    }
    assert.deepEqual(pedidos, [transcript]);
  } finally { await voz.pararTudo(); }
});

test('o que ele diz depois de ouvir a resposta é outro pedido', async () => {
  const m = montar(['Estou aqui.', 'Diga.']);
  try {
    m.soltar();
    await m.call.abrirFalante('produto', 'v=0');
    await (await m.call.pedir('Chama o produto pra cá')).depois;
    await (await m.call.pedir('Chama o produto pra cá. Tá aí')).depois;
    assert.deepEqual(m.pedidos, ['Chama o produto pra cá', 'Chama o produto pra cá. Tá aí']);
    assert.deepEqual(m.rodadas, ['produto/1', 'produto/2']);
    assert.deepEqual(m.som, ['Estou aqui.', 'Diga.']);
  } finally { await m.call.encerrar(); }
});

test('o acréscimo antes do áudio completa o mesmo pedido, e só a resposta nova toca', async () => {
  const espera = Promise.withResolvers<void>();
  const m = montar(['Aqui.', 'Aqui, sim.'], espera.promise);
  try {
    m.soltar();
    await m.call.abrirFalante('produto', 'v=0');
    const r = await m.call.pedir('Chama o produto pra cá');
    await pausa();
    m.call.interromper();
    const outra = await m.call.pedir('Chama o produto pra cá. Tá aí', true);
    espera.resolve();
    await Promise.all([r.depois, outra.depois]);
    assert.deepEqual(m.pedidos, ['Chama o produto pra cá. Tá aí']);
    assert.deepEqual(m.rodadas, ['produto/1', 'produto/1']);
    assert.deepEqual(m.som, ['Aqui, sim.']);
  } finally { espera.resolve(); await m.call.encerrar(); }
});

test('uma discussão que não termina sozinha para na sexta fala', async () => {
  const m = montar(Array(5).fill(['Um motivo. @locutora', 'Outro motivo. @produto']).flat());
  try {
    m.soltar();
    for (const bot of nomes.slice(1)) await m.call.abrirFalante(bot, 'v=0');
    await (await m.call.pedir('Produto, discuta a ideia')).depois;
    assert.equal(m.rodadas.length, 6);
    assert.equal(m.pedidos.length, 1);
    assert.equal(m.som.length, 6);
  } finally { await m.call.encerrar(); }
});

test('a primeira fala da Locutora espera o canal do navegador, mesmo com SDP pronto', async () => {
  const nova = () => new VozAoVivo({
    criarCliente: () => new VozDireta({ abrirVoz: async (_, _r, voz) => ({ sdp: 'v=0', voz }) }),
    pedir: async () => ({ texto: '' }),
  });
  const call = new CallComBots({
    bot: (n) => bots.find((b) => b.nome === n) ?? null, bots: () => bots, lead: nomes[0]!,
    principal: nova(), novaVoz: nova, comecaCom: ['locutora'], filaUnica: true,
    abrir: async () => ({ canal: 'g', desde: 1 }), acabou() {},
    responder: async (_c, _t, _q, _p, falar) => falar('locutora', 'Oi!'),
  });
  call.comecar();
  try {
    const { sessionId } = await call.abrirFalante('locutora', 'v=0');
    const falas = () => call.canalDesde(0).filter(({ e }) => e.channel === 'speakable').length;
    const r = await call.pedir('Locutora, pode falar?');
    await pausa();
    assert.equal(falas(), 0);
    assert.equal(call.receberCanal('outra', [{ type: 'canal.aberto' }]), false);
    call.receberCanal(sessionId, [{ type: 'canal.aberto' }]);
    await pausa();
    assert.equal(falas(), 1);
    const turn = { id: 'a', role: 'assistant' };
    call.receberCanal(sessionId, [{ type: 'turn.created', turn }, { type: 'turn.done', turn }]);
    await r.depois;
    assert.equal(falas(), 1);
  } finally { await call.encerrar(); }
});

test('o painel mede som, silencia a outra voz e corta na primeira fala do dono', () => {
  const js = readFileSync('src/app/tela/voz.js', 'utf8');
  const registros: unknown[][] = [];
  let medir = () => {};
  let nivel = 0;
  const c = { readyState: 'open', send() {}, onmessage: (_: { data: string }) => {} };
  const pc = { createDataChannel: () => c, getReceivers: () => [{ track: { kind: 'audio' }, getSynchronizationSources: () => [{ audioLevel: nivel }] }] };
  const painel = runInNewContext(js.slice(js.indexOf('const V ='), js.indexOf('function aoSom')) + '\n({ V, abrirCanal, porNoCanal })', {
    setTimeout, clearTimeout, clearInterval, setInterval: (f: () => void) => { medir = f; },
    performance: { now: () => 805 }, console: { info: (...args: unknown[]) => registros.push(args) }, postar: async () => ({}),
  });
  const v = painel.V;
  const convidada = { sessao: 'b', pc, audio: { muted: true } };
  Object.assign(v, { direta: true, sessao: 'a', pc, audio: { muted: true }, fim: 5, falantes: { locutora: convidada },
    canais: { a: c, b: c }, tempos: [{ bot: 'locutora', ms: 300 }] });
  painel.abrirCanal(pc, v, () => 'dr-night');
  painel.porNoCanal('b', { channel: 'speakable' });
  medir(); assert.equal(registros.length, 0);
  nivel = 0.04; medir();
  assert.deepEqual(JSON.parse(JSON.stringify(registros[0]?.[2])), { ateTextoMs: 300, doTextoAoSomMs: 500, ateSomMs: 800 });
  assert.equal(convidada.audio.muted, false);
  assert.equal(v.audio.muted, true);
  painel.porNoCanal('a', { channel: 'speakable' });
  assert.equal(convidada.audio.muted, true);
  assert.equal(v.audio.muted, false);
  c.onmessage({ data: JSON.stringify({ type: 'turn.created', turn: { id: '1', role: 'user' } }) });
  assert.equal(v.audio.muted, true);
});
