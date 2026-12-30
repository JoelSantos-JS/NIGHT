import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import { runInNewContext } from 'node:vm';
import { CallComBots, conversaDaEquipe, gravarPapo, type ControleDaLigacao, type DepsDaCall } from '../src/app/call.ts';
import { soCortaSom } from '../src/bots/intencao.ts';
import { VozAoVivo } from '../src/app/voz-ao-vivo.ts';
import { VozDireta } from '../src/app/voz-direta.ts';
import { PortaDeFerramentas } from '../src/casa/porta-de-ferramentas.ts';

const lead = 'dr-night';
const frases = [
  'Doutor Lune, traz a Marketing pra cá pra gente conversar',
  'Então, eu estava discutindo com o doutor Lune aqui sobre modelar uma página de vendas que o radar trouxe. O que você acha disso',
  'Entendi. E qual seria o primeiro anúncio que você faria',
  'Escreve aí três ganchos curtos de anúncio para um livro de receitas. Com calma — e me avisa quando terminar',
];
const ciclo = () => new Promise<void>(ok => setImmediate(ok));

test('uma fala já gravada no canal direto dispensa outra marca de leitura e consultas ao grupo', async () => {
  let leituras = 0, rodadas = 0;
  const casa = {
    store: { lerCanal: async () => leituras++, canal: () => assert.fail('canal direto') },
    conversas: {
      paradoEm: 0, dizer: async () => ({ criadoEm: new Date().toISOString() }),
      vez: async () => { rodadas++; return { texto: 'Pronto', estado: 'feita' }; },
    },
  } as unknown as Parameters<typeof conversaDaEquipe>[0];
  const canal = 'bot:' + lead;
  const responder = conversaDaEquipe(casa);
  const controle = { aberta: () => true, presentes: () => [lead], mexer: async () => '' };
  const mensagem = gravarPapo(casa)(canal, 1, 'voce', 'Confira');
  await responder(canal, 'Confira', [lead], [lead], () => {}, { ...controle, mensagem });
  assert.equal(leituras, 1);
  await assert.rejects(responder(canal, 'Outro', [lead], [lead], () => {},
    { ...controle, mensagem: Promise.resolve(null) }), /guardar a fala/);
  assert.equal(rodadas, 1);
});

async function ligar(t: TestContext, responder: DepsDaCall['responder']) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const bots = [lead, 'marketing'].map(nome => ({ nome, titulo: nome, personalidade: null, voz: 'marin' }));
  const criar = () => new VozAoVivo({
    ehParar: soCortaSom,
    criarCliente: () => new VozDireta({ abrirVoz: async (_, __, voz) => ({ sdp: 'v=0', voz }) }),
    pedir: async () => { throw Error('Pedido fora da ligação'); },
  });
  const principal = criar();
  const gravadas: string[] = [], enviadas: string[] = [];
  let acabou = false;
  const call = new CallComBots({
    lead, principal, livre: true, filaUnica: true, novaVoz: criar, bots: () => bots,
    bot: nome => bots.find(b => b.nome === nome) ?? null, responder, ehParar: soCortaSom,
    abrir: async () => ({ canal: 'teste', desde: 1 }), acabou() { acabou = true; },
    gravar: async (canal, _, autor, texto) => {
      if (autor === 'voce') gravadas.push(texto);
      return { canal, autor, texto, id: String(gravadas.length), seq: gravadas.length, fio: null,
        estado: 'feita', meta: {}, anexos: [], reacoes: [], criadoEm: new Date().toISOString(), mudouEm: '' };
    },
  });
  t.after(async () => { await call.encerrar(); await principal.pararTudo(); });
  const js = readFileSync('src/app/tela/voz.js', 'utf8');
  const { V, abrirCanal, passarPalavra, porNoCanal } = runInNewContext(
    js.slice(js.indexOf('const V ='), js.indexOf('function aoSom')) +
    '\nfunction faixa() {}\n({ V, abrirCanal, passarPalavra, porNoCanal })', {
      setTimeout, clearTimeout, setInterval, clearInterval, performance, console,
      postar: async (_: string, { sessionId, eventos }: any) =>
        principal.receberCanal(sessionId, eventos) || call.receberCanal(sessionId, eventos),
    });
  Object.assign(V, { lead, palavra: lead, livre: true, direta: true, pelaTranscricao: true, tempos: [] });
  let desde = 0, canal = 0, n = 0;
  async function atualizar(ms = 0) {
    t.mock.timers.tick(ms);
    await V.conta;
    await ciclo();
    for (const e of principal.eventosDesde(desde)) {
      desde = e.n;
      if (e.tipo === 'palavra') passarPalavra(e.bot);
      if (e.tipo === 'chamar') V.chamados = e.bots;
    }
    for (const x of [...principal.canalDesde(canal), ...call.canalDesde(canal)].sort((a, b) => a.n - b.n)) {
      canal = x.n;
      porNoCanal(x.s, x.e);
    }
  }
  async function abrir(nome: string) {
    const v = nome === lead ? V : (V.falantes[nome] = {});
    const { sessionId } = nome === lead ? await principal.iniciar('v=0', call.opcoesLivres(lead)) : await call.abrirFalante(nome, 'v=0');
    const c = { readyState: 'open', send: (s: string) => enviadas.push(JSON.parse(s).content[0].text), onmessage: (_: { data: string }) => {} };
    const pc = { createDataChannel: () => c, getReceivers: () => [
      { track: { kind: 'audio' }, getSynchronizationSources: () => [{ audioLevel: v.turno ? 1 : 0 }] },
    ] };
    Object.assign(v, { sessao: sessionId, pc, audio: { muted: true } });
    abrirCanal(pc, v, () => nome);
    v.pronto();
    await atualizar();
    const enviar = (e: object) => c.onmessage({ data: JSON.stringify(e) });
    const turn = { id: 'aberto', role: 'user' };
    return {
      responder(texto: string) {
        const turn = { id: 'a' + ++n, role: 'assistant' };
        enviar({ type: 'turn.created', turn });
        t.mock.timers.tick(100); // A leitura audível inclui uma medição antes do fim da geração.
        enviar({ type: 'turn.done', turn: { ...turn, transcript: texto } });
      },
      iniciar() {
        turn.id = 'u' + ++n;
        enviar({ type: 'turn.created', turn: { ...turn, transcript: ' ' } });
      },
      palavras: (text: string) => enviar({ type: 'input_transcript.added', item: { text } }),
      entregar: (text: string) => enviar({ type: 'delegation.created', item: { id: 'd' + ++n, user_bidi_turn_id: turn.id, content: [{ text }] } }),
      fechar: (transcript: string) => enviar({ type: 'turn.done', turn: { ...turn, transcript } }),
    };
  }
  return { V, call, principal, abrir, lune: await abrir(lead), atualizar, gravadas, enviadas, acabou: () => acabou };
}

