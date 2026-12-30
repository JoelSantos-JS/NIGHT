import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { CallComBots, conversaDaEquipe, gravarPapo, type DepsDaCall } from '../src/app/call.ts';
import { ficha, fim, montarCasa } from './casa-ajuda.ts';
import { VozAoVivo } from '../src/app/voz-ao-vivo.ts';
import { VozDireta } from '../src/app/voz-direta.ts';

const lead = 'dr-night';
const fichas = [lead, 'marketing', 'produto'].map(nome => ({ nome, titulo: 'Função de ' + nome, personalidade: 'Bem direta', voz: 'marin' }));
const ciclo = () => new Promise<void>(ok => setImmediate(ok));

async function ligar(t: TestContext, extra: Partial<DepsDaCall> = {}) {
  const regras: string[] = [], rodadas: string[] = [];
  const criar = () => new VozAoVivo({
    criarCliente: () => new VozDireta({ abrirVoz: async (_, regra, voz) => {
      regras.push(regra);
      return { sdp: 'v=0', voz };
    } }),
    pedir: async () => { throw Error('Caiu na ponte'); },
    ehParar: texto => texto === 'Silêncio!',
  });
  const principal = criar();
  const call = new CallComBots({
    principal, lead, novaVoz: criar, bot: nome => fichas.find(b => b.nome === nome) ?? null,
    bots: () => fichas, livre: true, filaUnica: true, abrir: async () => ({ canal: 'teste', desde: 1 }),
    responder: async (_, texto, bots, __, falar, controle) => {
      rodadas.push(bots.join() + '/' + texto);
      if (rodadas.length === 1) await controle.mexer({ acao: 'trazer', bots: ['marketing', 'produto'] });
      else falar(bots[0]!, 'Achei o dado.');
    },
    acabou() {}, ...extra,
  });
  t.after(async () => { await call.encerrar(); await principal.pararTudo(); });
  const { sessionId } = await principal.iniciar('v=0', { ...call.opcoesLivres(lead), historico: extra.historico });
  let n = 0;
  function canal(id: string) {
    const enviar = (...eventos: Record<string, unknown>[]) => id === sessionId ? principal.receberCanal(id, eventos) : call.receberCanal(id, eventos);
    const dizer = async (texto: string, entregar = false, role = 'user', papo = true) => {
      const turn = { id: String(++n), role, papo };
      enviar({ type: 'turn.created', turn });
      enviar({ type: 'turn.done', turn: { ...turn, transcript: texto } });
      if (entregar) enviar({ type: 'delegation.created', item: { id: 'd' + n, user_bidi_turn_id: turn.id, content: [{ text: texto }] } });
      await ciclo();
    };
    const recados = () => [...principal.canalDesde(0), ...call.canalDesde(0)].filter(c => c.s === id && c.e.channel)
      .map(c => [c.e.channel, (c.e.content as { text: string }[])[0]!.text].join('/')).join('').replaceAll('\n', ' ').replaceAll('commentary/', '');
    return { enviar, dizer, recados, responder: (texto: string) => dizer(texto, false, 'assistant') };
  }
  const abrir = async (bot: string) => {
    const voz = canal((await call.abrirFalante(bot, 'v=0')).sessionId);
    voz.enviar({ type: 'canal.aberto' });
    return voz;
  };
  return { call, principal, lune: canal(sessionId), abrir, regras, rodadas };
}

test('após reinício o convidado recebe uma vez a pergunta nova passada pelo líder', async t => {
  const { call, lune, abrir, rodadas } = await ligar(t, { historico: 'pedido antigo', comecaCom: ['produto'] });
  call.comecar();
  const produto = await abrir('produto');
  const pergunta = 'Produto, confira o preço';
  await lune.dizer(pergunta, true);
  assert.match(produto.recados(), /confira o preço/);
  for (const id of ['a', 'b']) produto.enviar({ type: 'delegation.created', item: { id, content: [{ text: 'pedido antigo' }] } });
  await ciclo();
  assert.deepEqual(rodadas, ['produto/' + pergunta]);
});

