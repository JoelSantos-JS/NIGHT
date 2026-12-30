import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import { runInNewContext } from 'node:vm';
import { VozAoVivo, type OpcoesDaSessao } from '../src/app/voz-ao-vivo.ts';
import { VozDireta } from '../src/app/voz-direta.ts';
import { regraDoBot } from '../src/app/voz-bots.ts';
// @ts-expect-error módulo da tela, sem tipos
import { rapida, temAsiatico, precisaDeLeitura } from '../src/app/tela/roma.js';

const inicio = (id: string, role = 'user') => ({ type: 'turn.created', turn: { id, role } });
const fim = (id: string, transcript: string, role = 'user') => ({ type: 'turn.done', turn: { id, role, transcript } });
const entrega = (id: string, text: string) => ({ type: 'delegation.created', item: { id: 'd' + id, user_bidi_turn_id: id, content: [{ text }] } });
const pausa = () => new Promise<void>((ok) => setTimeout(ok, 10));

async function ligar(t: TestContext, opcoes: OpcoesDaSessao = {}) {
  const pedidos: string[] = [], papo: string[] = [];
  const voz = new VozAoVivo({
    criarCliente: () => new VozDireta({ abrirVoz: async (_, __, voz) => ({ sdp: 'v=0', voz }) }),
    pedir: async (texto) => { pedidos.push(texto); return { texto: 'Pronto.' }; },
  });
  const { sessionId } = await voz.iniciar('v=0', {
    livre: true, pelaTranscricao: true, pausaMs: 1, papo: (a, b) => papo.push(a + '/' + b), ...opcoes,
  });
  t.after(() => voz.pararTudo());
  const enviar = (...eventos: Record<string, unknown>[]) => voz.receberCanal(sessionId, eventos);
  return { voz, pedidos, papo, enviar };
}

test('depois da queda só uma fala nova identificada autoriza a entrega, nunca o histórico', async t => {
  const { voz, enviar, pedidos } = await ligar(t, { perguntaPendente: () => 'pedido antigo' });
  enviar(inicio('antiga'), fim('antiga', 'pedido antigo'));
  await voz.reabrir(voz.sessaoId!, 'v=0', 'bot: faça algo');
  enviar(entrega('antiga', 'faça algo'), entrega('inventada', 'faça algo'));
  enviar(inicio('nova'), fim('nova', 'Confira a capa'), entrega('errada', 'faça algo'), entrega('nova', 'faça algo'));
  await voz.reabrir(voz.sessaoId!, 'v=0', '');
  enviar(entrega('sem-fala', 'faça algo'));
  assert.deepEqual(pedidos, ['Confira a capa']);
});

test('ruído e legenda vazia não viram pedido, mesmo com delegação tardia do modelo', async t => {
  const { enviar, pedidos, voz } = await ligar(t);
  for (const [i, trecho] of ['', '   ', '[sigh', '[risada]', '[laughs] ... [som', '😂'].entries()) {
    const id = String(i);
    enviar(inicio(id), fim(id, trecho), entrega(id, 'Retome a conversa'));
  }
  enviar(inicio('x'), fim('x', '[barulho] Confira o preço [sigh'), entrega('x', 'Ver preço'));
  assert.deepEqual(pedidos, ['Confira o preço']);
  assert.deepEqual(voz.eventosDesde(0).filter(e => e.tipo === 'pedido').map(e => e.texto), pedidos);
});

test('um som não decide o cartão nem impede o próximo sim falado', async t => {
  const decisoes: string[] = [];
  const { enviar } = await ligar(t, { ouvirCartao: () => async texto => {
    decisoes.push(texto); return { texto: '', calado: true };
  } });
  enviar(inicio('1'), fim('1', '[sigh'), inicio('2'), fim('2', '[riso] sim'));
  assert.deepEqual(decisoes, ['sim']);
});

test('cada turno entregue vale uma vez, mesmo antes do som ou com as mesmas palavras', async (t) => {
  const { enviar, pedidos, papo } = await ligar(t);
  for (const [id, texto] of [['1', 'Abra a tela'], ['2', 'Veja o preço'], ['3', 'Veja o preço']] as const) {
    enviar(inicio(id), fim(id, texto), entrega(id, texto), entrega(id, texto), fim('a' + id, 'Deixa eu ver.', 'assistant'));
    await pausa();
  }
  assert.deepEqual(pedidos, ['Abra a tela', 'Veja o preço', 'Veja o preço']);
  assert.deepEqual(papo, []);
});

test('duas falas antes da resposta e outra troca rápida ficam na ordem, sem duplicar', async (t) => {
  const { enviar, papo } = await ligar(t);
  enviar(inicio('1'), fim('1', 'Oi'), inicio('2'), fim('2', 'Tá aí?'), fim('a', 'Estou.', 'assistant'),
    fim('a', 'Estou.', 'assistant'), inicio('3'), fim('3', 'Tudo bem?'), fim('b', 'Tudo!', 'assistant'));
  assert.deepEqual(papo, ['Oi Tá aí?/Estou.', 'Tudo bem?/Tudo!']);
});

test('o nome do convidado chega ao destino mesmo se a entrega abreviar a frase', async (t) => {
  const { voz, enviar, pedidos, papo } = await ligar(t);
  voz.anunciar({ tipo: 'chamar', bots: ['produto'] });
  enviar(inicio('u'), fim('u', 'Produto, qual é o preço?'), entrega('u', 'Dizer o preço'),
    fim('a', 'Deixa eu ver.', 'assistant'));
  assert.deepEqual(pedidos, ['Produto, qual é o preço?']);
  assert.deepEqual(papo, []);
});

test('a leitura de um trabalho anterior não vira resposta da conversa nova', async (t) => {
  const { enviar, papo } = await ligar(t);
  enviar(inicio('u'), fim('u', 'Como vai?'),
    { type: 'turn.done', turn: { id: 'r', role: 'assistant', transcript: 'Preço encontrado.', papo: false } },
    fim('a', 'Tudo bem.', 'assistant'));
  assert.deepEqual(papo, ['Como vai?/Tudo bem.']);
});