test('a primeira ferramenta avisa na tela uma vez, sem tomar a voz de dois trabalhos em paralelo', async t => {
  const a = Promise.withResolvers<void>(), b = Promise.withResolvers<void>();
  const { lune, principal, atualizar, enviadas } = await ligar(t, async (_, texto, __, ___, ____, controle) => {
    controle.passo?.(lead, 'web_search');
    controle.passo?.(lead, 'web_search');
    await (texto === 'Confira vendas' ? a : b).promise;
  });
  const estados = () => principal.eventosDesde(0).flatMap(e => e.tipo === 'trabalho' ? [e.ativo] : []);
  for (const texto of ['Confira vendas', 'Confira visitas']) {
    lune.iniciar();
    lune.entregar(texto);
    lune.fechar(texto);
    await atualizar();
    assert.deepEqual(estados(), [true]);
  }
  a.resolve();
  await atualizar();
  assert.deepEqual(estados(), [true]);
  b.resolve();
  await atualizar();
  assert.deepEqual(estados(), [true, false]);
  assert.ok(!enviadas.some(s => s.includes('nada mais:')));
});

test('15,1 / 40,1 / 58,9 / 79,3 s: quatro entregas antes do fim aos 92,4 s', async t => {
  const pedidos: string[] = [];
  const { lune, atualizar, gravadas, enviadas } = await ligar(t, async (_, texto) => { pedidos.push(texto); });
  lune.iniciar();
  // Intervalos a partir de turn.created aos 11,2 s, sem resposta da voz.
  const intervalos = [3900, 25000, 18800, 20400];
  for (const [i, frase] of frases.entries()) {
    await atualizar(intervalos[i]);
    lune.entregar(frase);
    await atualizar();
    assert.deepEqual(pedidos, frases.slice(0, i + 1));
    assert.doesNotMatch(enviadas.at(-1)!, /deixa eu ver/i);
    assert.match(enviadas.at(-1)!, /silêncio/);
  }
  const todas = [...frases, 'Enquanto isso, me conta uma piada rápida'];
  await atualizar(13100);
  lune.fechar(' ' + todas.join(' '));
  await atualizar();
  assert.deepEqual(gravadas, todas);
  assert.deepEqual(pedidos, frases);
});

const busca = 'Isso. Isso, basicamente é isso. Consegue abrir a Wikipedia na extensão e procurar sobre churrasco';
const ajuste = '? E não precisa falar nada enquanto faz não ,só vai fazendo e no final tu me fala';
const resultado = 'Abri pela extensão e deixei na página de churrasco da Wikipédia.';