test('ligação do Joel com Marketing, da entrada à resposta sem repetir o nome', async t => {
  const { call, principal, lune, abrir, regras, rodadas } = await ligar(t);
  const convite = 'Traz o agente do marketing pra cá pra gente conversar';
  await lune.dizer(convite, true);
  const produto = await abrir('produto');
  const marketing = await abrir('marketing');
  assert.match(regras.at(-1)!, /Função de marketing[\s\S]*Bem direta[\s\S]*Você é essa pessoa, não um assistente/);
  assert.match(marketing.recados(), /Joel.*Traz o agente.*speakable.*direto no assunto.*sem se apresentar/);
  assert.doesNotMatch(produto.recados(), /speakable/);
  await marketing.responder('Oi, vamos falar da campanha.');
  await marketing.dizer('E aí, marketing');
  await marketing.responder('Estou aqui.');
  const pergunta = 'Como eu posso melhorar o primeiro criativo da campanha sem perder a ideia da oferta?';
  await marketing.dizer(pergunta);
  await lune.responder('Não devia falar');
  await marketing.responder('Comece pelo resultado.');
  assert.deepEqual(rodadas, [lead + '/' + convite]);
  const falas = principal.eventosDesde(0).filter(e => e.tipo === 'transcricao');
  assert.deepEqual(falas.slice(-2).map(e => [e.quem, e.texto]), [[undefined, pergunta], ['marketing', 'Comece pelo resultado.']]);
  await marketing.dizer('Dr. Lune, sua opinião?', true);
  assert.match(lune.recados(), /Marketing.*Comece pelo resultado.*speakable.*[Rr]esponda/);
  await lune.dizer('Essa pergunta é pra ela. Você fica calado');
  await lune.dizer('A pergunta está aí já, é só ela responder');
  await call.mexer({ acao: 'passar', bots: ['marketing'] });
  assert.match(marketing.recados(), /primeiro criativo.*Essa pergunta.*A pergunta está.*speakable.*[Rr]esponda/);
  await marketing.responder('Mostre primeiro o resultado.');
  await marketing.dizer('Veja o número de vendas', true);
  assert.deepEqual(rodadas.slice(1), ['marketing/Veja o número de vendas']);
  assert.match(marketing.recados(), /speakable.*Achei o dado/);
  assert.doesNotMatch(lune.recados(), /Achei o dado/);
  await marketing.dizer('Achei o dado.', false, 'assistant', false);
  await marketing.dizer('Silêncio!');
  await marketing.dizer('Como fica agora?');
  marketing.enviar({ type: 'session.closed' });
  assert.match(lune.recados(), /Como fica agora.*speakable/);
  assert.equal(principal.eventosDesde(0).filter(e => e.tipo === 'palavra').at(-1)?.bot, lead);
});

test('trazer quem já está passa a palavra, e a entrega de fundo é contada por quem fala', async t => {
  let entregar!: (texto: string) => void;
  const { call, lune, abrir } = await ligar(t, {
    responder: async (_, texto, __, ___, ____, controle) => {
      entregar ??= controle.resultado!;
      if (texto.startsWith('Traz')) await controle.mexer({ acao: 'trazer', bots: ['marketing'] });
    },
  });
  await call.mexer({ acao: 'trazer', bots: ['marketing'] });
  const marketing = await abrir('marketing');
  await marketing.responder('Oi, Joel.');
  await call.mexer({ acao: 'passar', bots: [lead] });
  await lune.responder('Estou aqui.');
  assert.doesNotMatch(marketing.recados(), /Se ele só chamou você/);
  await lune.dizer('Traz a marketing pra cá', true);
  assert.match(marketing.recados(), /speakable.*Se ele só chamou você/);
  await marketing.responder('Tô aqui, Joel.');
  // Pediram de novo a quem já está com a palavra: quem atendeu não fala por cima.
  assert.doesNotMatch(marketing.recados(), /terminou:/);
  await call.mexer({ acao: 'trazer', bots: [lead] });
  assert.match(lune.recados(), /speakable.*Se ele só chamou você/);
  t.mock.timers.reset();
  entregar('Produto entregou:\n# Panela & Prosa\n\n## Sumário\n1. Cuscuz');
  for (let i = 0; i < 40 && !/Cuscuz/.test(lune.recados()); i++) await new Promise(ok => setTimeout(ok, 50));
  const recados = lune.recados();
  assert.match(recados, /speakable.*Conte em uma frase.*Panela & Prosa.*Cuscuz/);
  assert.doesNotMatch(recados, /exatamente isto e nada mais: Produto/);
});

