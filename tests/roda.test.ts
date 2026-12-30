import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { CallComBots, type ControleDaLigacao } from '../src/app/call.ts';
import { VozAoVivo } from '../src/app/voz-ao-vivo.ts';
import { VozDireta } from '../src/app/voz-direta.ts';

const ciclo = () => new Promise<void>(ok => setImmediate(ok));
const lead = 'dr-night';
async function ligar(t: TestContext, convidados = ['produto', 'marketing'], pensar?: (bot: string) => Promise<string>) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 100_000 });
  const bots = [lead, 'produto', 'marketing', 'revisor'].map(nome => ({ nome, titulo: nome, personalidade: null, voz: 'marin' }));
  const ehParar = (s: string) => s === 'Silêncio!' || s === 'Parou, parou';
  const criar = () => new VozAoVivo({
    criarCliente: () => new VozDireta({ abrirVoz: async (_, __, voz) => ({ sdp: 'v=0', voz }) }),
    pedir: async () => { throw Error('Fora da ligação'); }, ehParar,
  });
  const principal = criar();
  let controle!: ControleDaLigacao;
  const call = new CallComBots({ sorteio: () => 0, pensar,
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

test('dois contra dois: cada vez mantém os lados, o último adversário e as correções além do corte', async t => {
  const { call, fala, tick, canal, ordens } = await ligar(t, ['produto', 'marketing', 'revisor']);
  const posicoes = { 'Dr. Lune': 'contra', produto: 'a favor', marketing: 'a favor', revisor: 'contra' } as const;
  await call.mexer({ acao: 'roda', fala: 'Automatizar a abertura', posicoes });
  const vez = (ms = 400) => {
    const antes = canal().length;
    tick(ms);
    return canal().slice(antes).map(c => (c.e.content as { text: string }[] | undefined)?.[0]?.text).join('');
  };
  assert.match(vez(), /Sua posição: a favor/);
  fala('produto', 'Libera tempo.')();
  assert.match(vez(), /Sua posição: a favor/);
  fala('marketing', 'Aumenta o alcance.')();
  assert.match(vez(), /Só nesta fala.*ressalva de risco/);
  fala('revisor', 'Como evitar erros?')();
  const outra = vez();
  assert.match(outra, /Sua posição: contra/);
  assert.doesNotMatch(outra, /Só nesta fala|Reaja de verdade/);
  fala(lead, 'Só funciona se conhecer seu estilo.')();
  assert.match(vez(), /últim[oa].*outro lado.*Dr. Lune.*conhecer seu estilo/i);
  fala('produto', 'São três anos de conversa.', 'user');
  fala('produto', 'Eu assumo as perguntas importantes. Continuem.', 'user');
  fala('produto', 'É só a abertura. ' + 'x'.repeat(2100))();
  for (const bot of ['marketing', 'revisor', lead, 'produto']) {
    const pedido = vez(bot === 'marketing' ? 1200 : 400);
    assert.equal(ordens().at(-1), bot);
    assert.match(pedido, /Automatizar a abertura[\s\S]*três anos[\s\S]*assumo as perguntas/);
    assert.match(pedido, /Dr. Lune.*contra.*Produto.*a favor.*Marketing.*a favor.*Revisor.*contra/);
    assert.match(pedido, /um argumento novo.*meio-termo/);
    assert.doesNotMatch(pedido, /Só nesta fala|Reaja de verdade/);
    if (bot === 'marketing') assert.match(pedido, /Dr. Lune.*conhecer seu estilo/);
    fala(bot, 'Mais um ponto de ' + bot)();
  }
});

test('a mudança declarada chega às próximas vozes e ao fechamento mesmo se o líder só ouvir o final', async t => {
  const { call, fala, tick, contexto, textos, ordens } = await ligar(t);
  await call.mexer({ acao: 'roda', bots: ['produto', 'marketing'], minutos: 0.03, fala: 'Triagem',
    posicoes: { produto: 'a favor', marketing: 'contra' } });
  tick(400);
  fala('produto', 'Economiza uma hora.')();
  tick(400);
  fala('marketing', 'Mudei de lado porque Produto provou a economia de uma hora.')();
  tick(400);
  assert.match(contexto('produto'), /Marketing.*a favor/);
  fala('produto', 'Nova ideia ' + 'y'.repeat(2100))();
  tick(400);
  fala('marketing', 'Outra ideia.')();
  tick(400);
  assert.equal(ordens().at(-1), lead);
  assert.match(contexto(lead), /Triagem[\s\S]*Marketing.*Mudei de lado porque Produto/);
  assert.match(textos(), /quem convenceu quem.*ninguém/i);
});

test('uma distribuição incompleta não desfaz a roda e uma nova sem lados volta à reação livre', async t => {
  const { call, tick, fala, textos, canal } = await ligar(t, ['produto']);
  await call.mexer({ acao: 'roda', fala: 'Original', posicoes: { [lead]: 'contra', produto: 'a favor' } });
  assert.match(await call.mexer({ acao: 'roda', posicoes: { produto: 'contra' } }), /Faltou.*Dr. Lune/);
  tick(400);
  assert.match(textos(), /Original[\s\S]*Sua posição: a favor/);
  fala('produto', 'Uma vantagem.')();
  await call.mexer({ acao: 'roda', fala: 'Outro tema' });
  const inicio = canal().length;
  tick(400);
  const proxima = canal().slice(inicio).map(c => (c.e.content as { text: string }[] | undefined)?.[0]?.text).join('');
  assert.match(proxima, /Outro tema[\s\S]*Reaja de verdade/);
  assert.doesNotMatch(proxima, /Sua posição|um argumento novo/);
});

test('Parou, parou corta a roda e só uma retomada explícita recupera lados e complementos', async t => {
  const { call, fala, tick, ordens, contexto, abrir } = await ligar(t);
  await call.mexer({ acao: 'roda', fala: 'Teste original', bots: ['produto', 'marketing'],
    posicoes: { produto: 'contra', marketing: 'a favor' } });
  tick(400);
  fala('produto', 'Parou, parou', 'user');
  await ciclo();
  fala('produto', 'O limite é dez minutos.', 'user');
  tick(5000);
  assert.deepEqual(ordens(), ['produto']);
  await call.mexer({ acao: 'roda', continuar: true });
  tick(400);
  await abrir('marketing'); // o canal ocioso fechou durante a pausa
  assert.match(contexto('marketing'), /Teste original[\s\S]*dez minutos[\s\S]*Sua posição: a favor/);
  await call.mexer({ acao: 'roda_parar' });
  assert.match(await call.mexer({ acao: 'roda', continuar: true }), /nenhuma roda/i);
});

test('cada voz recebe só na vez dela e só o que ainda não ouviu', async t => {
  const { call, contexto, fala, ordens, textos, tick } = await ligar(t);
  await call.mexer({ acao: 'roda', fala: 'Tema único' });
  tick(400);
  assert.match(textos(), /Diga o que você pensa, não o que o cargo diria.*nem narre seu nome/);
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

test('mantém o microfone atual até canal.aberto e na abertura pula o convidado após 800 ms', async t => {
  const { call, principal, abrir, ordens, tick } = await ligar(t, []);
  await call.mexer({ acao: 'roda', bots: [lead, 'produto', 'marketing'] });
  tick(400);
  await call.abrirFalante('produto', 'v=0');
  await abrir('marketing');
  tick(799);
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
  assert.match(textos(), /Feche a roda.*bata o martelo: a decisão é sua/);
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
  V.pronto();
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
  assert.equal(V.audio.muted, false);
  assert.equal(V.som, null);
  assert.deepEqual(eventos.filter(e => e.type === 'som.acabou').map(e => e.id), ['a']);
  audioLevel = 1;
  turno('turn.created');
  turno('turn.done');
  await medir(41);
  assert.equal(V.audio.muted, false);
  await medir(1);
  assert.equal(V.audio.muted, false);
  assert.equal(V.som, null);
  assert.equal(eventos.filter(e => e.type === 'som.acabou').length, 2);
});

test('enquanto um fala, os outros já ouvem o que veio antes e na vez deles só falta a última fala', async t => {
  const { call, fala, tick, canal, enviar, ordens } = await ligar(t);
  await call.mexer({ acao: 'roda', fala: 'Criativos' });
  const texto = (desde: number, tipo: string) => canal().slice(desde).filter(c => c.e.channel === tipo)
    .map(c => (c.e.content as { text: string }[])[0]!.text).join('');
  tick(400);
  const primeiro = ordens().at(-1)!;
  fala(primeiro, 'PRIMEIRA ' + 'x'.repeat(900))();
  tick(400);
  const segundo = ordens().at(-1)!;
  const antes = canal().length;
  enviar(segundo, { type: 'turn.created', turn: { role: 'assistant', id: 'longa', papo: true } });
  assert.match(texto(antes, 'commentary'), /Ainda não é a sua vez[\s\S]*PRIMEIRA/);
  assert.equal(texto(antes, 'speakable'), '', 'ninguém recebe ordem de falar fora da vez');
  enviar(segundo, { type: 'turn.done', turn: { role: 'assistant', id: 'longa', papo: true, transcript: 'SEGUNDA' } }, { type: 'som.acabou', id: 'longa' });
  const vez = canal().length;
  tick(400);
  assert.notEqual(ordens().at(-1), segundo);
  assert.match(texto(vez, 'commentary'), /SEGUNDA/);
  assert.doesNotMatch(texto(vez, 'commentary'), /PRIMEIRA|Assunto da roda/);
});

test('histórico longo chega inteiro no adiantamento e só uma vez', async t => {
  const { call, fala, tick, contexto, canal } = await ligar(t);
  await call.mexer({ acao: 'roda' });
  tick(400);
  const longa = 'Começo ' + 'á'.repeat(2700) + ' fim';
  fala('produto', longa)();
  tick(400);
  fala('marketing', 'Outra ideia')();
  assert.ok(contexto(lead).includes(longa));
  tick(400);
  assert.equal(contexto(lead).split(longa).length, 2);
  for (const { e } of canal()) if (e.channel) assert.ok(Buffer.byteLength((e.content as { text: string }[])[0]!.text) <= 500);
});

test('o prazo da roda vence mesmo com som preso', async t => {
  const { call, principal, tick, ordens, textos } = await ligar(t);
  Object.defineProperty(principal, 'falandoAgora', { get: () => true });
  await call.mexer({ acao: 'roda', minutos: 0.01 });
  tick(600);
  assert.deepEqual(ordens(), [lead]);
  assert.match(textos(), /Feche a roda/);
});

test('o canal do escolhido libera a roda fora da ordem circular', async t => {
  const { call, fala, tick, abrir, ordens } = await ligar(t, ['produto', 'marketing', 'revisor']);
  await call.mexer({ acao: 'roda' });
  tick(400);
  await abrir('revisor', false);
  fala('produto', 'Revisor, e você?')();
  tick(400);
  assert.deepEqual(ordens(), ['produto']);
  await abrir('revisor');
  assert.deepEqual(ordens(), ['produto', 'revisor']);
});

for (const chega of [true, false]) test('só a primeira fala espera a ideia até 1,5 s, chega = ' + chega, async t => {
  const ideia = Promise.withResolvers<string>();
  const { call, tick, ordens, contexto, fala } = await ligar(t, undefined, bot => bot === 'produto' ? ideia.promise : new Promise(() => {}));
  await call.mexer({ acao: 'roda' });
  tick(400);
  tick(chega ? 300 : 1099);
  assert.deepEqual(ordens(), []);
  if (chega) { ideia.resolve('Meu ponto'); await ciclo(); assert.match(contexto('produto'), /Meu ponto/); }
  else tick(1);
  assert.deepEqual(ordens(), ['produto']);
  fala('produto', 'Primeira')();
  tick(400);
  assert.deepEqual(ordens(), ['produto', 'marketing']);
});
