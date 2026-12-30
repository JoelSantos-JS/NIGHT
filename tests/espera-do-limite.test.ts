import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as pausa } from 'node:timers/promises';
import { carregarBots } from '../src/bots/registry.ts';
import { BotRunner, type CasaDoBot } from '../src/bots/runner.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';
import { Orquestra } from '../src/bots/orquestra.ts';
import { Conversas } from '../src/casa/conversas.ts';
import { Eventos } from '../src/casa/eventos.ts';
import { mapaDoPrograma } from '../src/casa/mapa.ts';
import { CasaStore } from '../src/casa/store.ts';
import { TEST_URL, resetTestDb } from './helpers.ts';

function montar() {
  const registro = carregarBots('bots');
  mkdirSync('.tmp', { recursive: true });
  const pastaTrabalho = mkdtempSync(join('.tmp', 'espera-'));
  const base = registro.bots.get('chefe')!;
  registro.bots.clear();
  for (const nome of ['um', 'dois']) registro.bots.set(nome, {
    ...base, nome, pastaSaida: nome, skills: [], motor: 'claude', auto: nome === 'dois', comanda: nome === 'dois',
    modelo: null, provedor: null, reserva: null, podeFalarCom: [],
  });
  const limites = { claude: 0, codex: 0 };
  const chamadas: string[] = [];
  const casa: CasaDoBot = {
    contas: async () => ({ claude: true, codex: true }),
    volta: (ia) => limites[ia] > Date.now() ? limites[ia] : null,
    conta: (ia) => ({ id: ia + '-padrao', env: {} }),
    aoLimite: (ia) => { limites[ia] = Date.now() + 60_000; return false; },
  };
  const store = new MemoriaBotStore();
  const runner = new BotRunner({
    registro, store, casa, pastaTrabalho, maxVoltas: 0, pastaSkills: [], claudeBin: 'claude', codexBin: 'codex', juiz: () => null,
    executar: async (cmd) => {
      chamadas.push(cmd.bin);
      const falha = cmd.bin === 'codex' && chamadas.length === 1 && cmd.args.at(-1)?.includes('esgotar');
      const stdout = falha ? JSON.stringify({ type: 'item.completed', item: { type: 'file_change', changes: [{ path: 'feito.txt' }] } })
        : cmd.bin === 'claude' ? JSON.stringify({ type: 'result', subtype: 'success', result: 'Tudo certo.' })
        : JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Tudo certo.' } });
      if (!falha && cmd.bin === 'codex' && cmd.args.at(-1)?.includes('esgotar')) assert.match(cmd.args.at(-1)!, /feito.txt/);
      return { stdout, code: falha ? 1 : 0, morto: false, stderr: falha ? 'usage limit' : '' };
    },
  });
  return { runner, time: new Orquestra(runner, store), limites, chamadas, casa };
}

test('fixo, comando e voz conversam no Codex e respeitam as exclusivas', async () => {
  const { runner, limites, chamadas } = montar();
  limites.claude = Date.now() + 60_000;
  await runner.rodar('um', 'oi', { modo: 'conversa' });
  await runner.rodar('dois', 'oi', { voz: true, modo: 'conversa' });
  await assert.rejects(runner.rodar('um', 'oi', { convidado: true }), /limit/);
  limites.claude = 0;
  await runner.rodar('dois', 'oi', { modo: 'conversa' });
  limites.codex = Date.now() + 60_000;
  assert.equal((await runner.parte('um', 'imagem', 'capa')).ok, false);
  assert.deepEqual(await runner.parte('um', 'pdf', 'apostila'), { motor: 'codex', ok: false, texto: 'O ChatGPT está indisponível. Avise o Joel e siga com o resto.' });
  await assert.rejects(runner.rodar('um', 'oi', { modo: 'conversa' }), /limit/);
  assert.deepEqual(chamadas, ['codex', 'codex', 'codex']);
  // Só a consulta explícita sai. A resposta sem prova do falso não basta para concluir.
  const pergunta = 'Como modelar a oferta anual?';
  assert.equal((await runner.juntas('um', pergunta)).ok, false);
  assert.deepEqual(chamadas, ['codex', 'codex', 'codex', 'claude']);
  limites.claude = Date.now() + 60_000;
  const indisponivel = await runner.juntas('um', pergunta);
  assert.equal(indisponivel.ok, false);
  assert.match(indisponivel.texto, /limite/);
  assert.equal(chamadas.length, 4);
});