test('a pergunta ditada chega com instrução de busca e procurar recupera histórico e memória na ligação', async t => {
  let achados = '';
  const c = await montarCasa(async ({ porta }) => {
    achados = (await porta.usar('procurar', { texto: 'padaria' })).texto;
    return fim('Encontrei a conversa e a decisão.');
  }, [ficha(lead, { comanda: true }), ficha('produto')]);
  const canal = 'bot:' + lead;
  const { call, lune } = await ligar(t, {
    abrir: async () => ({ canal, desde: 1 }), gravar: gravarPapo(c.casa), responder: conversaDaEquipe(c.casa),
  });
  c.casa.ligacao = { canal, aberta: () => [lead], mexer: p => call.mexer(p) };
  try {
    await c.casa.conversas.dizer('bot:produto', 'voce', 'Na padaria a ideia era economizar tempo na abertura.');
    await c.casa.store.lembrar({ bot: lead, texto: 'Na padaria Joel assume as perguntas importantes.', origem: 'teste' });
    await lune.dizer('Lembra do tema de ontem? Que era a padaria', true);
    await c.ate(() => achados);
    assert.match(c.chamadas[0]!.pedido, /procurar.*histórico.*memória/i);
    assert.match(c.chamadas[0]!.sistema, /já conversaram.*procurar/i);
    assert.match(achados, /economizar tempo na abertura/);
    assert.match(achados, /assume as perguntas importantes/);
  } finally { await call.desligarPeloPainel(); await c.fechar(); }
});

test('a porta oferece e entrega as posições da roda', async t => {
  let ferramentas: { name: string; inputSchema: { properties: Record<string, unknown> } }[] = [];
  let pedido = '', resposta = '';
  const c = await montarCasa(async ({ porta, pedido: texto }) => {
    pedido = texto;
    ferramentas = (await porta.pedir('tools/list')).result.tools;
    resposta = (await porta.usar('ligacao', { acao: 'roda', bots: [lead, 'produto'], fala: 'Proposta',
      posicoes: { [lead]: 'contra', produto: 'a favor' } })).texto;
    return fim('-');
  }, [ficha(lead, { comanda: true }), ficha('produto')]);
  const canal = 'bot:' + lead;
  const { call, lune, abrir } = await ligar(t, {
    abrir: async () => ({ canal, desde: 1 }), gravar: gravarPapo(c.casa), responder: conversaDaEquipe(c.casa),
  });
  c.casa.ligacao = { canal, aberta: () => [lead, ...call.convidados], mexer: p => call.mexer(p) };
  try {
    await lune.dizer('Discutam com um a favor e outro contra', true);
    await c.ate(() => resposta);
    assert.match(resposta, /Roda iniciada/);
    const produto = await abrir('produto');
    await c.ate(() => produto.recados().includes('speakable'));
    assert.match(produto.recados(), /Sua posição: a favor/);
    assert.match(pedido, /posicoes/);
    assert.ok(ferramentas.find(f => f.name === 'ligacao')?.inputSchema.properties.posicoes);
  } finally { await call.desligarPeloPainel(); await c.fechar(); }
});

test('trechos da entrega escrita não voltam ao chat e uma resposta curta continua aparecendo', async t => {
  const textos: string[] = [];
  const { call, lune } = await ligar(t, {
    responder: async (_, __, ___, ____, falar) => falar(lead, 'Sim, visitei a exposição de fósseis. A entrada é gratuita.'),
    gravar: async (_, __, autor, texto) => {
      if (autor === lead) textos.push(texto);
      return { autor, texto } as any;
    },
  });
  await lune.dizer('Conhece o museu?', true);
  await lune.dizer('Entendi.');
  await lune.responder('EXPOSIÇÃO de fosseis, a entrada é gratuita!');
  await lune.dizer('Certo.');
  await lune.responder('a entrada.');
  await lune.dizer('É pago ou é gratuita?');
  await lune.responder('É gratuita.');
  await lune.dizer('Abre hoje?');
  await lune.responder('Sim.');
  await lune.responder('Até as cinco.');
  await call.desligarPeloPainel();
  assert.deepEqual(textos, ['É gratuita.', 'Sim.', 'Até as cinco.']);
});

