import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { resolve } from 'node:path';
import { abrir } from './queda-pedido.ts';
import type { MensagemCasa } from '../src/casa/store.ts';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { test } from 'node:test';
import { AgendaDosBots, MemoriaRotinaStore, PgRotinaStore, type QuemRodaRotina } from '../src/bots/rotinas.ts';
import type { Bot } from '../src/bots/registry.ts';
import { Aprovacoes } from '../src/casa/aprovacoes.ts';
import { CasaStore } from '../src/casa/store.ts';
import { Eventos } from '../src/casa/eventos.ts';
import { TEST_URL } from './helpers.ts';

const id = 'chefe/cedo';
const bot = { nome: 'chefe', motor: 'codex', comanda: true, secoes: { Rotinas: '- cedo: todo-dia 09:00 | Ler.' } } as Bot;
function montar(rodarRotina: QuemRodaRotina['rodarRotina'], ficha = bot) {
  let hora = new Date(2026, 11, 14, 23);
  const agora = () => hora, banco = new MemoriaRotinaStore(agora);
  const abrir = () => new AgendaDosBots({ bots: () => [ficha], rodando: () => [], rodarRotina }, banco, { agora });
  return { abrir, banco, mudar: (dia: number, h: number) => { hora = new Date(2026, 11, dia, h); } };
}

test('desliga às 23h, liga às 11h, relógio volta, dorme até amanhã. Dois horários iguais do mesmo bot', async () => {
  const chamadas: string[] = [];
  const f = montar(async (_, __, nome, a) => {
    await a!.iniciar(); chamadas.push(nome!); return 'ok';
  }, { ...bot, secoes: { ...bot.secoes, Rotinas: bot.secoes.Rotinas + '\n- dois: todo-dia 09:00 | Conferir.' } });
  for (const r of f.abrir().rotinas()) await f.abrir().decidir(r.id, 'ligar');
  f.mudar(15, 11);
  const agenda = f.abrir();
  await agenda.tick();
  f.mudar(15, 8); await agenda.tick();
  f.mudar(15, 9); await agenda.tick();
  f.mudar(16, 11); await agenda.tick();
  assert.deepEqual(chamadas, ['cedo', 'dois', 'cedo', 'dois']);
});

test('chega outro horário durante a execução. Depois de uma queda não aparece o sucesso antigo', async () => {
  const entrou = Promise.withResolvers<void>(), fim = Promise.withResolvers<void>();
  const f = montar(async (_, __, ___, a) => {
    await a!.iniciar(); entrou.resolve(); await fim.promise; return 'feito';
  });
  const agenda = f.abrir();
  await agenda.decidir(id, 'ligar');
  await f.banco.guardarResultado(id, 'sucesso antigo');
  f.mudar(15, 9);
  const primeira = agenda.tick();
  await entrou.promise;
  try {
    f.mudar(16, 9);
    assert.deepEqual(await agenda.tick(), []);
    assert.equal((await agenda.listar())[0]!.problema, null);
    assert.ok((await f.abrir().listar())[0]!.problema);
  } finally { fim.resolve(); await primeira; }
  assert.deepEqual(await agenda.tick(), [id]);
  assert.deepEqual(await agenda.tick(), []);
});

test('rodar agora satisfaz o horário atrasado e não dispara outra vez no minuto seguinte', async () => {
  let vezes = 0;
  const f = montar(async (_, __, ___, a) => { await a?.iniciar(); vezes++; return 'ok'; });
  const agenda = f.abrir();
  await agenda.decidir(id, 'ligar');
  f.mudar(15, 11);
  await (await agenda.rodarJa(id)).depois;
  await agenda.tick();
  assert.equal(vezes, 1);
});

test('8. Rodar agora na pausa geral consome apenas o horário escolhido', async () => {
  const feitas: string[] = [];
  const f = montar(async (_, __, rotina, a) => { await a?.iniciar(); feitas.push(rotina!); return 'ok'; },
    { ...bot, secoes: { ...bot.secoes, Rotinas: bot.secoes.Rotinas + '\n- outra: todo-dia 09:00 | Outra.' } });
  const agenda = f.abrir();
  for (const r of agenda.rotinas()) await agenda.decidir(r.id, 'ligar');
  await agenda.pausarTudo(true);
  f.mudar(15, 11);
  await (await agenda.rodarJa(id)).depois;
  await agenda.tick();
  assert.deepEqual(feitas, ['cedo']);
  await agenda.pausarTudo(false);
  await agenda.tick();
  assert.deepEqual(feitas, ['cedo', 'outra']);
});

