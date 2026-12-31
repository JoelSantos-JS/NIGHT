import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test, type TestContext } from 'node:test';
import { setTimeout as esperar } from 'node:timers/promises';
import { doTrabalho } from '../src/aprendizado/do-trabalho.ts';
import { capacidade, Capacidade } from '../src/bots/capacidade.ts';
import { Orquestra, PARADO_PELO_JOEL, type OrquestraOptions, type TrabalhoSolto } from '../src/bots/orquestra.ts';
import { Metas } from '../src/bots/metas.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { BotRunner, type Comando } from '../src/bots/runner.ts';
import { PgBotStore } from '../src/bots/store.ts';
import { lerJsonCodex } from '../src/bots/transcricao.ts';
import { Conversas, type OpcoesDasConversas } from '../src/casa/conversas.ts';
import { Eventos } from '../src/casa/eventos.ts';
import type { Casa } from '../src/casa/casa.ts';
import { rotasDoLider } from '../src/casa/http.ts';
import { PortaDeFerramentas } from '../src/casa/porta-de-ferramentas.ts';
import { CasaStore, type MensagemCasa } from '../src/casa/store.ts';

mkdirSync('.tmp', { recursive: true });
const pasta = mkdtempSync(resolve('.tmp', 'execucao-'));
const url = 'pglite:' + join(pasta, 'casa_test');
let store: CasaStore, bots: PgBotStore;
before(async () => {
  store = await CasaStore.open(url);
  bots = await PgBotStore.open(url);
});
after(async () => {
  await bots?.close();
  await store?.close();
  rmSync(pasta, { recursive: true, force: true });
});

const nome = 'chefe', canal = 'bot:' + nome;
const evento = (item: object) => JSON.stringify({ type: 'item.completed', item });
const fala = (text: string) => evento({ type: 'agent_message', text });
const erro = (tool: string) => evento({ type: 'mcp_tool_call', server: 'night', tool, result: { isError: true } });
async function ate(pronto: () => boolean) {
  for (let i = 0; i < 300 && !pronto(); i++) await esperar(5);
  assert.ok(pronto(), 'o pedido ficou preso');
}

async function montar(motor: (cmd: Comando, n: number, sinal: AbortSignal) => string | Promise<string>,
  extras: Pick<OpcoesDasConversas, 'conferirAcao' | 'juntarMs'> = {}, dados?: OrquestraOptions['dados']) {
  const registro = carregarBots('bots');
  const chamadas: Comando[] = [], respostas: MensagemCasa[] = [];
  let juizes = 0;
  const runner = new BotRunner({
    registro, store: bots, pastaTrabalho: pasta, pastaSkills: ['skills', 'openbot/skills'],
    codexBin: 'falso', claudeBin: 'falso',
    casa: { mandou: async () => { juizes++; return false; } },
    juiz: () => ({ id: 'teste', motor: 'claude', perguntar: async () => { juizes++; return '{"veredito":"pronto"}'; } }),
    executar: async (cmd, sinal) => {
      chamadas.push(cmd);
      cmd.aoSair?.(JSON.stringify({ type: 'thread.started', thread_id: 'fio-teste' }) + '\n');
      const stdout = await motor(cmd, chamadas.length, sinal);
      return { code: 0, stdout, stderr: '', morto: sinal.aborted };
    },
  });
  await runner.registrarTodos();
  const time = new Orquestra(runner, bots, { dados });
  const op = { store, time, eventos: new Eventos(), esperaMs: 5, caminhoDoAnexo: () => pasta, juntarMs: 0, ...extras,
    aoResponder: (_: unknown, m: MensagemCasa) => respostas.push(m) };
  const c = new Conversas(op);
  time.podeSeguir = (b, desde) => c.podeSeguir(b, desde);
  await c.abrir();
  return { c, op, runner, chamadas, respostas, juizes: () => juizes };
}

const delegar = (para: string) => fala('Vou passar.\n```night_mandar\n' +
  JSON.stringify([{ para, objetivo: 'Prepare o desenho', espera_resposta: true }]) + '\n```');

// Mesmo sem memória livre há uma vaga de fundo. Ocupe-a para testar a fila.
function semVaga(t: TestContext, livre = () => 0) {
  const vagas = new Capacidade(livre, 4, 8, () => 12);
  const liberar = Promise.withResolvers<void>();
  const ocupado = vagas.usar({ conta: 'teste', tipo: 'fundo', sinal: new AbortController().signal }, () => liberar.promise);
  t.after(() => { liberar.resolve(); return ocupado; });
  t.mock.method(capacidade, 'usar', vagas.usar.bind(vagas));
  return vagas;
}

for (const via of ['mini', 'quadro']) test('parar por id via ' + via + ' enquanto cedeu não cancela o chat do destinatário', async t => {
  semVaga(t);
  const soltar = Promise.withResolvers<void>();
  let ajuda!: TrabalhoSolto, sinal!: AbortSignal;
  const { c, op, runner } = await montar(async (_, n, s) => {
    if (n === 1) return delegar(nome);
    sinal = s;
    await soltar.promise;
    return fala('Atendi.');
  });
  await op.time.executar('dr-night', 'Delegue', undefined, undefined, undefined,
    { modo: 'conversa', voz: true, direta: true, soltar: s => { ajuda = s; } });
  t.after(async () => { soltar.resolve(); ajuda.parar(); await ajuda.fim; c.parar(); });
  await ate(() => runner.cedeAoDono(nome));
  const id = runner.tarefaAtual(nome)!;
  const chat = op.time.executar(nome, 'Pedido direto', undefined, undefined, undefined, { modo: 'conversa', direta: true });
  await ate(() => !!sinal);
  if (via === 'mini') ajuda.pararMini!(id, nome);
  else {
    const painel = rotasDoLider({ conversas: c, bot: () => runner.bot(nome), o: { orquestra: op.time, botStore: bots } } as unknown as Casa);
    await painel.fazer('bot-parar', { bot: nome, tarefa: id });
    assert.equal(c.pausado(nome), false);
  }
  const cancelou = sinal.aborted;
  soltar.resolve();
  await chat;
  assert.equal(cancelou, false);
  assert.equal((await ajuda.fim).filhos[0]?.tarefa.motivo, PARADO_PELO_JOEL);
});

for (const via of ['pelo id', 'tudo']) test('parar ' + via + ' durante a espera inicial não transforma a pausa em falha', async t => {
  semVaga(t);
  const { c, op, runner } = await montar(() => fala('Feito.'));
  t.after(() => c.parar());
  const trabalho = op.time.executar(nome, 'aguarde a vaga');
  await ate(() => runner.cedeAoDono(nome));
  if (via === 'tudo') op.time.pararTudo();
  else op.time.pararFrente(nome, runner.tarefaAtual(nome)!);
  assert.equal((await trabalho).raiz.tarefa.motivo, PARADO_PELO_JOEL);
});

test('parar a entrega do Olheiro pelo id não a devolve à fila', async t => {
  const bot = 'dr-night';
  const { c, op, runner } = await montar(() => {
    op.time.pararFrente(bot, runner.tarefaAtual(bot)!);
    return '';
  });
  t.after(() => c.parar());
  const { raiz } = await op.time.executar(bot, 'Estude o método', undefined, undefined, undefined,
    { modo: 'entrega', entrega: { links: [], metodo: true }, semPedidos: true });
  assert.equal(raiz.tarefa.estado, 'blocked');
  assert.equal(raiz.tarefa.motivo, PARADO_PELO_JOEL);
  assert.equal(c.pausado(bot), false);
});

for (const via of ['tudo', 'pela Equipe']) test('parar ' + via + ' bloqueia também a subtarefa comum que espera memória', async t => {
  semVaga(t);
  const { c, op, runner } = await montar((_, n) => n === 1 ? delegar('design') : fala('Feito.'));
  t.after(() => c.parar());
  const trabalho = op.time.executar(nome, 'Delegue', undefined, undefined, undefined, { modo: 'conversa', direta: true });
  await ate(() => runner.cedeAoDono('design'));
  const id = runner.tarefaAtual('design')!;
  if (via === 'tudo') op.time.pararTudo();
  else await c.pararOutros('', ['design']);
  await trabalho;
  const tarefa = await bots.tarefa(id);
  assert.equal(tarefa?.estado, 'blocked');
  assert.equal(tarefa.motivo, PARADO_PELO_JOEL);
});

test('subtarefa comum sai de working se o destinatário ficar ocupado por mais de uma hora', async t => {
  const { c, op } = await montar(() => delegar('design'));
  t.after(() => c.parar());
  const depois = Date.now() + 65 * 60_000;
  let id = '';
  t.mock.method(op.time, 'rodando', () => {
    if (!id) return [];
    t.mock.method(Date, 'now', () => depois);
    return ['design'];
  });
  const trabalho = op.time.executar(nome, 'Delegue', undefined, undefined, undefined,
    { modo: 'conversa', direta: true, aoPassar: p => { id = p.id; } });
  await assert.rejects(trabalho, /mais de uma hora/);
  const tarefa = await bots.tarefa(id);
  assert.equal(tarefa?.estado, 'blocked');
  assert.match(tarefa.motivo!, /mais de uma hora/);
});

test('parar o líder pelo id enquanto espera ajuda impede o fechamento e deixa o chat livre', async t => {
  const soltar = Promise.withResolvers<void>();
  let id = '', ajuda!: AbortSignal, chat!: AbortSignal;
  const { c, op, runner, chamadas } = await montar(async (_, n, sinal) => {
    if (n === 1) { id = runner.tarefaAtual(nome)!; return delegar('design'); }
    if (n === 2) ajuda = sinal;
    if (n === 3) chat = sinal;
    await soltar.promise;
    return fala('Feito.');
  });
  t.after(() => { soltar.resolve(); c.parar(); });
  const rodar = t.mock.method(runner, 'rodar');
  const pedido = op.time.executar(nome, 'Delegue', undefined, undefined, undefined, { modo: 'conversa' });
  await ate(() => chamadas.length === 2);
  const outro = op.time.executar(nome, 'Outro pedido', undefined, undefined, undefined, { modo: 'conversa', direta: true });
  await ate(() => !!chat);
  op.time.pararFrente(nome, id);
  soltar.resolve();
  await outro;
  const fim = await pedido;
  assert.equal(chat.aborted, false);
  assert.equal(ajuda.aborted, true);
  assert.equal(rodar.mock.calls.filter(x => x.arguments[2]?.tarefaId === id).length, 1);
  assert.equal(fim.raiz.tarefa.motivo, PARADO_PELO_JOEL);
});

test('parar a opinião pelo id interrompe a sala antes da réplica', async t => {
  const soltar = Promise.withResolvers<void>();
  let sinal!: AbortSignal;
  const { c, op, runner, chamadas } = await montar(async (_, n, s) => {
    if (n === 1) { sinal = s; await soltar.promise; }
    return fala('Sem réplica.');
  });
  t.after(() => { soltar.resolve(); c.parar(); });
  const sala = await op.time.sala('Cartaz', ['design']);
  await ate(() => !!sinal);
  op.time.pararFrente('design', runner.tarefaAtual('design')!);
  soltar.resolve();
  const fim = await sala.depois;
  assert.ok(sinal.aborted);
  assert.equal(chamadas.length, 1);
  assert.ok(fim?.includes(PARADO_PELO_JOEL));
});

