import assert from 'node:assert/strict';
import { test, before, after, type TestContext } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import { BotRunner } from '../src/bots/runner.ts';
import { Capacidade, capacidade } from '../src/bots/capacidade.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';
import { Orquestra, type TrabalhoSolto } from '../src/bots/orquestra.ts';
import { lerPedidos } from '../src/bots/mensagens.ts';
import { MAX_FRENTES } from '../src/bots/prompt.ts';
import { Conversas } from '../src/casa/conversas.ts';
import { CasaStore } from '../src/casa/store.ts';
import { Eventos } from '../src/casa/eventos.ts';
import { CallComBots, conversaDaEquipe, type ControleDaLigacao } from '../src/app/call.ts';
import { VozAoVivo } from '../src/app/voz-ao-vivo.ts';

const pasta = mkdtempSync(join(tmpdir(), 'mini-voz-'));
let store: CasaStore;
// As frentes simuladas só terminam depois de todas entrarem. A memória da máquina varia.
function comMemoria(t: TestContext) {
  const vagas = new Capacidade(() => 8 * 1024 ** 3, 4, 8, () => 12);
  t.mock.method(capacidade, 'usar', vagas.usar.bind(vagas));
}
before(async () => { store = await CasaStore.open('pglite:' + join(pasta, 'casa_test')); });
after(async () => { await store?.close(); rmSync(pasta, { recursive: true, force: true }); });

async function ate(pronto: () => boolean) {
  for (let i = 0; i < 500; i++) { if (pronto()) return; await esperar(10); }
  assert.fail('Não terminou no tempo de teste.');
}

async function montar(t: TestContext, canal: string) {
  comMemoria(t);
  const bots = new MemoriaBotStore();
  const registro = carregarBots('bots');
  const nomes = ['radar', 'produto', 'marketing', 'design'];
  for (const b of registro.bots.values()) b.skills = [];
  const voz: string[] = [], falado: string[] = [], entregas: string[] = [], motores: string[] = [];
  const rodando = new Map<string, { soltar(): void; sinal: AbortSignal }>();
  let resposta = '', max = 0, cortar = '';
  let conversas: Conversas;
  const runner = new BotRunner({
    registro, pastaTrabalho: pasta, pastaSkills: [], store: bots, juiz: () => null, maxVoltas: 0,
    codexBin: 'codex', claudeBin: 'fora',
    executar: async (cmd, sinal) => {
      motores.push(cmd.bin);
      let text = resposta;
      // O radar também só lê, mas no trabalho dele.
      if (cmd.args.includes('read-only') && !/radar$/.test(cmd.cwd)) {
        voz.push(cmd.args.at(-1)!);
        if (cortar) text = await conversas.pararOutros('dr-night', ['dr-night'], cortar);
      } else {
        const bot = nomes.find(b => cmd.args.at(-1)!.includes('Entrega de ' + b))!;
        const fim = Promise.withResolvers<void>();
        rodando.set(bot, { soltar: fim.resolve, sinal });
        max = Math.max(max, rodando.size);
        sinal.addEventListener('abort', () => fim.resolve(), { once: true });
        await fim.promise;
        rodando.delete(bot);
        text = 'Status: pronto\nResultado: Pronto para ' + bot + '. Segunda frase.\n\nTerceira frase.\nProva: exemplo local.';
      }
      return { code: sinal.aborted ? 1 : 0, stdout: JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text } }), stderr: '', morto: sinal.aborted };
    },
  });
  const time = new Orquestra(runner, bots, { esperaMs: 5 });
  conversas = new Conversas({ store, time, eventos: new Eventos(), juntarMs: 0,
    aoResponder: (_, m) => { if (m.meta.mini) entregas.push(m.texto); } });
  time.podeSeguir = (bot, desde) => conversas.podeSeguir(bot, desde);
  const vida = new AbortController();
  const controle: ControleDaLigacao = {
    vida: vida.signal, sinal: vida.signal, aberta: () => !vida.signal.aborted, presentes: () => ['dr-night', 'produto'],
    mexer: async () => '', resultado: t => { if (!vida.signal.aborted) falado.push(t); },
  };
  await store.garantirCanal({ id: canal, tipo: 'direto', nome: canal, bots: ['dr-night'] });
  const pedir = async (para: string[]) => {
    resposta = para.length ? 'Vou passar ao time.\n```night_mandar\n' +
      JSON.stringify(para.map(bot => ({ para: bot, objetivo: 'Entrega de ' + bot }))) + '\n```' : 'Aqui está.';
    const m = await conversas.dizer(canal, 'voce', 'Pedido novo', { voz: true });
    return conversas.vez('dr-night', m, '', false, controle);
  };
  return { bots, parar: (id: string) => { cortar = id; return pedir([]); }, pedir, rodando, vida, voz, falado, entregas, nomes, conversas, motores, max: () => max };
}