test('sem reserva na ficha, outra conta do Codex recebe o que já foi feito', async () => {
  const { runner, chamadas, casa } = montar();
  let conta = 1;
  casa.conta = () => ({ id: String(conta), env: {} });
  casa.aoLimite = () => ++conta === 2;
  const r = await runner.rodar('um', 'esgotar', { modo: 'conversa' });
  assert.equal(r.rodada.estado, 'terminou');
  assert.equal(r.resultado, 'Tudo certo.');
  assert.deepEqual(chamadas, ['codex', 'codex']);
});

test('conta única espera o Codex mesmo com Claude disponível e retoma com os passos já feitos', async () => {
  const { runner, limites, chamadas, casa } = montar();
  runner.bot('um')!.motor = 'codex';
  casa.unica = () => true;
  casa.aoLimite = ia => { limites[ia] = Date.now() + 40; return false; };
  const [r] = await Promise.all([runner.rodar('um', 'esgotar', { esperarLimite: true }), pausa(100)]);
  assert.equal(r.rodada.estado, 'terminou');
  assert.deepEqual(chamadas, ['codex', 'codex']);
  limites.codex = Date.now() + 60_000;
  const agendada = { vence: Date.now() + 40, async iniciar() { assert.fail('passou do prazo'); } };
  await Promise.all([assert.rejects(runner.rodar('um', 'rotina', { esperarLimite: true, agendada }), /prazo/), pausa(100)]);
  assert.equal(chamadas.length, 2);
});

test('pesquisa no limite informa qual conta parou e não gasta a outra', async () => {
  const { runner, chamadas, casa } = montar();
  casa.unica = () => true;
  for (const pedido of ['esgotar', 'mais uma fonte']) {
    const r = await runner.parte('um', 'pesquisa', pedido);
    assert.equal(r.motor, 'codex');
    assert.match(r.texto, /Codex está no limite/);
  }
  assert.deepEqual(chamadas, ['codex']);
});

test('rotina volta quando o limite libera e para tudo interrompe a espera', async () => {
  const { time, limites, chamadas } = montar();
  limites.codex = limites.claude = Date.now() + 80;
  const tarefa = time.rodarRotina('um', 'teste');
  await pausa(100);
  await tarefa;
  assert.deepEqual(chamadas, ['claude']);
  limites.codex = limites.claude = Date.now() + 60_000;
  const outra = time.rodarRotina('dois', 'outro');
  await pausa(10);
  assert.deepEqual(time.esperandoLimite(), ['dois']);
  time.pararTudo();
  await assert.rejects(outra, { name: 'AbortError' });
  assert.deepEqual(chamadas, ['claude']);
});

test('o mapa mostra quem pode trabalhar e quem aguarda', () => {
  const mapa = mapaDoPrograma({
    bots: [], trabalhando: [], ligacao: null, esperandoSim: 0, rotinasLigadas: 0,
    contas: ['Claude', 'ChatGPT'], codigo: false, esperando: ['um', 'dois'],
    limites: [{ ia: 'claude', ate: new Date(2026, 11, 26, 15, 17).getTime() }, { ia: 'codex', ate: null }],
  });
  assert.match(mapa, /Claude: no limite até 15:17/);
  assert.match(mapa, /ChatGPT: com limite/);
  assert.match(mapa, /Esperando limite: um, dois/);
});