test('parar a sala na espera por memória encerra a opinião e a tarefa principal', async t => {
  const vagas = semVaga(t);
  const { c, op, runner } = await montar(() => fala('Sem réplica.'));
  t.after(() => { op.time.pararTudo(); c.parar(); });
  const sala = await op.time.sala('Cartaz', ['design']);
  await ate(() => !!vagas.esperas().length);
  const id = runner.tarefaAtual('design')!;
  op.time.pararFrente('design', id);
  await sala.depois;
  const opiniao = (await bots.tarefa(id))!;
  assert.equal(opiniao.motivo, PARADO_PELO_JOEL);
  assert.equal((await bots.tarefa(opiniao.pai!))?.motivo, PARADO_PELO_JOEL);
});

test('imagem sem texto usa a reserva do dono mesmo sem memória para o fundo', async t => {
  const vagas = semVaga(t);
  const { c, respostas } = await montar(() => fala('Recebi.'));
  t.after(async () => { await c.pararTudo(); await ate(() => !c.ocupada()); c.parar(); });
  await c.enviar(canal, { texto: '', digitou: true,
    anexos: [{ nome: 'capa.png', arquivo: 'capa.png', tipo: 'image/png', bytes: 20 }] });
  await ate(() => !!respostas.length || !!vagas.esperas().length);
  assert.deepEqual(vagas.esperas(), []);
  await c.enviar(canal, { texto: 'E agora?', digitou: true });
  await ate(() => respostas.length === 2);
});

for (const limite of [false, true]) test('grupo antigo recupera só a correção de cada bot na ' + (limite ? 'continuação após limite' : 'resposta original'), async t => {
  const { c, op, respostas } = await montar(() => fala('Feito.'));
  t.after(() => c.parar());
  const canal = 'grupo:antigo-' + limite, bots = ['design', 'produto'];
  await store.garantirCanal({ id: canal, tipo: 'grupo', nome: 'Arte', bots });
  const pedido = await c.dizer(canal, 'voce', 'Façam a capa', { digitou: true });
  const rotasWhatsApp = [];
  for (const autor of bots) {
    const r = await store.criarMensagem({ canal, autor, texto: '', estado: limite ? 'falhou' : 'trabalhando', meta: { pedido: pedido.id, seguiu: limite || undefined } });
    const m = await store.criarMensagem({ canal, autor: 'voce', texto: autor === 'design' ? 'Use azul' : 'Use verde',
      meta: { digitou: true, mudanca: r.id }, anexos: autor === 'design'
        ? [{ nome: 'capa.png', arquivo: 'capa.png', tipo: 'image/png', bytes: 20 }] : [] });
    rotasWhatsApp.push(m.id);
    if (limite) await store.criarMensagem({ canal, autor, texto: '', estado: 'trabalhando',
      meta: { pedido: pedido.id, continuar: true, aposLimite: true } });
  }
  await store.mudarMensagem(pedido.id, { meta: { rotasWhatsApp } });
  const executar = t.mock.method(op.time, 'executar');
  await c.abrir();
  await c.retomar();
  await ate(() => respostas.length === 2 && !c.ocupada());
  for (const bot of bots) {
    const args = executar.mock.calls.find(x => x.arguments[0] === bot)!.arguments;
    assert.match(args[1], bot === 'design' ? /Use azul/ : /Use verde/);
    assert.doesNotMatch(args[1], bot === 'design' ? /Use verde/ : /Use azul/);
    assert.deepEqual(args[5]?.imagens, bot === 'design' ? [pasta] : []);
  }
});

test('correção com anexo em grupo só acompanha a resposta de quem foi chamado', async t => {
  const soltar = Promise.withResolvers<void>();
  const { c, op, chamadas } = await montar(async (_, n) => {
    if (n === 1) await soltar.promise;
    return fala('Feito.');
  });
  t.after(async () => { soltar.resolve(); await ate(() => !c.ocupada()); c.parar(); });
  const grupo = 'grupo:arte';
  await store.garantirCanal({ id: grupo, tipo: 'grupo', nome: 'Arte', bots: ['design', 'produto'] });
  const rodando = op.time.rodando.bind(op.time);
  const ocupado = t.mock.method(op.time, 'rodando', () => [...rodando(), 'produto']);
  const executar = t.mock.method(op.time, 'executar');
  await c.enviar(grupo, { texto: '@todos desenhem', digitou: true });
  await ate(() => chamadas.length === 1);
  await c.enviar(grupo, { texto: '@design use azul', digitou: true,
    anexos: [{ nome: 'azul.png', arquivo: 'azul.png', tipo: 'image/png', bytes: 20 }] });
  soltar.resolve();
  ocupado.mock.restore();
  await ate(() => !c.ocupada());
  const outro = executar.mock.calls.find(x => x.arguments[0] === 'produto')!.arguments;
  assert.match(outro[1], /@todos desenhem/);
  assert.doesNotMatch(outro[1], /azul/);
  assert.deepEqual(outro[5]?.imagens, []);
  assert.ok(chamadas.some(x => x.args.at(-1)!.includes('use azul')));
});

test('correção recebida com o mesmo chat ativo continua na mesma resposta', async t => {
  const soltar = Promise.withResolvers<void>();
  const { c, chamadas, respostas } = await montar(async (_, n) => {
    if (n === 1) await soltar.promise;
    return fala('Corrigido.');
  });
  t.after(() => { soltar.resolve(); c.parar(); });
  await c.enviar(canal, { texto: 'Desenhe', digitou: true });
  await ate(() => chamadas.length === 1);
  const id = c.emCurso(nome)!.id;
  await c.enviar(canal, { texto: 'Com margem', digitou: true });
  soltar.resolve();
  await ate(() => !c.ocupada());
  assert.deepEqual(respostas.map(r => r.id), [id]);
  assert.match(chamadas[1]!.args.at(-1)!, /Com margem/);
});

for (const botao of [false, true]) test('correção durante a gravação não entra na rotina via ' + (botao ? 'botão' : 'chat'), async t => {
  const fechar = Promise.withResolvers<void>(), soltar = Promise.withResolvers<void>();
  let gravando = false, sinal!: AbortSignal;
  const { c, op, chamadas, respostas } = await montar(async (_, n, s) => {
    if (n === 2) { sinal = s; await soltar.promise; }
    return fala('Tudo certo.');
  });
  const mover = bots.moverTarefa.bind(bots);
  t.mock.method(bots, 'moverTarefa', async (...args: Parameters<typeof mover>) => {
    if (args[1] === 'review' && !gravando) { gravando = true; await fechar.promise; }
    return mover(...args);
  });
  t.after(() => { fechar.resolve(); soltar.resolve(); c.parar(); });
  await c.enviar(canal, { texto: 'Faça o cartaz', digitou: true });
  await ate(() => gravando);
  const rotina = op.time.executar(nome, 'rotina independente', 'rotina', undefined, undefined, { modo: 'conversa' });
  await ate(() => !!sinal);
  if (botao) await c.mudarNoMeio(c.emCurso(nome)!.id, 'Use azul');
  else await c.enviar(canal, { texto: 'Use azul', digitou: true });
  const cancelou = sinal.aborted;
  soltar.resolve();
  await rotina;
  fechar.resolve();
  await ate(() => !c.ocupada());
  assert.equal(cancelou, false);
  assert.equal(respostas.length, 2);
  assert.match(chamadas[2]!.args.at(-1)!, /Use azul/);
});

test('pausa pedida no próprio chat encerra a rotina que cedeu sem cortar a confirmação', async t => {
  let livre = 0;
  const vagas = semVaga(t, () => livre);
  const { c, op, chamadas, respostas } = await montar(async (_, n) => {
    if (n === 1) await c.pararOutros(nome, [nome]);
    return fala('Pausado.');
  });
  t.after(() => c.parar());
  const rotina = op.time.executar(nome, 'trabalho anterior', 'rotina');
  await ate(() => op.time.cedeAoDono(nome));
  await c.enviar(canal, { texto: 'Pause', digitou: true });
  await ate(() => respostas.length > 0);
  livre = 8 * 1024 ** 3;
  await vagas.usar({ conta: 'teste', tipo: 'voz', sinal: new AbortController().signal }, async () => {});
  const fim = await rotina;
  assert.equal(respostas[0]?.texto, 'Pausado.');
  assert.equal(chamadas.length, 1);
  assert.equal(fim.raiz.tarefa.motivo, PARADO_PELO_JOEL);
});

test('gatilho anterior não bloqueia a reserva do dono quando a rotina cede', async t => {
  let livre = 0;
  const vagas = semVaga(t, () => livre);
  const { c, op, chamadas } = await montar(() => fala('Feito.'));
  const rotina = op.time.executar(nome, 'trabalho anterior', 'rotina', undefined, undefined, { modo: 'conversa' });
  t.after(async () => {
    livre = 8 * 1024 ** 3;
    await vagas.usar({ conta: 'teste', tipo: 'voz', sinal: new AbortController().signal }, async () => {});
    await rotina;
    await ate(() => !c.ocupada());
    c.parar();
  });
  await ate(() => op.time.cedeAoDono(nome));
  await c.enviar(canal, { texto: 'gatilho automático' });
  await c.enviar(canal, { texto: 'urgente', digitou: true });
  await ate(() => chamadas.length > 0);
  assert.match(chamadas[0]!.args.at(-1)!, /urgente/);
});

for (const pausa of [false, true]) test('gatilho já no runner cede ao chat e ' + (pausa ? 'respeita a pausa' : 'retoma a mesma tarefa'), async t => {
  let livre = 0;
  semVaga(t, () => livre);
  const soltar = Promise.withResolvers<void>();
  const { c, runner, chamadas, respostas } = await montar(async (_, n) => {
    if (n === 1) await soltar.promise;
    return fala('Feito.');
  });
  t.after(async () => { soltar.resolve(); livre = 8 * 1024 ** 3; await ate(() => !c.ocupada()); c.parar(); });
  await c.enviar(canal, { texto: 'gatilho automático' });
  await ate(() => runner.cedeAoDono(nome));
  const tarefa = runner.tarefaAtual(nome)!, resposta = c.emCurso(nome)!.id;
  await c.enviar(canal, { texto: 'urgente agora', digitou: true });
  await ate(() => chamadas.length > 0);
  assert.match(chamadas[0]!.args.at(-1)!, /urgente agora/);
  if (pausa) await c.pararOutros(nome, [nome]);
  livre = 8 * 1024 ** 3;
  soltar.resolve();
  await ate(() => !c.ocupada());
  assert.equal(chamadas.length, pausa ? 1 : 2);
  assert.equal((await store.mensagem(resposta))?.estado, pausa ? 'parada' : 'feita');
  assert.equal((await bots.tarefa(tarefa))?.estado, pausa ? 'blocked' : 'done');
  assert.equal(respostas.filter(r => r.id !== resposta).length, 1);
});

