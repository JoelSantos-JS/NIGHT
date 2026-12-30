import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setImmediate as turno } from 'node:timers/promises';
import { capacidade } from '../src/bots/capacidade.ts';
import { Orquestra } from '../src/bots/orquestra.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { AgendaDosBots, MemoriaRotinaStore } from '../src/bots/rotinas.ts';
import { BotRunner, SemConta, type CasaDoBot, type Comando } from '../src/bots/runner.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';

function montar(t: TestContext, corrigir = false) {
  const pastaTrabalho = mkdtempSync(join(tmpdir(), 'reserva-'));
  t.after(() => rmSync(pastaTrabalho, { recursive: true, force: true }));
  const registro = carregarBots('bots'), store = new MemoriaBotStore(), chamadas: Comando[] = [];
  const bot = registro.bots.get('chefe')!;
  bot.skills = [];
  const estado = { ligada: true, pasta: 'antes', esperar: !corrigir };
  const casa: CasaDoBot = {
    unica: () => true,
    conta: () => estado.ligada ? { id: 'teste', env: { CONTA: estado.pasta },
      reserva: async () => ({ limite: 0, ate: estado.ligada && estado.esperar ? Date.now() + 86_400_000 : 0 }) } : null,
  };
  const runner = new BotRunner({
    registro, store, casa, pastaTrabalho, pastaSkills: [], juiz: () => null, codexBin: 'falso', pedirLink: async () => new Response(),
    conferirLicoes: () => corrigir && chamadas.length === 1 ? ['Confira o total'] : [],
    executar: async cmd => {
      chamadas.push(cmd);
      estado.esperar = true;
      const fio = JSON.stringify({ type: 'thread.started', thread_id: 'fio-' + chamadas.length });
      const texto = JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Status: pronto\nResultado: Conferido.\nProva: https://exemplo.test/' } });
      cmd.aoSair?.(fio + '\n');
      return { stdout: fio + '\n' + texto, code: 0, stderr: '', morto: false };
    },
  });
  const time = new Orquestra(runner, store, { esperaMs: 1 });
  t.after(() => time.pararTudo());
  return { bot, runner, time, estado, chamadas, store };
}

test('sem conta elegível, conversa, voz e rotina não usam o login padrão', async t => {
  const { runner, estado, chamadas, store } = montar(t);
  estado.ligada = false;
  for (const opcoes of [{ modo: 'conversa' }, { voz: true }, { esperarLimite: true }] as const)
    await assert.rejects(runner.rodar('chefe', 'resumo', opcoes), SemConta);
  assert.equal(chamadas.length, 0);
  assert.deepEqual(await store.rodadas(), []);
});

for (const desligar of [true, false]) test('ao sair da reserva ' + (desligar ? 'recusa a conta desligada' : 'usa o ambiente atual'), async t => {
  const { runner, estado, chamadas } = montar(t);
  const fim = runner.rodar('chefe', 'resumo', { tarefaId: 'resumo' });
  await turno();
  estado.ligada = !desligar;
  estado.pasta = 'depois';
  assert.ok(capacidade.liberar('resumo'));
  if (desligar) {
    await assert.rejects(fim, /conta indisponível/i);
    assert.equal(chamadas.length, 0);
  } else {
    await fim;
    assert.equal(chamadas[0]!.env.CONTA, 'depois');
  }
});

test('desligar a conta durante a preparação da rodada também impede a chamada', async t => {
  const { runner, store, estado, chamadas } = montar(t);
  estado.esperar = false;
  const gravar = store.iniciarRodada.bind(store);
  t.mock.method(store, 'iniciarRodada', async (...args: Parameters<typeof gravar>) => {
    estado.ligada = false;
    return gravar(...args);
  });
  const r = await runner.rodar('chefe', 'resumo', { modo: 'conversa' });
  assert.equal(chamadas.length, 0);
  assert.equal(r.rodada.estado, 'falhou');
  assert.match(r.resultado, /conta indisponível/i);
});