for (const voz of [true, false]) test(`pesquisa por ${voz ? 'voz' : 'chat'} abre quatro frentes simultâneas, mostra a fonte e devolve uma síntese mesmo com uma falha`, async t => {
  const canal = voz ? 'pesquisa-voz' : 'pesquisa-chat';
  comMemoria(t);
  const registro = carregarBots('bots');
  for (const bot of registro.bots.values()) bot.skills = [];
  const nomes = ['radar', 'produto', 'marketing', 'olheiro', 'chefe'];
  const perguntas = nomes.map(para => ({ tipo: 'pesquisa', para, objetivo: 'Qual a fonte de ' + para + '?' }));
  const liberar = Promise.withResolvers<void>();
  const frentes: string[] = [], falas: string[] = [], passos: string[] = [];
  let fecho = '';
  const bots = new MemoriaBotStore(), eventos = new Eventos();
  eventos.ouvir(e => { if (e.tipo === 'vivo' && e.canal === canal) passos.push(e.ferramenta ?? ''); });
  const runner = new BotRunner({
    registro, pastaTrabalho: pasta, pastaSkills: [], store: bots, juiz: () => null, maxVoltas: 0,
    codexBin: 'codex', claudeBin: 'fora', casa: { aoMudar: v => conversas.aoVivo(v) },
    executar: async cmd => {
      const pedido = cmd.args.at(-1)!;
      let text = 'Aqui está.';
      if (pedido.includes('Respostas dos bots')) {
        fecho = pedido;
        text = 'Síntese com uma dúvida e https://prova.test/radar';
      } else if (pedido.includes('pedido privado')) {
        text = '```night_mandar\n' + JSON.stringify(perguntas) + '\n```';
      } else if (pedido.includes('Qual a fonte de')) {
        const nome = nomes.find(n => pedido.includes('de ' + n + '?'))!;
        frentes.push(nome);
        assert.ok(cmd.args.includes('read-only') && cmd.args.includes('web_search="live"'));
        assert.ok(!cmd.args.join('').includes('privado'));
        cmd.aoSair?.(JSON.stringify({ type: 'item.completed', item: { type: 'web_search', action: { type: 'open_page', url: 'https://prova.test/' + nome + '?token=segredo' } } }) + '\n');
        await liberar.promise;
        if (nome === 'produto') throw Error('fonte indisponível');
        text = 'Status: pronto\nResultado: ' + 'dados '.repeat(400) + '\nProva: https://prova.test/' + nome;
      }
      return { code: 0, stdout: JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text } }), stderr: '', morto: false };
    },
  });
  const time = new Orquestra(runner, bots, { esperaMs: 5 });
  const conversas = new Conversas({ store, time, eventos, juntarMs: 0, aoResponder: (_, m) => {
    if (!voz && m.texto) falas.push(m.texto);
  } });
  t.after(async () => { liberar.resolve(); await conversas.pararTudo(); conversas.parar(); });
  await store.garantirCanal({ id: canal, tipo: 'direto', nome: canal, bots: ['dr-night'] });
  const vida = new AbortController();
  const controle: ControleDaLigacao = { vida: vida.signal, sinal: vida.signal, aberta: () => true, presentes: () => ['dr-night'],
    mexer: async () => '', resultado: x => falas.push(x) };
  const pedir = async (texto: string) => conversas.vez('dr-night', await conversas.dizer(canal, 'voce', texto, { voz }), '', false, voz ? controle : undefined);
  assert.equal((await pedir('pergunta simples')).texto, 'Aqui está.');
  if (!voz) await ate(() => falas.length === 1);
  assert.equal(frentes.length, 0);
  falas.length = 0;
  await pedir('pedido privado');
  await ate(() => frentes.length >= 4);
  assert.deepEqual(frentes.slice().sort(), nomes.slice(0, 4).sort());
  assert.ok(passos.some(x => x.includes('prova.test')) && !passos.join('').includes('segredo'));
  liberar.resolve();
  await ate(() => !!fecho && falas.length > 0);
  assert.match(fecho, /pedido privado/);
  assert.match(fecho, /produto \(bloqueado\)/);
  for (const nome of ['radar', 'marketing', 'olheiro']) assert.ok(fecho.includes('https://prova.test/' + nome));
  assert.deepEqual(falas, ['Síntese com uma dúvida e https://prova.test/radar']);
  assert.equal(frentes.length, 4);
});

