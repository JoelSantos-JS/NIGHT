import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setTimeout as esperar } from 'node:timers/promises';
import { CallComBots, conversaDaEquipe, type ControleDaLigacao, type DepsDaCall } from '../src/app/call.ts';
import { VozAoVivo } from '../src/app/voz-ao-vivo.ts';
import { VozDireta } from '../src/app/voz-direta.ts';
import { ficha, fim, montarCasa } from './casa-ajuda.ts';

const lead = 'dr-night';
const canal = 'bot:' + lead;
const bots = [lead, 'marketing', 'produto'].map(nome => ficha(nome, { motor: 'codex', comanda: nome === lead }));

async function ligar(t: TestContext, responder: DepsDaCall['responder'], gravar?: DepsDaCall['gravar']) {
  const falas: string[] = [];
  const criar = () => new VozAoVivo({
    criarCliente: () => new VozDireta({ abrirVoz: async (_, __, voz) => ({ sdp: 'v=0', voz }) }),
    pedir: async () => { throw Error('Fora da ligação'); },
  });
  const principal = criar();
  principal.dizer = async texto => { falas.push(lead + '/' + texto); return true; };
  let nova!: VozAoVivo;
  const fichas = bots.map(b => ({ ...b, personalidade: null, genero: 'feminino' as const }));
  const call = new CallComBots({
    lead, principal, livre: true, filaUnica: true, bots: () => fichas,
    bot: nome => fichas.find(b => b.nome === nome) ?? null, novaVoz: () => nova = criar(),
    abrir: async () => ({ canal, desde: 1 }), responder, gravar, acabou() {},
  });
  t.after(async () => { await call.encerrar(); await principal.pararTudo(); });
  await principal.iniciar('v=0', call.opcoesLivres(lead));
  const abrir = async (bot: string) => {
    const { sessionId } = await call.abrirFalante(bot, 'v=0');
    nova.dizer = async texto => { falas.push(bot + '/' + texto); return true; };
    return { voz: nova, enviar: (...eventos: object[]) => call.receberCanal(sessionId, eventos as Record<string, unknown>[]) };
  };
  return { call, abrir, falas };
}

test('1. a ferramenta da rodada que passou a palavra não pode retirar a nova voz', async t => {
  const respostas: string[] = [];
  const c = await montarCasa(async ({ porta }) => {
    for (const acao of ['passar', 'tirar']) respostas.push((await porta.usar('ligacao', { acao, bots: ['marketing'] })).texto);
    return fim('-');
  }, bots);
  t.after(() => c.fechar());
  const { call } = await ligar(t, conversaDaEquipe(c.casa));
  c.casa.ligacao = { canal, aberta: () => [lead, ...call.convidados], mexer: p => call.mexer(p) };
  await call.mexer({ acao: 'trazer', bots: ['marketing'] });
  await call.mexer({ acao: 'passar', bots: [lead] });
  await call.pedir('Passe para a convidada');
  assert.match(respostas[0]!, /palavra.*Marketing/);
  assert.match(respostas[1]!, /terminou|interrompida/);
  assert.deepEqual(call.convidados, ['marketing']);
});

test('3. Produto anuncia a resposta de Marketing uma vez e respeita o corte', async t => {
  const pronto = Promise.withResolvers<void>();
  const { call, abrir, falas } = await ligar(t, async (_, __, ___, ____, falar, controle) => {
    await pronto.promise;
    falar('marketing', 'Foram dez vendas.');
    falar('marketing', 'Outra resposta.');
  });
  await call.mexer({ acao: 'trazer', bots: ['marketing', 'produto'] });
  (await abrir('marketing')).enviar({ type: 'canal.aberto' });
  (await abrir('produto')).enviar({ type: 'canal.aberto' });
  const pedido = await call.pedir('Veja a campanha');
  await call.mexer({ acao: 'passar', bots: ['produto'] });
  pronto.resolve();
  await pedido.depois;
  await esperar(220);
  assert.deepEqual(falas, ['produto/A Marketing terminou: Foram dez vendas.']);
  call.interromper();
  await esperar(180);
  assert.equal(falas.length, 1);
});

test('4. entregas esperam o canal e seguem em ordem mesmo se o primeiro áudio não começar', async t => {
  let entregar!: (texto: string) => void;
  const { call, abrir, falas } = await ligar(t, async (_, __, ___, ____, _____, controle) => { entregar = controle.resultado!; });
  await call.pedir('Veja os números');
  await call.mexer({ acao: 'trazer', bots: ['marketing', 'produto'] });
  entregar('Primeiro');
  entregar('Segundo');
  const m = await abrir('marketing');
  await esperar(180);
  assert.equal(falas.length, 0);
  await call.mexer({ acao: 'passar', bots: ['produto'] });
  m.enviar({ type: 'canal.aberto' });
  const p = await abrir('produto');
  let tentativas = 0;
  p.voz.dizer = async texto => {
    if (++tentativas === 1) return false;
    falas.push(texto);
    return true;
  };
  await esperar(180);
  assert.equal(tentativas, 0);
  p.enviar({ type: 'canal.aberto' });
  await esperar(700);
  assert.deepEqual(falas, ['Primeiro', 'Segundo']);
  assert.equal(tentativas, 3);
});