for (const causa of ['reinício', 'limite']) test('continuar a síntese mantém resultado, elo e rodadas após ' + causa, async t => {
  const { c, op, respostas } = await montar(() => fala('Síntese pronta.'));
  t.after(() => c.parar());
  const pedido = await c.dizer(canal, 'voce', 'Qual opção?', { digitou: true });
  const origem = await c.dizer(canal, nome, 'Vou verificar.', { pedido: pedido.id, ajudaPendente: true });
  const meta = { pedido: pedido.id, fecho: 'Os ajudantes escolheram verde.', pesquisa: true, rodadas: 4, elo: 1 };
  const sintese = await store.fecharAjuda(origem.id, {}, meta);
  await store.pegarDaFila(sintese!.id);
  if (causa === 'reinício') await c.abrir();
  else await store.mudarMensagem(sintese!.id, { estado: 'falhou', meta: { esperaAte: Date.now() + 60_000 } });
  const executar = t.mock.method(op.time, 'executar');
  await c.deNovo(sintese!.id);
  await ate(() => !c.ocupada());
  const args = executar.mock.calls[0]!.arguments;
  assert.match(args[1], /Qual opção[\s\S]*ajudantes escolheram verde/);
  assert.equal(args[5]?.antesDaSintese, 4);
  assert.equal(args[5]?.semPedidos, true);
  assert.equal(respostas[0]?.meta.origemAjuda, origem.id);
});

test('continuar pedido antigo não usa a sessão de outro assunto', async t => {
  const { c, op, respostas } = await montar(() => fala('Feito.'));
  t.after(() => c.parar());
  const sessao = (id: string, seq: number) => ({ id, motor: 'codex', em: new Date().toISOString(), seq });
  const p = await c.dizer(canal, 'voce', 'Termine o cartaz', { digitou: true });
  const r = await c.dizer(canal, nome, 'Parei.', { pedido: p.id, status: 'bloqueado', sessao: sessao('cartaz', p.seq) });
  const outro = await c.dizer(canal, 'voce', 'Organize a agenda', { digitou: true });
  await c.dizer(canal, nome, 'Organizada.', { pedido: outro.id, sessao: sessao('agenda', outro.seq) });
  const executar = t.mock.method(op.time, 'executar');
  await c.deNovo(r.id);
  await ate(() => respostas.length === 1 && !c.ocupada());
  const args = executar.mock.calls[0]!.arguments;
  assert.match(args[1], /Termine o cartaz/);
  assert.equal(args[5]?.sessao?.id, null);
});

test('a lista do pedido e a tarefa dela atravessam a espera do limite', async () => {
  const itens = [{ id: '1', pedido: 'cor' }];
  const r = await store.criarMensagem({ canal, autor: nome, texto: '', estado: 'falhou',
    meta: { pedido: 'antigo', esperaAte: Date.now() + 60_000, itens, tarefaItens: 'conversa-antiga' } });
  const volta = (await store.continuarEspera(r.id))!;
  await store.mudarMensagem(volta.id, { estado: 'parada' });
  assert.deepEqual([volta.meta.itens, volta.meta.tarefaItens], [itens, 'conversa-antiga']);
});

test('continuar manualmente depois do limite e da pausa vale como nova ordem', async t => {
  const { c, chamadas } = await montar(() => fala('Feito.'));
  t.after(() => c.parar());
  const p = await c.dizer(canal, 'voce', 'Retome o desenho', { digitou: true });
  const r = await store.criarMensagem({ canal, autor: nome, texto: '', estado: 'falhou',
    meta: { pedido: p.id, esperaAte: Date.now() + 60_000 } });
  const volta = (await store.continuarEspera(r.id))!;
  await store.pegarDaFila(volta.id);
  await c.pararTudo();
  await store.mudarMensagem(volta.id, { estado: 'parada' });
  await esperar(5);
  await c.deNovo(volta.id);
  await ate(() => !c.ocupada());
  assert.equal(chamadas.length, 1);
  assert.match(chamadas[0]!.args.at(-1)!, /Retome o desenho/);
});

test('após o limite, mensagens agrupadas e correções mantêm a ordem dos textos e imagens', async t => {
  const { c, op } = await montar(() => fala('Feito.'));
  t.after(() => c.parar());
  const enviar = (texto: string, arquivo: string, mudanca?: string) => store.criarMensagem({
    canal, autor: 'voce', texto, meta: { digitou: true, mudanca },
    anexos: [{ arquivo, nome: arquivo, tipo: 'image/png', bytes: 20 }],
  });
  const p = await enviar('Faça a capa', 'capa.png');
  const junto = await enviar('Use vermelho', 'vermelho.png');
  const r = await store.criarMensagem({ canal, autor: nome, texto: '', estado: 'falhou',
    meta: { pedido: p.id, juntos: [junto.id], esperaAte: Date.now() + 60_000 } });
  const nota = await enviar('Use azul', 'azul.png', r.id);
  await store.mudarMensagem(r.id, { meta: { rotasWhatsApp: [nota.id] } });
  const executar = t.mock.method(op.time, 'executar');
  await c.deNovo(r.id);
  await ate(() => !c.ocupada());
  const texto = executar.mock.calls[0]!.arguments[1];
  assert.match(texto, /Faça a capa.*capa.png.*Use vermelho.*vermelho.png.*Use azul.*azul.png/s);
});

for (const estado of ['fila', 'trabalhando'] as const) test('pedido digitado depois da pausa sobrevive à reabertura em ' + estado, async t => {
  const { c, op, respostas } = await montar(() => fala('Recebi.'));
  c.parar();
  const config = { ...op, data: mkdtempSync(join(pasta, 'pausas-')) };
  const antiga = new Conversas(config);
  await antiga.pararTudo();
  antiga.parar();
  await esperar(5);
  const p = await antiga.dizer(canal, 'voce', 'Pedido novo', { digitou: true });
  const fila = await store.criarMensagem({ canal, autor: nome, texto: '', estado,
    meta: { pedido: p.id, digitadaEm: p.criadoEm } });
  const nova = new Conversas(config);
  t.after(() => nova.parar());
  op.time.podeSeguir = (bot, desde) => nova.podeSeguir(bot, desde);
  assert.ok(nova.pausado(nome));
  await nova.abrir();
  if (estado === 'trabalhando') assert.equal(await nova.retomar(), 1);
  else assert.notEqual((await store.mensagem(fila.id))!.estado, 'parada');
  await ate(() => respostas.length === 1 && !nova.ocupada());
  if (estado === 'fila') assert.equal(respostas[0]?.id, fila.id);
  else assert.equal(respostas[0]?.meta.respostaOriginal, fila.id);
  assert.equal(respostas[0]?.estado, 'feita');
});

test('a pausa posterior ao pedido impede a retomada da resposta interrompida', async t => {
  const { c, chamadas } = await montar(() => fala('Feito.'));
  t.after(() => c.parar());
  const p = await c.dizer(canal, 'voce', 'Pedido antigo', { digitou: true });
  const r = await store.criarMensagem({ canal, autor: nome, texto: '', estado: 'trabalhando',
    meta: { pedido: p.id, digitadaEm: p.criadoEm } });
  await c.pararTudo();
  await c.abrir();
  assert.equal(await c.retomar(), 0);
  assert.ok(c.pausado(nome));
  assert.equal(chamadas.length, 0);
  await store.mudarMensagem(r.id, { meta: { retomar: false } });
});

test('delegação leva ao Design apenas a meta do grupo de origem', async t => {
  const { c, runner, chamadas } = await montar((_, n) => n === 1 ? delegar('design') : fala('Aqui está.'));
  t.after(() => c.parar());
  const metas = new Metas(pasta);
  for (const indicador of ['Cliques', 'Inscritos']) metas.criar('grupo:' + indicador, 'design',
    { indicador, leitura: 'dados.csv', alvo: 50, prazo: '2030-12-31' });
  runner['o'].casa!.principiosEMetas = (bot, projeto?: string) => metas.prompt(bot, projeto ?? null);
  const grupo = 'grupo:Cliques';
  await store.garantirCanal({ id: grupo, tipo: 'grupo', nome: 'Projeto', bots: ['dr-night', 'design'] });
  await c.enviar(grupo, { texto: 'Delegue o desenho', para: ['dr-night'], digitou: true });
  await ate(() => !c.ocupada() && chamadas.length >= 3);
  const sistema = chamadas[1]!.args.find(a => a.startsWith('developer_instructions='))!;
  assert.match(sistema, /Cliques/);
  assert.doesNotMatch(sistema, /Inscritos/);
});

test('correção do combinado delega e fecha uma vez com o elo seguinte no banco', async t => {
  let conferencias = 0;
  const { c, respostas } = await montar((_, n) => n === 1 ? fala('Enviei.\nProva: {"acao":true}') : n === 2
    ? delegar('produto') : fala('Status: pronto\nResultado: Conferi o desenho.\nProva: arquivo local.'),
    { conferirAcao: async () => { conferencias++; return '{"falsa":true}'; } });
  t.after(() => c.parar());
  const p = await c.dizer(canal, 'night', 'Faça o combinado.', { daCall: true });
  await store.criarMensagem({ autor: nome, canal, estado: 'fila', texto: '', meta: { pedido: p.id, elo: 11 } });
  await c['andarFila'](nome);
  await ate(() => respostas.length >= 3 && !c.ocupada());
  assert.equal(conferencias, 1);
  assert.deepEqual(respostas.map(m => m.meta.elo), [11, 11, 12]);
  assert.equal(respostas[2]!.meta.origemAjuda, respostas[1]!.id);
  assert.equal(respostas[2]!.meta.correcaoAcao, true);
  assert.equal((await store.mensagem(respostas[1]!.id))!.meta.ajudaPendente, undefined);
});

test('rotina na fila dá a vez ao chat e retoma sem dividir a pasta', async t => {
  let livre = 0;
  const vagas = semVaga(t, () => livre);
  const soltar = Promise.withResolvers<void>();
  const { c, op, chamadas, respostas } = await montar(async (_, n) => {
    if (n === 1) await soltar.promise;
    return n === 1 ? fala('Tudo certo.') : evento({ type: 'command_execution', command: 'listar', exit_code: 0 })
      + '\n' + fala('Status: pronto\nResultado: Tudo certo.\nProva: listei os arquivos.');
  });
  const rotina = op.time.executar(nome, 'rotina pendente', 'rotina');
  t.after(async () => {
    livre = 8 * 1024 ** 3;
    soltar.resolve();
    await rotina;
    c.parar();
  });
  await ate(() => vagas.esperas().length > 0);
  const id = op.time.aoVivo()[0]!.tarefaId;
  await c.enviar(canal, { texto: 'mensagem urgente', digitou: true });
  await ate(() => chamadas.length > 0);
  assert.deepEqual(vagas.esperas(), []);
  assert.match(chamadas[0]!.args.at(-1)!, /mensagem urgente/);
  livre = 8 * 1024 ** 3;
  await vagas.usar({ conta: 'teste', tipo: 'voz', sinal: new AbortController().signal }, async () => {});
  await esperar(40);
  assert.equal(chamadas.length, 1);
  soltar.resolve();
  const fim = await rotina;
  assert.equal(fim.raiz.tarefa.id, id);
  assert.equal(fim.rodadas, 1);
  await ate(() => respostas.length > 0);
  assert.equal(chamadas.length, 2);
  assert.match(chamadas[1]!.args.at(-1)!, /rotina pendente/);
  assert.deepEqual(vagas.esperas(), []);
});