test('chat entra entre rodadas em reserva e a correção retoma o mesmo fio uma vez', async t => {
  const { time, estado, chamadas, store } = montar(t, true);
  let marcas = 0;
  const rotina = time.executar('chefe', 'rotina', 'cedo', undefined, undefined, {
    agendada: { vence: Date.now() + 60_000, iniciar: async () => { marcas++; } },
  });
  // A pasta da rodada é preparada fora do processo principal: a espera aparece alguns instantes depois.
  for (const fim = Date.now() + 10_000; !capacidade.esperas().length && Date.now() < fim;) await turno();
  const id = capacidade.esperas()[0]?.id;
  assert.ok(id);
  assert.ok(time.cedeAoDono('chefe'));
  await time.executar('chefe', 'urgente', undefined, undefined, undefined, { direta: true, modo: 'conversa' });
  assert.match(chamadas[1]!.args.at(-1)!, /urgente/);
  estado.esperar = false;
  capacidade.liberar(id);
  const fim = await rotina;
  assert.equal(fim.raiz.tarefa.id, id);
  assert.equal(marcas, 1);
  assert.equal(chamadas.length, 3);
  assert.ok(chamadas[2]!.args.includes('fio-1'));
  assert.match(chamadas[2]!.args.at(-1)!, /Confira o total/);
  assert.deepEqual((await store.rodadas()).filter(x => x.tarefaId === id).map(x => x.volta).sort(), [0, 1]);
});

test('agenda preserva o horário se a leitura rejeita ou a CLI dá erro e retoma sozinha', async t => {
  const { bot } = montar(t);
  bot.secoes.Rotinas = '- cedo: todo-dia 07:00 | Ler.';
  const agora = new Date(2027, 0, 1, 6), banco = new MemoriaRotinaStore(() => agora);
  let tentativas = 0, chamadas = 0;
  const agenda = new AgendaDosBots({
    bots: () => [bot], rodando: () => [],
    rodarRotina: async (_, __, ___, a) => { chamadas++; await a!.iniciar(); return 'feito'; },
  }, banco, { agora: () => agora, unica: () => tentativas >= 3, contas: async () => {
    if (++tentativas === 1) throw new Error('falha de leitura');
    return [{ ia: 'codex', ligada: true, estado: tentativas === 2 ? 'erro' : 'pronto' },
      { ia: 'claude', ligada: false, estado: 'erro' }];
  } });
  const id = agenda.rotinas()[0]!.id;
  await agenda.decidir(id, 'ligar');
  agora.setHours(7);
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await agenda.tick(), []);
    assert.equal(chamadas, 0);
    assert.equal(banco.linhas.get(id)?.ultimaExecucao, null);
    assert.match((await agenda.listar())[0]!.problema!, /conta/i);
    agora.setMinutes(i + 1);
  }
  assert.deepEqual(await agenda.tick(), [id]);
  assert.equal(chamadas, 1);
  assert.equal((await agenda.listar())[0]!.problema, null);
});

for (const quem of ['direta', 'daVezDoDono'] as const) test('na fila do teto a rotina cede o bot à conversa, sem marcar o horário: ' + quem, { timeout: 3000 }, async t => {
  const { runner, estado, chamadas } = montar(t);
  estado.esperar = false;
  let ocupada = true, marcas = 0;
  const rotina = runner.rodar('chefe', 'rotina', {
    agendada: { vence: Date.now() + 60_000, ocupada: () => ocupada, iniciar: async () => { marcas++; } },
    retomar: async () => { await turno(); return true; },
  });
  await turno();
  assert.ok(runner.cedeAoDono('chefe'));
  assert.equal(marcas, 0);
  await runner.rodar('chefe', 'agora', { modo: 'conversa', [quem]: true });
  assert.equal(chamadas.length, 1);
  estado.esperar = ocupada = false;
  await rotina;
  assert.equal(marcas, 1);
  assert.equal(chamadas.length, 2);
});

