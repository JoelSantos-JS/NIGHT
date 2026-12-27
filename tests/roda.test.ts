import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { CallComBots, type ControleDaLigacao } from '../src/app/call.ts';
import { VozAoVivo } from '../src/app/voz-ao-vivo.ts';
import { VozDireta } from '../src/app/voz-direta.ts';

const ciclo = () => new Promise<void>(ok => setImmediate(ok));
const lead = 'dr-night';
async function ligar(t: TestContext, convidados = ['produto', 'marketing']) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 100_000 });
  const bots = [lead, 'produto', 'marketing'].map(nome => ({ nome, titulo: nome, personalidade: null, voz: 'marin' }));
  const ehParar = (s: string) => s === 'Silêncio!';
  const criar = () => new VozAoVivo({
    criarCliente: () => new VozDireta({ abrirVoz: async (_, __, voz) => ({ sdp: 'v=0', voz }) }),
    pedir: async () => { throw Error('Fora da ligação'); }, ehParar,
  });
  const principal = criar();
  let controle!: ControleDaLigacao;
  const call = new CallComBots({
    principal, lead, livre: true, filaUnica: true, comecaCom: convidados, novaVoz: criar, ehParar,
    bot: n => bots.find(b => b.nome === n) ?? null, bots: () => bots, ociosaMs: 5000,
    abrir: async () => ({ canal: 'teste', desde: 1 }), acabou() {},
    responder: async (_, __, quem, ___, falar, c) => {
      controle = c;
      await c.mexer({ acao: 'roda', fala: 'Criativos' });
      falar(quem[0]!, 'Não deve sair');
    },
  });
  t.after(async () => { await call.encerrar(); await principal.pararTudo(); });
  const ids = new Map([[lead, (await principal.iniciar('v=0', call.opcoesLivres(lead))).sessionId]]);
  function enviar(bot: string, ...eventos: object[]) {
    const id = ids.get(bot)!;
    assert.ok((bot === lead ? principal : call).receberCanal(id, eventos as Record<string, unknown>[]));
  }
  const abrir = async (bot: string, pronto = true) => {
    ids.set(bot, (await call.abrirFalante(bot, 'v=0')).sessionId);
    if (pronto) enviar(bot, { type: 'canal.aberto' });
  };
  call.comecar();
  for (const n of convidados) await abrir(n);
  const recebidos: ReturnType<VozAoVivo['canalDesde']> = [];
  const canal = () => {
    const desde = recebidos.at(-1)?.n ?? 0;
    recebidos.push(...[...principal.canalDesde(desde), ...call.canalDesde(desde)].sort((a, b) => a.n - b.n));
    return recebidos;
  };
  const ordens = () => canal().filter(c => c.e.channel === 'speakable')
    .map(c => [...ids].find(([, id]) => id === c.s)?.[0]);
  const textos = () => canal().map(c => (c.e.content as { text: string }[] | undefined)?.[0]?.text).join('');
  let n = 0;
  function fala(bot: string, transcript: string, role = 'assistant', papo = true) {
    const turn = { role, id: String(++n), papo };
    enviar(bot, { type: 'turn.created', turn }, { type: 'turn.done', turn: { ...turn, transcript } });
    return () => enviar(bot, { type: 'som.acabou', id: turn.id });
  }
  const contexto = (bot: string) => canal().filter(c => c.s === ids.get(bot) && c.e.channel === 'commentary')
    .map(c => (c.e.content as { text: string }[])[0]!.text).join('');
  return { call, principal, canal, abrir, enviar, fala, ordens, textos, contexto, aviso: () => controle.resultado!('Relatório pronto'),
    tick: (ms: number) => {
      canal();
      while (ms > 0) {
        principal.manterViva();
        call.manterVivas();
        t.mock.timers.tick(Math.min(1000, ms));
        ms -= 1000;
      }
    } };
}

