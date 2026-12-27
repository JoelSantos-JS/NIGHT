import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as ciclo } from 'node:timers/promises';
import { conversaDaEquipe } from '../src/app/call.ts';
import { VozAoVivo } from '../src/app/voz-ao-vivo.ts';
import { VozDireta } from '../src/app/voz-direta.ts';
import { Conversas } from '../src/casa/conversas.ts';
import { PortaDeFerramentas } from '../src/casa/porta-de-ferramentas.ts';
import { Computador, type Mao } from '../src/casa/computador.ts';
import type { Casa } from '../src/casa/casa.ts';

const bot = 'dr-night';
const canal = 'bot:' + bot;
const ficha = { nome: bot, titulo: bot, voz: null, personalidade: null };
const eventos = { emitir() {} };
function montar(executar: (op: any, pedido: string) => Promise<void>, extras = {}) {
  const mensagens: any[] = [];
  const store = {
    canal: async () => ({ tipo: 'direto', id: canal, bots: [bot] }),
    lerCanal: async () => {},
    criarMensagem: async (m: any) => {
      const em = new Date().toISOString();
      const nova = { id: String(mensagens.length), seq: mensagens.length + 1, estado: 'feita', anexos: [], criadoEm: em, mudouEm: em, ...m };
      mensagens.push(nova);
      return nova;
    },
    mensagens: async (_: string, o: any) => mensagens.filter(m => !o.antes || m.seq < o.antes).slice(-o.limite),
    emEstado: async (estado: string) => mensagens.filter(m => m.estado === estado),
    pegarDaFila: async (id: string) => { mensagens[Number(id)].estado = 'trabalhando'; return true; },
    mensagem: async (id: string) => mensagens[Number(id)],
    mudarMensagem: async (id: string, dados: any) => {
      const m = mensagens[Number(id)];
      return Object.assign(m, dados, { meta: { ...m.meta, ...dados.meta } });
    },
    esperas: async () => [],
    aceitarClaude: async (id: string) => {
      const m = mensagens[Number(id)];
      if (m.meta.seguiu) return false;
      m.meta.seguiu = true;
      return true;
    },
  };
  const time = {
    botsCompletos: () => [ficha], rodando: () => [],
    executar: async (_: string, pedido: string, _r: unknown, _d: unknown, _e: unknown, op: any) => {
      await executar(op, pedido);
      const resultado = 'Pronto.\nProva: {"acao":true}';
      return { raiz: { tarefa: {}, filhos: [], recusados: [], resultado, status: 'pronto',
        rodada: { rodada: { estado: 'terminou' }, conferencia: {}, transcricao: { resultado, ferramentas: [], arquivosEscritos: [] } } } };
    },
  };
  const c = new Conversas({ store, time, eventos, juntarMs: 0, ...extras } as any);
  const responder = conversaDaEquipe({ store, conversas: c, eventos } as unknown as Casa);
  const falar = (texto: string, sinal = new AbortController().signal, continuacao = false, desde = 1) =>
    responder(canal, texto, [bot], [bot], () => {}, {
      sinal, continuacao, desde, aberta: () => !sinal.aborted, presentes: () => [bot], mexer: async () => '',
    });
  return { mensagens, c, falar, store, responder };
}

function noLimite(extras = {}) {
  const enviados: string[] = [];
  const caso = montar(async () => { throw new Error('IA no limite de uso'); }, {
    volta: () => Date.now() + 60_000,
    confirmaClaude: async (texto: string) => texto === 'pode' ? true : undefined,
    claudeUmaVez: async (_: string, pedido: string) => { enviados.push(pedido); return { ok: true, texto: 'Feito.' }; },
    ...extras,
  });
  const escrever = async (texto: string) => { await caso.c.enviar(canal, { texto, digitou: true }); await ciclo(); };
  return { ...caso, enviados, escrever };
}

for (const sala of [canal, 'grupo:comum', 'grupo:voz:ligacoes']) test('a autorização acaba com a ligação em ' + sala, async () => {
  const { responder, enviados, mensagens } = noLimite();
  const falar = (texto: string, desde: number) => responder(sala, texto, [bot], [bot], () => {}, {
    desde, aberta: () => true, presentes: () => [bot], mexer: async () => '',
  });
  await falar('Pergunta da primeira ligação', 1);
  await falar('pode', 3);
  assert.deepEqual(enviados, []);
  assert.equal(mensagens[1].meta.desdeCall, 1);
  assert.equal(mensagens[2].meta.desdeCall, 3);
});

test('o botão da ligação anterior também vence, mesmo antes do horário da volta', async () => {
  let desde = 1;
  const { falar, mensagens, c, enviados } = noLimite({
    mesmaLigacao: (sala: string, inicio: number) => sala === canal && inicio === desde,
  });
  await falar('Primeiro pedido');
  desde = 3;
  await c.usarClaude(mensagens[1].id);
  await falar('Novo pedido', undefined, false, desde);
  await c.usarClaude(mensagens[3].id);
  assert.deepEqual(enviados, ['Novo pedido']);
});