const bloco = (itens: object[]) => '```night_mandar\n' + JSON.stringify(itens) + '\n```';
const proprias = ['A', 'B', 'C'].map((letra, i) => ({ tipo: 'pesquisa', objetivo: 'Fonte ' + letra, ...(i === 1 ? { para: 'dr-night' } : {}) }));

test('frente própria exige web, dispensa contatos e divide o teto com os outros bots', () => {
  const bot = { ...carregarBots('bots').bots.get('dr-night')!, podeFalarCom: ['radar'] };
  assert.equal(lerPedidos(bloco(proprias), { ...bot, web: false }, () => true).pedidos.length, 0);
  assert.equal(lerPedidos(bloco([{ para: bot.nome, objetivo: 'Entrega' }]), bot, () => true).pedidos.length, 0);
  const { pedidos } = lerPedidos(bloco([
    proprias[0]!, { ...proprias[0], para: bot.nome }, { ...proprias[1], para: 'radar' },
    { ...proprias[2], para: 'radar' }, proprias[2]!,
    ...Array.from({ length: MAX_FRENTES }, (_, i) => ({ tipo: 'pesquisa', objetivo: String(i) })),
  ]), bot, n => n === 'radar');
  assert.equal(pedidos.length, MAX_FRENTES);
  assert.deepEqual(pedidos.map(p => p.objetivo), ['Fonte A', 'Fonte B', 'Fonte C', '0']);
  assert.deepEqual(pedidos.map(p => p.para), [bot.nome, 'radar', bot.nome, bot.nome]);
});

function pesquisaPropria(t: TestContext, misturar = false) {
  comMemoria(t);
  const bots = new MemoriaBotStore(), registro = carregarBots('bots');
  for (const bot of registro.bots.values()) bot.skills = [];
  const liberar = Promise.withResolvers<void>(), conversa = Promise.withResolvers<void>();
  const sinais = new Map<string, AbortSignal>(), fechamentos: string[] = [], indices: number[] = [];
  const pedidos = misturar ? [...proprias, { tipo: 'pesquisa', para: 'radar', objetivo: 'Fonte D' }] : proprias;
  const runner = new BotRunner({
    registro, pastaTrabalho: pasta, pastaSkills: [], store: bots, juiz: () => null, maxVoltas: 0,
    codexBin: 'codex', claudeBin: 'fora', casa: {
      conta: (_, __, ___, indice) => { if (indice !== undefined) indices.push(indice); return { id: 'teste', env: {} }; },
    },
    executar: async (cmd, sinal) => {
      const pedido = cmd.args.at(-1)!;
      let text = 'Resposta imediata.';
      if (pedido.includes('Respostas dos bots')) {
        fechamentos.push(pedido);
        text = 'Síntese final.';
      } else if (pedido.startsWith('Fonte ')) {
        assert.ok(cmd.args.includes('read-only') && cmd.args.includes('web_search="live"'));
        assert.ok(!cmd.args.join('').includes('assunto privado'));
        sinais.set(pedido, sinal);
        const parada = Promise.withResolvers<void>();
        sinal.addEventListener('abort', () => parada.resolve(), { once: true });
        await Promise.race([liberar.promise, parada.promise]);
        text = 'Status: pronto\nResultado: Achado ' + pedido + '\nProva: link';
      } else if (pedido.includes('conversa em curso')) {
        sinais.set('conversa', sinal);
        await conversa.promise;
      } else if (!pedido.includes('nova mensagem')) {
        text = bloco(pedidos);
      }
      return { code: sinal.aborted ? 1 : 0, stdout: JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text } }), stderr: '', morto: sinal.aborted };
    },
  });
  const time = new Orquestra(runner, bots, { esperaMs: 5 });
  t.after(() => { liberar.resolve(); conversa.resolve(); time.pararTudo(); });
  return { bots, time, sinais, liberar, conversa, fechamentos, indices };
}

