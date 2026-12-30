import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as ciclo } from 'node:timers/promises';
import { CallComBots, conversaDaEquipe } from '../src/app/call.ts';
import { VozAoVivo } from '../src/app/voz-ao-vivo.ts';
import { VozDireta } from '../src/app/voz-direta.ts';
import { Conversas } from '../src/casa/conversas.ts';
import { PortaDeFerramentas } from '../src/casa/porta-de-ferramentas.ts';
import { OlhoCodex } from '../src/transcricao/visao.ts';
import type { Casa } from '../src/casa/casa.ts';

const bot = 'dr-night';
const canal = 'bot:' + bot;
const ficha = { nome: bot, titulo: bot, voz: null, personalidade: null };
const eventos = { emitir() {} };
function montar(executar: (op: any, pedido: string) => Promise<void | string>, extras = {}) {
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
    juntarNaFila: async (id: string) => mensagens[Number(id)].estado === 'fila',
    pegarDaFila: async (id: string) => {
      if (mensagens[Number(id)].estado !== 'fila') return false;
      mensagens[Number(id)].estado = 'trabalhando';
      return true;
    },
    mensagem: async (id: string) => mensagens[Number(id)],
    mudarMensagem: async (id: string, dados: any) => {
      const m = mensagens[Number(id)];
      return Object.assign(m, dados, { meta: { ...m.meta, ...dados.meta } });
    },
    esperas: async () => [],
    fecharAjuda: async (id: string, meta: object, sintese?: object) => {
      const m = mensagens[Number(id)];
      if (!m.meta.ajudaPendente) return null;
      delete m.meta.ajudaPendente;
      Object.assign(m.meta, meta);
      return sintese ? store.criarMensagem({ canal: m.canal, autor: m.autor, fio: m.fio, texto: '', estado: 'fila',
        meta: { ...sintese, origemAjuda: id } }) : null;
    },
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
      const resultado = (await executar(op, pedido)) ?? 'Pronto.\nProva: {"acao":true}';
      return { raiz: { tarefa: {}, filhos: [], recusados: [], resultado, prova: resultado.split('Prova: ')[1], status: 'pronto',
        rodada: { rodada: { estado: 'terminou' }, conferencia: {}, transcricao: { resultado, ferramentas: [], arquivosEscritos: [] } } } };
    },
  };
  const c = new Conversas({ store, time, eventos, juntarMs: 0, ...extras } as any);
  const responder = conversaDaEquipe({ store, conversas: c, eventos } as unknown as Casa);
  const falar = (texto: string, sinal = new AbortController().signal, continuacao = false) =>
    responder(canal, texto, [bot], [bot], () => {}, {
      sinal, continuacao, aberta: () => !sinal.aborted, presentes: () => [bot], mexer: async () => '',
    });
  return { mensagens, c, falar, store, responder };
}

for (const frase of ['', 'Conferi.']) test('a marca fica só para o juiz, fala = ' + frase, async () => {
  const ouvi: string[] = [], juiz: string[] = [];
  const { responder, mensagens } = montar(async () => frase + '\nProva: {"acao":true,"arquivos":[],"detalhe":"interno"}',
    { conferirAcao: async (p: string) => { juiz.push(p); return '{"falsa":false}'; } });
  await responder(canal, 'Confira', [bot], [bot], (_, s) => ouvi.push(s), {
    aberta: () => true, presentes: () => [bot], mexer: async () => '',
  });
  await ciclo();
  assert.deepEqual(ouvi, frase ? [frase] : []);
  assert.equal(mensagens[1].texto, frase);
  assert.equal(mensagens[1].meta.prova, undefined);
  assert.ok(juiz.every(p => p.includes('promessa')), 'conferência interna sem erro dispensa juiz; só a promessa é olhada');
});