for (const resposta of ['-', 'Combinado, Joel. Faço em silêncio e só te falo o resultado no final.']) {
  test('lig27 sem mais ferramentas, sem confirmação tardia mesmo se o bot responder ' + resposta, async t => {
    const pronto = Promise.withResolvers<void>();
    const tardia = Promise.withResolvers<void>();
    const instrucoes: string[] = [];
    const { lune, atualizar, gravadas, enviadas } = await ligar(t, conversaDaEquipe({
      store: { lerCanal: async () => {}, canal: async () => null },
      conversas: { paradoEm: 0, vez: async (_: string, m: { texto: string }, instrucao: string) => {
        instrucoes.push(instrucao);
        if (m.texto === busca) {
          await pronto.promise;
          return { estado: 'feita', texto: resultado, meta: { passos: [{ nome: 'chrome' }] } };
        }
        await tardia.promise;
        return { estado: 'feita', texto: resposta, meta: {} };
      } },
    } as unknown as Parameters<typeof conversaDaEquipe>[0]));
    lune.iniciar();
    lune.entregar(busca);
    await atualizar();
    assert.equal(instrucoes.length, 1);
    await atualizar(5400);
    lune.entregar(ajuste);
    await atualizar();
    await atualizar(4300);
    pronto.resolve();
    await atualizar();
    lune.fechar(busca + ajuste);
    await atualizar(1600);
    assert.ok(enviadas.some(x => x.includes(resultado)));
    lune.responder(resultado);
    await atualizar(12200);
    tardia.resolve();
    await atualizar();
    await atualizar(1600);
    assert.deepEqual(gravadas, [busca, ajuste]);
    assert.deepEqual(enviadas.filter(x => x.includes('nada mais:')), ['Fale agora, em voz alta, exatamente isto e nada mais: ' + resultado]);
    assert.match(instrucoes[1]!, /mesma fala/);
    assert.ok(instrucoes[1]!.includes(busca));
    assert.match(instrucoes[1]!, /traço/);
  });
}

test('duas perguntas na mesma fala recebem as duas respostas, sem aguardar turn.done', async t => {
  const pronto = Promise.withResolvers<void>();
  const perguntas = ['Quantas vendas?', 'E quantas visitas?'];
  const { lune, atualizar, enviadas } = await ligar(t, conversaDaEquipe({
    store: { lerCanal: async () => {}, canal: async () => null },
    conversas: { paradoEm: 0, vez: async (_: string, m: { texto: string }, instrucao: string) => {
      if (m.texto === perguntas[0]) await pronto.promise;
      return { estado: 'feita', texto: m.texto === perguntas[0] ? 'Duas vendas.' :
        instrucao.includes('[RESPOSTA]') ? '[RESPOSTA] Dez visitas.' : 'Dez visitas.', meta: {} };
    } },
  } as unknown as Parameters<typeof conversaDaEquipe>[0]));
  lune.iniciar();
  for (const pergunta of perguntas) lune.entregar(pergunta);
  await atualizar();
  pronto.resolve();
  await atualizar();
  await atualizar(1600);
  lune.responder('Duas vendas.');
  await atualizar(500);
  await atualizar(1600);
  assert.deepEqual(enviadas.filter(x => x.includes('nada mais:')).map(x => x.split('nada mais: ')[1]), ['Duas vendas.', 'Dez visitas.']);
});

test('silêncio junto do pedido chega como nota ao bot em andamento e segura o resultado', async t => {
  const pronto = Promise.withResolvers<void>();
  const notas: string[] = [];
  const { lune, atualizar, enviadas } = await ligar(t, async (_, __, ___, ____, falar, controle) => {
    await pronto.promise;
    notas.push(controle.notaNaVoz?.() ?? '');
    falar(lead, resultado);
  });
  lune.iniciar();
  lune.entregar(busca);
  await atualizar();
  lune.entregar(JSON.stringify({ silencio: true, tarefa: false, fala: 'Não fale até eu pedir.' }));
  await atualizar();
  pronto.resolve();
  await atualizar();
  await atualizar(5000);
  assert.equal(notas.length, 1);
  assert.match(notas[0]!, /Não fale até eu pedir/);
  assert.ok(!enviadas.some(x => x.includes(resultado)));
  lune.palavras('Pode falar');
  await atualizar(2500);
  await atualizar(1600);
  assert.equal(enviadas.filter(x => x.includes(resultado)).length, 1);
});

test('RF5 1 - a segunda delegação chega depois do fim do mesmo turno', async t => {
  const pedidos: string[] = [];
  const { lune, atualizar, gravadas } = await ligar(t, async (_, texto) => { pedidos.push(texto); });
  const primeiro = 'Confira as vendas', segundo = 'Pesquise o preço do livro';
  lune.iniciar();
  lune.entregar(primeiro);
  await atualizar();
  lune.palavras(segundo);
  lune.fechar(primeiro + ' ' + segundo);
  await atualizar();
  lune.entregar(primeiro + '.');
  lune.entregar('Pesquise o preço');
  lune.entregar(segundo);
  await atualizar();
  assert.deepEqual(gravadas, [primeiro, segundo]);
  assert.deepEqual(pedidos, [primeiro, segundo]);
});