test('a fala de limite já indica o botão e a oferta não vale se o pedido mudou', async () => {
  const { falar, mensagens, c, enviados } = noLimite();
  await falar('Resumo do dia');
  assert.match(mensagens[1].texto, /botão/);
  mensagens[0].texto = 'Pedido diferente';
  await c.usarClaude(mensagens[1].id);
  assert.deepEqual(enviados, []);
});

test('um pedido por escrito não se junta ao que espera e pode ser autorizado por escrito', async t => {
  const { store, mensagens, enviados, escrever, c } = noLimite();
  t.after(() => c.parar());
  await escrever('Primeiro');
  const primeira = mensagens[1];
  let juntou = false;
  Object.assign(store, {
    esperas: async () => [primeira],
    continuarEspera: async () => { juntou = true; return null; },
  });
  await escrever('Segundo');
  await escrever('pode');
  assert.equal(juntou, false);
  assert.deepEqual(enviados, ['Segundo']);
  assert.ok(!primeira.meta.seguiu);
});

const gesto = { acao: 'tecla', tecla: 'enter', oque: 'abrir' } as const;
const medida = { x: 0, y: 0, largura: 900, altura: 700, janela: 'Um', monitor: 1 };

test('com a tela liberada, só o pedido direto do dono inicia o acompanhamento', async t => {
  let pedido = '', passado = false, inicios = 0;
  const porta = new PortaDeFerramentas({
    base: () => 'local', eventos, conectores: { listar: () => [], telasLiberadas: () => [bot] },
    comando: { falando: () => true, pedidoDele: () => pedido, passado: () => passado },
    tela: { disponivel: () => true },
    telaAoVivo: { estado: { ciclo: 1 }, acompanha: () => false, comecar: () => { inicios++; return true; } },
  } as any);
  const p = (await porta.abrir({ ...ficha, comanda: true, motor: 'codex', conectores: [] } as any, 'teste'))!;
  t.after(p.fechar);
  const lista = await porta.atender(p.token, { id: 1, method: 'tools/list' }) as any;
  const ferramenta = lista.result.tools.find((f: any) => f.name === 'tela_acompanhar');
  assert.match(ferramenta.description, /Joel pedir diretamente para acompanhar a tela/);
  const iniciar = () => porta.atender(p.token, { id: 2, method: 'tools/call', params: {
    name: 'tela_acompanhar', arguments: { acao: 'comecar' },
  } });
  await iniciar();
  pedido = 'Acompanhe a tela';
  passado = true;
  await iniciar();
  assert.equal(inicios, 0);
  passado = false;
  await iniciar();
  assert.equal(inicios, 1);
});

for (const troca of [{ janela: 'Dois' }, { monitor: 2 }, { idJanela: '22' }, { monitorAtivo: 2 }]) {
  test('sem mover o mouse, devolve a foto se mudou ' + Object.keys(troca)[0], async () => {
    let atual = { ...medida, idJanela: '11' }, feitos = 0;
    const mao: Mao = {
      disponivel: () => true, medir: async () => ({ ...atual }), foto: async () => Buffer.from(atual.janela),
      fazer: async () => { feitos++; atual.janela = 'Aberta pelo bot'; },
    };
    const pc = new Computador(mao, 0);
    await pc.ver();
    const r = await pc.usar({ ...gesto, muda_fora: true }, async () => { atual = { ...atual, ...troca }; return null; });
    assert.equal(feitos, 0);
    assert.ok('png' in r && r.png.toString() === atual.janela);
    await pc.usar(gesto, async () => null);
    await pc.usar(gesto, async () => null);
    assert.equal(feitos, 2);
  });
}

test('a janela mudou enquanto o processo do gesto abria, sem comprovante de execução', async () => {
  let frente = 'Um', provas = 0;
  const pc = new Computador({
    disponivel: () => true, medir: async () => ({ ...medida, janela: frente }), foto: async () => Buffer.from(frente),
    fazer: async () => { frente = 'Dois'; return false as const; },
  }, 0);
  await pc.ver();
  const r = await pc.usar(gesto, async () => null, undefined, undefined, () => { provas++; });
  assert.ok('png' in r && r.mudouAntesDoGesto && r.png.toString() === 'Dois');
  assert.equal(provas, 0);
});