test('desligar a conta na fila não consome o horário da rotina', { timeout: 3000 }, async t => {
  const { bot, time, estado, chamadas } = montar(t);
  bot.secoes.Rotinas = '- cedo: todo-dia 07:00 | Ler.';
  const agora = new Date();
  agora.setHours(6, 0, 0, 0);
  const banco = new MemoriaRotinaStore(() => agora);
  const agenda = new AgendaDosBots({ bots: () => [bot], rodando: () => time.rodando(),
    rodarRotina: time.rodarRotina.bind(time) }, banco, { agora: () => agora, unica: () => true });
  const id = bot.nome + '/cedo';
  await agenda.decidir(id, 'ligar');
  agora.setHours(7);
  const tick = agenda.tick();
  await turno();
  estado.ligada = false;
  assert.ok(capacidade.liberar(capacidade.esperas()[0]!.id!));
  assert.deepEqual(await tick, []);
  assert.equal(banco.linhas.get(id)?.ultimaExecucao, null);
  assert.equal(chamadas.length, 0);
  estado.ligada = true;
  estado.esperar = false;
  assert.deepEqual(await agenda.tick(), [id]);
  assert.equal(chamadas.length, 1);
});

for (const espera of [true, false]) test('teto de 100 mil ' + (espera ? 'é relido depois da reserva' : 'não libera três bots com os mesmos mil tokens'), async t => {
  const { bot } = montar(t);
  const agora = new Date(2027, 0, 1, 6), banco = new MemoriaRotinaStore(() => agora);
  const bots = (espera ? ['um'] : ['um', 'dois', 'tres']).map(nome => ({ ...bot, nome, secoes: {
    ...bot.secoes, Rotinas: '- cedo: todo-dia 07:00 | Ler.'
  } }));
  let usados = 99_000;
  const agenda = new AgendaDosBots({
    bots: () => bots, rodando: () => [],
    rodarRotina: async (_, __, ___, a) => {
      if (espera) usados = 100_000;
      await a?.iniciar();
      await turno();
      usados += 1000;
      return 'feito';
    },
  }, banco, { agora: () => agora, unica: () => espera, teto: async () => usados >= 100_000 ? 'teto atingido' : null });
  for (const r of agenda.rotinas()) await agenda.decidir(r.id, 'ligar');
  agora.setHours(7);
  await agenda.tick();
  assert.equal(usados, 100_000);
  assert.equal((await agenda.listar()).filter(r => r.problema?.includes('teto atingido')).length, espera ? 1 : 2);
  assert.deepEqual(await agenda.devidas(), []);
});

test('se não conseguir ler o teto na entrada, preserva o horário até a próxima leitura', async t => {
  const { bot } = montar(t);
  bot.secoes.Rotinas = '- cedo: todo-dia 07:00 | Ler.';
  const agora = new Date(2027, 0, 1, 6), banco = new MemoriaRotinaStore(() => agora);
  let leituras = 0, chamadas = 0;
  const agenda = new AgendaDosBots({
    bots: () => [bot], rodando: () => [],
    rodarRotina: async (_, __, ___, a) => { await a!.iniciar(); chamadas++; return 'feito'; },
  }, banco, { agora: () => agora, teto: async () => {
    if (++leituras === 2) throw new Error('sem leitura');
    return null;
  } });
  const id = bot.nome + '/cedo';
  await agenda.decidir(id, 'ligar');
  agora.setHours(7);
  assert.deepEqual(await agenda.tick(), []);
  assert.equal(chamadas, 0);
  assert.match((await agenda.listar())[0]!.problema!, /teto/i);
  assert.deepEqual(await agenda.tick(), [id]);
  assert.equal(chamadas, 1);
});

