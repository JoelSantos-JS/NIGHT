import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setImmediate as proxima, setTimeout as esperar } from 'node:timers/promises';
import type { Aprendizado, EsperaTurma } from '../src/aprendizado/ensaio.ts';
import { EntregasDoOlheiro } from '../src/aprendizado/entregas.ts';
import type { Turma } from '../src/aprendizado/turma-tipos.ts';
import { Orquestra } from '../src/bots/orquestra.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { BotRunner } from '../src/bots/runner.ts';
import { MemoriaBotStore, PgBotStore } from '../src/bots/store.ts';
import { Conversas } from '../src/casa/conversas.ts';
import { Eventos } from '../src/casa/eventos.ts';
import { PortaDeFerramentas, type OpcoesDaPorta } from '../src/casa/porta-de-ferramentas.ts';
import { Principal } from '../src/casa/principal.ts';
import { CasaStore } from '../src/casa/store.ts';

const bot = 'dr-night', canal = 'bot:' + bot;
const pedido = { links: ['https://example.org/a', 'https://example.org/b'], objetivo: 'Separar folhas', assunto: 'cores' };
const turma: Turma = { ...pedido, id: 'ficha7', avisos: [], falhas: [], especialistas: [], regras: [], lacunas: [],
  destino: { tipo: 'habilidade', porque: 'procedimento' },
  estudo: { origem: 'Grupo', objetivo: pedido.objetivo, perguntas: [], leituras: [{ ia: 'codex', papel: 'receita', resposta: 'ok' }], provas: {}, avisos: [],
    linhas: [{ id: 'L1', parte: 'passos', texto: 'Separe por cor.', prova: 'S1:P1' }] } };

