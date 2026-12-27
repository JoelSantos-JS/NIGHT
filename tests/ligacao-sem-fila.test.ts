import assert from 'node:assert/strict';
import { after, before, test, type TestContext } from 'node:test';
import { CallComBots, conversaDaEquipe, gravarPapo } from '../src/app/call.ts';
import { VozAoVivo } from '../src/app/voz-ao-vivo.ts';
import { ficha, fim, montarCasa, usou, type Roteiro } from './casa-ajuda.ts';

const bot = 'dr-night';
let c: Awaited<ReturnType<typeof montarCasa>>;
let roteiro: Roteiro;
let canal: string;
before(async () => {
  c = await montarCasa((x) => roteiro(x), [ficha(bot, { comanda: true })]);
  canal = (await c.fazer('grupo-novo', { nome: 'Ligação', bots: [bot] })).id;
});
after(async () => { await c.fechar(); });

function ligarComTurno() {
  const voz = new VozAoVivo({ pedir: async () => ({ texto: '' }) });
  const responder = conversaDaEquipe(c.casa);
  const falas: string[] = [];
  const call = new CallComBots({
    bot: () => ({ nome: bot, titulo: bot, voz: 'marin', personalidade: null }), bots: () => [],
    principal: voz, lead: bot, novaVoz: () => voz, livre: true, filaUnica: true,
    abrir: async () => ({ canal, desde: 1 }), acabou: () => {},
    gravar: gravarPapo(c.casa),
    responder: (id, texto, quem, presentes, falar, controle) =>
      responder(id, texto, quem, presentes, (nome, fala) => { falas.push(fala); falar(nome, fala); }, controle),
  });
  const pedir = call.opcoesLivres(bot).pedir!;
  return { call, pedir, falas };
}

test('ao desligar o cartão continua pendente e a decisão chega à conversa sem áudio', async () => {
  const { call, pedir, falas } = ligarComTurno();
  roteiro = async ({ porta }) => {
    await porta.usar('painel_fazer', { acao: 'bot-apagar', dados: { bot: 'auxiliar' } });
    return fim('Decisão recebida.');
  };
  const pedido = pedir('Confira a exclusão', false, undefined, false, { turno: 'cartao', soSilencio: false });
  const cartao = await c.ate(() => c.casa.aprovacoes.doBot(bot)[0]);
  try {
    await call.encerrar();
    assert.equal(c.casa.aprovacoes.pedido(cartao.id), cartao);
    await c.casa.aprovacoes.decidir(cartao.id, false);
    await (await pedido).depois;
    assert.equal((await c.casa.store.mensagens(canal)).at(-1)?.texto, 'Decisão recebida.');
    assert.deepEqual(falas, []);
  } finally { await c.casa.aprovacoes.decidir(cartao.id, false); await call.encerrar(); }
});

test('desligar pelo caminho real termina por escrito o pedido em curso, o da fila e o acréscimo', async () => {
  const { call, pedir, falas } = ligarComTurno();
  const liberar = Promise.withResolvers<void>();
  const pedidos: string[] = [];
  roteiro = async ({ pedido }) => { pedidos.push(pedido); await liberar.promise; return fim('Entrega ' + pedidos.length); };
  const desde = (await c.casa.store.mensagens(canal)).at(-1)?.seq ?? 0;
  const primeiro = pedir('Monte o relatório de vendas', false, undefined, true, { turno: 'relatorio', soSilencio: false });
  await c.ate(() => pedidos.length);
  const segundo = pedir('Compare os dois fornecedores', false, undefined, true, { turno: 'fornecedor', soSilencio: false });
  await c.ate(async () => (await c.casa.store.emEstado('fila', bot)).length);
  await pedir('Inclua novembro', false, undefined, false, { turno: 'relatorio', soSilencio: false });
  await call.encerrar();
  liberar.resolve();
  await Promise.all([(await primeiro).depois, (await segundo).depois]);
  const novas = (await c.casa.store.mensagens(canal)).filter(m => m.seq > desde);
  for (const parte of ['Monte o relatório', 'Compare os dois', 'Inclua novembro']) assert.equal(pedidos.filter(p => p.includes(parte)).length > 0, true, parte);
  assert.equal(novas.filter(m => m.autor === bot && m.estado === 'feita' && m.texto.startsWith('Entrega')).length, pedidos.length);
  assert.equal(novas.filter(m => m.estado === 'fila' || m.estado === 'trabalhando').length, 0);
});