test('4b. o Joel fala outra coisa por cima e a entrega do mini agente continua valendo', async t => {
  let entregar!: (texto: string) => void;
  const { call, falas, abrir } = await ligar(t, async (_, __, ___, ____, _____, controle) => { entregar = controle.resultado!; });
  await call.pedir('Escreve três ganchos');
  await call.mexer({ acao: 'trazer', bots: ['marketing'] });
  const m = await abrir('marketing');
  m.voz.dizer = async texto => { falas.push(texto); return true; };
  entregar('Marketing — ganchos prontos');
  call.interromper();
  m.enviar({ type: 'canal.aberto' });
  await esperar(400);
  assert.deepEqual(falas, ['Marketing — ganchos prontos']);
});

test('5. cartão sem decisão libera o áudio dos minis', async t => {
  const fim = Promise.withResolvers<void>();
  const { call, falas } = await ligar(t, async (_, __, ___, ____, _____, controle) => {
    controle.anunciar!({ id: 'a', bot: lead, aviso: 'Posso seguir?', espera: () => true });
    controle.resultado!('Produto terminou.');
    await fim.promise;
  });
  try {
    await call.pedir('Confira o pedido');
    await esperar(300);
    assert.deepEqual(falas, [lead + '/Posso seguir?', lead + '/Produto terminou.']);
  } finally { fim.resolve(); }
});

test('6. delegação sem transcrição própria usa a pergunta e o id originais', async t => {
  const gravadas: string[] = [];
  const pedidos: string[] = [];
  const { call, abrir } = await ligar(t, async (_, texto, __, ___, ____, controle) => {
    pedidos.push(texto, (await controle.mensagem)?.id ?? '', controle.resumo ?? '');
    if (texto === 'Passe a pergunta') await controle.mexer({ acao: 'passar', bots: ['marketing'], fala: 'Vendas' });
  }, async (_, __, ___, texto) => {
    gravadas.push(texto);
    return { id: String(gravadas.length), texto } as Awaited<ReturnType<NonNullable<DepsDaCall['gravar']>>>;
  });
  await call.mexer({ acao: 'trazer', bots: ['marketing'] });
  const m = await abrir('marketing');
  m.enviar({ type: 'canal.aberto' });
  await call.mexer({ acao: 'passar', bots: [lead] });
  const original = 'Marketing, quanto vendi ontem?';
  await call.pedir(original);
  m.enviar({ type: 'delegation.created', item: { id: 'd', content: [{ text: 'Consultar vendas' }] } });
  await esperar(50);
  assert.deepEqual(gravadas, [original]);
  assert.deepEqual(pedidos, [original, '1', 'Consultar vendas']);
  await call.mexer({ acao: 'passar', bots: [lead] });
  await call.pedir('Passe a pergunta');
  m.enviar({ type: 'delegation.created', item: { id: 'd2', content: [{ text: 'Conferir pedidos' }] } });
  await esperar(50);
  assert.deepEqual(gravadas, [original, 'Passe a pergunta']);
  assert.deepEqual(pedidos.slice(-3), ['Passe a pergunta', '2', 'Conferir pedidos']);
});

test('7. prévia do segundo pedido do mesmo agente fica só na conversa dele', async t => {
  const c = await montarCasa(async () => fim('-'), bots);
  t.after(() => c.fechar());
  const conversas = c.casa.conversas;
  const soltos = conversas['soltos'];
  for (const id of ['um', 'dois']) {
    const m = await conversas.dizer(canal, lead, id);
    soltos.set(id, { bot: lead, curso: {
      id: m.id, canal: id, fio: null, pessoaId: null, usou: false, mostras: [],
      falas: [], guardou: [], perguntas: [], mudancas: [], partes: [], aprendeu: [],
      ajuda: [{ id, de: lead, bot: 'produto', objetivo: id, estado: 'trabalhando', desde: m.criadoEm }],
    } });
  }
  try {
    const onde = await conversas.mostrar('produto', 'Prévia', ['produto.txt'], undefined, 'dois');
    assert.equal(onde, 'dois');
    assert.equal(soltos.get('um')!.curso.mostras.length, 0);
    assert.equal(soltos.get('dois')!.curso.mostras.length, 1);
  } finally { soltos.clear(); }
});

test('8. ordem nova do dono solta o agente pausado antes e a voz avisa do que foi recusado', async t => {
  const c = await montarCasa(async () => fim('Vou pedir.\n```night_mandar\n' +
    JSON.stringify(['produto', 'ausente'].map(para => ({ para, objetivo: 'Veja o preço' }))) + '\n```'), bots);
  t.after(() => c.fechar());
  const conversas = c.casa.conversas;
  await conversas.pararOutros(lead, ['produto']);
  const falas: string[] = [];
  const controle: ControleDaLigacao = {
    aberta: () => true, presentes: () => [lead], mexer: async () => '', resultado: texto => falas.push(texto),
  };
  const m = await conversas.dizer(canal, 'voce', 'Confira o preço', { voz: true });
  await conversas.vez(lead, m, '', false, controle);
  await c.ate(() => c.chamadas.length >= 2 && /ausente/.test(falas.join()));
  assert.match(falas.join(' '), /ausente/);
  assert.doesNotMatch(falas.join(' '), /pausado/i);
  assert.equal(conversas.pausado('produto'), false);
});