test('o nome de quem fala não anula o chamado a outro presente', async t => {
  const { call, V, abrir, atualizar, gravadas } = await ligar(t, async () => assert.fail('O nome já indica o destino'));
  await call.mexer({ acao: 'trazer', bots: ['marketing'] });
  const m = await abrir('marketing');
  const fala = 'Uma boa.Doutor Lune .Doutor Lune . Marketing, tá aí?';
  m.iniciar();
  m.entregar(fala);
  await atualizar();
  assert.equal(V.palavra, lead);
  assert.deepEqual(gravadas, [fala]);
});

function equipe(vez: (bot: string, texto: string, instrucao: string, controle: ControleDaLigacao) =>
  Promise<{ texto: string; passos?: { nome: string }[] }>, gravadas: string[] = []) {
  return conversaDaEquipe({
    eventos: { emitir() {} },
    store: { lerCanal() {}, canal: async () => null, mudarMensagem(id: string, m: { texto: string }) {
      gravadas[Number(id)] = m.texto;
    } },
    conversas: { paradoEm: 0, vez: async (bot: string, m: { texto: string }, instrucao: string, _: boolean, controle: ControleDaLigacao) => {
      const { texto, passos } = await vez(bot, m.texto, instrucao, controle);
      return { id: String(gravadas.push(texto) - 1), estado: 'feita', texto, meta: { passos } };
    } },
  } as unknown as Parameters<typeof conversaDaEquipe>[0]);
}

test('a voz entrega a cobrança de outro presente e o agente passa a palavra pela ferramenta', async t => {
  const cobranca = 'O Doutor Lune não responde, será que bateu o limite dele?';
  let regra = '';
  const { call, V, abrir, atualizar, enviadas } = await ligar(t, equipe(async (bot, texto, instrucao, controle) => {
    assert.equal(bot, 'marketing');
    assert.equal(texto, cobranca);
    regra = instrucao;
    await controle.mexer({ acao: 'passar', bots: [lead], fala: texto });
    return { texto: '—', passos: [{ nome: 'mcp:night/ligacao' }] };
  }));
  await call.mexer({ acao: 'trazer', bots: ['marketing'] });
  const m = await abrir('marketing');
  m.iniciar();
  m.entregar(cobranca);
  await atualizar();
  assert.equal(V.palavra, lead);
  assert.match(enviadas.join(''), /outro presente.*não responde.*delegue/i);
  assert.match(regra, /outro presente.*ligacao com acao passar/i);
});

for (const final of ['—', 'Passei a palavra.']) test('o roteiro fica na conversa mesmo se o agente termina com ' + final, async t => {
  const roteiro = 'Dia 1 em Seul. Dia 2 em Busan.';
  const gravadas: string[] = [];
  const { call, V, lune, atualizar } = await ligar(t, equipe(async (bot, texto, instrucao, controle) => {
    assert.match(instrucao, /campo resultado de ligacao/);
    const porta = new PortaDeFerramentas({ base: () => 'local', conectores: { listar: () => [] },
      comando: { pedidoDele: () => texto, falando: () => true, passo: controle.passo,
        ligacao: () => ({ aberta: controle.presentes, mexer: controle.mexer }) } } as any);
    const s = (await porta.abrir({ nome: bot, comanda: true, conectores: [] } as any, 'teste', { voz: true }))!;
    t.after(() => s.fechar());
    const lista = await porta.atender(s.token, { id: 1, method: 'tools/list' }) as any;
    assert.ok(lista.result.tools.find((f: { name: string }) => f.name === 'ligacao').inputSchema.properties.resultado);
    controle.passo?.(bot, 'web_search');
    await porta.atender(s.token, { id: 2, method: 'tools/call', params: { name: 'ligacao',
      arguments: { acao: 'passar', bots: ['marketing'], fala: 'E o seu roteiro?', resultado: roteiro } } });
    return { texto: final };
  }, gravadas));
  await call.mexer({ acao: 'trazer', bots: ['marketing'] });
  await call.mexer({ acao: 'passar', bots: [lead] });
  lune.iniciar();
  lune.entregar('Dois roteiros, um por vez.');
  await atualizar();
  assert.equal(V.palavra, 'marketing');
  assert.deepEqual(gravadas, [final === '—' ? roteiro : roteiro + '\n\n' + final]);
});