test('a ferramenta entrega o complemento uma vez ao bot da ligação, sem outra execução', async () => {
  const { call, pedir } = ligarComTurno();
  const origem = { turno: 'churrasco', soSilencio: false };
  const liberar = Promise.withResolvers<void>();
  const notas: string[] = [];
  let rodadas = 0;
  roteiro = async ({ porta }) => {
    rodadas++;
    await liberar.promise;
    for (let i = 0; i < 2; i++) notas.push((await porta.usar('ligacao', { acao: 'ver' })).texto);
    return fim('A página está aberta.');
  };
  const principal = pedir('Procure churrasco na Wikipedia', false, undefined, true, origem);
  try {
    await c.ate(() => rodadas);
    const complemento = 'Use a extensão e só me fale no final';
    const r = await pedir(complemento, false, undefined, false, origem);
    assert.equal(r.calado, true);
    liberar.resolve();
    await (await principal).depois;
    assert.equal(rodadas, 1);
    assert.match(notas[0]!, /mesma fala/);
    assert.ok(notas[0]!.includes(complemento));
    assert.ok(!notas[1]!.includes(complemento));
    assert.equal((await c.casa.store.mensagens(canal)).filter(m => m.texto === complemento).length, 1);
  } finally { liberar.resolve(); await call.encerrar(); }
});

test('dois trechos no mesmo lote entram no pedido antes de o bot começar', async () => {
  const { call, pedir, falas } = ligarComTurno();
  const origem = { turno: 'lote', soSilencio: false };
  const pedidos: string[] = [];
  roteiro = ({ pedido }) => { pedidos.push(pedido); return fim('Foram duas vendas e dez visitas.'); };
  try {
    const primeira = pedir('Quantas vendas?', false, undefined, false, origem);
    await pedir('E quantas visitas?', false, undefined, false, origem);
    await (await primeira).depois;
    assert.equal(pedidos.length, 1);
    assert.match(pedidos[0]!, /Quantas vendas\?[\s\S]*mesma fala[\s\S]*E quantas visitas\?/);
    assert.deepEqual(falas, ['Foram duas vendas e dez visitas.']);
  } finally { await call.encerrar(); }
});

test('sem ferramenta restante, a marca de resposta nova não aparece no chat nem na voz', async () => {
  const { call, pedir, falas } = ligarComTurno();
  const origem = { turno: 'precos', soSilencio: false };
  const liberar = Promise.withResolvers<void>();
  const pedidos: string[] = [];
  roteiro = async ({ pedido }) => {
    pedidos.push(pedido);
    await liberar.promise;
    return fim(pedidos.length === 1 ? 'Custa cinco reais.' : '[RESPOSTA] O frete custa três reais.');
  };
  try {
    const primeira = pedir('Quanto custa o produto?', false, undefined, false, origem);
    await c.ate(() => pedidos.length);
    await pedir('E o frete?', false, undefined, false, origem);
    liberar.resolve();
    await (await primeira).depois;
    assert.equal(pedidos.length, 2);
    assert.match(pedidos[1]!, /mesma fala/);
    assert.deepEqual(falas, ['Custa cinco reais.', 'O frete custa três reais.']);
    assert.equal((await c.casa.store.mensagens(canal)).at(-1)?.texto, falas[1]);
  } finally { liberar.resolve(); await call.encerrar(); }
});

function demorar(t: TestContext, sair: (linha: string) => void) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try { sair(usou('tela_ver', {})); t.mock.timers.tick(15_000); }
  finally { t.mock.timers.reset(); }
}

test('uma rodada para as falas em espera, sem resposta vazia na ponte', { timeout: 15000 }, async () => {
  const voz = new VozAoVivo({ pedir: async () => ({ texto: '' }) });
  const call = new CallComBots({
    bot: () => null, bots: () => [], principal: voz, lead: bot, novaVoz: () => voz,
    abrir: async () => ({ canal, desde: 1 }), acabou: () => {},
    responder: (id, texto, quem, _, falar, controle) => c.casa.falarNaCall(id, texto, quem, falar, controle),
  });
  const pedidos: string[] = [];
  const preso = Promise.withResolvers<void>();
  roteiro = async () => {
    pedidos.push(c.casa.conversas.pedidoDele(bot));
    if (pedidos.length === 1) await preso.promise;
    return fim(pedidos.length === 1 ? 'Pronto.' : 'Até mais.');
  };
  try {
    const primeira = call.pedir('Confira o painel');
    await c.ate(() => pedidos.length);
    const segunda = call.pedir('Liga');
    await c.ate(async () => (await c.casa.store.emEstado('fila', bot)).length);
    const terceira = await call.pedir('Desliga');
    assert.equal(terceira.calado, true);
    assert.equal(await terceira.depois, '');
    preso.resolve();
    assert.equal((await primeira).texto, 'Pronto.');
    assert.equal((await segunda).texto, 'Até mais.');
    assert.deepEqual(pedidos, ['Confira o painel', 'Liga\nDesliga']);
    assert.match(c.chamadas.at(-1)!.pedido, /última vale mais.*ligar ou desligar/);
  } finally { preso.resolve(); await call.encerrar(); }
});