function inicio(rotinas: Awaited<ReturnType<AgendaDosBots['listar']>>) {
  const js = readFileSync('src/app/tela/inicio.js', 'utf8');
  const elementos = (...itens: unknown[]) => itens;
  return JSON.stringify(runInNewContext(js.slice(js.indexOf('function pendencias('), js.indexOf('export async function inicio('))
    + 'pendencias(i)', { i: { rotinas, pendencias: [], problemas: [], avisos: [] }, h: elementos, acao: elementos, nomeDe: String }));
}

test('9. Início avisa no botão e o clique do dono pode passar do teto diário', async () => {
  const agora = new Date(2026, 11, 15, 8);
  let vezes = 0;
  const agenda = new AgendaDosBots({ bots: () => [bot], rodando: () => [], rodarRotina: async (_, __, ___, a) => {
    await a?.iniciar(); vezes++; return 'ok';
  } }, new MemoriaRotinaStore(() => agora), { agora: () => agora, teto: async () => 'o teto de 100 tokens em 24 horas foi atingido' });
  await agenda.decidir(id, 'ligar');
  agora.setHours(10);
  await agenda.tick();
  assert.equal(vezes, 0);
  assert.ok(inicio(await agenda.listar()).includes('Rodar mesmo com o teto atingido'));
  await (await agenda.rodarJa(id)).depois;
  agora.setDate(16);
  await (await agenda.rodarJa(id)).depois;
  await agenda.tick();
  assert.equal(vezes, 2);
});

test('11. Pergunta de rotina abre a conversa do bot no Início', async () => {
  const f = montar(async () => 'O bot chefe tem uma pergunta (2 rodadas). Qual pasta?');
  const agenda = f.abrir();
  await agenda.decidir(id, 'ligar');
  await (await agenda.rodarJa(id)).depois;
  const tela = inicio(await agenda.listar());
  assert.ok(tela.includes('Qual pasta?') && tela.includes('#/conversa/bot%3Achefe'), tela);
});

test('duas agendas disputam o mesmo horário. Só uma chega à execução', async () => {
  let vezes = 0;
  const f = montar(async (_, __, ___, a) => { await a!.iniciar(); vezes++; return 'ok'; });
  await f.abrir().decidir(id, 'ligar');
  f.mudar(15, 9);
  await Promise.all([f.abrir().tick(), f.abrir().tick()]);
  assert.equal(vezes, 1);
  assert.equal((await f.abrir().listar())[0]!.ultimoResultado, 'ok');
});

test('relógio recua enquanto espera vaga. Não consome a vez antes das 9h', async () => {
  let recuar = true, fez = 0;
  const f = montar(async (_, __, ___, a) => {
    if (recuar) f.mudar(15, 8);
    await a!.iniciar(); fez++; return 'ok';
  });
  const agenda = f.abrir();
  await agenda.decidir(id, 'ligar');
  f.mudar(15, 9);
  await agenda.tick();
  recuar = false;
  f.mudar(15, 9);
  await agenda.tick();
  assert.equal(fez, 1);
});

test('sem login do chefe o Claude não recebe o pedido. A reserva do ChatGPT basta mesmo se outra conta falha', async () => {
  const agora = new Date(2026, 11, 15, 8);
  const banco = new MemoriaRotinaStore(() => agora);
  let pronta = false;
  const avisos: string[] = [];
  const agenda = new AgendaDosBots({ bots: () => [bot], rodando: () => [], rodarRotina: async (_, __, ___, a) => {
    await a!.iniciar(); return 'ok';
  } }, banco, { agora: () => agora, aoTerminar: (_, texto) => avisos.push(texto), contas: async () => [
    { ia: 'claude', ligada: true, estado: 'pronto' },
    { ia: 'codex', ligada: true, estado: pronta ? 'erro' : 'sem-login' },
    { ia: 'codex', ligada: true, estado: pronta ? 'pronto' : 'sem-login' },
  ] });
  await agenda.decidir(id, 'ligar');
  agora.setHours(9);
  assert.deepEqual(await agenda.tick(), []);
  assert.deepEqual(await agenda.tick(), []);
  const manual = await agenda.rodarJa(id);
  assert.equal(manual.texto, 'Vou verificar se a rotina pode começar.');
  await manual.depois;
  assert.equal(avisos.length, 1);
  assert.ok(avisos[0]!.includes('Entre de novo'));
  pronta = true;
  assert.deepEqual(await agenda.tick(), [id]);
  assert.ok(avisos[1]!.includes('problema da vez anterior passou'));
});