for (const ferramenta of ['web_search', 'mcp__night__procurar', 'ligacao']) {
  test('depois de passar a palavra, só recupera o resultado que faltou: ' + ferramenta, async t => {
    const instrucoes: string[] = [];
    const roteiro = 'Dois dias em Seul e um em Busan.';
    const gravadas: string[] = [];
    const { call, V, lune, atualizar, enviadas } = await ligar(t, equipe(async (bot, _, instrucao, controle) => {
      instrucoes.push(instrucao);
      if (instrucoes.length > 1) return { texto: roteiro };
      if (ferramenta !== 'mcp__night__procurar') controle.passo?.(bot, ferramenta);
      const retorno = await controle.mexer({ acao: 'passar', bots: ['marketing'], fala: 'E o outro roteiro?' });
      if (ferramenta === 'web_search') assert.match(retorno, /resultado completo/);
      const passos = ferramenta === 'web_search' ? [] : [{ nome: ferramenta }, { nome: 'mcp:night/ligacao' }];
      return { texto: '—', passos };
    }, gravadas));
    await call.mexer({ acao: 'trazer', bots: ['marketing'] });
    await call.mexer({ acao: 'passar', bots: [lead] });
    lune.iniciar();
    lune.entregar('Monte o roteiro da festa e passe a vez para Marketing.');
    await atualizar();
    assert.equal(V.palavra, 'marketing');
    assert.equal(instrucoes.length, ferramenta === 'ligacao' ? 1 : 2);
    assert.equal(gravadas.at(-1), ferramenta === 'ligacao' ? '—' : roteiro);
    if (instrucoes[1]) assert.match(instrucoes[1], /resultado.*sem repetir/i);
    assert.ok(!enviadas.some(x => x.includes(roteiro)), 'ninguém fala por cima da outra voz');
  });
}

test('convidado passa o comando ao líder e a roda fala sem esperar a rodada de texto fechar', async t => {
  const liberar = Promise.withResolvers<void>(), terminar = Promise.withResolvers<void>();
  const pedidos: string[] = [];
  const { V, abrir, lune, atualizar, call, enviadas } = await ligar(t, async (_, texto, [bot], __, ___, controle) => {
    pedidos.push(bot + '/' + texto);
    await liberar.promise;
    assert.equal(controle.sinal?.aborted, false);
    await controle.mexer({ acao: 'roda', fala: 'Festa' });
    await terminar.promise;
  });
  await call.mexer({ acao: 'trazer', bots: ['marketing'] });
  await atualizar();
  const convidado = await abrir('marketing');
  convidado.iniciar();
  const tema = 'Cada um traz um assunto e discute entre si.';
  convidado.entregar(JSON.stringify({ fala: tema, comando: 'roda', tarefa: true, silencio: false }));
  await atualizar();
  assert.equal(V.palavra, lead);
  lune.iniciar();
  lune.entregar(JSON.stringify({ fala: 'Pode começar.', comando: 'seguir', tarefa: true, silencio: false }));
  await atualizar();
  assert.deepEqual(pedidos, [lead + '/' + tema]);
  liberar.resolve();
  await atualizar();
  await atualizar(400);
  assert.equal(V.palavra, 'marketing');
  assert.match(enviadas.join(' '), /Festa/);
  terminar.resolve();
  await atualizar();
});

test('a palavra muda no pedido e o encerramento não espera a voz responder', async t => {
  const rodadas: string[] = [];
  const { V, abrir, lune, atualizar, gravadas, acabou, enviadas } = await ligar(t, async (_, texto, [bot], __, falar, controle) => {
    rodadas.push(bot + '/' + texto);
    if (rodadas.length === 1 || rodadas.length === 3) {
      await controle.mexer({ acao: rodadas.length === 1 ? 'trazer' : 'passar', bots: ['marketing'] });
      falar(lead, 'A Marketing já está na ligação.');
    } else if (rodadas.length === 4) await controle.mexer({ acao: 'encerrar' });
  });
  async function pedir(c: typeof lune, texto: string) {
    c.palavras(' ' + texto);
    c.entregar(texto);
    await atualizar();
  }
  lune.iniciar();
  await pedir(lune, frases[0]!);
  assert.equal(V.palavra, 'marketing');
  const m = await abrir('marketing');
  await atualizar(200);
  assert.doesNotMatch(enviadas.join(' '), /já está na ligação/);
  m.iniciar();
  await pedir(m, frases[2]!);
  assert.deepEqual(rodadas, [lead + '/' + frases[0], 'marketing/' + frases[2]]);
  const chamar = 'Doutor Lune, você ainda está aí', voltar = 'Agora deixa ela falar de novo', fim = 'Pode encerrar a ligação.';
  await pedir(m, chamar);
  assert.equal(V.palavra, lead);
  await pedir(lune, voltar);
  assert.equal(V.palavra, 'marketing');
  await atualizar(2000);
  assert.doesNotMatch(enviadas.join(' '), /já está na ligação/);
  await pedir(m, fim);
  assert.ok(acabou());
  assert.deepEqual(gravadas, [frases[0], frases[2], chamar, voltar, fim]);
});

