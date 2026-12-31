import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as turno } from 'node:timers/promises';
import { lerCodex, lerClaude, reservar } from '../src/agents/consumo.ts';
import { Capacidade } from '../src/bots/capacidade.ts';

const hora = 3600000, dia = 24 * hora, agora = Date.UTC(2027, 0, 1);
const fundo = { tipo: 'fundo' as const, conta: 'a', unica: true, sinal: new AbortController().signal };

test('92% nas cinco horas, semana cumulativa, duas janelas e modelo do Claude', () => {
  const calculo = (curta: number, semana: number, t = agora) => reservar(lerCodex({ rateLimits: {
    primary: { usedPercent: curta, resetsAt: (agora + 5 * hora) / 1000, windowDurationMins: 300 },
    secondary: { usedPercent: semana, resetsAt: (agora + 7 * dia) / 1000, windowDurationMins: 10080 },
  } }, null, t).janelas, t);
  assert.equal(calculo(91, 13).ate, 0);
  assert.equal(calculo(92, 13).ate, agora + 5 * hora);
  assert.equal(calculo(92, 14).ate, agora + dia);
  assert.equal(calculo(92, 14, agora + dia).ate, 0);
  assert.equal(calculo(99, 39, agora + dia).ate, agora + 2 * dia);
  assert.equal(calculo(0, 92, agora + 6 * dia).ate, agora + 7 * dia);
  assert.equal(calculo(100, 100).limite, agora + 7 * dia);
  assert.equal(reservar(lerCodex({ rateLimits: { primary: {
    usedPercent: 100, resetsAt: (agora + hora) / 1000,
  } } }, null, agora).janelas, agora).limite, agora + hora);
  const j = lerClaude({ rate_limits: {
    seven_day_opus: { utilization: 98, resets_at: (agora + dia) / 1000 },
    five_hour: { utilization: 95 }, seven_day: { utilization: 98, resets_at: (agora - dia) / 1000 },
  } }, agora).janelas;
  assert.equal(reservar(j, agora, 'claude-sonnet-5-5').ate, 0);
  assert.equal(reservar(j, agora, 'claude-opus-5-6').ate, agora + dia);
});

test('o prazo vale mesmo se a leitura do saldo demorar', async () => {
  let t = agora;
  const v = new Capacidade(() => 16 * 1024 ** 3, 4, 8, () => 12, () => t);
  await assert.rejects(v.usar({ ...fundo, vence: t + 1000, reserva: async () => {
    t += 2000;
    return { ate: 0, limite: 0 };
  } }, async () => assert.fail('começou atrasada')), /prazo/);
  assert.deepEqual(v.esperas(), []);
});

test('uma vaga, dono e voz livres, expiração, renovação e liberação só da tarefa escolhida', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: agora });
  const vagas = new Capacidade(() => 16 * 1024 ** 3);
  const feitas: string[] = [];
  const fim = agora + hora;
  const pedir = (id: string, limite = 0, vence?: number) => vagas.usar({ ...fundo,
    tarefa: { id, nome: id }, vence, reserva: async () => ({ ate: fim, limite }),
  }, async () => feitas.push(id));
  const pedidos = [pedir('a'), pedir('b'), pedir('c', fim)];
  const velha = assert.rejects(pedir('d', 0, agora + 3000), /prazo/);
  await turno();
  for (const tipo of ['dono', 'voz'] as const) await vagas.usar({ ...fundo, tipo }, async () => feitas.push(tipo));
  assert.equal(vagas.esperas()[0]?.desde, agora);
  assert.equal(vagas.esperas()[0]?.ate, fim);
  assert.equal(vagas.liberar('c'), false);
  assert.equal(vagas.liberar('b'), true);
  await turno();
  assert.deepEqual(feitas, ['dono', 'voz', 'b']);
  t.mock.timers.tick(3000);
  await velha;
  t.mock.timers.tick(hora);
  await Promise.all(pedidos);
  assert.deepEqual(feitas, ['dono', 'voz', 'b', 'a', 'c']);
  assert.deepEqual(vagas.esperas(), []);
});

test('consultas da conversa e da voz herdam a vaga cedida e o acesso à reserva', async () => {
  const v = new Capacidade(() => 16 * 1024 ** 3);
  const liberar = Promise.withResolvers<void>();
  const ocupado = v.usar(fundo, () => liberar.promise);
  try {
    for (const tipo of ['dono', 'voz'] as const) {
      const filho = v.usar({ ...fundo, tipo }, () => v.ceder(() => v.usar({
        ...fundo, reserva: async () => assert.fail('a consulta faz parte da conversa'),
      }, async () => 'feito')));
      await turno();
      assert.deepEqual(v.esperas(), []);
      assert.equal(await filho, 'feito');
    }
  } finally { liberar.resolve(); await ocupado; }
});

test('uma conta admite só um fundo e no máximo 64 aguardam, sem barrar a voz', async () => {
  const v = new Capacidade(() => 16 * 1024 ** 3);
  const soltar = Promise.withResolvers<void>();
  const pedidos = Array.from({ length: 65 }, () => v.usar(fundo, () => soltar.promise));
  try {
    assert.equal(v.esperas()[0]?.quantidade, 64);
    await assert.rejects(v.usar(fundo, async () => 0), /cheia/);
    assert.equal(await v.usar({ ...fundo, tipo: 'voz' }, async () => 1), 1);
  } finally { soltar.resolve(); await Promise.all(pedidos); }
});

test('trabalho nascido na conversa não espera a reserva, anda ao lado de outros e passa na frente das rotinas', async () => {
  const v = new Capacidade(() => 16 * 1024 ** 3, 4, 8, () => 8);
  const soltar = Promise.withResolvers<void>(), ordem: string[] = [];
  const guardado = { ...fundo, reserva: async () => ({ ate: Date.now() + 86_400_000, limite: 0 }) };
  const fim = new AbortController();
  const rotina = v.usar({ ...guardado, sinal: fim.signal }, async () => { ordem.push('rotina'); }).catch(() => {});
  const partes = [1, 2, 3].map(n => v.usar({ ...guardado, tipo: 'pedido' as const }, async () => {
    ordem.push('parte ' + n);
    // A consulta feita por uma parte também não para na reserva.
    if (n === 1) await v.ceder(() => v.usar(guardado, async () => { ordem.push('consulta'); }));
    await soltar.promise;
  }));
  await new Promise(ok => setTimeout(ok, 30));
  assert.deepEqual(ordem.sort(), ['consulta', 'parte 1', 'parte 2', 'parte 3']);
  soltar.resolve(); await Promise.all(partes);
  fim.abort(); await rotina;
});