for (const voz of [true, false]) test(`três frentes próprias por ${voz ? 'voz' : 'chat'} com os demais pausados, nova conversa livre e uma síntese`, { timeout: 15_000 }, async t => {
  const canal = voz ? 'proprias-voz' : 'proprias-chat';
  const { time, sinais, liberar, fechamentos, indices, bots } = pesquisaPropria(t);
  const respostas: string[] = [];
  const c = new Conversas({ store, time, eventos: new Eventos(), juntarMs: 0,
    aoResponder: (_, m) => { if (m.meta.pesquisa) respostas.push(m.texto); } });
  t.after(async () => { await c.pararTudo(); c.parar(); });
  time.podeSeguir = (bot, desde) => c.podeSeguir(bot, desde);
  const outros = c.nomes().filter(n => n !== 'dr-night');
  await c.pararOutros('dr-night', outros);
  await store.garantirCanal({ id: canal, tipo: 'direto', nome: canal, bots: ['dr-night'] });
  const vida = new AbortController();
  const controle: ControleDaLigacao = { vida: vida.signal, sinal: vida.signal, aberta: () => true, presentes: () => ['dr-night'], mexer: async () => '' };
  const pedir = async (texto: string) => c.vez('dr-night', await c.dizer(canal, 'voce', texto, { voz, digitou: !voz }), '', false, voz ? controle : undefined);
  const inicial = await pedir('assunto privado');
  await ate(() => sinais.size === 3);
  const ids = time.aoVivo().map(v => v.tarefaId).sort();
  assert.equal(new Set(ids).size, 3);
  assert.deepEqual(indices.sort(), [0, 0, 1, 1, 2, 2]); // Escolha e conferência antes de chamar a CLI.
  assert.deepEqual(time.rodando(), []);
  assert.equal((await pedir('nova mensagem')).texto, 'Resposta imediata.');
  assert.deepEqual(time.aoVivo().map(v => v.tarefaId).sort(), ids);
  assert.ok(outros.every(n => c.pausado(n)));
  assert.equal(fechamentos.length, 0);
  liberar.resolve();
  await ate(() => respostas.length > 0);
  assert.deepEqual(respostas, ['Síntese final.']);
  assert.equal(fechamentos.length, 1);
  for (const p of proprias) assert.ok(fechamentos[0]!.includes('Achado ' + p.objetivo));
  const ajuda = (await store.mensagem(inicial.id))!.meta.ajuda as { id: string; estado: string }[];
  assert.deepEqual(ajuda.map(a => a.id).sort(), ids);
  assert.ok(ajuda.every(a => a.estado === 'feito'));
  assert.deepEqual((await bots.mensagens()).map(m => m.id).sort(), ids);
});

for (const acao of ['tudo', 'bot', 'trecho', 'uma', 'cartão'] as const) test(`parar ${acao} durante três frentes próprias`, async t => {
  const { time, sinais, liberar, conversa, bots } = pesquisaPropria(t);
  const conversar = () => time.executar('dr-night', 'conversa em curso', undefined, undefined, undefined, { modo: 'conversa' });
  const anterior = acao === 'cartão' ? conversar() : null;
  if (anterior) await ate(() => sinais.has('conversa'));
  let solto!: TrabalhoSolto;
  await time.executar('dr-night', 'assunto privado', undefined, undefined, undefined, {
    modo: 'conversa', voz: acao === 'uma' || !!anterior, soltar: s => { solto = s; },
  });
  await ate(() => proprias.every(p => sinais.has(p.objetivo)));
  if (acao === 'uma' || acao === 'cartão') {
    const nova = anterior ?? conversar();
    await ate(() => sinais.has('conversa'));
    const id = time.aoVivo().find(v => v.pedido === 'Fonte B')!.tarefaId;
    if (acao === 'uma') solto.pararMini!(id, 'dr-night');
    else time.pararFrente('dr-night', id);
    for (const [nome, sinal] of sinais) assert.equal(sinal.aborted, nome === 'Fonte B');
    liberar.resolve();
    const { fecho } = await solto.fim;
    assert.match(fecho!, /Achado Fonte A/);
    assert.match(fecho!, /Achado Fonte C/);
    assert.doesNotMatch(fecho!, /Achado Fonte B/);
    assert.equal((await bots.tarefa(id))?.estado, 'blocked');
    assert.deepEqual(time.rodando(), ['dr-night']);
    assert.equal(time.aoVivo().length, 1);
    conversa.resolve();
    assert.equal((await nova).raiz.resultado, 'Resposta imediata.');
  } else {
    if (acao === 'tudo') assert.deepEqual(time.pararTudo(), ['dr-night']);
    if (acao === 'bot') time.cancelar('dr-night');
    if (acao === 'trecho') solto.parar();
    for (const sinal of sinais.values()) assert.ok(sinal.aborted);
    assert.equal((await solto.fim).fecho, null);
  }
  assert.deepEqual(time.aoVivo(), []);
});