test('desligar conserva o pedido iniciado e o que esperava na fila', async () => {
  const preso = Promise.withResolvers<void>();
  const { responder, mensagens } = montar(async () => preso.promise);
  const voz = new VozAoVivo({ pedir: async () => ({ texto: '' }) });
  const call = new CallComBots({ principal: voz, novaVoz: () => voz, bot: () => ficha, bots: () => [ficha], lead: bot,
    abrir: async () => ({ canal, desde: 1 }), acabou() {}, responder, filaUnica: true });
  const primeira = call.pedir('Confira');
  await ciclo();
  const segunda = call.pedir('Outra coisa');
  await ciclo();
  const estados = () => mensagens.filter(m => m.meta.fala).map(m => m.estado);
  try {
    assert.deepEqual(estados(), ['trabalhando', 'fila']);
    await call.encerrar();
    assert.deepEqual(estados(), ['trabalhando', 'trabalhando']);
  } finally {
    preso.resolve();
    await Promise.all([primeira, segunda]);
  }
});

test('desligar preserva a ferramenta que já passou para segundo plano', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const preso = Promise.withResolvers<void>();
  const { c, responder, mensagens } = montar(async () => {
    c.passoNaVoz(bot, 'Read');
    await preso.promise;
    return 'Achei os dados.';
  });
  const voz = new VozAoVivo({ pedir: async () => ({ texto: '' }) });
  const call = new CallComBots({ principal: voz, novaVoz: () => voz, bot: () => ficha, bots: () => [ficha], lead: bot,
    abrir: async () => ({ canal, desde: 1 }), acabou() {}, responder, filaUnica: true });
  const pedido = call.pedir('Confira o arquivo');
  await ciclo();
  t.mock.timers.tick(15_001);
  await call.encerrar();
  assert.equal(mensagens[1].estado, 'trabalhando');
  preso.resolve();
  await (await pedido).depois;
  assert.equal(mensagens[1].estado, 'feita');
  assert.equal(mensagens[1].texto, 'Achei os dados.');
});

test('a voz espera a entrega de fundo e guarda só a parte pública no chat', async () => {
  const dados = { id: 'a', de: bot, para: 'produto', objetivo: 'Pesquisa' };
  const fim = Promise.withResolvers<object>();
  let entregar!: (resposta: object) => void;
  const { responder, mensagens } = montar(async op => {
    op.soltar({ fim: fim.promise, parar() {} });
    op.aoPassar(dados);
    entregar = fim => op.aoPassar({ ...dados, fim });
    return 'Estou pedindo a pesquisa.';
  });
  const ouvi: string[] = [];
  await responder(canal, 'Pesquise', [bot], [bot], (_, s) => ouvi.push(s), {
    livre: true, aberta: () => true, presentes: () => [bot], mexer: async () => '', resultado: s => ouvi.push(s),
  });
  assert.deepEqual(ouvi, []);
  const resultado = 'Custa dez.\nProva: {"acao":true,"detalhe":"interno"}';
  entregar({ status: 'pronto', texto: resultado });
  fim.resolve({ filhos: [{ bot: 'produto', status: 'pronto', resultado, filhos: [] }] });
  await ciclo();
  assert.equal(ouvi.length, 1);
  assert.match(ouvi[0]!, /Custa dez/);
  assert.equal(mensagens.at(-1).texto, 'Custa dez.');
  assert.doesNotMatch(JSON.stringify([ouvi, mensagens.at(-1).meta.prova, mensagens[1].meta.ajuda, mensagens[1].meta.filhos]), /interno/);
});

test('pausa tudo corta o som na hora e chega inteira ao modelo. Silêncio só corta', async t => {
  const ordem: string[] = [];
  const voz = { calar: () => ordem.push('corte'), ativa: true, anunciar() {} } as unknown as VozAoVivo;
  const call = new CallComBots({ principal: voz, novaVoz: () => voz, bot: () => ficha, bots: () => [ficha], lead: bot,
    abrir: async () => ({ canal, desde: 1 }), acabou() {}, ehParar: () => true, parar: async () => null,
    responder: async (_, texto, _b, _p, dizer) => { ordem.push(texto); dizer(bot, 'Ok.'); } });
  call.comecar();
  t.after(() => call.encerrar());
  await call.pedir('Pausa tudo e me explica o motivo');
  await call.pedir('Silêncio!');
  assert.deepEqual(ordem, ['corte', 'Pausa tudo e me explica o motivo', 'corte']);
});

