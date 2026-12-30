import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { setImmediate as turno } from 'node:timers/promises';
import { reservar } from '../src/agents/consumo.ts';
import { aoUsar, type UsoDeTokens } from '../src/agents/uso.ts';
import { capacidade } from '../src/bots/capacidade.ts';
import { Orquestra } from '../src/bots/orquestra.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { AgendaDosBots, MemoriaRotinaStore } from '../src/bots/rotinas.ts';
import { BotRunner, type Comando } from '../src/bots/runner.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';

const hora = 3600000, dia = 24 * hora;
const inicio = new Date(2027, 0, 1).getTime();
const iso = (t: number) => new Date(t).toISOString();

test('sete dias, mesma demanda com e sem a política de conta única', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: inicio });
  const pastaTrabalho = mkdtempSync(join(tmpdir(), 'semana-'));
  t.after(() => rmSync(pastaTrabalho, { recursive: true, force: true }));
  async function semana(unica: boolean) {
    const registro = carregarBots('bots');
    for (const b of registro.bots.values()) { b.skills = []; b.secoes.Rotinas = ''; }
    const nomes = [...registro.bots.keys()];
    assert.deepEqual(registro.erros, []);
    const usos: UsoDeTokens[] = [], chamadas: Comando[] = [];
    const sair = aoUsar(u => usos.push(u));
    let volta = 0, espera = 0, grupo = '';
    const porTipo: Record<string, number> = {};
    // Leituras falsas independentes dos tokens. O provedor não informa uma conversão.
    const reserva = async () => reservar([
      { nome: 'sessao', minutos: 300, usado: 93, volta: iso(volta) },
      { nome: 'semana', minutos: 10080, usado: volta ? 14 : 0, volta: iso(inicio + 7 * dia) },
    ], Date.now());
    const store = new MemoriaBotStore();
    const runner = new BotRunner({
      registro, pastaTrabalho, pastaSkills: [], store, juiz: () => null, maxVoltas: 0,
      codexBin: 'codex', claudeBin: 'claude',
      casa: { contas: async () => ({ claude: true, codex: true }),
        unica: () => unica, conta: motor => ({ id: motor, reserva, env: { CODEX_HOME: pastaTrabalho } }) },
      executar: async cmd => {
        chamadas.push(cmd);
        const resposta = 'Status: pronto\nResultado: feito.\nProva: https://exemplo.test/';
        // Conversa de gasto.test.ts e eventos das duas CLIs de bots-transcricao.test.ts.
        const [entrada, cache, saida] = grupo === 'conversa' ? [19570, 0, 17] : [1000, 600, 80];
        const stdout = cmd.bin === 'claude' ? JSON.stringify({ type: 'result', subtype: 'success', result: resposta,
          usage: { input_tokens: 100, cache_creation_input_tokens: 50, cache_read_input_tokens: 900, output_tokens: 40 } })
          : [JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: resposta } }),
            JSON.stringify({ type: 'turn.completed', usage: { input_tokens: entrada, cached_input_tokens: cache, output_tokens: saida } })].join('\n');
        return { code: 0, morto: false, stderr: '', stdout };
      },
    });
    const contar = aoUsar(u => porTipo[grupo] = (porTipo[grupo] ?? 0) + u.entrada + u.saida);
    try {
      t.mock.timers.setTime(inicio);
      const bot = registro.bots.get('radar')!;
      bot.secoes.Rotinas = '- cedo: todo-dia 07:00 | Ler novidades.\n- copia: todo-dia 07:00 | Ler novidades.';
      const time = new Orquestra(runner, store);
      const quem = { bots: () => [bot], rodando: () => runner.rodando(), rodarRotina: time.rodarRotina.bind(time) };
      const banco = new MemoriaRotinaStore();
      const abrir = () => new AgendaDosBots(quem, banco, { unica: () => unica });
      const agenda = abrir();
      for (const r of agenda.rotinas()) await agenda.decidir(r.id, 'ligar');
      for (let d = 0; d < 7; d++) {
        const base = inicio + d * dia;
        t.mock.timers.setTime(base + 7 * hora);
        grupo = 'rotinas';
        if (d === 1) volta = Date.now() + hora;
        const tick = agenda.tick();
        if (unica && volta) {
          await turno();
          const fila = capacidade.esperas()[0]!;
          assert.equal(fila.ate, volta);
          assert.equal((await abrir().devidas()).length, 2);
          assert.ok(capacidade.liberar(fila.id!));
        }
        assert.equal((await tick).length, 2);
        assert.equal((await abrir().devidas()).length, 0);
        volta = 0;
        grupo = 'equipe';
        for (const nome of nomes) {
          const resposta = await runner.rodar(nome, 'tarefa', { modo: 'conversa' });
          assert.equal(resposta.rodada.estado, 'terminou');
          if (unica && nome === 'design') {
            assert.ok(chamadas.at(-1)!.args.includes('gpt-6.3-astra'));
            assert.ok(chamadas.at(-1)!.args.includes('model_reasoning_effort="high"'));
          }
        }
        grupo = 'leitura';
        const ler = () => runner.parte('radar', 'pesquisa', 'Conferir a fonte.');
        if (unica) {
          const [a, b] = await Promise.all([ler(), ler()]);
          assert.equal(a.motor, 'codex'); assert.deepEqual(a, b);
          assert.ok(chamadas.at(-1)!.args.includes('gpt-6.2-sol'));
          assert.ok(chamadas.at(-1)!.args.includes('model_reasoning_effort="low"'));
        } else { await ler(); await ler(); }
        grupo = 'juiz';
        await runner.juntas('radar', 'Qual é o risco?');
        grupo = 'obra';
        for (const modo of ['entrega', 'opiniao'] as const) await runner.rodar('dr-night', modo,
          { modo, parteDe: 'codex', obra: { pasta: pastaTrabalho, sinal: new AbortController().signal, escrevendo() {} } });
        t.mock.timers.setTime(base + 11 * hora);
        grupo = 'garimpo';
        volta = Date.now() + hora;
        const garimpo = runner.rodar('radar', 'analisar a leva', { modo: 'conversa' });
        await turno();
        if (unica) {
          const ate = capacidade.esperas()[0]!.ate!;
          assert.equal(ate, d ? volta : base + dia);
          espera += ate - Date.now();
        } else await garimpo;
        grupo = 'conversa';
        assert.equal((await runner.rodar('chefe', 'olá', { direta: true, modo: 'conversa' })).rodada.estado, 'terminou');
        grupo = 'voz';
        assert.equal((await runner.rodar('chefe', 'fala', { voz: true, modo: 'conversa' })).rodada.estado, 'terminou');
        if (unica) {
          grupo = 'garimpo';
          t.mock.timers.setTime(capacidade.esperas()[0]!.ate!);
          await capacidade.usar({ conta: 'codex', tipo: 'voz', sinal: new AbortController().signal }, async () => {});
          assert.equal((await garimpo).rodada.estado, 'terminou');
        }
        volta = 0;
      }
      assert.equal(usos.length, chamadas.length);
      assert.equal(capacidade.esperas().length, 0);
      return { chamadas: usos.length, claude: chamadas.filter(c => c.bin === 'claude').length, esperaHoras: espera / hora,
        cache: usos.reduce((n, u) => n + u.cache, 0), tokens: Object.values(porTipo).reduce((s, n) => s + n, 0), porTipo };
    } finally { sair(); contar(); }
  }
  const antes = await semana(false), depois = await semana(true);
  t.diagnostic(JSON.stringify({ antes, depois }));
  assert.equal(antes.chamadas - depois.chamadas, 14);
  assert.equal(depois.claude, 7);
  assert.equal(depois.esperaHoras, 19);
  assert.equal(antes.porTipo.garimpo, depois.porTipo.garimpo);
  assert.equal(antes.porTipo.conversa, depois.porTipo.conversa);
  assert.equal(antes.porTipo.voz, depois.porTipo.voz);
  assert.ok(depois.tokens < antes.tokens);
});