test('parar uma resposta preserva as frentes do mesmo bot em outra conversa', async t => {
  const { time, sinais, conversa, liberar } = pesquisaPropria(t);
  const c = new Conversas({ store, time, eventos: new Eventos(), juntarMs: 0 });
  t.after(() => c.parar());
  const pedir = async (canal: string, texto: string) => {
    await store.garantirCanal({ id: canal, tipo: 'direto', nome: canal, bots: ['dr-night'] });
    return c.vez('dr-night', await c.dizer(canal, 'voce', texto, { digitou: true }));
  };
  const pesquisa = await pedir('pesquisa-isolada', 'assunto privado');
  await ate(() => sinais.size === 3);
  const outra = pedir('outra-conversa', 'conversa em curso');
  await ate(() => sinais.has('conversa'));
  const resposta = (await store.emEstado('trabalhando', 'dr-night')).find(m => m.canal === 'outra-conversa')!;
  await c.pararMensagem(resposta.id);
  assert.ok(sinais.get('conversa')!.aborted);
  conversa.resolve();
  assert.equal((await outra).estado, 'parada');
  for (const p of proprias) assert.ok(!sinais.get(p.objetivo)!.aborted);
  await c.pararMensagem(pesquisa.id);
  for (const p of proprias) assert.ok(sinais.get(p.objetivo)!.aborted);
  liberar.resolve();
  await ate(() => !c.ocupada());
});

test('reiniciar uma frente no quadro mantém a pesquisa e o cancelamento pelo cartão', async t => {
  const { time, sinais, bots } = pesquisaPropria(t);
  let solto!: TrabalhoSolto;
  await time.executar('dr-night', 'assunto privado', undefined, undefined, undefined, {
    modo: 'conversa', soltar: s => { solto = s; },
  });
  await ate(() => sinais.size === 3);
  const id = time.aoVivo().find(v => v.pedido === 'Fonte B')!.tarefaId;
  solto.parar();
  await solto.fim;
  sinais.clear();
  const { depois } = await time.comecar(id);
  assert.ok(depois);
  await ate(() => sinais.has('Fonte B'));
  assert.equal(time.aoVivo().find(v => v.tarefaId === id)?.frentePropria, true);
  assert.equal((await bots.rodadas({ tarefaId: id }))[0]!.origem, 'pesquisa');
  time.pararFrente('dr-night', id);
  assert.ok(sinais.get('Fonte B')!.aborted);
  await depois;
  assert.equal((await bots.tarefa(id))!.estado, 'blocked');
});

test('parar o pedido interrompe a síntese do ajudante', async t => {
  comMemoria(t);
  const bots = new MemoriaBotStore(), registro = carregarBots('bots');
  for (const bot of registro.bots.values()) bot.skills = [];
  const liberar = Promise.withResolvers<void>();
  let sintese: AbortSignal | undefined;
  const runner = new BotRunner({
    registro, pastaTrabalho: pasta, pastaSkills: [], store: bots, juiz: () => null, maxVoltas: 0,
    codexBin: 'codex', claudeBin: 'fora',
    executar: async (cmd, sinal) => {
      const pedido = cmd.args.at(-1)!;
      let text = 'Status: pronto\nResultado: Achado.\nProva: link';
      if (pedido.includes('Respostas dos bots')) {
        sintese = sinal;
        sinal.addEventListener('abort', () => liberar.resolve(), { once: true });
        await liberar.promise;
      } else if (pedido.includes('consulte uma fonte')) {
        // O ajudante também recebe o pedido original: a parte dele vem antes na conferência.
        text += '\n' + bloco([proprias[0]!]);
      } else if (pedido.includes('delegue')) {
        text = bloco([{ para: 'radar', tipo: 'opiniao', objetivo: 'consulte uma fonte' }]);
      }
      return { code: 0, stdout: JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text } }), stderr: '', morto: sinal.aborted };
    },
  });
  const time = new Orquestra(runner, bots, { esperaMs: 5 });
  t.after(() => { liberar.resolve(); time.pararTudo(); });
  let solto!: TrabalhoSolto;
  await time.executar('dr-night', 'delegue', undefined, undefined, undefined, {
    modo: 'conversa', soltar: s => { solto = s; },
  });
  await ate(() => !!sintese);
  assert.deepEqual(time.rodando(), ['radar']);
  solto.parar();
  assert.ok(sintese!.aborted);
  assert.equal((await solto.fim).fecho, null);
  assert.deepEqual(time.rodando(), []);
});