async function montar(t: TestContext, banco = false) {
  const dir = mkdtempSync(join(process.cwd(), 'teste-retorno-'));
  const bots = banco ? await PgBotStore.open('pglite:' + join(dir, 'bots_test')) : new MemoriaBotStore();
  t.after(async () => { await bots.close(); rmSync(dir, { recursive: true, force: true }); });
  const registro = carregarBots('bots');
  const rascunhos: string[] = [], instaladas: string[] = [];
  const principal = new Principal({ bots: () => [...registro.bots.values()], store: { mudancas: async () => [], criarMudanca: async (m: object) => m }, aoMudar() {},
    habilidades: { ler: () => null, versaoAprendida() {}, escrever: (nome: string) => instaladas.push(nome) } } as any);
  const leitura = Promise.withResolvers<Turma>(), avisos: string[] = [];
  type Usar = (name: string, args: object) => Promise<string>;
  const estado = { iniciar: false, pausado: false, resposta: '', status: 'pronto', acao: undefined as ((usar: Usar) => Promise<void>) | undefined,
    agora: Date.now(), autoriza: true, consultas: [] as string[] };
  let chat: Conversas;
  const criar = () => new PortaDeFerramentas({ base: () => 'local', avisar() {}, pastaTurmas: dir,
    conferirAcao: async (p: string) => { estado.consultas.push(p); return JSON.stringify({ autorizou: estado.autoriza }); },
    videos: { turma: { estudar: async (p: { decisoes?: unknown }) => p.decisoes ? { ...await leitura.promise, decisoes: p.decisoes, id: 'decidida' } : leitura.promise } },
    conectores: { listar: () => [] }, oficina: { lerHabilidade: () => null },
    comando: { principal, pedidoDele: () => chat?.pedidoDele(bot) ?? '', falando: () => false, aoMudarTime() {} },
  } as unknown as OpcoesDaPorta);
  let porta = criar(), aprendizado: Aprendizado, token: string;
  const chamadas: { prompt: string; fontes: string[]; estudo?: string }[] = [];
  const runner = new BotRunner({ registro, pastaSkills: ['skills'], pastaTrabalho: dir, store: bots, codexBin: 'simulado',
    juiz: () => null, maxVoltas: 0, casa: { porta: async (b, id, op) => {
      aprendizado = op!.aprendizado!;
      const s = (await porta.abrir(b, id, op))!;
      token = s.token;
      return s;
    } }, executar: async cmd => {
      chamadas.push({ prompt: cmd.args.at(-1)!, fontes: [...aprendizado.fontes], estudo: aprendizado.estudo?.id });
      if (estado.iniciar) {
        estado.iniciar = false;
        const r = await porta.atender(token, { id: 1, method: 'tools/call', params: { name: 'aprender_turma', arguments: pedido } }) as any;
        assert.match(r.result.content[0].text, /segundo plano/);
      }
      if (estado.acao) await estado.acao(async (name, args) => {
        const r = await porta.atender(token, { id: 1, method: 'tools/call', params: { name, arguments: args } }) as any;
        return r.result.content[0].text;
      });
      else if (aprendizado.estudo || aprendizado.fontes.has('Olheiro') && !aprendizado.entrega) {
        const args = { nome: 'agrupar', descricao: 'Agrupar folhas', bot: 'produto', estudo: aprendizado.estudo?.id,
          caso: 'Duas folhas verdes e uma azul.', texto: 'Confira [L1]. Separe as folhas pela cor e conte cada grupo.' };
        const r = await porta.atender(token, { id: 2, method: 'tools/call', params: { name: 'habilidade_criar', arguments: args } }) as any;
        rascunhos.push(r.result.structuredContent?.decisao ?? r.result.content[0].text);
      }
      const text = 'Status: ' + estado.status + '\nResultado: ' + (estado.resposta || 'Teste concluído.') + '\nProva: Conferi as fontes.';
      const eventos = [{ type: 'thread.started', thread_id: 'sessao-' + chamadas.length }, { type: 'item.completed', item: { type: 'agent_message', text } }];
      const leu = { type: 'item.completed', item: { type: 'mcp_tool_call', tool: 'time_ver', server: 'night', arguments: {} } };
      return { code: 0, morto: false, stderr: '', stdout: [leu, ...eventos].map(e => JSON.stringify(e)).join('\n') };
    } });
  await runner.registrarTodos();
  const time = new Orquestra(runner, bots);
  const retornoTurma = (p: EsperaTurma) => porta.retornoTurma(p);
  const fila = () => {
    const f = new EntregasDoOlheiro({ orquestra: time, store: bots, retornoTurma,
      pausado: () => estado.pausado, pausaGeral: async () => false, mudou() {}, concluir: async (_, s) => { avisos.push(s); } });
    t.mock.method(f, 'retomar', () => {});
    return f;
  };
  const conversar = (store: CasaStore) => {
    const c = chat = new Conversas({ store, time, eventos: new Eventos(), retornoTurma, agora: () => estado.agora, esperaMs: 10, juntarMs: 0 });
    t.after(() => c.parar());
    return c;
  };
  return { dir, bots, fila, rascunhos, instaladas, chamadas, estado, leitura, avisos, conversar, reabrir() { porta.pararCodigo(); porta = criar(); } };
}

const criar = { nome: 'agrupar', descricao: 'Agrupar folhas', caso: 'Folhas verdes e azuis',
  texto: 'Confira [L1]. Separe as folhas pela cor e conte cada grupo.' };

async function conversa(t: TestContext, dados: Turma, correcao?: string) {
  const c = await montar(t);
  const banco = 'pglite:' + join(c.dir, 'casa_test');
  let store = await CasaStore.open(banco), chat = c.conversar(store);
  await chat.abrir();
  const fio = (await chat.dizer(canal, bot, 'Início')).id;
  const pedir = async (s: string, voz = false, onde: string | null = fio) =>
    chat.vez(bot, await chat.dizer(canal, 'voce', s, voz ? { voz } : { digitou: true }, onde));
  const reiniciar = async () => {
    chat.parar();
    await store.close();
    c.reabrir();
    store = await CasaStore.open(banco);
    chat = c.conversar(store);
    await chat.abrir();
  };
  c.estado.iniciar = true;
  if (correcao) c.estado.acao = async () => {
    c.estado.acao = undefined;
    await chat.enviar(canal, { texto: correcao, digitou: true, fio });
  };
  await pedir('Aprenda a separar folhas');
  const voltar = async () => {
    c.leitura.resolve(dados);
    for (let i = 0; i < 150; i++) {
      const m = (await store.mensagens(canal, { fio })).find(x => x.meta.turma && x.estado === 'feita');
      if (m) return m;
      await esperar(15);
    }
    assert.fail('Não voltou com a turma');
  };
  return { ...c, voltar, pedir, reiniciar, dizer: () => chat.dizer(canal, bot, 'Outro assunto', {}, fio),
    fechar: async () => { chat.parar(); await store.close(); } };
}