test('cada voz recebe só na vez dela e só o que ainda não ouviu', async t => {
  const { call, contexto, fala, ordens, textos, tick } = await ligar(t);
  await call.mexer({ acao: 'roda', fala: 'Tema único' });
  tick(400);
  assert.match(textos(), /Não comece com nome de ninguém nem com "Fulano:".*contraponto ou um exemplo concreto do seu trabalho/);
  const longa = 'Proposta ' + 'x'.repeat(900);
  const fim = fala('produto', longa);
  // Texto antes da vez fazia a voz responder sozinha, com o som fechado.
  for (const bot of [lead, 'marketing']) assert.ok(!contexto(bot).includes(longa));
  assert.deepEqual(ordens(), ['produto']);
  fim();
  tick(400);
  assert.deepEqual(ordens(), ['produto', 'marketing']);
  assert.ok(contexto('marketing').includes(longa));
  fala('marketing', 'Outra proposta')();
  tick(400);
  fala(lead, 'Teste final')();
  tick(400);
  assert.doesNotMatch(contexto('produto'), /Proposta xxx/);
  assert.equal(contexto('marketing').split(longa).length, 2);
  for (const bot of [lead, 'produto', 'marketing']) assert.equal(contexto(bot).split('Tema único').length, 2);
  await call.mexer({ acao: 'roda', fala: 'Tema único' });
  tick(400);
  tick(20_000);
  assert.equal(contexto('marketing').split('Tema único').length, 3);
});

test('sessão nova recupera o histórico na vez se o canal estava fechado', async t => {
  const { call, contexto, enviar, abrir, fala, tick, ordens } = await ligar(t);
  await call.mexer({ acao: 'roda', fala: 'Preço alvo' });
  tick(400);
  await abrir('marketing', false);
  fala('produto', 'Custa vinte')();
  tick(400);
  assert.doesNotMatch(contexto('marketing'), /Preço alvo|Custa vinte/);
  enviar('marketing', { type: 'canal.aberto' });
  assert.deepEqual(ordens(), ['produto', 'marketing']);
  assert.match(contexto('marketing'), /Preço alvo[\s\S]*Custa vinte/);
});

test('fora da roda, passar e trazer preservam o histórico sem repetir a fala da própria sessão', async t => {
  const { call, contexto, fala, abrir } = await ligar(t);
  fala(lead, 'Primeira ideia')();
  await call.mexer({ acao: 'passar', bots: ['produto'] });
  fala('produto', 'Segunda ideia')();
  await call.mexer({ acao: 'passar', bots: [lead] });
  fala(lead, 'Terceira ideia')();
  await call.mexer({ acao: 'trazer', bots: ['produto'] });
  assert.equal(contexto('produto').split('Primeira ideia').length, 2);
  assert.doesNotMatch(contexto('produto'), /Segunda ideia/);
  assert.match(contexto('produto'), /Terceira ideia/);
  await call.mexer({ acao: 'passar', bots: [lead] });
  await abrir('produto');
  await call.mexer({ acao: 'passar', bots: ['produto'] });
  assert.match(contexto('produto'), /Primeira ideia[\s\S]*Segunda ideia[\s\S]*Terceira ideia/);
});

test('sem turn.done libera a sessão e avança aos 60 s', async t => {
  const { call, principal, enviar, fala, ordens, tick } = await ligar(t, ['produto']);
  await call.mexer({ acao: 'roda' });
  tick(400);
  fala('produto', 'Ideia')();
  tick(400);
  enviar(lead, { type: 'turn.created', turn: { role: 'assistant', id: 'preso', papo: true } });
  tick(59999);
  assert.equal(principal.falandoAgora, true);
  assert.deepEqual(ordens(), ['produto', lead]);
  tick(1);
  assert.equal(principal.falandoAgora, false);
  assert.deepEqual(ordens(), ['produto', lead, 'produto']);
});

test('mantém o microfone atual até canal.aberto e pula o convidado após 8 s', async t => {
  const { call, principal, abrir, ordens, tick } = await ligar(t, []);
  await call.mexer({ acao: 'roda', bots: [lead, 'produto', 'marketing'] });
  tick(400);
  await call.abrirFalante('produto', 'v=0');
  await abrir('marketing');
  tick(7999);
  assert.equal(principal.eventosDesde(0).some(e => e.tipo === 'palavra'), false);
  tick(1);
  assert.deepEqual(ordens(), ['marketing']);
  await abrir('produto');
  assert.deepEqual(ordens(), ['marketing']);
});