test('rotina que cedeu espera mais de uma hora sem perder a tarefa', async t => {
  let livre = 0;
  semVaga(t, () => livre);
  const soltar = Promise.withResolvers<void>();
  const { c, op, runner, chamadas } = await montar(async (_, n) => {
    if (n === 1) await soltar.promise;
    return fala('Feito.');
  });
  const rotina = op.time.executar(nome, 'rotina longa', 'rotina', undefined, undefined, { modo: 'conversa' });
  t.after(() => { soltar.resolve(); c.parar(); });
  await ate(() => runner.cedeAoDono(nome));
  const id = runner.tarefaAtual(nome)!;
  await c.enviar(canal, { texto: 'Trabalho longo', digitou: true });
  await ate(() => chamadas.length === 1);
  const ocupado = t.mock.method(op.time, 'rodando');
  const depois = Date.now() + 65 * 60_000;
  const relogio = t.mock.method(Date, 'now', () => depois);
  const liberar = async () => {
    await ate(() => ocupado.mock.callCount() > 0);
    relogio.mock.restore();
    livre = 8 * 1024 ** 3;
    soltar.resolve();
  };
  const [resultado] = await Promise.all([rotina, liberar()]);
  assert.equal(resultado.raiz.tarefa.id, id);
  assert.equal(chamadas.length, 2);
});

for (const nova of [false, true]) test('correção na espera do pedido direto após pausa antiga ' + (nova ? 'respeita nova pausa' : 'continua'), async t => {
  const vagas = semVaga(t);
  const liberar = Promise.withResolvers<void>();
  const reserva = vagas.usar({ tipo: 'dono', conta: 'teste', sinal: new AbortController().signal }, () => liberar.promise);
  const { c, chamadas, respostas } = await montar(() => fala('Corrigido.'));
  t.after(() => { liberar.resolve(); c.parar(); });
  await c.pararTudo();
  await esperar(5);
  await c.enviar(canal, { texto: 'Desenhe uma casa', digitou: true });
  await ate(() => vagas.esperas().length > 0);
  if (nova) {
    const mover = bots.moverTarefa.bind(bots);
    t.mock.method(bots, 'moverTarefa', async (...args: Parameters<typeof mover>) => {
      if (args[1] === 'working') await c.pararOutros(nome, [nome]);
      return mover(...args);
    });
  }
  await c.enviar(canal, { texto: 'com jardim', digitou: true });
  liberar.resolve();
  await reserva;
  await ate(() => !c.ocupada());
  assert.equal(respostas[0]?.estado, nova ? 'parada' : 'feita');
  if (nova) assert.equal(chamadas.length, 0);
  else assert.match(chamadas[0]!.args.at(-1)!, /Desenhe uma casa[\s\S]*com jardim/);
});

test('mudança de rota na fila acompanha só a tarefa interrompida', async t => {
  const { c, op, chamadas } = await montar(() => fala('Feito.'));
  t.after(() => c.parar());
  const vagas = semVaga(t);
  const liberar = Promise.withResolvers<void>();
  const reserva = vagas.usar({ tipo: 'dono', conta: 'teste', sinal: new AbortController().signal }, () => liberar.promise);
  const pedir = (texto: string) => op.time.executar(nome, texto, undefined, undefined, undefined, { direta: true, modo: 'conversa' });
  const primeiro = pedir('primeiro pedido');
  await ate(() => vagas.esperas().length > 0);
  op.time.mudarRota(nome, 'em azul');
  await ate(() => vagas.esperas().length > 0);
  op.time.mudarRota(nome, 'com margem');
  liberar.resolve();
  await reserva;
  await primeiro;
  await pedir('outro trabalho');
  assert.equal(chamadas.length, 2);
  assert.match(chamadas[0]!.args.at(-1)!, /primeiro pedido[\s\S]*em azul[\s\S]*com margem/);
  assert.doesNotMatch(chamadas[1]!.args.at(-1)!, /em azul|com margem/);
});

test('chat direto e sessão retomada dispensam espera, recadastro do time e juiz de documento simples', async t => {
  const inicioMotor: number[] = [];
  const consultas = [...new Set([store['pool'], bots['pool']])].map(p => t.mock.method(p, 'query'));
  const sql = () => consultas.reduce((n, c) => n + c.mock.callCount(), 0);
  let ateMotor = 0;
  const { c, chamadas, respostas, juizes } = await montar((cmd, n) => {
    inicioMotor.push(performance.now());
    ateMotor = sql();
    if (n === 1) return fala('Bom dia!');
    writeFileSync(join(cmd.cwd, 'nota.txt'), 'feito');
    return evento({ type: 'file_change', changes: [{ path: 'nota.txt' }] }) + '\n' + fala('Aqui está.\nStatus: pronto\nProva: nota.txt');
  });
  t.after(() => c.parar());
  const cadastro = t.mock.method(bots, 'registrar'), historico = t.mock.method(store, 'mensagens');
  for (const texto of ['oi', 'registre a nota']) {
    const inicio = performance.now(), n = respostas.length, iniciais = sql();
    await c.enviar(canal, { texto, digitou: true });
    await ate(() => respostas.length > n && !c.ocupada());
    const cmd = chamadas[n]!;
    const sistema = JSON.parse(cmd.args.find(a => a.startsWith('developer_instructions='))!.slice('developer_instructions='.length));
    t.diagnostic(JSON.stringify({ ateMotorMs: Math.round(inicioMotor[n]! - inicio), totalMs: Math.round(performance.now() - inicio),
      sqlAntes: ateMotor - iniciais, sqlDepois: sql() - ateMotor,
      sistema: sistema.length, pedido: cmd.args.at(-1)!.length, cadastros: cadastro.mock.callCount(), historicos: historico.mock.callCount(), juizes: juizes() }));
  }
  assert.equal(chamadas.length, 2);
  assert.ok(chamadas[1]!.args.includes('resume'));
  assert.equal(juizes(), 0);
  assert.ok(cadastro.mock.callCount() <= 2);
  assert.equal(historico.mock.callCount(), 4);
});

test('voz responde na primeira rodada e orienta a alternativa no retorno da leitura', async t => {
  let ateMotor = 0;
  const { c, chamadas, juizes } = await montar(() => {
    ateMotor = performance.now();
    return fala('Bom dia!');
  });
  t.after(() => c.parar());
  const inicio = performance.now();
  const pedido = await c.dizer(canal, 'voce', 'oi', { voz: true });
  const resposta = await c.vez(nome, pedido);
  const cmd = chamadas[0]!;
  const sistema = JSON.parse(cmd.args.find(a => a.startsWith('developer_instructions='))!.slice('developer_instructions='.length));
  t.diagnostic(JSON.stringify({ vozAteMotorMs: Math.round(ateMotor - inicio), totalMs: Math.round(performance.now() - inicio),
    sistema: sistema.length, pedido: cmd.args.at(-1)!.length }));
  assert.equal(resposta.texto, 'Bom dia!');
  assert.equal(chamadas.length, 1);
  assert.equal(juizes(), 0);
  const erro = await c.ferramentaNaVoz('app_usar', {}, async () => ({ content: [], isError: true }), true);
  assert.match(erro.content?.at(-1)?.text ?? '', /outra fonte/);
  await ate(() => !c.ocupada());
});

test('falha de leitura no fim volta uma vez na sessão, recusa de envio não volta', async t => {
  const { c, runner, chamadas } = await montar((_, n) => n === 1 ? erro('arquivo_ler') + '\n' + fala('Não abriu.')
    : n === 2 ? fala('Encontrei a cópia.') : erro('email_enviar') + '\n' + fala('Não enviei.\nStatus: perguntar\nDesbloqueia: aprovação do Joel'));
  t.after(() => c.parar());
  const op = { modo: 'conversa' as const, sessao: { id: null } };
  const r = await runner.rodar(nome, 'leia o arquivo', op);
  assert.equal(r.resultado, 'Encontrei a cópia.');
  assert.equal(chamadas.length, 2);
  assert.ok(chamadas[1]!.args.includes('resume'));
  assert.match(chamadas[1]!.args.at(-1)!, /outro caminho/);
  assert.equal((await runner.rodar(nome, 'prepare o envio', op)).status, 'perguntar');
  assert.equal(chamadas.length, 3);
});

test('a voz recebe alternativa mesmo quando o pesquisador lança erro antes de responder', async t => {
  const { c, runner } = await montar(() => fala('oi'));
  t.after(() => c.parar());
  const porta = new PortaDeFerramentas({
    base: () => 'http://localhost', conectores: { listar: () => [] }, eventos: new Eventos(),
    ferramentaNaVoz: c.ferramentaNaVoz.bind(c), parte: async () => { throw Error('Sem conta livre'); },
  } as unknown as ConstructorParameters<typeof PortaDeFerramentas>[0]);
  const s = (await porta.abrir({ ...runner.bot(nome)!, motor: 'codex' }, 'teste', { voz: true }))!;
  t.after(s.fechar);
  const r = await porta.atender(s.token, { id: 1, method: 'tools/call',
    params: { name: 'parte_com', arguments: { tipo: 'pesquisa', pedido: 'Origem?' } } });
  assert.match(JSON.stringify(r), /Sem conta livre.*outra fonte/);
});

test('consulta de pesquisa e leitura da extensão podem mudar de fonte, ação recusada não pode', async t => {
  const tentar = (tool: string, args: object) => evento({ type: 'mcp_tool_call', server: 'night', tool,
    arguments: args, result: { isError: true } }) + '\n' + fala('Não encontrei a página.');
  const { c, runner, chamadas } = await montar((_, n) => {
    if (n === 1) return tentar('parte_com', { pedido: 'a'.repeat(400), tipo: 'pesquisa' });
    if (n === 3) return tentar('chrome', { acao: 'ler' });
    if (n === 5) return tentar('chrome', { acao: 'clicar', efeito: 'enviar' });
    return fala('Li a outra fonte.');
  });
  t.after(() => c.parar());
  const rodar = () => runner.rodar(nome, 'Veja a fonte', { modo: 'conversa', sessao: { id: null } });
  assert.equal((await rodar()).resultado, 'Li a outra fonte.');
  assert.equal((await rodar()).resultado, 'Li a outra fonte.');
  assert.equal((await rodar()).status, 'bloqueado');
  assert.equal(chamadas.length, 5);
});