test('1 · consulta pronta protege a resposta e a próxima criação sem prender outros pedidos', async t => {
  const c = await conversa(t, turma);
  try {
    await c.voltar();
    await c.dizer();
    c.estado.acao = async usar => { await usar('aprender_turma', pedido); };
    c.estado.resposta = 'Agrupe as folhas por cor.';
    const vista = await c.pedir('Mostre a turma pronta');
    assert.deepEqual(c.chamadas.at(-1)!.fontes, []);
    let resultado = '';
    c.estado.acao = async usar => { resultado = await usar('habilidade_criar', criar); };
    c.estado.resposta = '';
    await c.pedir('Crie a habilidade com isso');
    assert.deepEqual(c.instaladas, []);
    assert.match(resultado, /Rascunho|estudo/i);
    assert.ok(vista.meta.externaAte);
    assert.ok(!vista.meta.sessao);
    assert.ok(c.chamadas.at(-1)!.fontes.length);
    c.estado.acao = undefined;
    await c.pedir('Outro assunto');
    assert.deepEqual(c.chamadas.at(-1)!.fontes, []);
    assert.doesNotMatch(c.chamadas.at(-1)!.prompt, /Agrupe as folhas por cor/);
  } finally { await c.fechar(); }
});

test('3 · mantém só a referência fora do histórico curto, aceita seguir e confere a dispensa', async t => {
  const c = await conversa(t, disputa());
  try {
    c.estado.resposta = 'Para você decidir — A. Tamanho. B. Cor.';
    await c.voltar();
    c.estado.resposta = '';
    for (let i = 0; i < 65; i++) await c.dizer();
    await c.pedir('Conte as gavetas');
    const outra = c.chamadas.at(-1)!;
    assert.match(outra.prompt, /ficha7/);
    assert.doesNotMatch(outra.prompt, /Detalhe longo|B\. Cor/);
    assert.deepEqual(outra.fontes, []);
    let resultado = '';
    c.estado.acao = async usar => {
      resultado = await usar('aprender_turma', { estudo: turma.id, seguir: true });
    };
    await c.pedir('Pode seguir');
    assert.match(resultado, /Use habilidade_criar/);
    assert.doesNotMatch(resultado, /Dono decidiu/);
    c.estado.acao = async usar => {
      resultado = await usar('aprender_turma', { estudo: turma.id, dispensar: true });
    };
    c.estado.autoriza = false;
    await c.pedir('Ainda estou pensando');
    assert.doesNotMatch(resultado, /dispensada/);
    c.estado.autoriza = true;
    await c.pedir('Descarte essa ficha');
    assert.match(resultado, /dispensada/);
    c.estado.acao = undefined;
    await c.pedir('Vamos conversar');
    assert.doesNotMatch(c.chamadas.at(-1)!.prompt, /Ficha pendente/);
  } finally { await c.fechar(); }
});

test('3 · a referência e a apresentação expiram sem apagar a turma', async t => {
  const c = await conversa(t, disputa());
  try {
    c.estado.resposta = 'Para você decidir — Tamanho ou cor?';
    await c.voltar();
    c.estado.agora += 49 * 3600000;
    await c.pedir('Outra tarefa');
    assert.doesNotMatch(c.chamadas.at(-1)!.prompt, /ficha7|Tamanho ou cor/);
    assert.deepEqual(c.chamadas.at(-1)!.fontes, []);
  } finally { await c.fechar(); }
});