test('parar antes do início bloqueia a fala tardia e preserva a resposta ao Joel', async t => {
  const { call, canal, tick } = await ligar(t);
  await call.mexer({ acao: 'roda' });
  tick(400);
  call.pararRoda();
  const ordem = canal().find(c => c.e.livre)!;
  const corte = canal().find(c => c.s === ordem.s && c.e.type === 'som.cortar')!;
  assert.ok(corte);
  const js = readFileSync('src/app/tela/voz.js', 'utf8');
  const { V, abrirCanal, porNoCanal } = runInNewContext(js.slice(js.indexOf('const V ='), js.indexOf('function aoSom')) +
    '\nfunction faixa() {}\n({ V, abrirCanal, porNoCanal })', {
    setTimeout, clearTimeout, setInterval, clearInterval, performance, postar: async () => {},
  });
  const c = { readyState: 'open', send() {}, onmessage: (_: { data: string }) => {} };
  const pc = { createDataChannel: () => c };
  Object.assign(V, { pc, sessao: ordem.s, audio: { muted: true }, livre: true, direta: true });
  abrirCanal(pc, V, () => 'produto');
  V.pronto();
  const turno = (role: string, id: string) => c.onmessage({ data: JSON.stringify({ type: 'turn.created', turn: { role, id } }) });
  porNoCanal(ordem.s, ordem.e);
  porNoCanal(corte.s, corte.e);
  turno('assistant', 'atrasada');
  assert.equal(V.audio.muted, true);
  c.onmessage({ data: JSON.stringify({ type: 'turn.done', turn: { role: 'assistant', id: 'atrasada' } }) });
  // Em outra rodada, a resposta ao Joel começa antes de o corte chegar.
  porNoCanal(ordem.s, ordem.e);
  turno('user', 'joel');
  porNoCanal(ordem.s, { type: 'escuta.fim', id: V.ouvindo });
  turno('assistant', 'resposta');
  porNoCanal(corte.s, corte.e);
  assert.equal(V.audio.muted, false);
});

test('três vozes revezam sem Joel e esperam o som do turno certo', async t => {
  const { call, ordens, textos, fala, enviar, tick } = await ligar(t);
  await (await call.pedir('Façam uma reunião')).depois;
  tick(400);
  const esperadas: string[] = [];
  for (const bot of ['produto', 'marketing', lead, 'produto', 'marketing', lead]) {
    esperadas.push(bot);
    assert.deepEqual(ordens(), esperadas);
    const fim = fala(bot, 'Ideia ' + esperadas.length);
    enviar(bot, { type: 'som.acabou', id: 'velho' });
    tick(2000);
    fim();
    tick(399);
    assert.deepEqual(ordens(), esperadas);
    tick(1);
  }
  assert.match(textos(), /Criativos[\s\S]*Ideia 6/);
  assert.doesNotMatch(textos(), /Não deve sair/);
});

test('Joel toma a palavra, ouve a resposta e a roda segue com o contexto', async t => {
  const { call, ordens, textos, enviar, fala, tick } = await ligar(t);
  await call.mexer({ acao: 'roda' });
  tick(400);
  fala('produto', 'Uma parte');
  const turn = { role: 'user', id: 'joel' };
  enviar('produto', { type: 'turn.created', turn });
  tick(5000);
  enviar('produto', { type: 'turn.done', turn: { ...turn, transcript: 'E o preço final?' } });
  tick(2400);
  fala('produto', 'Custa dez.')();
  tick(1199);
  assert.deepEqual(ordens(), ['produto']);
  tick(1);
  assert.deepEqual(ordens(), ['produto', 'marketing']);
  assert.match(textos(), /E o preço final\?[\s\S]*Custa dez/);
  await call.mexer({ acao: 'roda_parar' });
  fala('marketing', 'Fim')();
  tick(40000);
  assert.equal(ordens().length, 2);
});

test('sem resposta ao Joel retoma aos 3 s, passar mantém a roda e sobrar só um encerra', async t => {
  const { call, ordens, fala, tick } = await ligar(t);
  await call.mexer({ acao: 'roda', bots: [] });
  tick(400);
  fala('produto', 'Façam outra tentativa', 'user');
  tick(2999);
  assert.deepEqual(ordens(), ['produto']);
  tick(1);
  assert.deepEqual(ordens(), ['produto', 'marketing']);
  await call.mexer({ acao: 'passar', bots: [lead] });
  fala(lead, 'Aqui estou')();
  tick(1200);
  assert.deepEqual(ordens(), ['produto', 'marketing', lead, 'produto']);
  await call.mexer({ acao: 'tirar', bots: ['marketing'] });
  fala('produto', 'Minha ideia')();
  tick(400);
  assert.equal(ordens().at(-1), lead);
  await call.mexer({ acao: 'tirar', bots: ['produto'] });
  fala(lead, 'Acabou')();
  tick(30000);
  assert.equal(ordens().length, 5);
});