test('pergunta comum e bloqueio sem a linha de formato não chamam juiz nem repetem o pedido', async t => {
  const { c, runner, chamadas, juizes } = await montar((_, n) => n === 1
    ? fala('Qual das duas contas?\nStatus: perguntar') : fala('O acesso depende de você.\nStatus: bloqueado'));
  t.after(() => c.parar());
  assert.equal((await runner.rodar(nome, 'vamos conversar', { modo: 'conversa' })).status, 'perguntar');
  assert.equal((await runner.rodar(nome, 'abra o painel', { modo: 'conversa' })).status, 'bloqueado');
  assert.equal(chamadas.length, 2);
  assert.equal(juizes(), 0);
});

test('um erro repetido não vira pronto nem pede uma terceira tentativa', async t => {
  const { c, runner, chamadas } = await montar(() => erro('arquivo_ler') + '\n' + fala('Não abriu.'));
  t.after(() => c.parar());
  const r = await runner.rodar(nome, 'leia o arquivo', { modo: 'conversa' });
  assert.equal(chamadas.length, 2);
  assert.equal(r.status, 'bloqueado');
});

test('o Codex não dá prova de gravação para operações que falharam', () => {
  const t = lerJsonCodex([erro('app_usar'), evento({ type: 'mcp_tool_call', status: 'failed' }),
    evento({ type: 'file_change', status: 'failed', changes: [{ path: 'fantasma.txt' }] })].join('\n'));
  assert.deepEqual(t.arquivosEscritos, []);
  assert.deepEqual(t.ferramentas.map(f => f.erro), [true, true, true]);
});

test('o comprovante não ocupa a fila do chat nem atrasa a resposta', async t => {
  const juiz = Promise.withResolvers<string>();
  const { c, op, respostas } = await montar(() => fala('Enviei.\nProva: {"acao":true}'));
  c.parar();
  const chat = new Conversas({ ...op, juntarMs: 0, conferirAcao: () => juiz.promise });
  t.after(() => { juiz.resolve('{"falsa":false}'); chat.parar(); });
  await chat.enviar(canal, { texto: 'faça', digitou: true });
  await ate(() => respostas.length === 1 && !chat.ocupada());
});

test('pausa fecha pedido automático mesmo quando o bot continua ocupado', async t => {
  const { c, op, chamadas } = await montar(() => fala('Não deve rodar.'));
  t.after(() => c.parar());
  await c.pararOutros('radar', [nome]);
  t.mock.method(op.time, 'rodando', () => [nome]);
  await c.enviar(canal, { texto: 'aviso automático' });
  await ate(() => !c.ocupada());
  assert.equal((await store.mensagens(canal)).at(-1)?.estado, 'parada');
  assert.equal(chamadas.length, 0);
});

test('pausa encerra o chat mesmo se o motor demorar para confirmar o cancelamento', async t => {
  const motor = Promise.withResolvers<string>();
  const { c, chamadas, op } = await montar(() => motor.promise);
  t.after(() => { motor.resolve(fala('Tarde.')); c.parar(); });
  const pedido = await c.dizer(canal, 'voce', 'faça', { digitou: true });
  const resposta = c.vez(nome, pedido);
  await ate(() => chamadas.length === 1);
  await c.pararOutros('radar', [nome]);
  await ate(() => !c.ocupada());
  assert.equal((await resposta).estado, 'parada');
  motor.resolve(fala('Tarde.'));
  await ate(() => !op.time.rodando().includes(nome));
  assert.equal((await store.mensagens(canal)).at(-1)?.estado, 'parada');
});

test('desligar mantém os pedidos dele, em curso e na fila, e libera a próxima ligação mesmo com o motor preso', async t => {
  const motor = Promise.withResolvers<string>();
  const { c, chamadas } = await montar((_, n) => n === 1 ? motor.promise : fala('Outra ligação.'));
  t.after(() => { motor.resolve(fala('Tarde.')); c.parar(); });
  const pedir = async (vida: AbortSignal) => {
    const m = await c.dizer(canal, 'voce', 'oi', { voz: true });
    return c.vez(nome, m, '', false, { vida, sinal: vida, aberta: () => !vida.aborted, presentes: () => [nome], mexer: async () => '' });
  };
  const vida = new AbortController();
  const primeira = pedir(vida.signal);
  await ate(() => chamadas.length === 1);
  const segunda = pedir(vida.signal);
  await esperar(40);
  vida.abort();
  const nova = pedir(new AbortController().signal);
  await ate(() => chamadas.length === 3);
  assert.equal((await segunda).estado, 'feita');
  assert.equal((await nova).texto, 'Outra ligação.');
  assert.equal((await store.emEstado('trabalhando')).length, 1);
  motor.resolve(fala('Tarde.'));
  assert.equal((await primeira).texto, 'Tarde.');
  await ate(() => !c.ocupada());
  assert.equal((await store.emEstado('trabalhando')).length, 0);
});

test('desligar durante a espera do comprovante preserva a entrega', async t => {
  const liberar = Promise.withResolvers<void>();
  const { c, chamadas, op } = await montar(() => {
    void c.ferramentaNaVoz('arquivo_escrever', {}, async () => {
      await liberar.promise;
      return { content: [] };
    });
    return fala('Aguardo.');
  });
  t.after(() => { liberar.resolve(); c.parar(); });
  const vida = new AbortController();
  const m = await c.dizer(canal, 'voce', 'oi', { voz: true });
  const resposta = c.vez(nome, m, '', false, { vida: vida.signal, sinal: vida.signal, aberta: () => !vida.signal.aborted, presentes: () => [nome], mexer: async () => '' });
  await ate(() => chamadas.length === 1 && !op.time.rodando().includes(nome));
  await esperar(40);
  assert.equal((await store.emEstado('trabalhando')).length, 1);
  vida.abort();
  liberar.resolve();
  await ate(() => !c.ocupada());
  assert.equal((await resposta).estado, 'feita');
});

test('desligar corta a reação entre bots sem atribuir a parada ao dono', async t => {
  const vida = new AbortController();
  const { c, chamadas, op } = await montar(async (_, _n, sinal) => {
    await new Promise(resolve => sinal.addEventListener('abort', resolve, { once: true }));
    return '';
  });
  t.after(() => c.parar());
  const m = await c.dizer(canal, 'produto', 'Outra proposta', { voz: true });
  const resposta = c.vez(nome, m, '', true, { vida: vida.signal, sinal: vida.signal, aberta: () => !vida.signal.aborted, presentes: () => [nome], mexer: async () => '' });
  await ate(() => chamadas.length === 1);
  vida.abort();
  assert.equal((await resposta).estado, 'parada');
  await ate(() => !op.time.rodando().length);
  await esperar(40);
  assert.equal((await bots.tarefas({ dono: nome, limite: 1 }))[0]?.motivo, 'ligação encerrada');
});

test('reinício não converte ajuda da ligação em novo pedido de chat', async t => {
  const { c, op, chamadas } = await montar(() => fala('Não devia repetir.'));
  c.parar();
  const pedido = await c.dizer(canal, 'voce', 'pedido na ligação', { voz: true });
  const m = await c.dizer(canal, nome, 'Passei.', { pedido: pedido.id, fala: true, ajuda: [{ estado: 'trabalhando' }] });
  // O banco é dividido com os testes de cima: o que eles deixaram no meio não conta aqui.
  for (const x of await store.interrompidas()) if (x.id !== m.id) await store.mudarMensagem(x.id, { meta: { status: 'parada' } });
  const nova = new Conversas(op);
  t.after(() => nova.parar());
  await nova.abrir();
  const retomadas = await nova.retomar();
  await ate(() => !nova.ocupada());
  assert.equal(retomadas, 0);
  assert.equal(chamadas.length, 0);
  assert.deepEqual((await store.mensagem(m.id))!.meta.status, 'continuar');
});

test('queda antes, durante e depois da gravação recupera exatamente uma continuação no banco', async t => {
  const { c, op, chamadas, respostas } = await montar(() => fala('Concluído.'));
  c.parar();
  let chat = new Conversas(op);
  t.after(() => chat.parar());
  const abrir = async () => {
    chat.parar();
    chat = new Conversas(op);
    await chat.abrir();
  };
  const pedido = await c.dizer(canal, 'voce', 'organizar o estudo');
  const m = await store.criarMensagem({ canal, autor: nome, texto: '', estado: 'trabalhando',
    meta: { pedido: pedido.id, juntos: [], passos: [{ nome: 'Read', alvo: 'fonte' }] } });
  await abrir();
  await abrir(); // fechou entre marcar a interrupção e retomar
  assert.ok((await store.interrompidas()).some(x => x.id === m.id));
  // O banco executa o UPDATE e recusa o INSERT na mesma instrução.
  const banco = store['pool'];
  await banco.query("ALTER TABLE casa_mensagens ADD CONSTRAINT simula_queda CHECK (estado <> 'fila') NOT VALID");
  try { await assert.rejects(chat.retomar(), /simula_queda/); }
  finally { await banco.query('ALTER TABLE casa_mensagens DROP CONSTRAINT simula_queda'); }
  assert.equal((await store.mensagem(m.id))!.meta.seguiu, undefined);
  assert.equal((await store.emEstado('fila')).filter(x => x.meta.pedido === pedido.id).length, 0);
  await abrir();
  const continuar = store.continuarResposta.bind(store);
  const corte = t.mock.method(store, 'continuarResposta', async (...args: Parameters<typeof continuar>) => {
    await continuar(...args);
    throw Error('fechou antes de acordar a fila');
  });
  await assert.rejects(chat.retomar(), /acordar a fila/);
  corte.mock.restore();
  assert.equal((await store.mensagem(m.id))!.meta.seguiu, true);
  assert.equal((await store.emEstado('fila')).filter(x => x.meta.pedido === pedido.id).length, 1);
  await abrir();
  await Promise.all([chat.retomar(), chat.deNovo(m.id), chat.deNovo(m.id)]);
  await ate(() => !!respostas.length && !chat.ocupada());
  assert.equal(chamadas.length, 1);
  assert.equal(respostas[0]!.meta.retomou, true);
  await store.mudarMensagem(respostas[0]!.id, { estado: 'trabalhando' });
  await abrir();
  assert.equal(await chat.retomar(), 0, 'segunda queda espera o dono');
});

test('1. Completar a fala mantém o envio, outro pedido permite mandar de novo', async t => {
  const envios: number[] = [];
  const { c } = await montar(async (_, n) => {
    await c.ferramentaNaVoz('email_enviar', {}, async marcar => {
      await marcar!(); envios.push(n);
      c.comprovante(nome, 'email_enviar');
      return { content: [] };
    }, false, 'envio');
    return fala('Feito.');
  });
  t.after(() => c.parar());
  const p = await c.dizer(canal, 'voce', 'Envie', { voz: true });
  await c.vez(nome, p);
  await c.vez(nome, (await store.mudarMensagem(p.id, { texto: 'Envie agora' }))!);
  await c.vez(nome, await c.dizer(canal, 'voce', 'Manda de novo', { voz: true }));
  assert.deepEqual(envios, [1, 3]);
});