test('o Dr. Lune lê o próprio resultado sem se anunciar quando a palavra volta', async t => {
  const pronto = Promise.withResolvers<void>();
  const { lune, call, abrir, atualizar, enviadas } = await ligar(t, async (_, __, ___, ____, falar, controle) => {
    controle.passo?.(lead, 'Read');
    await pronto.promise;
    falar(lead, 'Foram dez vendas.');
  });
  lune.iniciar();
  lune.entregar('Confira as vendas');
  await atualizar();
  await call.mexer({ acao: 'trazer', bots: ['marketing'] });
  await atualizar();
  await abrir('marketing');
  pronto.resolve();
  await atualizar();
  // A voz que vai ler só é conhecida na hora de falar.
  await call.mexer({ acao: 'passar', bots: [lead] });
  await atualizar();
  await atualizar(200);
  assert.match(enviadas.at(-1)!, /Foram dez vendas/);
  assert.doesNotMatch(enviadas.at(-1)!, /terminou/);
});

test('mesmo com a escuta aberta o servidor atende e libera o resultado', async t => {
  const pedidos: string[] = [];
  const voz = new VozAoVivo({
    criarCliente: () => new VozDireta({ abrirVoz: async (_, __, voz) => ({ sdp: 'v=0', voz }) }),
    pedir: async texto => { pedidos.push(texto); return { texto: 'Pronto.' }; },
  });
  t.after(() => voz.pararTudo());
  const { sessionId } = await voz.iniciar('v=0', { livre: true, pelaTranscricao: true });
  voz.receberCanal(sessionId, [
    { type: 'turn.created', turn: { id: 'fala-1', role: 'user' } },
    { type: 'delegation.created', item: { id: 'd', turn_id: 'fala-1', content: [{ text: 'Pesquise' }] } },
  ]);
  assert.deepEqual(pedidos, ['Pesquise']);
  await ciclo();
  assert.ok(voz.canalDesde(0).some(({ e }) => e.channel === 'speakable' && JSON.stringify(e).includes('Pronto.')));
});

test('palavras sem entrega nem resposta liberam a leitura depois da pausa', async t => {
  const pronto = Promise.withResolvers<void>();
  const { lune, atualizar, enviadas, gravadas } = await ligar(t, async (_, __, ___, ____, falar, controle) => {
    controle.passo?.(lead, 'Read');
    await pronto.promise;
    falar(lead, 'Achei os dados.');
  });
  lune.iniciar();
  lune.palavras('Pesquise');
  lune.entregar('Pesquise');
  await atualizar();
  lune.palavras('Ah');
  await atualizar();
  pronto.resolve();
  await atualizar(2000);
  lune.palavras(' sim');
  await atualizar(2499);
  assert.deepEqual(gravadas, ['Pesquise']);
  await atualizar(1);
  assert.deepEqual(gravadas, ['Pesquise', 'Ah sim']);
  await atualizar(1499);
  assert.doesNotMatch(enviadas.join(' '), /Achei os dados/);
  await atualizar(1);
  assert.match(enviadas.at(-1)!, /Achei os dados/);
  lune.fechar('Pesquise Ah sim');
  await atualizar();
  assert.deepEqual(gravadas, ['Pesquise', 'Ah sim']);
});

test('a primeira palavra chega antes de o turno abrir e fica na mesma frase', async t => {
  const pedidos: string[] = [];
  const { lune, atualizar, gravadas } = await ligar(t, async (_, texto) => { pedidos.push(texto); });
  lune.palavras('Doutor');
  lune.iniciar();
  lune.palavras(' Lune, traz a Marketing pra cá');
  lune.entregar('Doutor Lune, traz a Marketing pra cá');
  await atualizar();
  assert.deepEqual(gravadas, ['Doutor Lune, traz a Marketing pra cá']);
  assert.deepEqual(pedidos, ['Doutor Lune, traz a Marketing pra cá']);
});

for (const tarefa of [false, true]) test('depois de “Isso” só chega a tarefa, ferramenta usada = ' + tarefa, async t => {
  const pronto = Promise.withResolvers<void>();
  const { lune, atualizar, enviadas } = await ligar(t, async (_, __, ___, ____, falar, controle) => {
    if (tarefa) controle.passo?.(lead, 'Read');
    await pronto.promise;
    falar(lead, 'Eu separaria as duas coisas.');
  });
  lune.iniciar();
  lune.entregar('Como funciona a extensão?');
  await atualizar();
  lune.palavras('Isso');
  await atualizar(2500);
  pronto.resolve();
  await atualizar();
  await atualizar(2000);
  assert.equal(enviadas.filter(t => t.includes('Eu separaria')).length, Number(tarefa));
});