test('última ajuda concluída continua recuperável até enfileirar uma única síntese', async () => {
  const canal = 'sintese-atomica';
  await store.garantirCanal({ id: canal, tipo: 'direto', nome: canal, bots: ['dr-night'] });
  const m = await store.criarMensagem({ canal, autor: 'dr-night', texto: 'Pesquisando',
    meta: { ajudaPendente: true, ajuda: [{ estado: 'feito' }] } });
  const aberta = async () => (await store.comAjudaAberta()).some(x => x.id === m.id);
  assert.ok(await aberta());
  const fechar = (fecho: string) => store.fecharAjuda(m.id, { filhos: ['resultado'] }, { fecho });
  await assert.rejects(fechar('inválido\u0000'));
  assert.ok(await aberta());
  const filas = (await Promise.all([fechar('resultado'), fechar('resultado')])).filter(Boolean);
  assert.equal(filas.length, 1);
  assert.equal(filas[0]!.meta.origemAjuda, m.id);
  assert.equal(filas[0]!.estado, 'fila');
  assert.ok(!await aberta());
  await store.mudarMensagem(filas[0]!.id, { estado: 'feita' });
});

test('falha ao salvar a resposta inicial libera a casa ao terminar a pesquisa', async t => {
  const { time, sinais, liberar } = pesquisaPropria(t);
  const canal = 'falha-ao-salvar-pesquisa';
  const c = new Conversas({ store, time, eventos: new Eventos(), juntarMs: 0 });
  t.after(() => c.parar());
  await store.garantirCanal({ id: canal, tipo: 'direto', nome: canal, bots: ['dr-night'] });
  const mudar = store.mudarMensagem.bind(store);
  t.mock.method(store, 'mudarMensagem', async (id: string, dados: Parameters<typeof mudar>[1]) => {
    if (dados.estado === 'feita' && dados.meta?.pediuSintese) throw new Error('falha de gravação');
    return mudar(id, dados);
  });
  const resposta = await c.vez('dr-night', await c.dizer(canal, 'voce', 'assunto privado', { digitou: true }));
  assert.equal(resposta.estado, 'falhou');
  await ate(() => sinais.size === 3);
  assert.ok(c.ocupada());
  liberar.resolve();
  await ate(() => !time.aoVivo().length && !c.ocupada());
});

test('frentes próprias e de outro bot cabem juntas no mesmo pedido', async t => {
  const { time, sinais, liberar, fechamentos } = pesquisaPropria(t, true);
  const fim = time.executar('dr-night', 'assunto privado', undefined, undefined, undefined, { modo: 'conversa' });
  await ate(() => sinais.size === 4);
  assert.deepEqual(time.rodando(), ['radar']);
  liberar.resolve();
  const r = await fim;
  assert.equal(r.rodadas, 6);
  assert.deepEqual(r.raiz.filhos.map(f => f.bot), ['dr-night', 'dr-night', 'dr-night', 'radar']);
  assert.equal(fechamentos.length, 1);
  assert.match(fechamentos[0]!, /Achado Fonte D/);
});