test('espera no banco, ordem entre bots, botão, voz, teto e parada', async (t) => {
  await resetTestDb();
  const store = await CasaStore.open(TEST_URL);
  const { time, limites, chamadas, casa } = montar();
  const eventos = new Eventos();
  let agora = Date.now();
  const volta = () => limites.codex || null;
  const abrir = async (simular = true) => {
    const c = new Conversas({ store, time, eventos, agora: simular ? () => agora : Date.now, volta, voltaClaude: () => limites.claude || null, juntarMs: 0, intervaloLimiteMs: 30 });
    await c.abrir(); await c.retomar();
    return c;
  };
  let c = await abrir();
  t.after(async () => { c.parar(); await store.close(); });
  const terminou = async () => {
    for (let i = 0; i < 200; i++) {
      if (!c.ocupada() && !(await store.esperas()).some((m) => Number(m.meta.esperaAte) <= agora)) return;
      await pausa(10);
    }
    assert.fail('a fila não terminou');
  };
  const pedir = async (bot: string) => {
    await c.enviar('bot:' + bot, { texto: 'pedido ' + bot, digitou: true });
    await terminou();
    return (await store.mensagens('bot:' + bot)).at(-1)!;
  };
  limites.claude = agora + 120_000; limites.codex = agora + 60_000;
  const convidado = await c.dizer('bot:um', 'voce', 'oi', { pessoa: 'visita', pessoaId: 'x' });
  assert.equal((await c.vez('um', convidado)).meta.esperaAte, undefined);
  const primeira = await pedir('dois');
  assert.equal(primeira.meta.esperaAte, limites.codex);
  assert.match(primeira.texto, /duas IAs.*Codex.*\d\d:\d\d.*Claude.*\d\d:\d\d/);
  assert.equal(primeira.meta.ofertaClaudeAte, undefined);
  await pedir('um');
  assert.equal(chamadas.length, 0);
  assert.deepEqual((await store.esperas()).map((m) => m.autor), ['dois', 'um']);
  c.parar();
  agora += 61_000; limites.codex = 0;
  c = await abrir();
  await terminou();
  assert.deepEqual(chamadas, ['codex', 'codex']);
  const novas = await Promise.all(['dois', 'um'].map(async (b) => (await store.mensagens('bot:' + b)).at(-1)!));
  assert.ok(novas[0]!.seq < novas[1]!.seq);
  limites.codex = agora + 30_000; limites.claude = agora + 60_000;
  const espera = await pedir('um');
  limites.codex = 0;
  await Promise.all([c.deNovo(espera.id), c.deNovo(espera.id)]);
  await terminou();
  assert.equal(chamadas.length, 3);
  limites.codex = agora + 30_000;
  const voz = await c.dizer('bot:um', 'voce', 'oi', { voz: true });
  const fala = await c.vez('um', voz, 'ligação');
  assert.match(fala.texto, /limite/);
  assert.equal(fala.meta.esperaAte, undefined);
  casa.antes = async () => 'limite do mês';
  assert.equal((await pedir('um')).meta.esperaAte, undefined);
  delete casa.antes;
  const antiga = await pedir('um');
  const nova = await pedir('um');
  // Cada pedido espera por conta própria: a autorização de um não leva o outro junto.
  assert.notEqual(nova.meta.pedido, antiga.meta.pedido);
  assert.equal((await store.esperas()).length, 2);
  assert.equal((await c.pararTudo()).parou, true);
  assert.equal((await store.esperas()).length, 0);
  c.parar();
  limites.codex = limites.claude = 0;
  c = await abrir(false);
  let vezes = 0;
  casa.antes = async () => ++vezes === 1 ? 'usage limit' : null;
  await c.enviar('bot:um', { texto: 'sem hora', digitou: true });
  await terminou();
  assert.equal(vezes, 2);
  assert.equal((await store.mensagens('bot:um')).at(-1)?.estado, 'feita');
});