test('o modelo pede silêncio durante o trabalho, sem abrir outra tarefa nem perder o resultado', async t => {
  const pronto = Promise.withResolvers<void>();
  const pedidos: string[] = [];
  const { lune, atualizar, enviadas, V, gravadas } = await ligar(t, async (_, texto, ___, ____, falar, controle) => {
    pedidos.push(texto);
    controle.passo?.(lead, 'Read');
    await pronto.promise;
    falar(lead, 'Foram dez vendas.');
  });
  lune.iniciar();
  lune.entregar('Confira');
  await atualizar();
  lune.palavras('Só vai fazendo aí');
  lune.entregar(JSON.stringify({ silencio: true, fala: 'Só vai fazendo aí', tarefa: false }));
  await atualizar();
  lune.responder('Vou verificando.');
  await atualizar(14000);
  assert.equal(V.audio.muted, true);
  assert.deepEqual(pedidos, ['Confira']);
  assert.deepEqual(gravadas, ['Confira', 'Só vai fazendo aí']);
  assert.doesNotMatch(enviadas.join(' '), /Estou lendo|Estou verificando/);
  pronto.resolve();
  await atualizar();
  await atualizar(2000);
  assert.doesNotMatch(enviadas.join(' '), /Foram dez vendas/);
  lune.palavras('Pode falar');
  await atualizar(2500);
  await atualizar(1600);
  assert.match(enviadas.at(-1)!, /Foram dez vendas/);
});

test('trabalho novo no pedido de silêncio usa a fala original e aguarda a retomada', async t => {
  const pedidos: string[] = [];
  const { lune, atualizar, enviadas, V, gravadas } = await ligar(t, async (_, texto, ___, ____, falar, controle) => {
    pedidos.push(texto);
    controle.passo?.(lead, 'consulta');
    falar(lead, 'Achei os dados.');
  });
  lune.iniciar();
  lune.palavras('Pesquisa sem narrar');
  lune.entregar(JSON.stringify({ silencio: true, fala: 'Pesquisar', tarefa: true }));
  await atualizar();
  assert.deepEqual(pedidos, ['Pesquisa sem narrar']);
  assert.deepEqual(gravadas, pedidos);
  assert.equal(V.audio.muted, true);
  await atualizar(1600);
  assert.doesNotMatch(enviadas.join(' '), /Achei os dados/);
  lune.palavras('Pode falar');
  await atualizar(2500);
  await atualizar(1600);
  assert.match(enviadas.at(-1)!, /Achei os dados/);
  assert.equal(V.audio.muted, false);
});

for (const silencio of [true, false]) test('tarefa sem ferramenta sobrevive a “isso”, silêncio inicial = ' + silencio, async t => {
  const pronto = Promise.withResolvers<void>();
  const { lune, atualizar, enviadas, gravadas } = await ligar(t, async (_, __, ___, ____, falar) => {
    await pronto.promise;
    falar(lead, 'Sol e Lua.');
  });
  lune.iniciar();
  lune.entregar(JSON.stringify({ silencio, tarefa: true, fala: 'Crie dois títulos' }));
  await atualizar();
  assert.deepEqual(gravadas, ['Crie dois títulos']);
  lune.palavras('Isso');
  await atualizar(2500);
  pronto.resolve();
  await atualizar();
  await atualizar(1600);
  assert.equal(enviadas.filter(x => x.includes('Sol e Lua.')).length, 1);
});

test('pergunta necessária para concluir o trabalho sobrevive à nova fala', async t => {
  const pronto = Promise.withResolvers<void>();
  const responder = conversaDaEquipe({
    store: { lerCanal: async () => {}, canal: async () => null },
    conversas: { paradoEm: 0, vez: async () => {
      await pronto.promise;
      return { estado: 'feita', texto: 'Qual período?', meta: { status: 'perguntar' } };
    } },
  } as unknown as Parameters<typeof conversaDaEquipe>[0]);
  const { lune, atualizar, enviadas } = await ligar(t, responder);
  lune.iniciar();
  lune.entregar('Confira as vendas');
  await atualizar();
  lune.palavras('Isso');
  await atualizar(2500);
  pronto.resolve();
  await atualizar();
  await atualizar(1600);
  assert.equal(enviadas.filter(x => x.includes('Qual período?')).length, 1);
});

test('o mesmo bot responde “Duas” a duas perguntas diferentes uma vez cada', async t => {
  const { lune, atualizar, enviadas } = await ligar(t, async (_, __, ___, ____, falar) => {
    falar(lead, 'Duas.');
    falar(lead, 'Duas.');
  });
  for (const pergunta of ['Quantas vendas?', 'Quantas visitas?']) {
    lune.iniciar();
    lune.entregar(pergunta);
    lune.fechar(pergunta);
    await atualizar();
    await atualizar(1600);
    lune.responder('Duas.');
    await atualizar(400);
  }
  assert.equal(enviadas.filter(x => x.includes('nada mais: Duas.')).length, 2);
});