async function pesquisar(t: TestContext, canal: string, maxRodadas: number, falha?: 'ativa' | 'desligou') {
  comMemoria(t);
  const bots = new MemoriaBotStore(), registro = carregarBots('bots');
  for (const bot of registro.bots.values()) bot.skills = [];
  const pedidos = ['radar', 'produto', 'marketing', 'olheiro'].map(para => ({ tipo: 'pesquisa', para, objetivo: 'Fonte de ' + para }));
  const falas: string[] = [], estudos: string[] = [];
  const runner = new BotRunner({
    registro, pastaTrabalho: pasta, pastaSkills: [], store: bots, juiz: () => null, maxVoltas: 0, codexBin: 'codex', claudeBin: 'fora',
    executar: async cmd => {
      const pedido = cmd.args.at(-1)!;
      const fecha = pedido.includes('Respostas dos bots');
      if (fecha && falha) {
        if (falha === 'desligou') vida.abort();
        throw Error('falha interna da síntese');
      }
      const text = fecha ? 'Resumo final.' : pedido.includes('pesquisa privada') ? '```night_mandar\n' + JSON.stringify(pedidos) + '\n```' : 'Status: pronto\nResultado: Dados.\nProva: link';
      return { code: 0, stdout: JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text } }), stderr: '', morto: false };
    },
  });
  const time = new Orquestra(runner, bots, { maxRodadas });
  time.aoConcluir = r => estudos.push(r.bot);
  let terminou = false;
  const c = new Conversas({ store, time, eventos: new Eventos(), juntarMs: 0, aoConcluir: r => { estudos.push(r.bot); },
    aoResponder: (_, m) => { if (m.meta.pesquisa) terminou = true; } });
  t.after(async () => { await c.pararTudo(); c.parar(); });
  await store.garantirCanal({ id: canal, tipo: 'direto', nome: canal, bots: ['dr-night'] });
  const vida = new AbortController();
  const responder = conversaDaEquipe({ store, conversas: c } as Parameters<typeof conversaDaEquipe>[0]);
  await responder(canal, 'pesquisa privada', ['dr-night'], ['dr-night'], (_, texto) => falas.push(texto), {
    livre: true, vida: vida.signal, sinal: vida.signal, aberta: () => true, presentes: () => ['dr-night'], mexer: async () => '', resultado: x => falas.push(x),
  });
  if (maxRodadas > 1) await ate(() => terminou);
  return { rodadas: await bots.rodadas(), estudos, falas };
}

test('frentes e síntese guardam a origem e não ensinam', async t => {
  const { rodadas, estudos } = await pesquisar(t, 'origem', 6);
  assert.deepEqual(estudos, []);
  assert.deepEqual(rodadas.map(r => r.origem).filter(Boolean).sort(), ['pesquisa', 'pesquisa', 'pesquisa', 'pesquisa', 'sintese']);
});

test('a ligação recebe um aviso curto quando a síntese falha', async t => {
  const { falas } = await pesquisar(t, 'falha', 6, 'ativa');
  assert.equal(falas.length, 1);
  assert.match(falas[0]!, /pesquisa/);
  assert.ok(falas[0]!.length < 100 && !falas[0]!.includes('interna'));
  assert.deepEqual((await pesquisar(t, 'desligou', 6, 'desligou')).falas, []);
});

test('o teto reserva a síntese mesmo sem espaço para frentes', async t => {
  for (const teto of [5, 2, 1]) {
    const r = await pesquisar(t, 'teto-' + teto, teto);
    assert.equal(r.rodadas.length, teto);
    if (teto === 1) assert.match(r.falas[0]!, /limite/);
    else assert.deepEqual(r.falas, ['Resumo final.']);
  }
});

test('três trabalham, o quarto espera, uma nova fala vê o retrato e desligar preserva a entrega', async t => {
  const c = await montar(t, 'voz1');
  try {
    await store.pedirAprovacao({ bot: 'radar', ferramenta: 'publicar', resumo: 'teste', detalhe: 'não levar' });
    await c.conversas.pararOutros('dr-night', ['video']);
    const primeira = await c.pedir(c.nomes);
    assert.equal(primeira.texto, 'Vou passar ao time.');
    await ate(() => c.rodando.size === 3);
    assert.equal((await c.pedir([])).texto, 'Aqui está.');
    const estado = c.voz.at(-1)!.split('Retrato atual da casa')[1]!.split('</dados_do_night>')[0]!;
    assert.ok(estado.length < 1200);
    assert.match(estado, /Trabalhando: .*Entrega de/);
    assert.match(estado, /Fila: .*Entrega de/);
    assert.match(estado, /Pausados: olheiro \| video/);
    assert.match(estado, /Na ligação: dr-night \| produto/);
    assert.match(estado, /radar \(publicar\)/);
    assert.ok(!estado.includes('não levar'));
    assert.equal(c.rodando.size, 3);
    c.rodando.values().next().value!.soltar();
    await ate(() => c.falado.length === 1 && c.rodando.size === 3);
    // A voz recebe a entrega com as quebras de linha e conta do jeito dela.
    assert.match(c.falado[0]!, / entregou:\n[\s\S]*Pronto para/);
    c.vida.abort();
    for (const r of c.rodando.values()) { assert.ok(!r.sinal.aborted); r.soltar(); }
    await ate(() => c.entregas.length === 4);
    assert.equal(c.max(), 3);
    assert.equal((await c.bots.rodadas()).filter(r => r.origem === 'mini').length, 4);
    assert.equal(c.falado.length, 1);
    assert.ok(c.entregas.every(e => e.includes('Terceira frase.')));
    assert.equal((await store.mensagens('voz1')).filter(m => m.meta.mini).length, 4);
    assert.equal((await store.mensagens('voz1')).filter(m => m.meta.mini && m.meta.desligou).length, 3);
    assert.deepEqual(c.motores, Array(6).fill('codex'));
  } finally {
    await c.conversas.pararTudo();
    c.conversas.parar();
  }
});