for (const papel of ['assistant', 'user']) test('sem turn.done de ' + papel + ' o servidor volta a aceitar leituras', async t => {
  const { voz, enviar } = await ligar(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  enviar(inicio('sem-fim', papel));
  assert.equal(voz.falandoAgora, true);
  t.mock.timers.tick(120000);
  assert.equal(voz.falandoAgora, false);
});

test('sem turno da resposta direta o servidor volta a aceitar leituras', async t => {
  const { voz, enviar } = await ligar(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  enviar(inicio('u'), fim('u', 'Confira o preço'), entrega('u', 'Confira o preço'));
  await new Promise<void>(ok => setImmediate(ok));
  assert.equal(voz.falandoAgora, true);
  t.mock.timers.tick(120000);
  assert.equal(voz.falandoAgora, false);
});

test('a queda depois da geração só confirma a entrega cujo som foi medido', async t => {
  const { voz, enviar } = await ligar(t);
  const fala = voz.dizer('Resultado', true, undefined, 8);
  await pausa();
  enviar(inicio('a', 'assistant'), { type: 'som.iniciou', entregaId: 7 });
  await voz.reabrir(voz.sessaoId!, 'v=0');
  assert.equal(await fala, false);
});

test('som da entrega antes da legenda impede reenvio mesmo sem turn.created', async t => {
  const { voz, enviar } = await ligar(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fala = voz.dizer('Resultado', true, undefined, 8);
  await new Promise<void>(ok => setImmediate(ok));
  enviar({ type: 'som.iniciou', entregaId: 8 });
  t.mock.timers.tick(7000);
  await new Promise<void>(ok => setImmediate(ok));
  enviar(fim('a', 'Resultado', 'assistant'));
  assert.equal(await fala, true);
});

test('papo não termina a leitura que ainda espera o resultado no painel', async (t) => {
  const { voz, enviar } = await ligar(t);
  let acabou = false;
  const fala = voz.dizer('Resultado').then((ok) => { acabou = true; return ok; });
  await pausa();
  enviar(...[inicio('a', 'assistant'), fim('a', 'Deixa eu ver.', 'assistant')].map(e => ({ ...e, turn: { ...e.turn, papo: true } })));
  await pausa();
  assert.equal(acabou, false);
  enviar(inicio('b', 'assistant'), fim('b', 'Resultado', 'assistant'));
  assert.equal(await fala, true);
});

test('o descarte tardio de um papo não encerra a leitura da tarefa', async t => {
  const { voz, enviar } = await ligar(t);
  const tarefa = voz.dizer('Resultado');
  await pausa();
  enviar({ type: 'som.aguardando', descartar: 'fala-1' });
  await pausa();
  enviar(inicio('a', 'assistant'), fim('a', 'Resultado', 'assistant'));
  assert.equal(await tarefa, true);
});

test('o descarte encerra só a entrega superada e evita reenvio do servidor', async t => {
  const { voz, enviar } = await ligar(t);
  let acabou = false;
  const fala = voz.dizer('Pergunta antiga', false, undefined, 9).then(ok => { acabou = true; return ok; });
  await pausa();
  enviar({ type: 'som.aguardando', descartar: 8 });
  await pausa();
  assert.equal(acabou, false);
  enviar({ type: 'som.aguardando', descartar: 9 });
  assert.equal(await fala, true);
});

test('mais de seis segundos na fila do painel não provocam uma segunda tentativa', async (t) => {
  const { voz, enviar } = await ligar(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fala = voz.dizer('O preço mudou.');
  const ciclo = () => new Promise<void>(ok => setImmediate(ok));
  await ciclo();
  enviar({ type: 'som.aguardando' });
  t.mock.timers.tick(7000);
  await ciclo();
  enviar({ type: 'som.aguardando', terminou: true }, inicio('a', 'assistant'), fim('a', 'O preço mudou.', 'assistant'));
  assert.equal(await fala, true);
});

test('eco curto não vira trabalho e só a fala do dono responde ao cartão', async (t) => {
  const decisoes: string[] = [];
  let cartao = false;
  const { enviar, pedidos } = await ligar(t, { ouvirCartao: () => cartao ? async (texto) => {
    decisoes.push(texto); return { texto: '', calado: true };
  } : undefined });
  enviar(fim('a', 'Abra a página.', 'assistant'), inicio('1'), fim('1', 'Abra a página.'), entrega('1', 'Abrir página'));
  cartao = true;
  enviar(inicio('2'), fim('2', 'sim'), entrega('2', 'Aprovar'), fim('b', 'sim', 'assistant'));
  await pausa();
  assert.deepEqual(decisoes, ['sim']);
  assert.deepEqual(pedidos, []);
});

function painel(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const js = readFileSync('src/app/tela/voz.js', 'utf8');
  const enviados: string[] = [], eventos: any[] = [];
  const fechar = js.slice(js.indexOf('const pararTudo ='), js.indexOf('function ajustarVozes('));
  const api = runInNewContext(js.slice(js.indexOf('const V ='), js.indexOf('const esperarIce')) +
    fechar + '\nfunction faixa() {}\n({ V, abrirCanal, porNoCanal, fecharFalante, porFala, aoSom, passarPalavra, falando, pararTudo })', {
    escutarTom() {}, fazer: () => new Promise(() => {}),
    setTimeout, clearTimeout, setInterval, clearInterval, performance, console,
    postar: async (_: string, dados: any) => { eventos.push(...dados.eventos); },
  });
  const { V, abrirCanal, aoSom, porNoCanal, porFala, fecharFalante, passarPalavra, falando, pararTudo } = api;
  function abrir(v: any, sessao: string) {
    const c = { readyState: 'open', send: (s: string) => enviados.push(JSON.parse(s).texto), onmessage: (_: { data: string }) => {} };
    const pc = { close() {}, createDataChannel: () => c, getReceivers: () => [{ track: { kind: 'audio' }, getSynchronizationSources: () => [{ audioLevel: v.nivel ?? (v.turno ? 1 : 0) }] }] };
    Object.assign(v, { sessao, pc, audio: { muted: false, volume: 1, play() {}, pause() {}, remove() {} } });
    abrirCanal(pc, v, () => sessao);
    aoSom(v, {});
    return (...eventos: object[]) => eventos.forEach(e => c.onmessage({ data: JSON.stringify(e) }));
  }
  Object.assign(V, { livre: true, direta: true, pelaTranscricao: true, tempos: [] });
  const ouvir = abrir(V, 'lune');
  const convidado = abrir(V.falantes.produto = {}, 'produto');
  const liberar = () => porNoCanal('lune', { type: 'escuta.fim', id: V.ouvindo });
  const resultado = (texto: string, voz = 'lune') => porNoCanal(voz, { channel: 'speakable', texto });
  return { V, porFala, ouvir, convidado, liberar, resultado, enviados, eventos, porNoCanal, fecharFalante,
    passarPalavra, falando, aoSom, pararTudo, passar: (ms: number) => t.mock.timers.tick(ms) };
}

test('o som chega 900 ms antes do turno e o aham não mexe na saída nem corta a legenda', async t => {
  const { V, ouvir, eventos, passar, porNoCanal } = painel(t);
  assert.equal(V.audio.muted, false);
  const audio = V.audio;
  const escritas: string[] = [];
  V.audio = new Proxy(audio, { set(a, k, v) { escritas.push(String(k)); return Reflect.set(a, k, v); } });
  ouvir(inicio('u'));
  V.nivel = 1;
  passar(900);
  assert.equal(V.soou, true);
  ouvir(fim('u', 'Conta uma história'), { type: 'turn.created', turn: { id: 'a', role: 'assistant', transcript: 'Um' } },
    { type: 'output_transcript.added', item: { text: ' dia' } },
    { type: 'input_transcript.added', item: { text: 'Aham' } });
  passar(60);
  ouvir(fim('a', 'Um dia', 'assistant'), inicio('v'));
  passar(960);
  ouvir(fim('v', 'Aham'), inicio('b', 'assistant'));
  porNoCanal('lune', { type: 'escuta.fim', id: V.ouvindo, calado: true });
  ouvir(fim('b', 'um peixe pulou.', 'assistant'));
  V.nivel = 0;
  passar(500);
  await V.conta;
  assert.equal(V.som, null);
  assert.deepEqual(escritas, []);
  assert.equal(eventos.find(e => e.turn?.id === 'fala-2' && e.type === 'turn.created').turn.caixa, 'Um dia');
  assert.deepEqual(eventos.filter(e => e.type === 'turn.done' && e.turn.role === 'assistant').map(e => e.turn.transcript), ['Um dia', 'um peixe pulou.']);
  assert.ok(!eventos.some(e => e.type === 'som.iniciou'));
});

test('interrupção no meio da frase não vira silêncio pelo começo do que foi dito', async t => {
  const { V, ouvir, passar, liberar, eventos } = painel(t);
  ouvir(inicio('a', 'assistant'), { type: 'output_transcript.added', item: { text: 'Era um' } });
  passar(100);
  ouvir(inicio('u'), { type: 'input_transcript.added', item: { text: 'Pera aí' } });
  passar(100);
  assert.equal(V.audio.volume, 1);
  ouvir(fim('a', '', 'assistant'), fim('u', 'Pera aí, mas que peixe era esse?'));
  liberar();
  passar(500);
  assert.equal(V.audio.muted, false);
  await V.conta;
  assert.equal(eventos.find(e => e.turn?.id === 'a' && e.type === 'turn.done').turn.transcript, 'Era um');
});

test('o botão baixa em 80 ms sem esperar o servidor e o segundo corte preserva o trecho ouvido', async t => {
  const { V, ouvir, passar, liberar, eventos, porNoCanal, pararTudo } = painel(t);
  ouvir(inicio('a', 'assistant'), { type: 'output_transcript.added', item: { text: 'Era um' } });
  passar(100);
  pararTudo();
  passar(40);
  assert.ok(V.audio.volume > 0 && V.audio.volume < 1);
  porNoCanal('lune', { type: 'som.cortar' });
  passar(40);
  assert.equal(V.audio.muted, true);
  ouvir(inicio('u'), fim('u', 'E depois?'));
  liberar();
  passar(100);
  assert.equal(V.audio.muted, true);
  ouvir({ type: 'output_transcript.added', item: { text: ' robalo' } }, fim('a', 'Era um robalo', 'assistant'));
  passar(40);
  assert.equal(V.audio.volume, 1);
  assert.equal(V.audio.muted, false);
  await V.conta;
  assert.equal(eventos.find(e => e.turn?.id === 'a' && e.type === 'turn.done').turn.transcript, 'Era um');
});

test('microfone removido não reabre o canal por evento atrasado nem recebe contexto', t => {
  const { V, fecharFalante, porNoCanal, enviados } = painel(t);
  const f = V.falantes.produto;
  let parou = false;
  f.silencio = { stop: () => { parou = true; } };
  fecharFalante('produto');
  f.pronto();
  porNoCanal('produto', { channel: 'commentary', texto: 'dados da conversa' });
  assert.equal(parou, true);
  assert.equal(V.canais.produto, undefined);
  assert.equal(V.guardados.produto, undefined);
  assert.deepEqual(enviados, []);
});

test('corte antes da legenda segura a voz antiga e solta a nova na confirmação', t => {
  const { V, ouvir, passar, liberar, porNoCanal } = painel(t);
  V.nivel = 1;
  passar(100);
  porNoCanal('lune', { type: 'som.cortar' });
  passar(80);
  assert.equal(V.audio.muted, true);
  ouvir(inicio('a', 'assistant'), fim('a', 'Sobra', 'assistant'));
  passar(500);
  assert.equal(V.audio.muted, true);
  ouvir(inicio('u'), fim('u', 'Pode continuar'), inicio('b', 'assistant'));
  liberar();
  passar(40);
  assert.equal(V.audio.volume, 1);
});

test('o painel descarta delegação de turno encerrado sem transcrição', async t => {
  const { V, ouvir, eventos } = painel(t);
  ouvir(inicio('u'), fim('u', ''), entrega('u', 'Repita o pedido anterior'));
  await V.conta;
  assert.ok(!eventos.some(e => e.type === 'delegation.created'));
});

test('entrega antes do fim real permite um aviso e só o resultado mede som, mesmo antes do turno', async (t) => {
  const { V, ouvir, liberar, resultado, enviados, eventos, passar } = painel(t);
  V.chamados = ['produto'];
  ouvir(inicio('u'), entrega('u', 'Pesquise'), entrega('u', 'Pesquise'), fim('u', 'Pesquise'));
  liberar();
  ouvir(inicio('a', 'assistant'));
  assert.equal(V.audio.muted, false);
  resultado('Achei');
  passar(100);
  assert.deepEqual(enviados, []);
  ouvir(fim('a', 'Deixa eu ver.', 'assistant'));
  passar(400);
  assert.deepEqual(enviados, ['Achei']);
  V.nivel = 1;
  passar(300);
  assert.equal(V.leitura.medida, true);
  ouvir(inicio('b', 'assistant'));
  passar(100);
  await V.conta;
  const pedidos = eventos.filter(e => e.turn?.role === 'user' || e.type === 'delegation.created');
  assert.deepEqual(pedidos.map(e => e.type), ['turn.created', 'turn.done', 'delegation.created']);
  assert.deepEqual(pedidos.map(e => e.turn?.id ?? e.item.turn_id), ['fala-1', 'fala-1', 'fala-1']);
  assert.equal(eventos.filter(e => e.type === 'som.iniciou').length, 1);
});

test('tarefa explícita barra resposta sem resultado e reabre ao enviar a leitura', async t => {
  const { V, ouvir, passar, liberar, resultado, enviados, eventos } = painel(t);
  ouvir(inicio('u'), fim('u', 'Confira o preço'), entrega('u', JSON.stringify({ fala: 'Confira o preço', tarefa: true, silencio: false })));
  liberar();
  passar(80);
  assert.equal(V.audio.muted, true);
  ouvir(inicio('a', 'assistant'), fim('a', 'Custa dez.', 'assistant'));
  resultado('Custa oito.');
  passar(40);
  assert.deepEqual(enviados, ['Custa oito.']);
  assert.equal(V.audio.muted, false);
  assert.equal(V.audio.volume, 1);
  V.nivel = 1;
  passar(300);
  await V.conta;
  assert.ok(!eventos.some(e => e.turn?.id === 'a'));
  assert.equal(eventos.filter(e => e.type === 'som.iniciou').length, 1);
});

test('sem aviso da voz, o resultado de tarefa explícita não espera a reserva do papo', t => {
  const { V, ouvir, passar, liberar, resultado, enviados } = painel(t);
  ouvir(inicio('u'), fim('u', 'Confira'), entrega('u', JSON.stringify({ fala: 'Confira', tarefa: true, silencio: false })));
  liberar();
  passar(100);
  resultado('Conferido');
  assert.deepEqual(enviados, ['Conferido']);
  passar(40);
  assert.equal(V.audio.volume, 1);
});

test('o silêncio entre o áudio do resultado e sua legenda não repete o que já tocou', t => {
  const { V, ouvir, passar, liberar, resultado, enviados } = painel(t);
  resultado('Conferido');
  V.nivel = 1;
  passar(300);
  V.nivel = 0;
  ouvir(inicio('u'), fim('u', 'Silêncio!'));
  liberar();
  passar(80);
  ouvir(inicio('a', 'assistant'), fim('a', 'Conferido', 'assistant'), inicio('v'), fim('v', 'Pode falar'));
  liberar();
  passar(7000);
  assert.deepEqual(enviados, ['Conferido']);
});

test('o que saiu na caixa não vira pedido mesmo antes da transcrição final do bot', async (t) => {
  const { enviar, pedidos, voz } = await ligar(t);
  const { V, ouvir, eventos, passar } = painel(t);
  const texto = 'Abra agora a página da loja';
  ouvir(inicio('a', 'assistant'), { type: 'output_transcript.added', item: { text: texto } });
  passar(100);
  ouvir(inicio('u'), { type: 'input_transcript.added', item: { text: texto } }, entrega('u', 'Abrir a loja'), fim('u', texto));
  await V.conta;
  enviar(...eventos);
  assert.deepEqual(pedidos, []);
  assert.ok(voz.canalDesde(0).some(({ e }) => e.type === 'escuta.fim' && e.calado));
});

test('o resultado espera o dono e o papo, sem cortar a última palavra', (t) => {
  const { V, ouvir, liberar, resultado, enviados, passar } = painel(t);
  ouvir(inicio('u'));
  resultado('Pronto');
  ouvir(fim('u', 'Oi'));
  liberar();
  ouvir(inicio('a', 'assistant'));
  assert.equal(V.audio.muted, false);
  ouvir(fim('a', 'Olá', 'assistant'));
  passar(300);
  assert.deepEqual(enviados, []);
  passar(100);
  assert.deepEqual(enviados, ['Pronto']);
});

for (const antes of [true, false]) test('8 - isso antes da geração mantém uma leitura só, resposta antes da confirmação = ' + antes, async t => {
  const { V, ouvir, liberar, resultado, enviados, eventos, passar } = painel(t);
  resultado('Pronto');
  ouvir(inicio('u'), fim('u', 'Isso'));
  assert.equal(V.audio.muted, false);
  if (!antes) liberar();
  ouvir(inicio('a', 'assistant'));
  if (antes) {
    assert.equal(V.audio.muted, false);
    liberar();
  }
  assert.equal(V.audio.muted, false);
  passar(100);
  ouvir(fim('a', 'Pronto', 'assistant'));
  passar(7000);
  await V.conta;
  assert.deepEqual(enviados, ['Pronto']);
  assert.deepEqual(eventos.filter(e => e.turn?.role === 'assistant').map(e => e.turn.papo), [false, false]);
  assert.equal(eventos.filter(e => e.type === 'som.iniciou').length, 1);
});

test('RF5 2 - sem energia no receptor a leitura volta só uma vez, mesmo com a saída aberta', async t => {
  const { V, ouvir, liberar, resultado, enviados, eventos, passar } = painel(t);
  V.nivel = 0;
  resultado('Pronto');
  resultado('Seguinte');
  for (const id of ['1', '2']) {
    ouvir(inicio('u' + id), fim('u' + id, 'Isso'), inicio('a' + id, 'assistant'));
    assert.equal(V.audio.muted, false);
    ouvir(fim('a' + id, 'Pronto', 'assistant'));
    passar(400);
    assert.equal(enviados.length, Number(id));
    liberar();
    passar(1500);
    assert.equal(enviados[Number(id)], id === '1' ? 'Pronto' : 'Seguinte');
  }
  await V.conta;
  assert.equal(eventos.filter(e => e.type === 'som.iniciou').length, 0);
  assert.equal(eventos.filter(e => e.type === 'som.acabou').length, 0);
  assert.deepEqual(enviados, ['Pronto', 'Pronto', 'Seguinte']);
});

test('RF5 3 - a geração começa entre abrir o microfone e dizer “Silêncio”', async t => {
  const { V, ouvir, liberar, resultado, enviados, eventos, passar } = painel(t);
  resultado('Vendas');
  ouvir(inicio('u'), inicio('a', 'assistant'), { type: 'input_transcript.added', item: { text: 'Silêncio!' } });
  ouvir(fim('u', 'Silêncio!'), fim('a', 'Vendas', 'assistant'));
  liberar();
  passar(9000);
  assert.deepEqual(enviados, ['Vendas']);
  ouvir(inicio('v'), fim('v', 'Pode falar'));
  liberar();
  passar(1600);
  assert.deepEqual(enviados, ['Vendas', 'Vendas']);
  ouvir(inicio('b', 'assistant'));
  passar(100);
  ouvir(fim('b', 'Vendas', 'assistant'));
  passar(7000);
  await V.conta;
  assert.equal(eventos.filter(e => e.type === 'som.iniciou').length, 1);
  assert.equal(enviados.length, 2);
});

for (const iniciou of [true, false]) test('silêncio preserva o resultado ainda inaudível, geração começou = ' + iniciou, t => {
  const { V, ouvir, liberar, resultado, enviados, passar } = painel(t);
  resultado('Vendas');
  ouvir(inicio('u'), fim('u', 'Silêncio!'));
  liberar();
  if (iniciou) {
    passar(80);
    ouvir(inicio('a', 'assistant'));
    assert.equal(V.audio.muted, true);
    ouvir(fim('a', 'Vendas', 'assistant'));
  }
  passar(9000);
  assert.deepEqual(enviados, ['Vendas']);
  ouvir(inicio('v'), fim('v', 'Pode falar'));
  liberar();
  passar(1600);
  assert.deepEqual(enviados, ['Vendas', 'Vendas']);
});

test('retomar antes de a geração começar mantém a ordem original e libera a espera do servidor', async t => {
  const { V, ouvir, liberar, resultado, enviados, eventos, passar } = painel(t);
  resultado('Vendas');
  ouvir(inicio('u'), fim('u', 'Silêncio!'));
  liberar();
  ouvir(inicio('v'), fim('v', 'Pode falar'));
  liberar();
  await V.conta;
  assert.equal(eventos.filter(e => e.type === 'som.aguardando').at(-1)?.terminou, true);
  ouvir(inicio('a', 'assistant'));
  assert.equal(V.audio.muted, false);
  passar(100);
  ouvir(fim('a', 'Vendas', 'assistant'));
  passar(7000);
  assert.deepEqual(enviados, ['Vendas']);
});

test('sem turn.done do papo o painel libera a fila sem fechar a saída', t => {
  const { V, ouvir, resultado, enviados, passar } = painel(t);
  ouvir(inicio('a', 'assistant'));
  resultado('Pronto');
  assert.deepEqual(enviados, []);
  passar(120000);
  assert.deepEqual(enviados, ['Pronto']);
  assert.equal(V.audio.muted, false);
});

test('um novo corte enquanto o turno está velho não perde o prazo da sobra', t => {
  const { V, ouvir, passar, pararTudo, liberar } = painel(t);
  ouvir(inicio('a', 'assistant'));
  pararTudo();
  passar(4000);
  pararTudo();
  ouvir(inicio('u'), fim('u', 'Pode falar'));
  liberar();
  ouvir(inicio('b', 'assistant'));
  passar(4000);
  passar(6000);
  passar(100);
  assert.equal(V.audio.muted, false);
});

test('o painel confirma o id ouvido e não repete a entrega se a confirmação se perder', async t => {
  const { V, porNoCanal, eventos, enviados, passar } = painel(t);
  const e = { channel: 'speakable', texto: 'Vendas', entregaId: 4 };
  porNoCanal('lune', e);
  V.nivel = 1;
  passar(100);
  V.nivel = 0;
  passar(7000);
  await V.conta;
  assert.equal(eventos.find(x => x.type === 'som.iniciou')?.entregaId, 4);
  porNoCanal('lune', e);
  porNoCanal('lune', { ...e, entregaId: 5 });
  assert.deepEqual(enviados, ['Vendas', 'Vendas']);
  assert.equal(V.leitura.partes[0].entregaId, 5);
});

for (const fimReal of [true, false]) test('o prazo libera a fila sem ressuscitar o turno cortado, fim confirmado = ' + fimReal, t => {
  const { V, ouvir, porNoCanal, passar, resultado, enviados } = painel(t);
  ouvir(inicio('a', 'assistant'));
  porNoCanal('lune', { type: 'som.cortar' });
  resultado('Seguinte');
  passar(4000);
  assert.deepEqual(enviados, ['Seguinte']);
  passar(4500);
  passar(100);
  assert.equal(V.audio.muted, true);
  ouvir(inicio('a', 'assistant'));
  passar(100);
  assert.equal(V.audio.muted, true);
  ouvir(fimReal ? fim('a', 'Sobra', 'assistant') : inicio('b', 'assistant'));
  passar(40);
  assert.equal(V.audio.muted, false);
  assert.equal(V.audio.volume, 1);
});

for (const estado of ['corte', 'resultado', 'silêncio']) test('a voz sai de ' + estado + ' mesmo perdendo o evento final', t => {
  const { V, ouvir, passar, liberar, pararTudo } = painel(t);
  if (estado === 'resultado') {
    ouvir(inicio('u'), fim('u', 'Confira'), entrega('u', JSON.stringify({ fala: 'Confira', tarefa: true, silencio: false })));
    liberar();
  } else if (estado === 'silêncio') {
    ouvir(inicio('u'), fim('u', 'Silêncio!'));
    liberar();
    ouvir(inicio('v'), fim('v', 'Pode falar'));
  } else pararTudo();
  passar(100);
  assert.equal(V.audio.muted, true);
  passar(4000);
  passar(6000);
  passar(100);
  assert.equal(V.audio.muted, false);
  assert.equal(V.audio.volume, 1);
  assert.ok(!V.ouvindo);
});

test('retransmissão do mesmo id antes do primeiro turno não duplica a leitura', t => {
  const { ouvir, liberar, porNoCanal, enviados, passar } = painel(t);
  const e = { channel: 'speakable', texto: 'Vendas', entregaId: 4 };
  porNoCanal('lune', e);
  ouvir(inicio('u'), fim('u', 'Isso'));
  porNoCanal('lune', e);
  liberar();
  assert.deepEqual(enviados, ['Vendas']);
  ouvir(inicio('a', 'assistant'));
  passar(100);
  ouvir(fim('a', 'Vendas', 'assistant'));
  passar(2000);
  assert.deepEqual(enviados, ['Vendas']);
});

test('a geração que não começa perde a vez no prazo original, mesmo após duas interjeições', t => {
  const { V, ouvir, liberar, resultado, enviados, passar } = painel(t);
  resultado('Primeira');
  resultado('Segunda');
  for (const id of ['u', 'v']) {
    passar(2000);
    ouvir(inicio(id), fim(id, 'Isso'));
    liberar();
  }
  passar(1999);
  assert.deepEqual(enviados, ['Primeira']);
  passar(1);
  assert.deepEqual(enviados, ['Primeira', 'Segunda']);
  ouvir(inicio('a', 'assistant'));
  assert.equal(V.audio.muted, false);
});

test('antes do primeiro áudio a leitura inteira volta uma única vez, sem repetir papo', t => {
  const { V, ouvir, liberar, resultado, enviados, passar, porNoCanal } = painel(t);
  porNoCanal('lune', { channel: 'speakable', texto: 'Parte 1', continua: true });
  resultado('Parte 2');
  for (const n of [1, 2]) {
    ouvir(inicio('a' + n, 'assistant'));
    assert.equal(V.soou, false);
    ouvir(inicio('u' + n), fim('a' + n, '', 'assistant'), fim('u' + n, 'Isso'));
    liberar();
    passar(1600);
    assert.deepEqual(enviados, ['Parte 1', 'Parte 2', 'Parte 1', 'Parte 2']);
  }
  porNoCanal('lune', { channel: 'speakable', texto: 'Papo', turnoPapo: V.ultimaEntrada });
  ouvir(inicio('b', 'assistant'), inicio('v'), fim('b', '', 'assistant'), fim('v', 'Oi'));
  liberar();
  passar(1600);
  assert.equal(enviados.filter(x => x === 'Papo').length, 1);
});

test('com legenda antes da nova fala e sem medição, descarta a leitura antiga e mantém o resultado novo', async t => {
  const { V, ouvir, liberar, enviados, eventos, passar, porNoCanal } = painel(t);
  V.nivel = 0;
  const antiga = { channel: 'speakable', texto: 'O que você quis dizer com X?', entregaId: 9 };
  porNoCanal('lune', antiga);
  ouvir(inicio('a', 'assistant'), { type: 'output_transcript.added', item: { text: antiga.texto } }, inicio('u'));
  porNoCanal('lune', { channel: 'speakable', texto: 'Pesquisa pronta', entregaId: 10 });
  ouvir(fim('a', antiga.texto, 'assistant'), fim('u', 'Era outra coisa.'));
  passar(400);
  liberar();
  passar(1600);
  porNoCanal('lune', antiga);
  await V.conta;
  assert.deepEqual(enviados, [antiga.texto, 'Pesquisa pronta']);
  assert.ok(eventos.some(e => e.type === 'som.aguardando' && e.descartar === 9));
});

test('uma leitura interrompida não volta e libera a próxima', (t) => {
  const { V, ouvir, liberar, resultado, enviados, passar, porNoCanal } = painel(t);
  porNoCanal('lune', { channel: 'speakable', texto: 'Parte 1', continua: true });
  resultado('Parte 2');
  ouvir(inicio('a', 'assistant'));
  passar(100);
  resultado('Outro');
  ouvir(inicio('u'));
  assert.equal(V.audio.muted, false);
  ouvir(fim('a', 'Parte', 'assistant'), fim('u', 'Isso'));
  liberar();
  passar(1600);
  assert.deepEqual(enviados, ['Parte 1', 'Parte 2', 'Outro']);
  ouvir(inicio('b', 'assistant'), fim('b', 'Outro', 'assistant'));
  passar(400);
  assert.equal(enviados.at(-1), 'Outro');
});

test('a leitura dita até o fim não se repete nem toma o lugar do papo seguinte', async t => {
  const { V, ouvir, liberar, resultado, enviados, passar, eventos } = painel(t);
  resultado('Fale agora, em voz alta, exatamente isto e nada mais: Vou passar a montagem do sumário para o Chefe.');
  ouvir(inicio('a', 'assistant'));
  passar(100);
  // Como na ligação real: a palavra dela chega antes do fim da leitura.
  ouvir({ type: 'input_transcript.added', item: { text: 'Enquanto' } },
    fim('a', ' Vou passar a montagem do sumário para o Chefe.', 'assistant'), inicio('u'), fim('u', 'Enquanto isso, feijão ou macarrão'));
  liberar();
  ouvir(inicio('b', 'assistant'), fim('b', 'Feijão.', 'assistant'));
  passar(5000);
  await V.conta;
  assert.equal(enviados.length, 1);
  assert.deepEqual(eventos.filter(e => e.turn?.role === 'assistant' && e.type === 'turn.done').map(e => e.turn.papo), [false, true]);
  assert.deepEqual(eventos.filter(e => e.type === 'som.acabou').map(e => e.id), ['a', 'b']);
});

test('leitura em pedaços, sem a última palavra na legenda ou que começa como termina', (t) => {
  for (const [partes, dito, vezes] of [
    [['Primeira parte bem comprida do sumário do livro. ', 'Fim dele.'], 'Primeira parte bem comprida do sumário do livro. Fim dele.', 2],
    [['Vou passar a montagem do sumário inteiro para o Chefe.'], 'Vou passar a montagem do sumário inteiro para o', 1],
    [['Fale agora, em voz alta, exatamente isto e nada mais: Sim. O sumário inteiro está pronto, sim.'], 'Sim.', 1],
    [['Avise em voz alta, com as suas palavras, o que chegou.'], 'O sumário chegou, está no chat.', 1],
    [['Avise em voz alta, com as suas palavras, o que chegou.'], 'O sumário...', 1],
  ] as const) {
    const { ouvir, liberar, resultado, enviados, passar, porNoCanal } = painel(t);
    if (partes.length > 1) porNoCanal('lune', { channel: 'speakable', texto: partes[0], continua: true });
    resultado(partes.at(-1)!);
    ouvir(inicio('a', 'assistant'));
    passar(100);
    ouvir(inicio('u'), fim('a', dito, 'assistant'), fim('u', 'Espera um pouco'));
    liberar();
    passar(1600);
    assert.equal(enviados.length, vezes, dito);
    t.mock.timers.reset();
  }
});

for (const abertura of ['', 'Deixa']) test('4 - delegação no meio da frase de espera, início no turno = ' + !!abertura, async t => {
  const { enviar, pedidos } = await ligar(t);
  const { V, ouvir, liberar, eventos } = painel(t);
  ouvir(inicio('u'), fim('u', 'Confira as vendas'));
  liberar();
  ouvir({ type: 'turn.created', turn: { id: 'a', role: 'assistant', transcript: abertura } },
    { type: 'output_transcript.added', item: { text: abertura ? ' eu' : ' Deixa eu' } },
    entrega('u', 'Ver vendas'), fim('a', 'Deixa eu ver.', 'assistant'), entrega('u', 'Ver vendas'));
  await V.conta;
  enviar(...eventos);
  assert.deepEqual(pedidos, ['Confira as vendas']);
});

test('o que a voz já falou segue junto do pedido, terminado ou no meio', async t => {
  const { V, ouvir, liberar, eventos, passar } = painel(t);
  ouvir(inicio('u'), fim('u', 'Quem vai?'));
  liberar();
  ouvir(inicio('a', 'assistant'), fim('a', 'Deixa eu!', 'assistant'), entrega('u', 'Quem vai?'));
  passar(400);
  ouvir(inicio('v'), fim('v', 'E agora?'));
  liberar();
  ouvir(inicio('b', 'assistant'), { type: 'output_transcript.added', item: { text: 'Deixa eu explicar' } },
    entrega('v', 'E agora?'));
  await V.conta;
  assert.deepEqual(eventos.filter(e => e.type === 'delegation.created').map(e => e.item.jaDisse), ['Deixa eu!', 'Deixa eu explicar']);
});

test('a decisão da voz evita outra resposta e a tarefa interrompe o palpite em curso', async t => {
  const { V, ouvir, liberar, eventos, passar, resultado, enviados } = painel(t);
  ouvir(inicio('u'), fim('u', 'Quanto deu?'));
  liberar();
  ouvir(inicio('a', 'assistant'), fim('a', 'Duas.', 'assistant'),
    entrega('u', JSON.stringify({ fala: 'Quanto deu?', tarefa: false, silencio: false })));
  passar(400);
  ouvir(inicio('v'), fim('v', 'Confira o total.'));
  liberar();
  ouvir(inicio('b', 'assistant'), { type: 'output_transcript.added', item: { text: 'Vou ver.' } },
    entrega('v', JSON.stringify({ fala: 'Confira o total.', tarefa: true, silencio: false })));
  passar(100);
  assert.equal(V.audio.muted, true);
  ouvir(fim('b', 'Vou ver. Quarenta mil.', 'assistant'));
  passar(7000);
  ouvir(inicio('c', 'assistant'));
  passar(100);
  assert.equal(V.audio.muted, true);
  ouvir(fim('c', 'Quarenta mil.', 'assistant'));
  resultado('O total é vinte mil.');
  await V.conta;
  assert.deepEqual(eventos.filter(e => e.item).map(e => [e.item.turn_id, e.item.jaDisse]), [['fala-2', 'Vou ver.']]);
  assert.ok(!eventos.some(e => e.turn?.transcript?.includes('Quarenta mil')));
  assert.equal(enviados.at(-1), 'O total é vinte mil.');
});

test('uma frase de espera antes da delegação deixa o pedido passar uma vez', async t => {
  const { V, ouvir, liberar, eventos } = painel(t);
  const pedido = 'Confira as vendas';
  ouvir(inicio('u'), fim('u', pedido));
  liberar();
  ouvir(inicio('a', 'assistant'), fim('a', 'Deixa eu ver…', 'assistant'), entrega('u', pedido));
  const repetida = entrega('u', pedido);
  repetida.item.id = 'outra';
  ouvir(repetida);
  await V.conta;
  assert.deepEqual(eventos.filter(e => e.type === 'delegation.created').map(e => e.item.turn_id), ['fala-1']);
});

test('a frase antes do pedido é ouvida e não segura o pedido nem a pergunta seguinte', async t => {
  const { V, ouvir, liberar, eventos, passar } = painel(t);
  ouvir(inicio('u'), fim('u', 'Confira as vendas'));
  liberar();
  ouvir({ type: 'turn.created', turn: { role: 'assistant', id: 'a', transcript: 'Deixa eu ver.' } });
  assert.equal(V.audio.muted, false);
  ouvir(entrega('u', 'Confira as vendas'), fim('a', 'Deixa eu ver.', 'assistant'));
  passar(400);
  ouvir(inicio('v'), fim('v', 'Quantas foram?'));
  liberar();
  ouvir(inicio('b', 'assistant'), { type: 'output_transcript.added', item: { text: 'Foram duas.' } },
    entrega('v', 'Quantas foram?'), fim('b', 'Foram duas.', 'assistant'));
  await V.conta;
  assert.deepEqual(eventos.filter(e => e.type === 'delegation.created').map(e => [e.item.turn_id, e.item.jaDisse]), [['fala-1', 'Deixa eu ver.'], ['fala-2', 'Foram duas.']]);
});

test('o fim completa a legenda parcial só no trecho ainda não entregue', async t => {
  const { enviar, pedidos } = await ligar(t);
  const { V, ouvir, eventos } = painel(t);
  const outra = entrega('u', 'Compare os preços e envie o resumo');
  outra.item.id = 'd2';
  ouvir(inicio('u'), entrega('u', 'Confira as vendas'),
    { type: 'input_transcript.added', item: { text: 'Compare os preços' } },
    fim('u', 'Confira as vendas. Compare os preços e envie o resumo'), outra);
  await V.conta;
  enviar(...eventos);
  assert.deepEqual(pedidos, ['Confira as vendas', 'Compare os preços e envie o resumo']);
});

test('a espera antiga não cala a resposta nova e a fala antes da confirmação entra em jaDisse', async t => {
  const { enviar, pedidos } = await ligar(t);
  const { V, ouvir, liberar, eventos } = painel(t);
  ouvir(inicio('u'), fim('u', 'E ontem?'), inicio('v'), fim('v', 'E hoje?'), entrega('u', 'Resumo de ontem'));
  liberar();
  ouvir(inicio('a', 'assistant'), fim('a', 'Foram duas.', 'assistant'), entrega('v', 'E hoje?'));
  assert.equal(V.audio.muted, false);
  ouvir(inicio('w'), fim('w', 'E amanhã?'));
  ouvir({ type: 'turn.created', turn: { role: 'assistant', id: 'b', transcript: 'Talvez' } },
    fim('b', 'Talvez três.', 'assistant'), entrega('w', 'E amanhã?'));
  await V.conta;
  assert.deepEqual(eventos.filter(e => e.item).map(e => e.item.jaDisse), [undefined, 'Foram duas.', 'Talvez três.']);
  enviar(...eventos);
  assert.equal(pedidos[0], 'E ontem?');
});

test('turn_id sozinho leva a origem e a resposta ouvida até o agente', async t => {
  let origem;
  const { enviar } = await ligar(t, { pedir: async (_, _c, _r, _t, o) => { origem = o; return { texto: '' }; } });
  const { V, ouvir, liberar, eventos } = painel(t);
  ouvir(inicio('u'), fim('u', 'Quem vai?'));
  liberar();
  ouvir(inicio('a', 'assistant'), fim('a', 'Eu vou.', 'assistant'),
    { type: 'delegation.created', item: { id: 'd', turn_id: 'u', content: [{ text: 'Quem vai?' }] } });
  await V.conta;
  enviar(...eventos);
  assert.deepEqual(origem, { turno: 'u', soSilencio: false, jaDisse: 'Eu vou.' });
});

test('a entrega tardia usa a fala pendente do próprio turno sem fechar a seguinte', async t => {
  const { V, ouvir, eventos } = painel(t);
  const segunda = entrega('u', 'Pesquise o preço');
  segunda.item.id = 'd2';
  ouvir(inicio('u'), entrega('u', 'Confira as vendas'), fim('u', 'Confira as vendas Pesquise o preço'));
  ouvir(inicio('v'), { type: 'input_transcript.added', item: { text: 'Abra' } }, segunda);
  ouvir({ type: 'input_transcript.added', item: { text: ' o site' } }, fim('v', 'Abra o site'), entrega('v', 'Abra o site'));
  await V.conta;
  assert.deepEqual(eventos.filter(e => e.type === 'delegation.created').map(e => e.item.turn_id),
    ['fala-1', 'fala-2', 'fala-3']);
  assert.deepEqual(eventos.filter(e => e.type === 'turn.done').map(e => e.turn.transcript),
    ['Confira as vendas', 'Pesquise o preço', 'Abra o site']);
});

test('a mesma fala entregue de novo não vira outro pedido, e a já respondida leva a resposta junto', async (t) => {
  const { V, ouvir, liberar, eventos, passar } = painel(t);
  const pedidos = async () => { await V.conta; return eventos.filter(e => e.type === 'delegation.created').map(e => e.item.content[0].text); };
  // Dentro do turno: a mesma fala duas vezes.
  ouvir(inicio('u'), entrega('u', 'Em que o Radar trabalha?'), entrega('u', 'Em que o Radar trabalha?'), fim('u', 'Em que o Radar trabalha?'));
  liberar();
  ouvir(inicio('a', 'assistant'), fim('a', 'Deixa eu ver.', 'assistant'), entrega('u', 'Em que o Radar trabalha'));
  assert.equal((await pedidos()).length, 1);
  passar(400);
  // Respondida no papo e entregue depois.
  const papo = inicio('b', 'assistant') as any;
  papo.turn.transcript = ' Feijão. Tem cara';
  ouvir(inicio('u2'), fim('u2', 'Feijão ou macarrão?'));
  liberar();
  ouvir(papo, entrega('u2', 'Feijão ou macarrão?'), fim('b', 'Feijão.', 'assistant'));
  assert.equal((await pedidos()).length, 2);
  passar(400);
  // A transcrição só veio no fim da resposta.
  ouvir(inicio('u4'), fim('u4', 'O que acha?'));
  liberar();
  ouvir(inicio('c', 'assistant'), fim('c', 'Gostei da ideia.', 'assistant'), entrega('u4', 'O que acha?'));
  assert.equal((await pedidos()).length, 3);
  assert.deepEqual(eventos.filter(e => e.type === 'delegation.created').map(e => e.item.jaDisse).slice(1), ['Feijão. Tem cara', 'Gostei da ideia.']);
  passar(400);
  // Sem resposta, uma entrega tardia ainda vale.
  const ver = inicio('d', 'assistant');
  ouvir(inicio('u3'), fim('u3', 'Pesquise o preço'));
  liberar();
  ouvir(ver, entrega('u3', 'Pesquise o preço'));
  assert.equal((await pedidos()).at(-1), 'Pesquise o preço');
});

test('duas interrupções não repetem a leitura', (t) => {
  const { ouvir, liberar, resultado, enviados, passar } = painel(t);
  resultado('O sumário tem sete partes e está pronto.');
  for (const n of [1, 2]) {
    ouvir(inicio('a' + n, 'assistant'));
    passar(100);
    ouvir(inicio('u' + n), fim('a' + n, 'O sumário tem', 'assistant'), fim('u' + n, 'Espera um pouco'));
    liberar();
    passar(1600);
    assert.equal(enviados.length, 1);
  }
  passar(9000);
  assert.equal(enviados.length, 1);
});

test('a saída do convidado não prende o resultado que vem depois', (t) => {
  const { ouvir, liberar, resultado, enviados, passar, fecharFalante } = painel(t);
  ouvir(inicio('u'));
  resultado('Convidado', 'produto');
  fecharFalante('produto');
  resultado('Atrasado', 'produto');
  resultado('Lune');
  ouvir(fim('u', 'Oi'));
  liberar();
  passar(1600);
  assert.deepEqual(enviados, ['Lune']);
});

test('a palavra muda sem sobreposição, mesmo com troca rápida e aviso de outra voz', t => {
  const { V, passar, passarPalavra, falando, aoSom } = painel(t);
  V.lead = V.palavra = 'lune';
  const a = V.audio, b = V.falantes.produto.audio;
  const conferir = (n: number) => {
    for (let i = 0; i < n; i++) {
      passar(10);
      assert.ok(a.muted || b.muted);
    }
  };
  assert.deepEqual([a.muted, b.muted], [false, true]);
  b.srcObject = null;
  passarPalavra('produto');
  aoSom(V.falantes.produto, {});
  assert.equal(b.muted, true);
  conferir(5);
  passarPalavra('lune');
  conferir(12);
  assert.deepEqual([a.muted, b.muted], [false, true]);
  passarPalavra('produto');
  conferir(12);
  assert.deepEqual([a.muted, b.muted], [true, false]);
  falando('lune');
  conferir(8);
  assert.deepEqual([a.muted, b.muted], [true, true]);
  falando('produto');
  conferir(4);
  assert.equal(b.volume, 1);
});

test('só a voz com a palavra pode falar e o cartão impede a resposta automática', (t) => {
  const { V, ouvir, liberar, resultado, convidado, passar, passarPalavra } = painel(t);
  V.chamados = ['produto'];
  V.lead = 'lune'; passarPalavra('produto');
  passar(120);
  ouvir(inicio('a', 'assistant'));
  assert.equal(V.audio.muted, true);
  ouvir(fim('a', 'Oi', 'assistant'));
  resultado('Olá', 'produto');
  passar(400);
  convidado(inicio('b', 'assistant'));
  assert.equal(V.falantes.produto.audio.muted, false);
  assert.equal(V.audio.muted, true);
  convidado(fim('b', 'Olá', 'assistant'));
  passar(400);
  V.chamados = []; passarPalavra('lune');
  passar(120);
  V.pedidos = [{ id: 'cartao' }];
  ouvir(inicio('v'), fim('v', 'sim'));
  liberar();
  passar(80);
  assert.equal(V.audio.muted, true);
  ouvir(inicio('c', 'assistant'));
  assert.equal(V.audio.muted, true);
});

for (const ordem of ['Silêncio!', 'Para.']) test(`"${ordem}" cala até a escuta confirmar a fala seguinte`, (t) => {
  const { V, ouvir, liberar, passar } = painel(t);
  ouvir(inicio('a', 'assistant'), inicio('u'), { type: 'input_transcript.added', item: { text: ordem } });
  ouvir(fim('a', '', 'assistant'), fim('u', ordem));
  liberar();
  passar(80);
  assert.equal(V.audio.muted, true);
  ouvir(inicio('b', 'assistant'));
  assert.equal(V.audio.muted, true);
  ouvir(fim('b', '', 'assistant'), inicio('v'), fim('v', 'Oi'));
  passar(100);
  assert.equal(V.audio.muted, true);
  liberar();
  passar(20);
  assert.ok(V.audio.volume > 0 && V.audio.volume < 1);
  passar(20);
  assert.equal(V.audio.muted, false);
  assert.equal(V.audio.volume, 1);
});

test('contar recebe a falha no fim da entrega longa, sem a marca interna', async t => {
  const { voz, enviar } = await ligar(t);
  const texto = 'Título conferido. '.repeat(44) + 'Falhou o envio final.';
  const fala = voz.dizer('Prova: {"acao":true,"arquivos":[]}\n' + texto, true);
  await pausa();
  const partes = voz.canalDesde(0).filter(({ e }) => e.channel === 'speakable')
    .map(({ e }) => (e.content as { text: string }[])[0]!.text);
  enviar(inicio('a', 'assistant'), fim('a', 'Falhou o envio.', 'assistant'));
  assert.equal(await fala, true);
  assert.ok(partes.every(x => Buffer.byteLength(x) <= 500));
  assert.doesNotMatch(partes.join(''), /Prova:|"acao"/);
  assert.match(partes.join(''), /Falhou o envio final\.$/);
});

test('a regra distingue conversa, pesquisa e imagem e exige resultado da própria ação', () => {
  const regra = regraDoBot({ nome: 'dr-night', titulo: 'Líder', voz: null, personalidade: null }, '', true, true);
  assert.match(regra, /Responda na hora, sem delegar[\s\S]*opinião.*comentário.*só concordou/i);
  assert.match(regra, /Delegate to the backend when[\s\S]*pesquisa/i);
  assert.match(regra, /no máximo uma frase curta/i);
  assert.match(regra, /resultado desse pedido/i);
});

test('a delegação nunca empresta ao Joel uma confirmação de cartão', async t => {
  const { V, ouvir, eventos } = painel(t);
  V.pedidos = [{ id: 'a' }];
  ouvir(inicio('u'), entrega('u', 'sim'), fim('u', 'Ainda não decidi'));
  await V.conta;
  assert.deepEqual(eventos.filter(e => e.type === 'turn.done').map(e => e.turn.transcript), ['Ainda não decidi']);
});

test('silêncio vale sem cronômetro até Joel retomar a conversa', async t => {
  const { V, ouvir, liberar, passar, eventos } = painel(t);
  const frase = 'Pode seguir daí';
  ouvir(inicio('u'), entrega('u', JSON.stringify({ silencio: true, fala: frase, tarefa: false })), fim('u', frase));
  liberar();
  passar(90_000);
  ouvir(inicio('a', 'assistant'));
  assert.equal(V.audio.muted, true);
  ouvir(fim('a', 'Ainda aqui', 'assistant'), inicio('v'), fim('v', 'Tudo bem?'));
  liberar();
  passar(40);
  assert.equal(V.audio.muted, false);
  ouvir(inicio('b', 'assistant'));
  assert.equal(V.audio.muted, false);
  await V.conta;
  assert.deepEqual(eventos.filter(e => e.type === 'turn.done').map(e => e.turn.transcript), [frase, 'Tudo bem?']);
});

test('9 - a resposta que começa antes da confirmação sai assim que Joel retoma', t => {
  const { V, ouvir, liberar, porNoCanal, passar } = painel(t);
  ouvir(inicio('u'), fim('u', 'Silêncio!'));
  liberar();
  passar(80);
  ouvir(inicio('v'), fim('v', 'Tudo bem?'), inicio('a', 'assistant'));
  porNoCanal('lune', { type: 'escuta.fim', id: 'fala-1' });
  assert.equal(V.audio.muted, true);
  liberar();
  passar(40);
  assert.equal(V.audio.muted, false);
  ouvir(fim('a', 'Tudo bem!', 'assistant'));
  passar(400);
  assert.equal(V.som, null);
});

test('a resposta adiantada a um eco continua muda e não prende a próxima', async t => {
  const { V, ouvir, liberar, porNoCanal, passar, eventos } = painel(t);
  ouvir(inicio('u'), fim('u', 'Silêncio!'));
  liberar();
  passar(80);
  ouvir(inicio('v'), fim('v', 'Eco da caixa'), { type: 'turn.created', turn: { id: 'a', role: 'assistant', transcript: 'Eco' } });
  porNoCanal('lune', { type: 'escuta.fim', id: V.ouvindo, calado: true });
  assert.equal(V.audio.muted, true);
  assert.equal(V.quieto, true);
  ouvir(fim('a', 'Eco', 'assistant'), inicio('w'), fim('w', 'Voltou?'));
  liberar();
  passar(40);
  ouvir(inicio('b', 'assistant'));
  assert.equal(V.audio.muted, false);
  await V.conta;
  assert.ok(!eventos.some(e => e.turn?.transcript === 'Eco'));
});

test('10 - a fala de Joel libera o aviso em silêncio sem decidir o cartão nem pedir repetição', async t => {
  const decisoes: string[] = [];
  let pendente = false;
  const { voz, enviar } = await ligar(t, { ouvirCartao: () => pendente ? async texto => {
    decisoes.push(texto); return { texto: '', calado: true };
  } : undefined });
  const { V, ouvir, eventos, porNoCanal, passar, enviados } = painel(t);
  let desde = 0;
  async function atualizar() {
    await V.conta;
    enviar(...eventos.splice(0));
    await new Promise<void>(ok => setImmediate(ok));
    for (const { n, e } of voz.canalDesde(desde)) {
      desde = n;
      if (e.channel !== 'commentary') porNoCanal('lune', { ...e, texto: (e.content as { text: string }[])?.[0]?.text });
    }
  }
  ouvir(inicio('u'), fim('u', 'Silêncio!'));
  await atualizar();
  pendente = true;
  V.pedidos = [{ id: 'cartao' }];
  const aviso = voz.dizer('Posso abrir?');
  await atualizar();
  await atualizar();
  ouvir(inicio('eco'), fim('eco', 'Posso abrir?'));
  await atualizar();
  assert.equal(V.quieto, true);
  passar(9000);
  assert.deepEqual(enviados, []);
  ouvir(inicio('v'), fim('v', 'Pode falar'));
  await atualizar();
  assert.equal(V.quieto, false);
  assert.equal(enviados.length, 1);
  assert.match(enviados[0]!, /Posso abrir/);
  passar(40);
  ouvir(inicio('a', 'assistant'));
  assert.equal(V.audio.muted, false);
  passar(100);
  ouvir(fim('a', 'Posso abrir?', 'assistant'));
  await atualizar();
  assert.equal(await aviso, true);
  passar(2000);
  assert.equal(enviados.length, 1);
  assert.deepEqual(decisoes, []);
  ouvir(inicio('w'), fim('w', 'sim'));
  await atualizar();
  assert.deepEqual(decisoes, ['sim']);
});

test('ruído e eco não liberam a tarefa guardada durante o silêncio', t => {
  const { V, ouvir, liberar, resultado, enviados, porNoCanal, passar } = painel(t);
  ouvir(inicio('u'), fim('u', 'Silêncio!'));
  liberar();
  resultado('Pronto');
  for (const trecho of ['', '...', 'Este texto veio da caixa']) {
    ouvir(inicio(trecho || 'vazio'), fim(trecho || 'vazio', trecho));
    porNoCanal('lune', { type: 'escuta.fim', id: V.ouvindo, calado: true });
    passar(2000);
    assert.deepEqual(enviados, []);
  }
  ouvir(inicio('v'), fim('v', 'Lune'));
  liberar();
  passar(1600);
  assert.deepEqual(enviados, ['Pronto']);
});

test('papo na fila perde a vez quando Joel continua, mas a tarefa passa', async t => {
  const { V, ouvir, liberar, resultado, porNoCanal, enviados, eventos, passar } = painel(t);
  ouvir(inicio('u'), fim('u', 'Uma ideia'));
  liberar();
  porNoCanal('lune', { channel: 'speakable', texto: 'Opinião', turnoPapo: 'fala-1' });
  ouvir(inicio('v'), fim('v', 'Mais uma coisa'));
  liberar();
  resultado('Achei a oferta');
  passar(1600);
  await V.conta;
  assert.deepEqual(enviados, ['Achei a oferta']);
  assert.ok(eventos.some(e => e.type === 'som.aguardando' && e.descartar));
});

test('a transcrição guarda a conversa e troca o parcial da pessoa certa', t => {
  const { V, porFala } = painel(t);
  const falas = () => JSON.parse(JSON.stringify(V.legenda.map((x: any) => [x.quem, x.texto, !!x.parcial])));
  porFala('voce', 'Oi, tudo', true);
  porFala('lune', 'Tudo e você', true);
  porFala('voce', 'Oi, tudo bem?');
  assert.deepEqual(falas(), [['voce', 'Oi, tudo bem?', false], ['lune', 'Tudo e você', true]]);
  porFala('lune', 'Agora outra', true);
  porFala('lune', 'Tudo, e você?');
  porFala('lune', 'Agora outra coisa.');
  assert.deepEqual(falas().slice(1), [['lune', 'Tudo, e você?', false], ['lune', 'Agora outra coisa.', false]]);
  for (let i = 0; i < 200; i++) porFala('voce', `fala ${i}`);
  assert.equal(V.legenda.length, 150);
});

test('idioma asiático vira leitura em letras latinas; português fica igual', () => {
  for (const [original, lido] of [['안녕하세요', 'annyeonghaseyo'], ['감사합니다', 'gamsahamnida'], ['신라', 'silla'], ['같이', 'gachi'], ['좋아요', 'joayo'],
    ['Diz 사랑해, tá?', 'Diz saranghae, tá?'], ['こんにちは。', 'konnichiwa.'], ['ラーメン', 'raamen'], ['Só português, viu?', 'Só português, viu?']]) assert.equal(rapida(original), lido);
  assert.equal(temAsiatico('ação e coração'), false);
  assert.equal(precisaDeLeitura('안녕'), false);
  assert.equal(precisaDeLeitura('你好'), true);
});

test('parciais curtos do mesmo bot fecham pelo turno e pela sessão', async t => {
  const { voz, enviar } = await ligar(t);
  const { V, ouvir, porFala } = painel(t);
  for (const [id, text] of [['a', 'Primeira'], ['b', 'Segunda']] as const) {
    ouvir(inicio(id, 'assistant'), { type: 'output_transcript.added', item: { text } }, fim(id, text + ' completa', 'assistant'));
    enviar(fim(id, text + ' completa', 'assistant'));
  }
  porFala('lune', 'Outra', true, 'a', 'outra');
  for (const e of voz.eventosDesde(0)) if (e.tipo === 'transcricao') {
    assert.equal(e.sessao, voz.sessaoId);
    porFala('lune', e.texto, false, e.turno, 'lune');
  }
  assert.equal(V.legenda.map((x: any) => x.texto).join('|'), 'Primeira completa|Segunda completa|Outra');
});

for (const frase of ['Vou conferir', 'Bora!']) test('a frase antes de delegar não consome o pedido: ' + frase, async t => {
  const { V, ouvir, liberar, eventos } = painel(t);
  ouvir(inicio('u'), fim('u', 'Confira as vendas'));
  liberar();
  const pedido = entrega('u', 'Confira as vendas');
  ouvir(inicio('a', 'assistant'));
  t.mock.timers.tick(100);
  ouvir(fim('a', frase, 'assistant'));
  t.mock.timers.tick(400);
  ouvir(pedido, pedido);
  await V.conta;
  assert.deepEqual(eventos.filter(e => e.item).map(e => e.item.turn_id), ['fala-1']);
});

test('papo já respondido chega com a resposta dada, e o pedido seguinte chega limpo', async t => {
  const { V, ouvir, liberar, eventos, passar } = painel(t);
  ouvir(inicio('u'), fim('u', 'Tudo bem?'));
  liberar();
  ouvir({ type: 'turn.created', turn: { id: 'a', role: 'assistant' } });
  passar(100);
  ouvir(fim('a', 'Tudo.', 'assistant'));
  passar(400);
  ouvir(entrega('u', 'Tudo bem?'), inicio('v'), fim('v', 'Confira o preço'), entrega('v', 'Confira o preço'));
  await V.conta;
  assert.deepEqual(eventos.filter(e => e.item).map(e => [e.item.turn_id, e.item.jaDisse]), [['fala-1', 'Tudo.'], ['fala-2', undefined]]);
});