test('pergunta com o mesmo começo depois do áudio recebe outra resposta', async () => {
  const lidas: string[] = [];
  const { falar, mensagens } = montar(async (_, texto) => { lidas.push(texto); });
  await falar('Onde fica o arquivo');
  await falar('Onde fica o arquivo da reunião');
  assert.deepEqual(lidas, ['Onde fica o arquivo', 'Onde fica o arquivo da reunião']);
  assert.deepEqual(mensagens.filter(m => m.autor === 'voce').map(m => m.texto), lidas);
});

test('após 15 segundos a continuação aguarda o fim da ferramenta e reaproveita a ação', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const liberar = Promise.withResolvers<void>();
  const comecou = Promise.withResolvers<void>();
  const sinais: AbortSignal[] = [];
  const contextos: string[] = [];
  let gravacoes = 0;
  const { c, falar, mensagens } = montar(async op => {
    sinais.push(op.fala.signal);
    contextos.push(op.contexto);
    c.passoNaVoz(bot, 'arquivo_escrever');
    const a = sinais.length === 1 ? { texto: 'oi', arquivo: 'a.md' } : { arquivo: 'a.md', texto: 'oi' };
    const tarefa = c.ferramentaNaVoz('arquivo_escrever', a, async () => {
      gravacoes++;
      comecou.resolve();
      await liberar.promise;
      c.comprovante(bot, 'arquivo_escrever', 'a.md', undefined, 'Salvei a.md.');
      return { content: [{ type: 'text', text: 'Salvei.' }] };
    });
    if (sinais.length === 1) await new Promise(ok => op.fala.signal.addEventListener('abort', ok));
    else await tarefa;
  });
  const primeira = new AbortController();
  const antes = falar('Grava no arquivo', primeira.signal);
  await comecou.promise;
  t.mock.timers.tick(15_001);
  primeira.abort();
  const depois = falar('Grava no arquivo e lê', undefined, true);
  await ciclo();
  assert.equal(sinais[0]?.aborted, true);
  assert.equal(sinais.length, 1);
  liberar.resolve();
  await Promise.all([antes, depois]);
  assert.equal(sinais.length, 2);
  assert.equal(gravacoes, 1);
  assert.equal(mensagens[1].estado, 'parada');
  assert.equal(mensagens[1].meta.comprovantes[0].arquivo, 'a.md');
  assert.equal(mensagens[2].meta.pedido, mensagens[1].meta.pedido);
  assert.match(contextos[1]!, /Salvei a.md/);
});

test('conferência do combinado corrige uma vez e mantém o elo no fechamento', async () => {
  let rodadas = 0, conferencias = 0;
  const { c, store, mensagens } = montar(async op => {
    rodadas++;
    if (rodadas === 1) return 'Enviei.\nProva: {"acao":true}';
    if (rodadas === 2) op.soltar({ fim: Promise.resolve({ fecho: 'Voltei', filhos: [] }) });
  }, { conferirAcao: async () => { conferencias++; return '{"falsa":true}'; } });
  const p = await c.dizer(canal, 'night', 'Faça o combinado.', { daCall: true });
  await store.criarMensagem({ autor: bot, canal, estado: 'fila', texto: '', meta: { pedido: p.id, elo: 11 } });
  await (c as any).andarFila(bot);
  await ciclo();
  assert.equal(conferencias, 1);
  assert.equal(rodadas, 3);
  assert.equal(mensagens[2].meta.elo, 11);
  assert.equal(mensagens[3].meta.elo, 12);
  assert.equal(mensagens[3].meta.correcaoAcao, true);
  assert.equal(mensagens[3].meta.origemAjuda, mensagens[2].id);
  assert.equal(mensagens[2].meta.ajudaPendente, undefined);
});