function disputa(): Turma {
  const lados = ['Pelo tamanho', 'Pela cor'].map((texto, i) => ({ texto, quando: 'Ao separar', apoio: ['S' + (i + 1) + ':P1'] }));
  return { ...turma, especialistas: lados.map(({ texto }, i) => ({ id: 'S' + (i + 1), nota: {
    ...pedido, id: String(i), link: pedido.links[i]!, canal: 'Canal ' + i, titulo: 'Folhas', papel: 'professor', encaixe: 'bom',
    avisos: [], lidaEm: 'hoje', pontos: [{ id: 'P1', tipo: 'passo', grau: 'dito', texto, citacao: texto, onde: '1:00' }],
  } })), regras: [{ id: 'L1', parte: 'passos', texto: 'Separar', tipo: 'divergencia', vozes: 2, apoio: lados.flatMap(l => l.apoio), lados }],
    estudo: { ...turma.estudo, paraDecidir: ['S1:P1 Pelo tamanho', 'S2:P1 Pela cor', 'Detalhe longo da fonte'] } };
}

test('3 · espera a escolha, recupera a ordem apresentada no fio após reinício e aceita a voz', async t => {
  const dados = disputa();
  dados.estudo.paraDecidir!.push('Detalhe '.repeat(1300));
  const c = await conversa(t, dados);
  try {
    let lida = '', tentativa = '';
    c.estado.acao = async usar => {
      lida = await usar('aprender_turma', { estudo: turma.id });
      tentativa = await usar('habilidade_criar', { ...criar, estudo: turma.id, bot: 'produto' });
    };
    c.estado.resposta = 'Para você decidir — 1. Pela cor. 2. Pelo tamanho.';
    const apresentada = await c.voltar();
    assert.match(tentativa, /Aguarde a escolha/);
    assert.match(lida, /Detalhe longo da fonte/);
    assert.doesNotMatch(c.chamadas.at(-1)!.prompt, /Detalhe longo da fonte/);
    assert.match(c.chamadas.at(-1)!.prompt, /Para você decidir.*pare/i);
    assert.match(apresentada.texto, /2\. Pelo tamanho/);
    c.estado.resposta = '';
    c.estado.acao = undefined;
    c.estado.agora += 6 * 3600000;
    await c.reiniciar();
    await c.pedir('Outro fio', false, null);
    assert.doesNotMatch(c.chamadas.at(-1)!.prompt, /ficha7|Pelo tamanho/);
    const respostas: string[] = [];
    c.estado.acao = async usar => {
      respostas.push(await usar('aprender_turma', { estudo: turma.id }));
      respostas.push(await usar('aprender_turma', { estudo: turma.id, decisoes: [{ id: 'S1:P1', usar: true }] }));
      respostas.push(await usar('habilidade_criar', { ...criar, estudo: 'decidida', bot: 'produto' }));
    };
    await c.pedir('Usa a segunda', true);
    const ultima = c.chamadas.at(-1)!;
    assert.match(ultima.prompt, /ficha7/);
    assert.match(ultima.prompt, /2\. Pelo tamanho/);
    assert.doesNotMatch(ultima.prompt, /Detalhe longo da fonte/);
    assert.ok(ultima.fontes.length);
    assert.match(respostas[0]!, /Detalhe longo da fonte/);
    assert.doesNotMatch(respostas[0]!, /Pare e aguarde a resposta/);
    assert.match(c.estado.consultas[0]!, /2\. Pelo tamanho.*Usa a segunda/);
    assert.match(respostas[1]!, /Estudo decidida/);
    assert.match(respostas[2]!, /Rascunho/);
    assert.deepEqual(c.instaladas, []);
  } finally { await c.fechar(); }
});

test('2 · o método aguarda a ficha e volta ao Dr. Lune uma única vez após pausa e reinício', async t => {
  const c = await montar(t, true), fila = c.fila();
  await c.bots.criarTarefa({ id: 'a', dono: bot, titulo: 'Origem' });
  c.estado.iniciar = true;
  await fila.entregar({ ...pedido, titulo: 'Agrupar', porque: 'Conferência' }, 'a', false);
  await fila.andar();
  assert.equal(c.chamadas.length, 1, JSON.stringify(await c.bots.tarefas()));
  assert.equal((await c.bots.mensagens({ entregas: 'todas' })).length, 1);
  await fila.andar();
  assert.equal(c.chamadas.length, 1);
  assert.deepEqual(c.avisos, []);
  c.estado.pausado = true;
  c.leitura.resolve(turma);
  await proxima();
  c.reabrir();
  await c.fila().andar();
  assert.equal(c.chamadas.length, 1);
  c.estado.pausado = false;
  await c.fila().andar();
  await c.fila().andar();
  assert.equal(c.chamadas.length, 2);
  assert.equal(c.chamadas[1]?.estudo, turma.id);
  assert.match(c.chamadas[1]!.prompt, /Separe por cor/);
  assert.deepEqual(c.rascunhos, ['rascunho']);
  assert.deepEqual(c.instaladas, []);
  assert.equal(c.avisos.length, 1, JSON.stringify(await c.bots.tarefas()));
});