test('rotina em reserva não prende outros bots nesta volta nem na seguinte', async t => {
  const { bot } = montar(t);
  let agora = new Date(2027, 0, 1, 6);
  const soltar = Promise.withResolvers<void>(), chamadas: string[] = [];
  const bots = ['um', 'dois', 'tres'].map((nome, i) => ({ ...bot, nome, secoes: {
    ...bot.secoes, Rotinas: '- cedo: todo-dia ' + (i === 2 ? '08' : '07') + ':00 | Ler.'
  } }));
  const banco = new MemoriaRotinaStore(() => agora);
  const agenda = new AgendaDosBots({
    bots: () => bots, rodando: () => [],
    rodarRotina: async (nome, _, __, a) => {
      chamadas.push(nome);
      if (nome === 'um') await soltar.promise;
      await a!.iniciar();
      return 'feito';
    },
  }, banco, { unica: () => true, agora: () => agora });
  for (const r of agenda.rotinas()) await agenda.decidir(r.id, 'ligar');
  agora.setHours(7);
  const primeira = agenda.tick();
  await turno();
  try {
    assert.deepEqual(chamadas, ['um', 'dois']);
    assert.equal(banco.linhas.get('um/cedo')?.ultimaExecucao, null);
    agora.setHours(8);
    await agenda.tick();
    assert.deepEqual(chamadas, ['um', 'dois', 'tres']);
  } finally { soltar.resolve(); await primeira; }
  assert.deepEqual(await agenda.devidas(), []);
});

test('leitura interna à espera da cota cede a vez ao pedido do dono e depois continua', async t => {
  const { runner, time, estado, chamadas } = montar(t);
  const leitura = runner.rodar('chefe', 'leitura interna', { tarefaId: 'leitura', modo: 'opiniao' });
  for (const fim = Date.now() + 10_000; !runner.cedeAoDono('chefe') && Date.now() < fim;) await turno();
  assert.ok(runner.cedeAoDono('chefe'));
  estado.esperar = false;
  await time.executar('chefe', 'pedido do dono', undefined, undefined, undefined, { modo: 'conversa', direta: true });
  assert.equal(chamadas.length, 1);
  assert.match(JSON.stringify(chamadas[0]), /pedido do dono/);
  for (const fim = Date.now() + 10_000; !runner.cedeAoDono('chefe') && Date.now() < fim;) await turno();
  estado.esperar = false;
  assert.ok(capacidade.liberar('leitura'));
  await leitura;
  assert.equal(chamadas.length, 2);
});

test('parar tudo alcança a leitura interna mesmo depois de o pedido do dono terminar', async t => {
  const { runner, time, estado, chamadas } = montar(t);
  const fim = assert.rejects(runner.rodar('chefe', 'leitura interna', { tarefaId: 'leitura', modo: 'opiniao' }));
  for (const ate = Date.now() + 10_000; !runner.cedeAoDono('chefe') && Date.now() < ate;) await turno();
  estado.esperar = false;
  await time.executar('chefe', 'pedido do dono', undefined, undefined, undefined, { modo: 'conversa', direta: true });
  estado.esperar = false;
  assert.deepEqual(time.rodando(), []);
  assert.deepEqual(time.pararTudo(), ['chefe']);
  await fim;
  assert.equal(chamadas.length, 1);
});

test('parar o bot encerra também a leitura interna que cedeu a vez', async t => {
  const { runner, time, estado, chamadas } = montar(t);
  const leitura = runner.rodar('chefe', 'leitura interna', { tarefaId: 'leitura', modo: 'opiniao' });
  const fim = assert.rejects(leitura);
  for (const ate = Date.now() + 10_000; !runner.cedeAoDono('chefe') && Date.now() < ate;) await turno();
  estado.esperar = false;
  const dono = time.executar('chefe', 'pedido do dono', undefined, undefined, undefined, { modo: 'conversa', direta: true });
  for (const ate = Date.now() + 10_000; runner.cedeAoDono('chefe') && Date.now() < ate;) await turno();
  runner.cancelar('chefe');
  await fim;
  await dono.catch(() => {});
  assert.ok(chamadas.length <= 1);
});