test('pula voz muda aos 20 s e encerra após duas voltas sem resposta', async t => {
  const { call, ordens, tick } = await ligar(t);
  await call.mexer({ acao: 'roda' });
  tick(400);
  tick(19999);
  assert.deepEqual(ordens(), ['produto']);
  tick(1);
  for (let i = 0; i < 6; i++) tick(20000);
  assert.deepEqual(ordens(), ['produto', 'marketing', lead, 'produto', 'marketing', lead]);
});

test('participante de fora entra sem saudação e lead conclui após o teto sem som.acabou', async t => {
  const { call, abrir, ordens, textos, fala, tick } = await ligar(t, []);
  await call.mexer({ acao: 'roda', bots: [lead, 'marketing'], minutos: 0.05 });
  tick(400);
  await abrir('marketing');
  assert.deepEqual(ordens(), ['marketing']);
  fala('marketing', 'Uma conclusão');
  tick(3000);
  tick(400);
  assert.deepEqual(ordens(), ['marketing', lead]);
  assert.match(textos(), /Feche a roda.*duas frases.*Não comece com nome/);
  fala(lead, 'Pronto')();
  tick(5000);
  assert.equal(ordens().length, 2);
});

test('resultado espera o som e sai na voz atual antes da próxima', async t => {
  const { call, aviso, ordens, fala, tick } = await ligar(t);
  await (await call.pedir('Discutam')).depois;
  tick(400);
  const fim = fala('produto', 'Proposta');
  aviso();
  await ciclo();
  tick(800);
  assert.deepEqual(ordens(), ['produto']);
  fim();
  tick(400);
  await ciclo();
  assert.deepEqual(ordens(), ['produto', 'produto']);
  fala('produto', 'Relatório pronto', 'assistant', false)();
  await ciclo();
  tick(400);
  assert.deepEqual(ordens(), ['produto', 'produto', 'marketing']);
  fala('marketing', 'Silêncio!', 'user');
  tick(5000);
  assert.equal(ordens().length, 3);
});

for (const stats of [false, true]) test('cauda mede silêncio por ' + (stats ? 'getStats' : 'receptor'), async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const js = readFileSync('src/app/tela/voz.js', 'utf8');
  const eventos: { type: string; id: string }[] = [];
  const { V, abrirCanal } = runInNewContext(js.slice(js.indexOf('const V ='), js.indexOf('function aoSom')) +
    '\nfunction faixa() {}\n({ V, abrirCanal })', {
    setTimeout, clearTimeout, setInterval, clearInterval, performance,
    postar: async (_: string, d: any) => eventos.push(...d.eventos),
  });
  let audioLevel = 1;
  const c = { onmessage: (_: { data: string }) => {} };
  const pc = { createDataChannel: () => c, getReceivers: () => stats ? [] :
    [{ track: { kind: 'audio' }, getSynchronizationSources: () => [{ audioLevel }] }],
    getStats: async () => [{ type: 'inbound-rtp', kind: 'audio', audioLevel }] };
  Object.assign(V, { pc, sessao: 's', audio: {}, livre: true, direta: true });
  abrirCanal(pc, V, () => lead);
  const turno = (type: string) => c.onmessage({ data: JSON.stringify({ type, turn: { role: 'assistant', id: 'a' } }) });
  const medir = async (n: number) => { for (let i = 0; i < n; i++) { t.mock.timers.tick(60); await ciclo(); } };
  turno('turn.created');
  await medir(2);
  turno('turn.done');
  await medir(30);
  audioLevel = 0;
  await medir(4);
  assert.equal(V.audio.muted, false);
  await medir(2);
  assert.equal(V.audio.muted, true);
  assert.deepEqual(eventos.filter(e => e.type === 'som.acabou').map(e => e.id), ['a']);
  audioLevel = 1;
  turno('turn.created');
  turno('turn.done');
  await medir(41);
  assert.equal(V.audio.muted, false);
  await medir(1);
  assert.equal(V.audio.muted, true);
  assert.equal(eventos.filter(e => e.type === 'som.acabou').length, 2);
});