test('Silêncio! preserva o trabalho em andamento e só libera a leitura na retomada', async t => {
  const pronto = Promise.withResolvers<void>();
  const { lune, atualizar, enviadas } = await ligar(t, async (_, __, ___, ____, falar, controle) => {
    controle.passo?.(lead, 'Read');
    await pronto.promise;
    falar(lead, 'Terminei a consulta.');
  });
  lune.iniciar();
  lune.entregar('Confira as vendas');
  await atualizar();
  lune.palavras('Silêncio!');
  await atualizar(2500);
  pronto.resolve();
  await atualizar();
  await atualizar(7000);
  assert.doesNotMatch(enviadas.join(' '), /Terminei a consulta/);
  lune.palavras('Pode falar');
  await atualizar(2500);
  await atualizar(1600);
  assert.equal(enviadas.filter(x => x.includes('Terminei a consulta')).length, 1);
});

test('turno sem áudio solta a voz do servidor sem confirmar a leitura', async t => {
  const { principal, V, atualizar } = await ligar(t, async () => {});
  const leitura = principal.dizer('Posso abrir?');
  await atualizar();
  const canal = V.canais[V.sessao];
  V.pc.getReceivers = () => [];
  canal.onmessage({ data: '{"type":"turn.created","turn":{"role":"assistant","id":"a1"}}' });
  await atualizar();
  assert.equal(principal.falandoAgora, true);
  await atualizar(6000);
  assert.equal(await leitura, false);
  assert.equal(principal.falandoAgora, false);
});

test('a entrega de fundo vai à voz no mesmo ciclo quando a ligação está livre', async t => {
  let entregar!: (texto: string) => void;
  const { lune, atualizar, enviadas } = await ligar(t, async (_, __, ___, ____, _falar, controle) => {
    entregar = controle.resultado!;
  });
  lune.iniciar();
  lune.entregar(JSON.stringify({ tarefa: true, silencio: false, fala: 'Confira vendas' }));
  await atualizar();
  entregar('Foram oito vendas.');
  await atualizar();
  assert.match(enviadas.at(-1)!, /Foram oito vendas/);
});

for (const perderAviso of [false, true]) test('após Silêncio! o resultado espera sem duplicar, primeiro aviso perdido = ' + perderAviso, async t => {
  let entregar!: (texto: string) => void;
  const { lune, atualizar, enviadas, V } = await ligar(t, async (_, __, ___, ____, _falar, controle) => {
    entregar = controle.resultado!;
  });
  lune.iniciar();
  lune.entregar('Pesquise as vendas');
  await atualizar();
  lune.palavras('Silêncio!');
  await atualizar(2500);
  let avisos = 0;
  const contar = V.contar;
  V.contar = (e: { type: string }) => {
    if (e.type === 'som.aguardando' && ++avisos === 1 && perderAviso) return;
    contar(e);
  };
  entregar('Foram oito vendas.');
  await atualizar();
  await atualizar(200);
  for (const tempo of [7000, 200, 121000, 200]) await atualizar(tempo);
  assert.doesNotMatch(enviadas.join(' '), /oito vendas/);
  assert.equal(V.filaLivre.length, 1);
  assert.equal(avisos, perderAviso ? 2 : 1);
  lune.palavras('Pode falar');
  await atualizar(2500);
  await atualizar(1600);
  lune.responder('Foram oito vendas.');
  await atualizar(400);
  assert.equal(enviadas.filter(x => x.includes('oito vendas')).length, 1);
});

test('dois bots podem dar a mesma resposta', async t => {
  const { lune, atualizar, enviadas, call, abrir } = await ligar(t, async (_, __, [bot], ___, falar) => falar(bot!, 'Dez.'));
  lune.iniciar();
  lune.entregar('Quantas vagas?');
  await atualizar();
  await atualizar(1600);
  lune.responder('Dez.');
  await atualizar(400);
  await call.mexer({ acao: 'trazer', bots: ['marketing'] });
  await atualizar();
  const outra = await abrir('marketing');
  outra.iniciar();
  outra.entregar('Quantas ofertas?');
  await atualizar();
  await atualizar(1600);
  assert.equal(enviadas.filter(s => s.includes('nada mais: Dez.')).length, 2);
});

test('papo já dito pela voz não volta por outra delegação', async t => {
  const frase = 'Eu separaria as duas coisas.';
  let tentativas = 0;
  const { lune, atualizar, enviadas } = await ligar(t, async (_, __, ___, ____, falar) => {
    tentativas++;
    falar(lead, frase);
  });
  lune.iniciar();
  lune.palavras('E os likes?');
  lune.fechar('E os likes?');
  await atualizar();
  lune.responder(frase);
  await atualizar(400);
  for (const intervalo of [76_000, 27_000]) {
    await atualizar(intervalo);
    lune.iniciar();
    lune.palavras('Isso');
    lune.entregar('Isso');
    lune.fechar('Isso');
    await atualizar();
    await atualizar(2000);
  }
  assert.equal(tentativas, 2);
  assert.ok(!enviadas.some(t => t.includes(frase)));
});