test('o clique tem comprovante antes da foto que falhou e a continuação recebe imagem sem repetir o clique', async () => {
  const ordem: string[] = [];
  const respostas: any[] = [];
  let fotos = 0;
  const { falar, c } = montar(async () => {
    const p = (await porta.abrir({ ...ficha, comanda: true, motor: 'codex', conectores: [] } as any, 'teste', { voz: true }))!;
    const usar = async (name: string, args: object) => (await porta.atender(p.token, {
      id: 1, method: 'tools/call', params: { name, arguments: args },
    }) as any).result;
    try {
      respostas.push(await usar('tela_ver', { para: 'ver a janela' }));
      respostas.push(await usar('tela_usar', { acao: 'clicar', x: 4, y: 8, oque: 'abrir', ...(fotos > 2 ? { muda_fora: false } : {}) }));
    } finally { p.fechar(); }
  });
  const porta = new PortaDeFerramentas({
    base: () => 'local', eventos, conectores: { listar: () => [], telasLiberadas: () => [bot] },
    comando: { falando: () => true, pedidoDele: () => 'abra' },
    tela: { disponivel: () => true, medir: async () => medida, fazer: async () => { ordem.push('clique'); },
      foto: async () => { ordem.push('foto'); if (++fotos === 2) throw new Error('foto falhou'); return Buffer.from(String(fotos)); } },
    comprovante: (b: string, nome: string) => { if (nome === 'tela_usar') ordem.push('prova'); c.comprovante(b, nome); },
    ferramentaNaVoz: c.ferramentaNaVoz.bind(c),
  } as any);
  await falar('Abra a janela');
  await falar('Abra a janela e confira', undefined, true);
  assert.deepEqual(ordem, ['foto', 'clique', 'prova', 'foto', 'foto']);
  assert.match(respostas[1].content[0].text, /foto falhou/);
  assert.equal(respostas[2].content[1].type, 'image');
  assert.match(respostas[3].content[0].text, /Já atendido/);
});

test('ler e listar de novo na continuação traz o conteúdo atual', async () => {
  const leituras: string[] = [];
  const { falar, c } = montar(async () => {
    const p = (await porta.abrir({ ...ficha, conectores: [] } as any, 'teste', { voz: true }))!;
    try {
      for (const name of ['arquivo_ler', 'documentos', 'arquivos_da_equipe']) {
        const r = await porta.atender(p.token, { id: 1, method: 'tools/call', params: { name, arguments: {} } }) as any;
        leituras.push(r.result.content[0].text);
      }
    } finally { p.fechar(); }
  });
  const porta = new PortaDeFerramentas({
    base: () => 'local', eventos, conectores: { listar: () => [] }, store: { docs: async () => [] },
    arquivos: { doBot: () => 'tsconfig.json', listar: () => [] },
    comprovante: (b: string, nome: string) => c.comprovante(b, nome),
    ferramentaNaVoz: c.ferramentaNaVoz.bind(c),
  } as any);
  await falar('Leia agora');
  await falar('Leia agora e confira', undefined, true);
  assert.deepEqual(leituras.slice(3), leituras.slice(0, 3));
  assert.match(leituras[3]!, /compilerOptions/);
});

test('o trabalho em segundo plano continua após outra fala e o fim da ligação', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fim = Promise.withResolvers<void>();
  const inicio = Promise.withResolvers<AbortSignal>();
  const { falar, c, mensagens } = montar(async op => {
    if (mensagens.length > 2) return;
    c.passoNaVoz(bot, 'arquivo_escrever');
    inicio.resolve(op.fala.signal);
    await fim.promise;
  });
  const controle = new AbortController();
  const primeiro = falar('Prepare o documento', controle.signal);
  const sinal = await inicio.promise;
  t.mock.timers.tick(15_001);
  controle.abort();
  await falar('Que horas são?');
  fim.resolve();
  await primeiro;
  assert.equal(sinal.aborted, false);
  assert.equal(mensagens[1].estado, 'feita');
});

test('depois do som aceita a mesma frase em novo turno, sem aceitar o reenvio', async t => {
  const pedidos: string[] = [];
  const voz = new VozAoVivo({
    criarCliente: () => new VozDireta({ abrirVoz: async (_, _r, voz) => ({ sdp: 'v=0', voz }) }),
    pedir: async texto => { pedidos.push(texto); return { texto: 'Recebi.' }; },
  });
  const { sessionId } = await voz.iniciar('v=0', { pelaTranscricao: true });
  t.after(() => voz.pararTudo());
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 10000 });
  const transcript = 'O que o Radar está fazendo agora na pesquisa?';
  const falar = async (id: string) => {
    voz.receberCanal(sessionId, [{ type: 'turn.done', turn: { role: 'user', id, transcript } }]);
    t.mock.timers.tick(500);
    await ciclo();
  };
  await falar('a');
  await falar('b');
  assert.equal(pedidos.length, 1);
  voz.receberCanal(sessionId, [{ type: 'som.iniciou' }]);
  await falar('a');
  assert.equal(pedidos.length, 1);
  await falar('c');
  assert.deepEqual(pedidos, [transcript, transcript]);
});