test('o painel mostra por que a tarefa espera um bot ocupado, e limpa quando ele rodar', async () => {
  const agora = new Date(2026, 11, 15, 8);
  const ocupados = [bot.nome];
  const agenda = new AgendaDosBots({ bots: () => [bot], rodando: () => ocupados, rodarRotina: async (_, __, ___, a) => {
    await a!.iniciar(); return 'ok';
  } }, new MemoriaRotinaStore(() => agora), { agora: () => agora });
  await agenda.decidir(id, 'ligar');
  agora.setHours(9);
  assert.deepEqual(await agenda.tick(), []);
  assert.ok((await agenda.listar())[0]!.problema?.includes('ocupado'));
  ocupados.pop();
  assert.deepEqual(await agenda.tick(), [id]);
  assert.equal((await agenda.listar())[0]!.problema, null);
});

test('queda depois do envio e antes do recibo retoma só o pedido local, uma vez', { timeout: 60000 }, async () => {
  mkdirSync('.tmp', { recursive: true });
  const pasta = mkdtempSync(resolve('.tmp', 'queda-'));
  const filho = new Worker(new URL('./queda-pedido.ts', import.meta.url), {
    workerData: { queda: pasta }, execArgv: ['--experimental-transform-types', '--no-warnings'],
  });
  try {
    const [ids] = await Promise.race([once(filho, 'message'), once(filho, 'exit').then(() => { throw Error('Não chegou ao envio'); })]);
    await filho.terminate();
    const respostas: MensagemCasa[] = [];
    const fim = Promise.withResolvers<void>();
    let chamadas = 0;
    const { chat, store } = await abrir(pasta, async () => { chamadas++; }, m => { respostas.push(m); fim.resolve(); });
    try {
      assert.equal(chat.interrompidas, 2);
      assert.equal(await chat.retomar(), 1);
      await fim.promise;
      assert.equal(await chat.retomar(), 0);
      assert.equal(chamadas, 1);
      assert.deepEqual(respostas.map(m => [m.meta.pedido, m.estado, m.texto]), [[ids.local, 'feita', 'Leitura concluída.']]);
      const paradas = await store.emEstado('parada');
      assert.ok(paradas.some(m => m.meta.pedido === ids.envio && !m.meta.seguiu));
    } finally { chat.parar(); await store.close(); }
  } finally {
    await filho.terminate();
    rmSync(pasta, { recursive: true, force: true });
  }
});

test('Início mostra só a última mensagem de cada fio nos últimos três dias', async t => {
  const store = await CasaStore.open(TEST_URL);
  t.after(() => store.close());
  const canal = 'bot:chefe';
  await store.garantirCanal({ id: canal, nome: 'Chefe', tipo: 'direto', bots: ['chefe'] });
  const p = await store.criarMensagem({ canal, autor: 'voce', texto: 'Teste' });
  const falha = (fio: string | null) => store.criarMensagem({ canal, fio, autor: 'chefe', texto: 'Falha', estado: 'falhou', meta: { pedido: p.id } });
  const antiga = await falha('antiga');
  await store['q']("UPDATE casa_mensagens SET criado_em=now()-interval '73 hours' WHERE id=$1", [antiga.id]);
  await falha(null);
  const atual = await falha(null);
  const fio = await falha(p.id);
  assert.deepEqual((await store.pendencias()).map(m => m.id), [fio.id, atual.id]);
  await store.criarMensagem({ canal, fio: p.id, autor: 'voce', texto: 'Fim' });
  assert.deepEqual((await store.pendencias()).map(m => m.id), [atual.id]);
  assert.ok((await store['q']("SELECT 1 FROM pg_indexes WHERE indexname='casa_mensagens_pendencias'")).length);
});