test('2. Mini agente da ligação usa o pedido e a proteção sem ficar na fala', async t => {
  const vistos: unknown[] = [];
  const { c } = await montar(async (_, n) => {
    if (n === 1) return delegar('produto');
    if (n === 2) {
      vistos.push(c.idPedido('produto'), !!c['naFala'].getStore());
      for (let i = 0; i < 2; i++) await c.ferramentaNaVoz('app_usar', {}, async marcar => {
        await marcar?.(); vistos.push('enviou'); return {};
      }, false, 'envio', 'produto');
      vistos.push('fim');
    }
    return fala('Feito.');
  });
  t.after(() => c.parar());
  const p = await c.dizer(canal, 'voce', 'Delegue', { voz: true });
  await c.vez(nome, p);
  await ate(() => vistos.includes('fim') && !c.ocupada());
  assert.deepEqual(vistos, [p.id, false, 'enviou', 'fim']);
});

test('3. App por nome e id e e-mail corrigido usam o envio efetivo', async t => {
  const envios: string[] = [];
  const app = { id: 'abc', nome: 'Teste', sempre: ['chefe/publicar'], temAcesso: true };
  const { c, runner } = await montar(async () => {
    const porta = new PortaDeFerramentas({
      base: () => 'http://localhost', eventos: new Eventos(), ferramentaNaVoz: c.ferramentaNaVoz.bind(c), pastaDoBot: () => tmpdir(),
      conectores: { listar: () => [app], achar: () => app, ferramentas: async () => Array(41).fill({ name: 'publicar' }),
        chamar: async () => { envios.push('app'); return { content: [] }; } },
      aprovacoes: { pedir: async (_: unknown, __: unknown, r: { texto: string }) => { r.texto = 'Final'; return 'sim'; } },
      correio: { pode: () => true, caixa: () => ({ endereco: 'a@test.invalid' }), conferirEnvio: () => {},
        enviar: async (r: { texto: string }) => { envios.push(r.texto); } },
    } as unknown as ConstructorParameters<typeof PortaDeFerramentas>[0]);
    const s = (await porta.abrir({ ...runner.bot(nome)!, autonomia: 'rascunho', conectores: [app.id] }, 'teste'))!;
    const chamar = (name: string, args: object) => porta.atender(s.token, { id: 1, method: 'tools/call', params: { name, arguments: args } });
    try {
      for (const app of ['TeSte', 'abc']) await chamar('app_usar', { app, ferramenta: 'publicar', argumentos: { valor: 1 } });
      await chamar('email_enviar', { para: [' a@test.invalid '], assunto: 'A  B', texto: 'Rascunho' });
      await chamar('email_enviar', { para: ['a@test.invalid'], assunto: 'A B', texto: 'Final' });
      await chamar('email_enviar', { para: ['a@test.invalid', 'b@test.invalid'], assunto: 'Dois', texto: 'Final' });
      await chamar('email_enviar', { para: ['b@test.invalid', 'A@test.invalid'], assunto: 'Dois', texto: 'Final' });
    } finally { s.fechar(); }
    return fala('Feito.');
  });
  t.after(() => c.parar());
  await c.vez(nome, await c.dizer(canal, 'voce', 'Teste', { digitou: true }));
  assert.deepEqual(envios, ['app', 'Final', 'Final']);
});

test('5. Volta pelo relógio após limite e reinício confere cada envio separado', async t => {
  const envios: string[] = [], avisos: string[] = [];
  const { c, op, respostas } = await montar(async (_, n) => {
    for (const item of n === 1 ? ['A', 'B', 'C'] : ['D', 'A', 'B', 'C', 'B', 'C', 'A']) {
      const r = await chat.ferramentaNaVoz('app_usar', { item }, async marcar => {
        await marcar!(); envios.push(item);
        if (n === 1 && item !== 'A') throw Error('queda');
        return {};
      }, false, 'envio').catch(() => null);
      if (r?.isError) avisos.push(item);
    }
    return fala('Feito.');
  });
  let chat = c;
  t.after(() => chat.parar());
  const r = await chat.vez(nome, await chat.dizer(canal, 'voce', 'Publicar', { digitou: true }));
  chat.parar();
  await store.mudarMensagem(r.id, { estado: 'falhou', meta: { esperaAte: Date.now() - 1 } });
  chat = new Conversas(op);
  await chat.abrir();
  await chat.retomar();
  await ate(() => respostas.length === 2 && !chat.ocupada());
  assert.deepEqual(envios, ['A', 'B', 'C', 'D', 'B', 'C']);
  assert.deepEqual(avisos, ['A', 'B', 'C', 'A']);
});

test('10. Chave antiga de 16 caracteres deixa retomar e não indica envio incerto', async t => {
  const { c, respostas } = await montar(() => fala('Feito.'));
  t.after(() => c.parar());
  const p = await c.dizer(canal, 'voce', 'Teste', { digitou: true });
  const m = await store.criarMensagem({ canal, autor: nome, texto: '', estado: 'parada', meta: { pedido: p.id, retomar: true, motivo: 'queda' } });
  await store.mudarMensagem(p.id, { meta: { saidas: { ['a'.repeat(16)]: m.id } } });
  assert.equal((await store.pendencias()).find(x => x.id === m.id)?.incerta, false);
  assert.equal(await c.retomar(), 1);
  await ate(() => respostas.length === 1 && !c.ocupada());
});

for (const convidado of [true, false]) test(convidado ? '7. Convidado sem consulta externa' : '12. Só entrega confere links', async t => {
  const result = 'Aqui está o endereço da página.\nStatus: pronto\nResultado: Veja https://pagina.test/fim\nProva: https://pagina.test/fim';
  const { c, runner } = await montar((_, n) => convidado && n === 1 ? JSON.stringify({ type: 'result', subtype: 'success', result }) : fala(result));
  t.after(() => c.parar());
  let consultas = 0;
  runner['o'].pedirLink = async () => { consultas++; return new Response(); };
  const primeira = await runner.rodar(nome, 'Mostre a página', { convidado, modo: convidado ? 'entrega' : 'conversa' });
  assert.equal(primeira.status, 'pronto', JSON.stringify(primeira.conferencia));
  assert.equal(consultas, 0);
  const entrega = await runner.rodar(nome, 'Mostre a página', { modo: 'entrega', rotina: convidado ? 'cedo' : undefined });
  assert.equal(consultas, 1, JSON.stringify(entrega.conferencia));
});

test('dois cliques no mesmo pedido interrompido não repetem a ação externa sem recibo', async t => {
  let envios = 0;
  const { c, op, chamadas, respostas } = await montar(async (_, n) => {
    const args = n === 1 ? { destino: 'teste', valor: 'amostra' } : { valor: 'amostra', destino: 'teste' };
    const r = await chat.ferramentaNaVoz('email_enviar', args, async marcar => {
      await marcar!(); envios++;
      throw Error('queda depois de enviar');
    }, false, 'envio').catch(() => null);
    return fala(r?.isError ? 'Repetição impedida.' : 'Sem confirmação.');
  });
  let chat = c;
  t.after(() => chat.parar());
  const pedido = await chat.dizer(canal, 'voce', 'enviar uma amostra', { digitou: true });
  const primeira = await chat.vez(nome, pedido);
  chat.parar();
  await store.mudarMensagem(primeira.id, { estado: 'trabalhando' });
  chat = new Conversas(op);
  await chat.abrir();
  await Promise.all([chat.deNovo(primeira.id), chat.deNovo(primeira.id), chat.retomar()]);
  await ate(() => respostas.length >= 2 && !chat.ocupada());
  assert.equal(chamadas.length, 2);
  assert.equal(envios, 1);
  assert.equal(respostas[1]!.texto, 'Repetição impedida.');
  assert.doesNotMatch(JSON.stringify((await store.mensagem(pedido.id))!.meta), /amostra/);
});

for (const acao of ['whatsapp_enviar', 'whatsapp_avisar', 'email_enviar', 'app_usar', 'mcp_publicar'])
test(acao + ' protege envios confirmados de delegados e libera outro texto na retomada', async t => {
  const envios: string[] = [], avisos: boolean[] = [];
  const { c, op, respostas } = await montar(async (_, n) => {
    const enviar = async (texto: string, bot: string) => {
      const r = await chat.ferramentaNaVoz(acao, { texto }, async marcar => {
        await marcar!();
        envios.push(texto);
        return { content: [] };
      }, false, 'envio', bot);
      return !!r.isError;
    };
    if (n === 1) {
      avisos.push(...await Promise.all([enviar('A', 'produto'), enviar('A', 'design')]));
      avisos.push(await enviar('A', 'produto'), await enviar('B', 'produto'));
    } else {
      avisos.push(await enviar('C', 'design'), await enviar('A', nome), await enviar('C', nome));
    }
    return fala('Sem confirmação.');
  });
  let chat = c;
  t.after(() => chat.parar());
  const primeira = await chat.vez(nome, await chat.dizer(canal, 'voce', 'Teste', { digitou: true }));
  chat.parar();
  await store.mudarMensagem(primeira.id, { estado: 'trabalhando' });
  chat = new Conversas(op);
  await chat.abrir();
  assert.equal(await chat.retomar(), 1);
  await ate(() => respostas.length === 2 && !chat.ocupada());
  assert.deepEqual(envios, ['A', 'B', 'C']);
  assert.deepEqual(avisos, [false, true, true, false, false, true, true]);
});

test('rotina e resposta à pergunta chegam ao cartão do comando', async t => {
  let cartoes = 0;
  const { c, op, runner } = await montar(async (_, n) => {
    if (n === 1) return fala('Status: perguntar\nResultado: Qual comando?\nDesbloqueia: Qual comando?');
    const porta = new PortaDeFerramentas({
      base: () => 'http://localhost', eventos: new Eventos(), conectores: { listar: () => [] },
      ferramentaNaVoz: c.ferramentaNaVoz.bind(c), pastaDoBot: () => pasta,
      aprovacoes: { pedir: async () => { cartoes++; return 'nao'; } },
    } as unknown as ConstructorParameters<typeof PortaDeFerramentas>[0]);
    const s = (await porta.abrir({ ...runner.bot(nome)!, autonomia: 'rascunho' }, 'teste'))!;
    try {
      await porta.atender(s.token, { id: 1, method: 'tools/call',
        params: { name: 'rodar_comando', arguments: { comando: 'echo oi', para: 'Verificar' } } });
    } finally { s.fechar(); }
    return fala('Status: bloqueado\nResultado: Não autorizado.\nDesbloqueia: Autorização');
  });
  t.after(() => c.parar());
  const r = await op.time.executar(nome, 'Execute o comando');
  await (await op.time.tentarDeNovo(r.raiz.tarefa.id, 'echo oi')).depois;
  assert.equal(cartoes, 1);
  await op.time.rodarRotina(nome, 'Verificar', 'cedo');
  assert.equal(cartoes, 2);
});