for (const destino of ['voz', 'conversa', 'cancelado']) test('ferramenta lenta, resultado ' + destino, async (t) => {
  const ligacao = new AbortController();
  const controle = { aberta: () => !ligacao.signal.aborted, sinal: ligacao.signal, presentes: () => [bot], mexer: async () => '' };
  const ouvi: string[] = [];
  const falar = (s: string) => c.casa.falarNaCall(canal, s, [bot], (_, x) => ouvi.push(x), controle);
  const preso = Promise.withResolvers<void>();
  const pedidos: string[] = [];
  let sinalLento: AbortSignal | undefined;
  let contexto = '';
  let parada = '';
  roteiro = async ({ pedido, sinal, sair, porta }) => {
    pedidos.push(c.casa.conversas.pedidoDele(bot));
    if (pedidos.length === 1) {
      sinalLento = sinal;
      demorar(t, sair);
      await preso.promise;
      return fim('Carregou.');
    }
    contexto = pedido;
    if (destino === 'cancelado') {
      const id = (await c.casa.store.emEstado('trabalhando', bot))[0]!.id;
      parada = (await porta.usar('parar', { bots: [bot], id })).texto;
      return fim('Parei.');
    }
    return fim('Estou vendo.');
  };
  const entregas = async () => (await c.casa.store.mensagens(canal)).filter((m) => m.texto === 'Carregou.').length;
  const anteriores = await entregas();
  const primeira = falar('Veja se carregou');
  try {
    await c.ate(() => sinalLento);
    const nova = destino === 'cancelado' ? 'Já resolvi, pode largar aquilo' : 'E aí?';
    const segunda = falar(nova);
    await c.ate(() => ouvi.length);
    await segunda;
    assert.match(contexto, /Em andamento há .*Veja se carregou/);
    assert.deepEqual(pedidos, ['Veja se carregou', nova]);
    if (destino === 'conversa') ligacao.abort();
    if (destino === 'cancelado') assert.match(parada, /Parou/);
    assert.equal(sinalLento!.aborted, destino === 'cancelado');
  } finally { preso.resolve(); await primeira; }
  assert.deepEqual(ouvi, destino === 'cancelado' ? ['Parei.'] : destino === 'voz' ? ['Estou vendo.', 'Carregou.'] : ['Estou vendo.']);
  assert.equal(await entregas() - anteriores, destino === 'cancelado' ? 0 : 1);
});

test('desistir de um dos dois trabalhos preserva o outro e a fala atual', async (t) => {
  const sinais: AbortSignal[] = [];
  const preso = Promise.withResolvers<void>();
  const ouvi: string[] = [];
  const controle = { aberta: () => true, sinal: new AbortController().signal, presentes: () => [bot], mexer: async () => '' };
  const falar = (s: string) => c.casa.falarNaCall(canal, s, [bot], (_, x) => ouvi.push(x), controle);
  roteiro = async ({ sinal, sair, porta }) => {
    sinais.push(sinal);
    const pedido = c.casa.conversas.pedidoDele(bot);
    if (sinais.length <= 2) {
      demorar(t, sair);
      await preso.promise;
      return fim(pedido);
    }
    const id = (await c.casa.store.emEstado('trabalhando', bot))[1]!.id;
    await porta.usar('parar', { bots: [bot], id });
    return fim('Só a primeira.');
  };
  const primeira = falar('Pesquisa A');
  await c.ate(() => sinais.length);
  const segunda = falar('Pesquisa B');
  try {
    await c.ate(() => sinais.length === 2);
    await falar('Fica só com a primeira');
    assert.deepEqual(sinais.map((s) => s.aborted), [false, true, false]);
  } finally { preso.resolve(); await Promise.all([primeira, segunda]); }
  assert.deepEqual(ouvi, ['Só a primeira.', 'Pesquisa A']);
});