test('a ferramenta passa a pergunta, a gravação junta trechos e mantém a interjeição', async t => {
  const resultados: string[] = [];
  const c = await montarCasa(async ({ porta }) => {
    resultados.push((await porta.usar('ligacao', { acao: 'passar', bots: ['marketing'], fala: 'Qual abertura funciona?' })).texto);
    return fim('-');
  }, [ficha(lead, { comanda: true }), ficha('marketing')]);
  const canal = 'bot:' + lead;
  const { call, lune, abrir } = await ligar(t, {
    abrir: async () => ({ canal, desde: 1 }),
    gravar: gravarPapo(c.casa), responder: conversaDaEquipe(c.casa),
  });
  c.casa.ligacao = { canal, aberta: () => [lead, ...call.convidados], mexer: p => call.mexer(p) };
  try {
    await call.mexer({ acao: 'trazer', bots: ['marketing'] });
    const marketing = await abrir('marketing');
    await marketing.responder('Olá!');
    await marketing.dizer('Quero uma ideia');
    await marketing.dizer('para o anúncio.');
    await marketing.responder('Comece');
    const turn = { id: 'a', role: 'assistant', papo: true };
    marketing.enviar({ type: 'turn.created', turn });
    await marketing.dizer('Isso');
    const ultima = { type: 'turn.done', turn: { ...turn, transcript: 'pelo criativo.' } };
    marketing.enviar(ultima, ultima);
    await marketing.responder('Mostre o benefício.');
    await marketing.dizer('Dr. Lune, o que acha?', true);
    await lune.responder('Quer ouvir outra opinião?');
    await lune.dizer('É com ela', true);
    await c.ate(() => resultados.length);
    assert.match(resultados[0]!, /palavra.*Marketing/);
    assert.match(marketing.recados(), /Qual abertura funciona.*speakable/);
    await marketing.responder('Mostre como o cliente usa.');
    await call.desligarPeloPainel();
    const gravadas = await c.casa.store.mensagens(canal);
    assert.deepEqual(gravadas.filter(m => m.texto && m.texto !== '-').map(m => [m.autor, m.texto]), [
      ['marketing', 'Olá!'], ['voce', 'Quero uma ideia para o anúncio.'],
      ['marketing', 'Comece pelo criativo.'], ['voce', 'Isso'], ['marketing', 'Mostre o benefício.'],
      ['voce', 'Dr. Lune, o que acha?'], [lead, 'Quer ouvir outra opinião?'], ['voce', 'É com ela'],
      ['marketing', 'Mostre como o cliente usa.'],
    ]);
    assert.equal(c.chamadas.length, 1);
  } finally { await call.desligarPeloPainel(); await c.fechar(); }
});

test('sem atividade a voz continua aberta. Se sair, devolve a pergunta ao líder', async t => {
  const { call, lune, abrir } = await ligar(t, { ociosaMs: 10 });
  await call.mexer({ acao: 'trazer', bots: ['marketing'] });
  const marketing = await abrir('marketing');
  await new Promise(ok => setTimeout(ok, 35));
  await marketing.dizer('Quanto tempo você precisa?');
  assert.match(await call.mexer({ acao: 'passar', bots: ['marketing', lead] }), /único/);
  await call.mexer({ acao: 'tirar', bots: ['marketing'] });
  assert.match(lune.recados(), /Quanto tempo você precisa.*speakable/);
  assert.equal(marketing.enviar({ type: 'canal.aberto' }), false);
});

test('um cartão é decidido pela fala do Joel para a convidada. Uma resposta antiga não toca na volta', async t => {
  const decisoes: string[] = [];
  const soltar = Promise.withResolvers<void>();
  const { call, lune, abrir } = await ligar(t, {
    responder: async (_, texto, [bot], __, falar, controle) => {
      assert.equal(bot, 'marketing');
      if (texto === 'Confira o pedido') {
        controle.anunciar!({
          bot, id: 'pedido', aviso: 'Posso seguir?', espera: () => !decisoes.length,
          decidir: async fala => { decisoes.push(fala); return true; },
        });
        await soltar.promise;
        falar(bot, 'Resposta antiga');
      }
    },
  });
  await call.mexer({ acao: 'trazer', bots: ['marketing'] });
  const marketing = await abrir('marketing');
  await marketing.dizer('Confira o pedido', true);
  assert.match(marketing.recados(), /speakable.*Posso seguir/);
  await marketing.dizer('Posso seguir?', false, 'assistant', false);
  await lune.dizer('Não');
  assert.deepEqual(decisoes, []);
  await marketing.dizer('Sim');
  assert.deepEqual(decisoes, ['Sim']);
  await marketing.dizer('Dr. Lune, volte', true);
  await lune.dizer('Marketing, volte', true);
  soltar.resolve();
  await ciclo();
  assert.doesNotMatch(marketing.recados(), /Resposta antiga/);
  assert.doesNotMatch(lune.recados(), /Resposta antiga/);
});