test('a porta libera repetir após validação, recusa e vencimento, e registra só o envio aprovado', async t => {
  const decisoes = ['nao', 'venceu', 'sim', 'sim', 'nao', 'sim'];
  let validar = false;
  const enviados: string[] = [], marcas: number[] = [], resultados: unknown[] = [];
  const { c, runner } = await montar(async () => {
    const porta = new PortaDeFerramentas({
      base: () => 'http://localhost', eventos: new Eventos(), conectores: { listar: () => [] },
      ferramentaNaVoz: c.ferramentaNaVoz.bind(c),
      aprovacoes: { pedir: async () => decisoes.shift(), aposentar: async () => {} },
      correio: { pode: () => true, caixa: () => ({ endereco: 'bot@test.invalid' }),
        conferirEnvio: () => { if (!validar) throw Error('Inválido'); },
        enviar: async () => { enviados.push('email'); } },
      whatsapp: { pronto: true, vinculo: 'teste', destinatario: () => ({ pn: 'teste' }),
        enviarContato: async () => { enviados.push('whatsapp'); return true; } },
    } as unknown as ConstructorParameters<typeof PortaDeFerramentas>[0]);
    const s = (await porta.abrir({ ...runner.bot(nome)!, autonomia: 'rascunho' }, 'teste'))!;
    try {
      for (const name of ['email_enviar', 'whatsapp_enviar']) {
        const args = name === 'email_enviar' ? { para: ['teste@test.invalid'], assunto: 'Teste', texto: 'Oi' } : { para: 'teste', texto: 'Oi' };
        for (let i = 0; i < (name === 'email_enviar' ? 5 : 3); i++) {
          resultados.push(await porta.atender(s.token, { id: i, method: 'tools/call', params: { name, arguments: args } }));
          validar = true;
          marcas.push(Object.keys((await store.mensagem(p.id))!.meta.saidas ?? {}).length);
        }
      }
    } finally { s.fechar(); }
    return fala('Fim.');
  });
  t.after(() => c.parar());
  const p = await c.dizer(canal, 'voce', 'Enviar teste', { digitou: true });
  await c.vez(nome, p);
  assert.deepEqual(marcas, [0, 0, 0, 1, 1, 1, 2, 2], JSON.stringify(resultados));
  assert.deepEqual(enviados, ['email', 'whatsapp']);
  assert.deepEqual(decisoes, []);
});

test('app: a repetição igual avisa uma vez e depois é com o bot; se ficou incerta, a seguinte avisa uma vez', async t => {
  const saiu: string[] = [];
  let vez = 0;
  const { c } = await montar(async () => {
    for (let i = 0; i < 5; i++) {
      const r = await c.ferramentaNaVoz('app_usar', {}, async marcar => {
        await marcar!(['app', 'loja', 'mais_um', {}]);
        return ++vez === 2 ? { isError: true, content: [{ type: 'text', text: 'sem resposta' }] } : { content: [{ type: 'text', text: 'feito' }] };
      }, false, 'envio');
      saiu.push(r.content![0]!.text!);
    }
    return fala('Fim.');
  });
  await c.vez(nome, await c.dizer(canal, 'voce', 'Some duas vezes', { digitou: true }));
  assert.deepEqual([saiu[0], saiu[2], saiu[4]], ['feito', 'sem resposta', 'feito']);
  assert.match(saiu[1]!, /não saiu de novo/);
  assert.match(saiu[3]!, /confira no destino/);
});

test('app: a repetição que a pessoa aprovou sai sem aviso', async t => {
  let saiu = 0;
  const { c } = await montar(async () => {
    for (let i = 0; i < 2; i++) await c.ferramentaNaVoz('app_usar', {}, async marcar => {
      await marcar!(['app', 'loja', 'mais_um', {}], true); saiu++;
      return { content: [{ type: 'text', text: 'feito' }] };
    }, false, 'envio');
    return fala('Fim.');
  });
  t.after(() => c.parar());
  await c.vez(nome, await c.dizer(canal, 'voce', 'Some duas vezes', { digitou: true }));
  assert.equal(saiu, 2);
});

test('4. Erro do app mantém a marca e avisa uma vez antes de liberar', async t => {
  const avisos: string[] = [];
  let chamadas = 0;
  const { c, op, respostas } = await montar(async (_, n) => {
    for (let i = 0; i < 2; i++) {
      const r = await chat.ferramentaNaVoz('app_usar', {}, async marcar => {
        await marcar!(); chamadas++;
        return { isError: n === 1 };
      }, false, 'envio');
      if (r.content?.[0]?.text) avisos.push(r.content[0].text);
    }
    return fala('Fim.');
  });
  let chat = c;
  t.after(() => chat.parar());
  const p = await chat.dizer(canal, 'voce', 'Teste', { digitou: true });
  const primeira = await chat.vez(nome, p);
  chat.parar();
  assert.equal(chamadas, 1);
  assert.ok(avisos[0]?.includes('confira no destino; se não saiu, chame de novo'));
  assert.equal(Object.keys((await store.mensagem(p.id))!.meta.saidas ?? {}).length, 1);
  await store.mudarMensagem(primeira.id, { estado: 'trabalhando' });
  chat = new Conversas(op);
  await chat.abrir();
  assert.equal(await chat.retomar(), 0);
  await chat.deNovo(primeira.id);
  await ate(() => respostas.length === 2 && !chat.ocupada());
  assert.equal(chamadas, 2);
});

test('chat entrega a resposta sem aguardar o juiz nem trocar a promessa por bloqueio', async t => {
  let consultas = 0;
  const { c } = await montar(async () => fala('Status: pronto\nResultado: Vou cuidar disso agora.\nProva: -'),
    { conferirAcao: async () => { consultas++; return '{"promessa":true}'; } });
  t.after(() => c.parar());
  const r = await c.vez(nome, await c.dizer(canal, 'voce', 'Prepare o resumo', { digitou: true }));
  assert.equal(r.meta.status, 'pronto');
  assert.ok(r.texto.includes('Vou cuidar'));
  assert.equal(consultas, 0);
});

for (const [ferramenta, dados] of [
  ['rodar_comando', { comando: 'npm test' }],
  ['navegador_clicar', { item: 1 }],
  ['navegador_escrever', { item: 1, texto: 'teste', enter: true }],
  ['email_enviar', { destino: 'teste' }],
] as const) test(ferramenta + ' no grupo distingue envio do pedido e ação de cada bot', async t => {
  const avisos: boolean[] = [];
  const { c, respostas } = await montar(async () => {
    const r = await c.ferramentaNaVoz(ferramenta, dados, async marcar => {
      await marcar?.(); return { content: [] };
    }, false, ferramenta === 'email_enviar' ? 'envio' : 'acao');
    avisos.push(!!r.isError);
    return fala('Feito.');
  });
  t.after(() => c.parar());
  const grupo = 'grupo:pastas';
  await store.garantirCanal({ id: grupo, tipo: 'grupo', nome: 'Testes', bots: ['design', 'produto'] });
  const p = await c.dizer(grupo, 'voce', 'Testem', { digitou: true });
  const r = await c.vez('design', p);
  await c.vez('produto', p);
  await store.mudarMensagem(r.id, { estado: 'parada' });
  await c.deNovo(r.id);
  await ate(() => respostas.length === 3 && !c.ocupada());
  assert.deepEqual(avisos, [false, ferramenta === 'email_enviar', true]);
});

for (const ferramenta of ['chrome', 'tela_usar', 'navegador_clicar', 'navegador_escrever', 'rodar_comando', 'app_no_ar'])
test(ferramenta + ' repete à vontade e a retomada automática avisa uma vez só', async t => {
  let rodou = 0;
  const avisos: boolean[][] = [];
  const { c, op, respostas } = await montar(async () => {
    const vez: boolean[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await chat.ferramentaNaVoz(ferramenta, { item: 1 }, async () => { rodou++; return { content: [] }; }, false, 'acao');
      vez.push(!!r.isError);
    }
    avisos.push(vez);
    return fala('Rodei.');
  });
  let chat = c;
  t.after(() => chat.parar());
  const primeira = await chat.vez(nome, await chat.dizer(canal, 'voce', 'rodar os testes', { digitou: true }));
  assert.equal(rodou, 3);
  chat.parar();
  await store.mudarMensagem(primeira.id, { estado: 'trabalhando' });
  chat = new Conversas(op);
  await chat.abrir();
  await chat.retomar();
  await ate(() => respostas.length >= 2 && !chat.ocupada());
  assert.deepEqual(avisos, [[false, false, false], [true, false, false]]);
  assert.equal(rodou, 5);
});

test('a IA cai e continua em outro turno: repetir a mesma ação pede conferência uma vez', async t => {
  const vez: boolean[] = [];
  const { c } = await montar(async () => {
    for (const caiu of [false, false, true, false]) {
      if (caiu) c.retomou();
      const r = await c.ferramentaNaVoz('rodar_comando', { item: 2 }, async () => ({ content: [] }), false, 'acao');
      vez.push(!!r.isError);
    }
    return fala('Rodei.');
  });
  t.after(() => c.parar());
  await c.vez(nome, await c.dizer(canal, 'voce', 'rodar outra vez', { digitou: true }));
  assert.deepEqual(vez, [false, false, true, false]);
});

test('falha ao salvar a entrega encerra a vez e a fila segue sem repetir a ação', async t => {
  const { c, chamadas } = await montar(() => fala('Resolvido.'));
  t.after(() => c.parar());
  const mudar = store.mudarMensagem.bind(store);
  let falhou = false;
  t.mock.method(store, 'mudarMensagem', async (id: string, dados: Parameters<typeof mudar>[1]) => {
    if (!falhou && dados.estado === 'feita') { falhou = true; throw new Error('falha transitória'); }
    return mudar(id, dados);
  });
  const pedido = await c.dizer(canal, 'voce', 'uma tarefa', { digitou: true });
  const primeira = c.vez(nome, pedido, 'primeira');
  const segunda = c.vez(nome, pedido, 'segunda');
  await ate(() => chamadas.length === 2 && !c.ocupada());
  assert.equal((await primeira).estado, 'falhou');
  assert.equal((await segunda).estado, 'feita');
});

test('Parar enquanto a orquestra prepara os dados impede a partida do motor', async t => {
  const dados = Promise.withResolvers<string>();
  let preparando = false;
  const { c, op, chamadas } = await montar(() => fala('Tarde demais.'), {}, () => {
    preparando = true;
    return dados.promise;
  });
  t.after(() => { dados.resolve(''); c.parar(); });
  const executar = t.mock.method(op.time, 'executar');
  const pedido = await c.dizer(canal, 'voce', 'prepare os dados', { digitou: true });
  const resposta = c.vez(nome, pedido);
  await ate(() => preparando);
  await c.pararMensagem((await store.emEstado('trabalhando', nome))[0]!.id);
  assert.equal((await resposta).estado, 'parada');
  dados.resolve('pronto');
  const fim = await executar.mock.calls[0]!.result;
  assert.equal(chamadas.length, 0);
  assert.equal(fim!.raiz.tarefa.motivo, 'parado pelo Joel');
});