test('a porta deixa passar só o que faltou e uma nova fala independente pode repetir a ação', async () => {
  const criadas: string[] = [];
  const { c, falar } = montar(async (_, pedido) => {
    const sessao = (await porta.abrir({ ...ficha, conectores: [] } as any, 'teste', { voz: true }))!;
    const criar = (titulo: string) => porta.atender(sessao.token, {
      id: 1, method: 'tools/call', params: { name: 'tarefa_criar', arguments: { titulo } },
    });
    try {
      await criar('Arte');
      if (pedido.endsWith('e vídeo')) await criar('Vídeo');
    } finally { sessao.fechar(); }
  });
  const porta = new PortaDeFerramentas({
    base: () => 'local', conectores: { listar: () => [] }, eventos,
    criarTarefa: async (_: string, titulo: string) => { criadas.push(titulo); return 'Criada.'; },
    comprovante: (b: string, nome: string) => c.comprovante(b, nome),
    ferramentaNaVoz: c.ferramentaNaVoz.bind(c),
  } as any);
  await falar('Crie uma tarefa para arte');
  await falar('Crie uma tarefa para arte e vídeo', undefined, true);
  await falar('Crie uma tarefa para arte de novo');
  assert.deepEqual(criadas, ['Arte', 'Vídeo', 'Arte']);
});

test('eco de sim pede repetição e não decide o cartão', async t => {
  let decisoes = 0;
  const v = new VozAoVivo({ pedir: async () => ({ texto: '' }), criarCliente: () => new VozDireta({
    abrirVoz: async (_, _r, voz) => ({ sdp: 'v=0', voz }),
  }) });
  const { sessionId } = await v.iniciar('v=0', { pelaTranscricao: true, ouvirCartao: () => async () => {
    decisoes++; return { texto: '' };
  } });
  t.after(() => v.pararTudo());
  v.anunciar({ tipo: 'transcricao', papel: 'night', quem: bot, texto: 'Preciso do seu sim.' });
  v.receberCanal(sessionId, [{ type: 'turn.created', turn: { id: 'a', role: 'user' } },
    { type: 'turn.done', turn: { id: 'a', role: 'user', transcript: 'sim' } }]);
  await ciclo();
  assert.equal(decisoes, 0);
  assert.match(JSON.stringify(v.canalDesde(0)), /Pode repetir/);
});

test('o Codex vê as imagens na ordem e devolve o JSON inteiro', async () => {
  const olho = new OlhoCodex(async cmd => {
    assert.equal(cmd.bin, 'codex-falso');
    assert.ok(cmd.args.includes('read-only'));
    assert.deepEqual(cmd.args.filter(a => a.startsWith('--image=')).map(a => a.slice(-5)), ['1.jpg', '2.jpg']);
    const text = JSON.stringify([{ cena: 'a'.repeat(2100) }, { cena: 'fim' }]);
    return { code: 0, morto: false, stderr: '', stdout: JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text } }) };
  }, 'teste', 'codex-falso');
  const vistos = await olho.ver([{ arquivo: '1.jpg', t: 0 }, { arquivo: '2.jpg', t: 9 }], 'teste', new AbortController().signal);
  assert.equal(vistos[1]?.cena, 'fim');
});