test('parar por id cancela só esse pedido e a próxima fala não derruba o outro', async t => {
  const c = await montar(t, 'voz2');
  try {
    const primeira = await c.pedir(['radar']);
    await c.pedir(['marketing']);
    await ate(() => c.rodando.size === 2);
    const radar = c.rodando.get('radar')!;
    await c.conversas.pararMensagem(primeira.id);
    assert.ok(radar.sinal.aborted);
    assert.ok(!c.rodando.get('marketing')!.sinal.aborted);
    c.rodando.get('marketing')!.soltar();
    await ate(() => c.entregas.some(t => t.includes('marketing')));
    assert.ok(!c.entregas.some(t => t.includes('Pronto para radar')));
  } finally { await c.conversas.pararTudo(); c.conversas.parar(); }
});

test('parar na voz escolhe um mini entre dois do mesmo pedido', async t => {
  const c = await montar(t, 'voz4');
  try {
    await c.pedir(['radar', 'marketing']);
    await ate(() => c.rodando.size === 2);
    await c.pedir([]);
    const id = c.voz.at(-1)!.match(/radar \(pedido de dr-night, id ([a-f0-9]+)\)/)?.[1];
    assert.ok(id);
    const radar = c.rodando.get('radar')!;
    const marketing = c.rodando.get('marketing')!;
    assert.equal((await c.parar(id)).texto, 'Parou o pedido.');
    assert.equal(radar.sinal.aborted, true);
    assert.equal(marketing.sinal.aborted, false);
    marketing.soltar();
    await ate(() => c.entregas.length === 1);
    assert.match(c.entregas[0]!, /marketing/);
  } finally { await c.conversas.pararTudo(); c.conversas.parar(); }
});

test('parar o que está na fila não corta os três ativos e completar a fala supera só o pedido anterior', async t => {
  const c = await montar(t, 'voz5');
  try {
    const primeiro = await c.pedir(c.nomes.slice(0, 3));
    await ate(() => c.rodando.size === 3);
    await c.pedir(['design']);
    await c.pedir([]);
    const id = c.voz.at(-1)!.match(/design \(pedido de dr-night, id ([a-f0-9]+)\)/)?.[1];
    assert.ok(id);
    assert.equal((await c.parar(id)).texto, 'Parou o pedido.');
    for (const r of c.rodando.values()) assert.ok(!r.sinal.aborted);
    c.conversas.superar(String(primeiro.meta.pedido));
    await ate(() => c.rodando.size === 0);
    await esperar(50);
    assert.deepEqual(c.entregas, []);
    assert.equal(c.motores.length, 7);
  } finally { await c.conversas.pararTudo(); c.conversas.parar(); }
});

test('resultado espera o silêncio e não reaparece em outra ligação', async () => {
  let falando = true;
  const falas: string[] = [];
  let entregar!: (texto: string) => void;
  const voz = new VozAoVivo({ pedir: async () => ({ texto: '' }) });
  Object.defineProperty(voz, 'falandoAgora', { get: () => falando });
  voz.dizer = async t => { falas.push(t); return true; };
  const call = new CallComBots({
    lead: 'dr-night', principal: voz, bot: () => null, bots: () => [], novaVoz: () => voz,
    abrir: async () => ({ canal: 'voz3', desde: 1 }), acabou: () => {},
    responder: async (_, __, ___, ____, _____, controle) => { entregar = controle.resultado!; },
  });
  await call.pedir('um pedido');
  entregar('Terminou.');
  await esperar(200);
  assert.deepEqual(falas, []);
  falando = false;
  await ate(() => falas.length === 1);
  await call.encerrar();
  entregar('Outra entrega.');
  assert.deepEqual(falas, ['Terminou.']);
});