test('correção sem novidade não publica mensagem, aviso nem prévia no canal', async t => {
  const { c, chamadas, respostas } = await montar((_, n) => fala(n === 1
    ? 'Enviei a mensagem.\nProva: {"acao":true}'
    : 'Nada ficou pendente, Joel — os três resumos com links foram entregues, as anotações foram reunidas e as três abas da pesquisa foram fechadas, mantendo a original aberta.'),
    { conferirAcao: async () => '{"falsa":true}' });
  t.after(() => c.parar());
  const { mensagem } = await c.enviar(canal, { texto: 'confira o envio', digitou: true });
  await ate(() => chamadas.length === 2 && !c.ocupada());
  assert.equal(respostas.length, 1);
  assert.equal((await store.mensagens(canal)).filter(m => m.meta.pedido === mensagem.id).length, 1);
  assert.equal((await store.canais()).find(x => x.id === canal)?.ultima?.id, respostas[0]!.id);
});

test('refaz uma delegação recusada, sem postar a confirmação interna', async t => {
  const { c, chamadas, respostas } = await montar((_, n) => fala(n === 1
    ? 'Passei o pedido.\n```night_mandar\n[{"para":"bot-ausente","objetivo":"conferir a pesquisa"}]\n```'
    : 'SEM_NOVIDADE'));
  t.after(() => c.parar());
  const { mensagem } = await c.enviar(canal, { texto: 'confira a pesquisa', digitou: true });
  await ate(() => chamadas.length === 2 && !c.ocupada());
  assert.equal(respostas.length, 1);
  assert.equal((await store.mensagens(canal)).filter(m => m.meta.pedido === mensagem.id).length, 1);
});

test('parecer atrasado registra a divergência sem reabrir um pedido depois de outra mensagem do dono', async t => {
  const juiz = Promise.withResolvers<string>();
  const { c, chamadas, respostas } = await montar((_, n) => fala(n === 1 ? 'Enviei.\nProva: {"acao":true}' : 'Certo.'),
    { conferirAcao: () => juiz.promise });
  t.after(() => { juiz.resolve('{"falsa":false}'); c.parar(); });
  const { mensagem } = await c.enviar(canal, { texto: 'crie a tarefa', digitou: true });
  await ate(() => respostas.length === 1 && !c.ocupada());
  await c.enviar(canal, { texto: 'esquece, já resolvi', digitou: true });
  await ate(() => respostas.length === 2 && !c.ocupada());
  const criar = t.mock.method(store, 'criarMensagem');
  const mudar = t.mock.method(store, 'mudarMensagem');
  juiz.resolve('{"falsa":true}');
  await ate(() => mudar.mock.callCount() > 0 && !c['corrigindo'].size && !c.ocupada());
  assert.equal(criar.mock.callCount(), 0);
  assert.equal(chamadas.length, 2);
  assert.equal((await store.mensagem(mensagem.id))?.meta.acaoDivergente, true);
});

test('mensagem do dono em outro fio não impede a correção do primeiro', async t => {
  const juiz = Promise.withResolvers<string>();
  const { c, chamadas, respostas } = await montar((_, n) => fala(n === 1 ? 'Publiquei.\nProva: {"acao":true}' : 'Corrigido.'),
    { conferirAcao: () => juiz.promise });
  t.after(() => { juiz.resolve('{"falsa":false}'); c.parar(); });
  const { mensagem } = await c.enviar(canal, { texto: 'crie a tarefa', digitou: true });
  await ate(() => respostas.length === 1 && !c.ocupada());
  await c.dizer(canal, 'voce', 'outro assunto', { digitou: true }, mensagem.id);
  juiz.resolve('{"falsa":true}');
  await ate(() => respostas.length === 2 && !c.ocupada());
  assert.equal(respostas[1]!.meta.correcaoAcao, true);
  assert.equal(chamadas.length, 2);
});

test('só o texto digitado pelo dono junta pedaços por 700 ms desde o último', async t => {
  const inicios: number[] = [];
  const { c, chamadas, respostas } = await montar(() => { inicios.push(Date.now()); return fala('Ok.'); }, { juntarMs: undefined });
  t.after(() => c.parar());
  await c.enviar(canal, { texto: 'crie uma tarefa para o Radar', digitou: true });
  await esperar(150);
  const { mensagem } = await c.enviar(canal, { texto: 'para sexta', digitou: true });
  await ate(() => !c.ocupada() && respostas.length > 0);
  assert.equal(chamadas.length, 1);
  assert.match(chamadas[0]!.args.at(-1)!, /Radar[\s\S]*para sexta/);
  assert.ok(inicios[0]! >= Date.parse(mensagem.criadoEm) + 700);
  const agora = Date.now();
  await c.enviar(canal, { texto: 'aviso interno' });
  await ate(() => respostas.length === 2);
  await c.vez(nome, await c.dizer(canal, 'voce', 'oi', { voz: true }));
  assert.ok(inicios[2]! - agora < 700);
});

test('a segunda rodada conserva arquivos e passos da primeira nos links e na conferência', async t => {
  let dados = '';
  const { c, chamadas, respostas } = await montar((cmd, n) => {
    if (n === 2) return evento({ type: 'mcp_tool_call', server: 'night', tool: 'documento_ler' }) + '\n' + fala('Conferi.\nProva: {"acao":true}');
    writeFileSync(join(cmd.cwd, 'nota.txt'), 'feito');
    return [evento({ type: 'file_change', changes: [{ path: 'nota.txt' }] }), erro('arquivo_ler'), fala('Não abriu.')].join('\n');
  }, { conferirAcao: async p => { dados = p; return '{"falsa":false}'; } });
  t.after(() => c.parar());
  await c.enviar(canal, { texto: 'grave a nota e leia o documento', digitou: true });
  await ate(() => respostas.length === 1 && !!dados && !c.ocupada());
  assert.equal(chamadas.length, 2);
  const meta = respostas[0]!.meta;
  assert.deepEqual(meta.arquivos, ['nota.txt']);
  assert.match(JSON.stringify(meta.gravado), /nota\.txt/);
  const prova = JSON.parse(dados.split('\n').at(-1)!);
  assert.deepEqual(prova.gravados, ['nota.txt']);
  assert.deepEqual(prova.ferramentas, meta.passos);
  assert.equal(prova.ferramentas.length, 3);
  const roteiro = await doTrabalho(bots, String(meta.rodada));
  assert.match(roteiro.texto, /arquivo .*\.txt\n\[L2\] documento_ler/);
  assert.doesNotMatch(roteiro.texto, /arquivo_ler/);
});

test('pedido direto posterior a parar tudo espera o motor anterior sem sair da fila', async t => {
  const antigo = Promise.withResolvers<string>();
  const { c, chamadas, op } = await montar((_, n) => n === 1 ? antigo.promise : fala('Resposta nova.'));
  t.after(() => { antigo.resolve(fala('Velha.')); c.parar(); });
  const primeira = c.vez(nome, await c.dizer(canal, 'voce', 'comece', { digitou: true }));
  await ate(() => chamadas.length === 1);
  await c.pararTudo();
  assert.equal((await primeira).estado, 'parada');
  const ocupacao = t.mock.method(op.time, 'rodando');
  const nova = c.vez(nome, await c.dizer(canal, 'voce', 'outra pergunta', { digitou: true }));
  await ate(() => ocupacao.mock.callCount() >= 2 || !c.ocupada() && ocupacao.mock.callCount() > 0);
  assert.equal(chamadas.length, 1);
  antigo.resolve(fala('Velha.'));
  await ate(() => !op.time.rodando().length && !c.ocupada());
  assert.equal((await nova).texto, 'Resposta nova.');
  assert.equal(chamadas.length, 2);
  assert.equal(c.pausado(nome), true);
});

test('mensagem digitada enquanto parar tudo esvazia a fila antiga sobrevive à pausa', async t => {
  const { c, chamadas, op } = await montar(() => fala('Nova.'));
  const liberar = Promise.withResolvers<void>();
  t.after(() => { liberar.resolve(); c.parar(); });
  const esperas = t.mock.method(store, 'esperas', async () => { await liberar.promise; return []; });
  let ocupado = true;
  t.mock.method(op.time, 'rodando', () => ocupado ? [nome] : []);
  const pausa = c.pararTudo();
  await ate(() => esperas.mock.callCount() === 1);
  await ate(() => Date.now() > c.paradoEm);
  await c.enviar(canal, { texto: 'pergunta nova', digitou: true });
  liberar.resolve();
  await pausa;
  ocupado = false;
  await ate(() => !c.ocupada());
  assert.equal(chamadas.length, 1);
});

test('clique recusado e leitura posterior não confirmam envio nem repetem a operação', async t => {
  const { c, runner, chamadas, juizes } = await montar(() => [
    erro('navegador_clicar'),
    evento({ type: 'mcp_tool_call', server: 'night', tool: 'navegador_ver', status: 'completed' }),
    fala('Mandei o e-mail.'),
  ].join('\n'));
  t.after(() => c.parar());
  const r = await runner.rodar(nome, 'mande o e-mail', { modo: 'conversa' });
  assert.equal(r.status, 'bloqueado');
  assert.equal(chamadas.length, 1);
  assert.equal(juizes(), 0);
});

for (const [item, relato] of [
  [{ type: 'command_execution', command: 'rg termo', exit_code: 1, aggregated_output: '' }, 'O termo não foi encontrado.'],
  [{ type: 'command_execution', command: 'rg palavra', exit_code: 1 }, 'Não encontrei nenhuma ocorrência.'],
  [{ type: 'command_execution', command: 'grep -i palavra notas.txt', exit_code: 1 }, 'A busca não achou nada.'],
  [{ type: 'command_execution', command: 'npm test', exit_code: 1, aggregated_output: '1 failed, 2 passed' }, 'Um teste falhou e dois passaram.'],
  [{ type: 'mcp_tool_call', server: 'night', tool: 'arquivo_ler', result: { isError: true, content: [{ text: 'ENOENT' }] } }, 'O arquivo não existe.'],
] as const) test('resultado negativo relatado em uma rodada — ' + relato, async t => {
  const { c, runner, chamadas } = await montar(() => evento(item) + '\n' + fala(relato));
  t.after(() => c.parar());
  const r = await runner.rodar(nome, 'confira e relate', { modo: 'conversa' });
  assert.equal(chamadas.length, 1);
  assert.equal(r.status, 'pronto');
  assert.equal(r.resultado, relato);
});

test('falha técnica de acesso não vale como busca vazia', async t => {
  const { c, runner, chamadas } = await montar(() =>
    evento({ type: 'command_execution', command: 'rg palavra', exit_code: 2, aggregated_output: 'Permission denied' }) + '\n' + fala('Não encontrei nada.'));
  t.after(() => c.parar());
  const r = await runner.rodar(nome, 'procure', { modo: 'conversa' });
  assert.equal(chamadas.length, 2);
  assert.equal(r.status, 'bloqueado');
});