test('6. O sim e outro bot não escondem envio incerto, só dispensar ou terminar bem', async t => {
  const store = await CasaStore.open(TEST_URL);
  t.after(() => store.close());
  const canal = 'grupo:envio';
  await store.garantirCanal({ id: canal, nome: 'Grupo', tipo: 'grupo', bots: ['chefe', 'produto'] });
  for (const dispensar of [true, false]) {
    const p = await store.criarMensagem({ canal, autor: 'voce', texto: 'Pedido' });
    const meta = { pedido: p.id };
    const m = await store.criarMensagem({ canal, autor: 'chefe', texto: '', estado: 'falhou', meta });
    await store.marcarEnvio(p.id, 'a'.repeat(64), m.id);
    await store.criarMensagem({ canal, autor: 'voce', texto: 'sim' });
    await store.criarMensagem({ canal, autor: 'produto', texto: 'Feito', meta });
    const incerta = async () => (await store.pendencias()).some(x => x.incerta && x.canal === canal);
    assert.ok(await incerta());
    if (dispensar) await store.mudarMensagem(m.id, { meta: { dispensada: true } });
    else {
      const nova = await store.continuarResposta(m.id, { ...meta, respostaOriginal: m.id });
      assert.ok(await incerta(), 'a retomada ainda não terminou');
      await store.mudarMensagem(nova!.id, { estado: 'falhou' });
      assert.ok(await incerta());
      assert.equal((await store.pendencias()).filter(x => x.incerta && x.canal === canal).length, 1);
      await store.mudarMensagem(nova!.id, { estado: 'feita', meta: { status: 'pronto' } });
    }
    assert.equal(await incerta(), false);
  }
});

test('a reserva no banco é atômica e vale só para a versão ligada', async t => {
  const banco = await PgRotinaStore.open(TEST_URL);
  t.after(() => banco.close());
  const quando = new Date(Date.now() + 60000).toISOString();
  await banco.decidir(id, 'v1', 'ligada');
  assert.equal(await banco.marcarExecucao(id, quando, 'v2'), false);
  const ganhar = () => banco.marcarExecucao(id, quando, 'v1');
  assert.deepEqual(await Promise.all([ganhar(), ganhar()]), [true, false]);
});

test('cartão recebe um lembrete local em 1h, vence em 12h e a reabertura invalida outro cartão', async t => {
  const store = await CasaStore.open(TEST_URL);
  t.after(() => store.close());
  const eventos = new Eventos(), avisos: string[] = [];
  const a = new Aprovacoes(store, eventos, x => avisos.push(x.id));
  const p = { bot: 'chefe', ferramenta: 'publicar', resumo: 'Teste', detalhe: '' };
  const hora = 3600000;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fim = a.pedir(p);
  await store.aprovacoes();
  assert.equal(avisos.length, 1);
  t.mock.timers.tick(hora - 1);
  assert.equal((await store.avisos()).length, 0);
  t.mock.timers.tick(1);
  const l = await store.avisos();
  assert.equal(l.length, 1);
  assert.equal(l[0]!.id, 'aprovar:' + avisos[0]);
  t.mock.timers.tick(11 * hora);
  assert.equal(await fim, 'venceu');
  assert.equal(await a.decidir(avisos[0]!, true), null);
  const resposta = a.pedir(p);
  await store.aprovacoes();
  t.mock.timers.tick(hora);
  const id = avisos[1]!;
  assert.equal((await store.avisos()).find(x => x.id === 'aprovar:' + id)?.lidoEm, null);
  await a.decidir(id, true);
  assert.equal(await resposta, 'sim');
  assert.ok((await store.avisos()).find(x => x.id === 'aprovar:' + id)?.lidoEm);
  const outro = await store.pedirAprovacao(p);
  await new Aprovacoes(store, eventos).abrir();
  assert.equal(await store.decidirAprovacao(outro.id, 'sim'), null);
  assert.ok((await store.avisos()).some(x => x.id === 'aprovar:' + outro.id));
});