for (const voz of [true, false]) test('limite do Codex e autorização única por ' + (voz ? 'voz' : 'texto'), async t => {
  const enviados: string[] = [];
  const ate = Date.now() + 3_600_000;
  const { c, mensagens, falar } = montar(async () => { throw new Error('IA no limite de uso'); }, {
    volta: () => ate,
    confirmaClaude: async (r: string) => r === 'pode ser desta vez',
    claudeUmaVez: async (_: string, pedido: string) => { enviados.push(pedido); return { ok: true, texto: 'Aqui está.' }; },
  });
  t.after(() => c.parar());
  const dizer = async (texto: string) => {
    if (voz) await falar(texto);
    else { await c.enviar(canal, { texto, digitou: true }); await ciclo(); }
  };
  await dizer('Qual é a capital da França?');
  const aviso = mensagens[1];
  assert.ok(aviso.texto.includes(new Date(ate).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })));
  assert.match(aviso.texto, /Codex.*Claude.*só a este pedido/);
  assert.deepEqual(enviados, []);
  await dizer('pode ser desta vez');
  await c.usarClaude(aviso.id);
  assert.deepEqual(enviados, ['Qual é a capital da França?']);
  assert.equal(mensagens.at(-1).texto, 'Aqui está.');
});

test('sem modelo para interpretar a fala, o botão autoriza uma única vez o pedido original', async () => {
  const enviados: string[] = [];
  const { c, falar, mensagens } = montar(async () => {}, {
    volta: () => Date.now() + 60_000,
    confirmaClaude: async () => { throw new Error('IA no limite de uso'); },
    claudeUmaVez: async (_: string, pedido: string) => { enviados.push(pedido); return { ok: true, texto: 'Certo.' }; },
  });
  await falar('Pergunta original');
  const oferta = mensagens.at(-1);
  await falar('pode');
  assert.deepEqual(enviados, []);
  assert.match(mensagens.at(-1).texto, /botão/);
  await Promise.all([c.usarClaude(oferta.id), c.usarClaude(oferta.id)]);
  assert.deepEqual(enviados, ['Pergunta original']);
});

test('a oferta antiga perde a validade quando Joel completa a fala e a imagem fica no Codex', async () => {
  let envios = 0;
  const { c, falar, mensagens } = montar(async () => {}, {
    volta: () => Date.now() + 60_000,
    claudeUmaVez: async () => { envios++; return { ok: true, texto: 'Certo.' }; },
  });
  await falar('Onde fica');
  const antiga = mensagens.at(-1);
  await falar('Onde fica a pasta', undefined, true);
  await c.usarClaude(antiga.id);
  const pedido = await c.dizer(canal, 'voce', 'Olhe a imagem', { voz: true });
  pedido.anexos.push({ nome: 'foto.jpg', arquivo: 'foto.jpg', tipo: 'image/jpeg', bytes: 100 });
  const resposta = await c.vez(bot, pedido);
  assert.doesNotMatch(resposta.texto, /Claude/);
  assert.equal(envios, 0);
});

test('o aviso em inglês preserva a hora e o alcance da autorização', async () => {
  const g = globalThis as any;
  g.localStorage = { getItem: () => 'en' };
  g.document = { documentElement: {} };
  try {
    // @ts-expect-error A tela é JS puro.
    const { traduzir } = await import('../src/app/tela/idioma.js');
    const { falar, mensagens } = montar(async () => {}, { volta: () => new Date(2030, 1, 2, 15, 37).getTime() });
    await falar('Que horas são?');
    assert.match(traduzir(mensagens.at(-1).texto), /15:37.*Claude.*just this request/);
    assert.equal(traduzir('Sim, usar Claude só desta vez'), 'Yes, use Claude just this once');
  } finally { delete g.document; delete g.localStorage; }
});

test('a recusa fecha a oferta sem entregar o pedido ao Claude', async () => {
  let envios = 0;
  const { c, falar, mensagens } = montar(async () => {}, {
    volta: () => Date.now() + 60_000, confirmaClaude: async () => false,
    claudeUmaVez: async () => { envios++; return { ok: true, texto: 'Certo.' }; },
  });
  await falar('Quanto é dois mais dois?');
  const aviso = mensagens.at(-1);
  await falar('Prefiro esperar.');
  await c.usarClaude(aviso.id);
  assert.equal(envios, 0);
  assert.equal(mensagens.at(-1).texto, 'Tudo bem. Não vou usar o Claude.');
});