test('1 e 2 · origem externa só no contexto recebido e volta automática ao mesmo fio depois de reabrir', async t => {
  const c = await montar(t);
  const store = await CasaStore.open('pglite:' + join(c.dir, 'casa_test'));
  try {
    const chat = c.conversar(store);
    await chat.abrir();
    const fio = (await chat.dizer(canal, bot, 'Início')).id;
    const pedir = async (s: string) => chat.vez(bot, await chat.dizer(canal, 'voce', s, { digitou: true }, fio));
    await chat.dizer(canal, bot, 'Comentário externo 77', { fonteExterna: 'Olheiro' }, fio);
    const primeira = await pedir('Monte a habilidade');
    assert.equal(c.chamadas.length, 1, JSON.stringify(primeira));
    assert.ok(c.chamadas[0]?.fontes.includes('Olheiro'));
    assert.deepEqual(c.rascunhos, ['rascunho']);
    assert.deepEqual(c.instaladas, []);
    assert.doesNotMatch(c.chamadas[0]!.prompt, /dr-night \(você\): Comentário/);
    c.estado.iniciar = true;
    await pedir('Aprenda a separar folhas');
    assert.deepEqual(c.chamadas[1]?.fontes, []);
    assert.doesNotMatch(c.chamadas[1]!.prompt, /Comentário externo 77/);
    chat.parar();
    c.reabrir();
    const novo = c.conversar(store);
    t.mock.method(novo, 'pausado', () => c.estado.pausado);
    c.estado.pausado = true;
    await novo.abrir();
    c.leitura.resolve(turma);
    await esperar(60);
    assert.equal(c.chamadas.length, 2);
    c.estado.pausado = false;
    for (let i = 0; i < 100 && c.chamadas.length < 3; i++) await esperar(15);
    assert.equal(c.chamadas[2]?.estudo, turma.id);
    assert.match(c.chamadas[2]!.prompt, /Separe por cor/);
    assert.ok(c.chamadas[2]?.fontes.length);
    for (let i = 0; i < 100 && (await store.emEstado('trabalhando')).length; i++) await esperar(15);
    assert.equal((await store.mensagens(canal, { fio })).at(-1)?.fio, fio);
    assert.equal(c.chamadas.length, 3);
    assert.deepEqual(c.rascunhos, ['rascunho', 'rascunho']);
    assert.deepEqual(c.instaladas, []);
    novo.parar();
  } finally { await store.close(); }
});

test('a volta da turma inclui a correção enviada depois de abrir o estudo', async t => {
  const c = await conversa(t, turma, 'Separe também por tamanho');
  try {
    await c.reiniciar();
    await c.voltar();
    assert.match(c.chamadas.at(-1)!.prompt, /Pedido original: Aprenda a separar folhas\s+Separe também por tamanho/);
  } finally { await c.fechar(); }
});

test('com a turma lendo, "não acabou" espera a ficha em vez de cobrar o bot', async t => {
  const c = await montar(t);
  const store = await CasaStore.open('pglite:' + join(c.dir, 'casa_test'));
  try {
    const chat = c.conversar(store);
    await chat.abrir();
    c.estado.iniciar = true;
    c.estado.status = 'continuar';
    c.estado.resposta = 'A turma está lendo. Volto com a ficha.';
    const m = await chat.vez(bot, await chat.dizer(canal, 'voce', 'Aprenda a separar folhas', { digitou: true })) as any;
    assert.equal(c.chamadas.length, 1);
    assert.equal(m.meta.status, 'pronto', JSON.stringify(m).slice(0, 600));
    chat.parar();
  } finally { await store.close(); }
});