test('painel libera só um microfone e um som, preserva o texto e respeita mudo e cortes', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const js = readFileSync('src/app/tela/voz.js', 'utf8');
  const eventos: any[] = [];
  const { V, abrirCanal, porNoCanal, passarPalavra, microfones } = runInNewContext(
    js.slice(js.indexOf('const V ='), js.indexOf('function aoSom')) +
    '\n({ V, abrirCanal, porNoCanal, passarPalavra, microfones })', {
      setTimeout, clearTimeout, setInterval, clearInterval, performance, faixa() {},
      postar: async (_: string, dados: any) => { eventos.push(...dados.eventos); },
    });
  function abrir(v: any, nome: string) {
    const c = { readyState: 'open', send() {}, onmessage(_: { data: string }) {} };
    const pc = { createDataChannel: () => c };
    Object.assign(v, { sessao: nome, pc, audio: { muted: true } });
    abrirCanal(pc, v, () => nome);
    v.pronto();
    return (e: object) => c.onmessage({ data: JSON.stringify(e) });
  }
  const mic = { enabled: true }, copia = { enabled: false };
  Object.assign(V, { direta: true, livre: true, lead, palavra: lead, mic: { getAudioTracks: () => [mic] } });
  const lune = abrir(V, lead);
  const bot = V.falantes.marketing = { silencio: copia };
  const marketing = abrir(bot, 'marketing');
  passarPalavra('marketing');
  assert.deepEqual([mic.enabled, copia.enabled], [false, true]);
  const turn = { id: 'a', role: 'assistant' };
  lune({ type: 'turn.created', turn });
  marketing({ type: 'turn.created', turn });
  assert.deepEqual([V.audio.muted, V.falantes.marketing.audio.muted], [true, false]);
  marketing({ type: 'output_transcript.added', item: { text: 'Mude o criativo.' } });
  marketing({ type: 'turn.created', turn: { id: 'u', role: 'user' } });
  marketing({ type: 'turn.done', turn: { id: 'u', role: 'user', transcript: 'Isso' } });
  porNoCanal('marketing', { type: 'escuta.fim', id: 'fala-1' });
  assert.equal(V.falantes.marketing.audio.muted, false);
  marketing({ type: 'turn.done', turn: { ...turn, transcript: 'criativo.' } });
  await V.conta;
  assert.equal(eventos.at(-1).turn.transcript, 'Mude o criativo.');
  for (const texto of ['Pera aí!', 'Aguenta', 'Parar']) {
    marketing({ type: 'turn.created', turn: { id: texto, role: 'user' } });
    marketing({ type: 'input_transcript.added', item: { text: texto } });
    marketing({ type: 'turn.done', turn: { id: texto, role: 'user', transcript: texto } });
    assert.equal(V.quieto, true);
    assert.equal(V.falantes.marketing.audio.muted, true);
  }
  marketing({ type: 'turn.created', turn: { id: 'ultima', role: 'user' } });
  marketing({ type: 'input_transcript.added', item: { text: 'E a oferta?' } });
  marketing({ type: 'session.closed' });
  await V.conta;
  assert.equal(eventos.at(-2).turn.transcript, 'E a oferta?');
  assert.equal(eventos.at(-1).type, 'session.closed');
  V.mudo = true;
  microfones();
  passarPalavra(lead);
  assert.deepEqual([mic.enabled, copia.enabled], [false, false]);
  V.mudo = false;
  microfones();
  assert.deepEqual([mic.enabled, copia.enabled], [true, false]);
});

test('falar de alguém no meio da frase não tira a palavra; chamar pelo nome tira', async (t) => {
  const { lune, abrir, rodadas, call } = await ligar(t);
  await lune.dizer('Traz o marketing pra cá', true);
  const marketing = await abrir('marketing');
  const antes = lune.recados();
  await marketing.dizer('Então, eu estou discutindo com o doutor Lune aqui. Acha a página que a gente viu', true);
  assert.match(rodadas.at(-1)!, /^marketing\//);
  assert.equal(lune.recados(), antes);
  await marketing.dizer('Boa ideia. E você, doutor Lune, o que acha?', true);
  assert.equal(rodadas.filter((r) => r.startsWith(lead)).length, 1);
  assert.match(lune.recados().slice(antes.length), /discutindo.*speakable/);
  assert.match(await call.mexer({ acao: 'ver' }), /Com a palavra: Dr/);
});

test('ligação aberta para um grupo começa com quem atende', async (t) => {
  const { call } = await ligar(t, { comecaCom: ['marketing', 'produto'] });
  call.comecar();
  assert.match(await call.mexer({ acao: 'ver' }), /Com a palavra: Dr/);
});
