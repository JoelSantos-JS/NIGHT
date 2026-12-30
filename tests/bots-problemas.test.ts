import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { startNightServer, type ServerDeps } from '../src/app/server.ts';
import { sinaisDaRodada } from '../src/bots/dr/sinais.ts';
import { Orquestra, PARADO_PELO_JOEL } from '../src/bots/orquestra.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { RegrasDoDono } from '../src/bots/regras-do-dono.ts';
import { AgendaDosBots, MemoriaRotinaStore } from '../src/bots/rotinas.ts';
import { BotRunner, type Comando, type Saida } from '../src/bots/runner.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';
import { Conversas } from '../src/casa/conversas.ts';
import { ruleIntent } from '../src/router/router.ts';

const RAIZ = join(import.meta.dirname, '..');
const SKILLS = [join(RAIZ, 'skills'), join(RAIZ, 'openbot', 'skills')];
const REGISTRO = carregarBots(join(RAIZ, 'bots'), SKILLS);
const linha = (o: object) => JSON.stringify(o);
const ler = linha({ type: 'item.completed', item: { type: 'command_execution', command: 'cat x', exit_code: 0 } });
const fim = (text: string) => ler + '\n' + linha({ type: 'item.completed', item: { type: 'agent_message', text } });
const PRONTO = fim('Status: pronto\nResultado: plano feito\nProva: li');
const PERGUNTA = fim('Status: perguntar\nResultado: qual é o preço da oferta?\nProva: não conferi\nDesbloqueia: o preço, do Joel');

function montar(roteiro: (n: number, pedido: string, sinal: AbortSignal) => string | Promise<string>) {
  const pedidos: string[] = []; const prompts: string[] = [];
  const executar = async (cmd: Comando, sinal: AbortSignal): Promise<Saida> => {
    assert.equal(cmd.bin, 'x');
    pedidos.push(cmd.args.at(-1)!);
    const prefixo = 'developer_instructions=';
    prompts.push(JSON.parse(cmd.args.find(a => a.startsWith(prefixo))!.slice(prefixo.length)));
    const stdout = await roteiro(pedidos.length, pedidos.at(-1)!, sinal);
    return { code: sinal.aborted ? null : 0, stdout, stderr: '', morto: sinal.aborted };
  };
  const store = new MemoriaBotStore();
  const regras = new RegrasDoDono(join(mkdtempSync(join(tmpdir(), 'night-regras-')), 'r', 'bots-regras.json'));
  const runner = new BotRunner({ registro: REGISTRO, store, pastaSkills: SKILLS, pastaTrabalho: mkdtempSync(join(tmpdir(), 'night-prob-')), claudeBin: 'c', codexBin: 'x', executar, juiz: () => null, regrasDoDono: (b) => regras.doBot(b) });
  return { orquestra: new Orquestra(runner, store, { regras }), store, pedidos, prompts, regras };
}

describe('problemas para resolver (item 10)', () => {
  test('só uma ordem aceita libera o bot da tarefa pausada', async () => {
    const m = montar(n => n === 1 ? PERGUNTA : PRONTO);
    const conversas = new Conversas({ time: m.orquestra, store: { esperas: async () => [], emEstado: async () => [] } } as any);
    m.orquestra.podeSeguir = conversas.podeSeguir.bind(conversas);
    m.orquestra.liberarPeloDono = conversas.liberarPeloDono.bind(conversas);
    const pausar = async () => {
      await conversas.pararOutros('', ['chefe', 'radar']);
      await new Promise(ok => setTimeout(ok, 5));
    };
    await m.store.registrar(m.orquestra.botsCompletos().find(b => b.nome === 'chefe')!);
    const { tarefa } = await m.store.criarTarefa({ titulo: 'Rever o texto', dono: 'chefe' });
    await pausar();
    await (await m.orquestra.comecar(tarefa.id)).depois;
    assert.equal(m.pedidos.length, 1);
    await pausar();
    assert.equal((await m.orquestra.tentarDeNovo(tarefa.id)).depois, undefined);
    assert.ok(conversas.pausado('chefe'));
    await (await m.orquestra.tentarDeNovo(tarefa.id, 'Versão curta')).depois;
    assert.equal(m.pedidos.length, 2);
    assert.ok(conversas.pausado('radar'));
    const outra = await m.store.criarTarefa({ titulo: 'Resumo', dono: 'chefe' });
    await m.store.moverTarefa(outra.tarefa.id, 'blocked', 'freio', PARADO_PELO_JOEL);
    await pausar();
    await (await m.orquestra.tentarDeNovo(outra.tarefa.id)).depois;
    assert.equal(m.pedidos.length, 3);
    assert.ok(conversas.pausado('radar'));
    await pausar();
    await (await m.orquestra.pedir('chefe', 'planeja a oferta 3')).depois;
    assert.equal(m.pedidos.length, 4);
    assert.ok(conversas.pausado('radar'));
  });

  test('pergunta fica esperando; responder repete na mesma tarefa com a resposta e fecha', async () => {
    const m = montar((n) => (n === 1 ? PERGUNTA : PRONTO));
    await (await m.orquestra.pedir('chefe', 'planeja a oferta 2')).depois;
    const [p] = await m.orquestra.problemas();
    assert.equal(p!.tipo, 'pergunta');
    assert.equal(p!.motivo, 'qual é o preço da oferta?');
    assert.match((await m.orquestra.tentarDeNovo(p!.id)).texto, /Escreva a resposta/);
    const r = await m.orquestra.tentarDeNovo(p!.id, 'R$ 47');
    assert.match((await r.depois)!, /plano feito/);
    assert.match(m.pedidos[1]!, /planeja a oferta 2[\s\S]*parou antes[\s\S]*Resposta do Joel: R\$ 47/);
    assert.deepEqual(await m.orquestra.problemas(), []);
    assert.equal((await m.store.tarefas()).length, 1, 'a mesma tarefa, não uma nova');
    assert.equal((await m.orquestra.tentarDeNovo(p!.id, 'x')).depois, undefined);
  });

  test('travado de novo: repete do pedido original, sem empilhar as tentativas', async () => {
    const m = montar(() => fim('sem bloco'));
    await (await m.orquestra.pedir('chefe', 'planeja')).depois;
    const [p] = await m.orquestra.problemas();
    assert.equal(p!.tipo, 'travado');
    await (await m.orquestra.tentarDeNovo(p!.id)).depois;
    await (await m.orquestra.tentarDeNovo(p!.id)).depois;
    assert.equal(m.pedidos.at(-1)!.match(/--- De novo ---/g)!.length, 1);
  });

  for (const acao of ['cancelar', 'pararTudo'] as const) test(`interrupção por ${acao} não é erro, bloqueio nem sinal para o Dr. Lune`, async () => {
    const iniciou = Promise.withResolvers<void>();
    const m = montar(async (_, __, sinal) => {
      iniciou.resolve();
      await new Promise(ok => sinal.addEventListener('abort', ok, { once: true }));
      return PRONTO; // mesmo com resposta parcial
    });
    const fim = m.orquestra.executar('chefe', 'planeja');
    await iniciou.promise;
    if (acao === 'cancelar') m.orquestra.cancelar('chefe');
    else m.orquestra.pararTudo();
    const { raiz } = await fim;
    const [r] = await m.store.rodadas();
    assert.equal(r!.estado, 'terminou');
    assert.equal(r!.veredito, null);
    assert.equal(r!.conferencia?.por, 'interrompida');
    assert.deepEqual(sinaisDaRodada(r!), []);
    assert.equal(raiz.status, null);
    assert.match(raiz.resultado, /interrompida/i);
    assert.doesNotMatch(await m.orquestra.status('chefe'), /esperando/);
    assert.match(await m.orquestra.tarefasTexto(), /interrompida/);
    assert.deepEqual(await m.orquestra.problemas(), []);
  });

  test('dispensar tira da lista; parar pelo Joel não vira problema; tarefa largada no meio aparece', async () => {
    const m = montar((n, _p, sinal) => (n === 1 ? PERGUNTA : new Promise((ok) => sinal.addEventListener('abort', () => ok(''), { once: true }))));
    await (await m.orquestra.pedir('chefe', 'a')).depois;
    const [p] = await m.orquestra.problemas();
    assert.match(await m.orquestra.dispensar(p!.id), /Tirei da lista/);
    assert.deepEqual(await m.orquestra.problemas(), []);
    const r = await m.orquestra.pedir('chefe', 'b');
    await new Promise((x) => setTimeout(x, 20));
    m.orquestra.cancelar('chefe');
    await r.depois;
    assert.deepEqual(await m.orquestra.problemas(), []);
    const { tarefa } = await m.store.criarTarefa({ titulo: 'c', dono: 'chefe', estado: 'working' });
    assert.deepEqual(await m.orquestra.problemas(), [], 'recém-começada não é problema');
    const [q] = await m.orquestra.problemas(Date.now() + 200_000);
    assert.equal(q!.id, tarefa.id);
    assert.equal(q!.tipo, 'interrompido');
  });

  test('painel: o cartão pede a resposta e a decisão só vale com o token', async () => {
    const m = montar((n) => (n === 1 ? PERGUNTA : PRONTO));
    await (await m.orquestra.pedir('chefe', 'planeja a oferta 2')).depois;
    const deps = {
      memory: { listPendingApprovals: async () => [], listTasks: async () => [], listJobs: async () => [] },
      criarCoordenador: () => ({ handle: async () => ({ text: '', language: 'pt', intent: 'chat', model: 'x' }), decidir: async () => ({ text: '' }), pendingRunInfo: () => null }),
      bots: m.orquestra,
    } as unknown as ServerDeps;
    const s = await startNightServer(deps, { port: 0 });
    try {
      const base = `http://127.0.0.1:${s.port}`;
      const token = /name="night-token" content="([0-9a-f]+)"/.exec(await (await fetch(`${base}/painel`)).text())![1]!;
      const estado = await (await fetch(`${base}/api/estado`)).json() as { decisoes: { grupo: string; pedeNota?: string; acoes: { campos: Record<string, string> }[] }[] };
      const d = estado.decisoes.find((x) => x.grupo === 'Bot com pergunta para você')!;
      assert.equal(d.pedeNota, 'Sua resposta');
      const decidir = (t: string) => fetch(`${base}/api/decidir`, { method: 'POST', body: JSON.stringify({ ...d.acoes[0]!.campos, nota: 'R$ 47', token: t }), headers: { origin: base, 'content-type': 'application/json' } });
      assert.equal((await decidir('x')).status, 403);
      assert.equal((await m.orquestra.problemas()).length, 1);
      const r = await (await decidir(token)).json() as { texto: string };
      assert.match(r.texto, /voltou ao pedido/);
    } finally { await s.close(); }
  });

  test('estimativa: só com 3 pedidos terminados', async () => {
    const m = montar(() => PRONTO);
    for (let i = 0; i < 3; i++) { const r = await m.orquestra.pedir('chefe', 'a'); assert.doesNotMatch(r.texto, /Costuma/); await r.depois; }
    const r = await m.orquestra.pedir('chefe', 'a');
    assert.match(r.texto, /Costuma levar menos de 1 minuto \(pelos últimos 3 pedidos\)/);
    await r.depois;
  });
});

describe('aviso de rotina que não repete (item 11)', () => {
  test('mesmo problema avisa uma vez, fica no painel e some quando passa', async () => {
    let agora = new Date(2026, 11, 21, 8, 0);
    const bot = { ...REGISTRO.bots.get('trafego')! };
    const avisos: string[] = [];
    let sai = 'O bot trafego ficou bloqueado. sem login (12 s)';
    const store = new MemoriaRotinaStore(() => agora);
    const ag = new AgendaDosBots({ bots: () => [bot], rodando: () => [], rodarRotina: async () => sai }, store, { agora: () => agora, aoTerminar: (_r, t) => avisos.push(t) });
    await ag.decidir('trafego/fim-do-dia', 'ligar');
    const dia = async (d: number) => { agora = new Date(2026, 11, d, 19, 0); await ag.tick(); return (await ag.listar()).find((r) => r.nome === 'fim-do-dia')!; };
    assert.match((await dia(21)).problema!, /sem login/);
    sai = 'O bot trafego ficou bloqueado. sem login (15 s)';
    await dia(22);
    assert.equal(avisos.length, 1, 'o mesmo problema não avisa de novo');
    sai = 'O bot trafego terminou. 3 vendas';
    assert.equal((await dia(23)).problema, null);
    assert.equal(avisos.length, 2);
    assert.match(avisos[1]!, /passou/);
  });
});

describe('regra dita na conversa (item 14) e controle (item 15)', () => {
  const bots = [...REGISTRO.bots.keys()];
  const i = (t: string) => ruleIntent(t, [], bots);
  test('entende a frase e guarda as palavras exatas', () => {
    assert.deepEqual(i('Regra pro bot design: nunca use roxo no Botão'), { kind: 'bot-rule', bot: 'design', texto: 'nunca use roxo no Botão' });
    assert.deepEqual(i('regra para todos os bots: não escreva em inglês'), { kind: 'bot-rule', bot: 'todos', texto: 'não escreva em inglês' });
    assert.deepEqual(i('regra do dr-night: seja curto'), { kind: 'bot-rule', bot: 'dr-night', texto: 'seja curto' });
    assert.deepEqual(i('tira a regra 2 do bot design'), { kind: 'bot-rule-remove', bot: 'design', numero: 2 });
    assert.deepEqual(i('quais regras o bot design tem?'), { kind: 'bot-rules', bot: 'design' });
    assert.deepEqual(i('mostra as regras dos bots'), { kind: 'bot-rules', bot: null });
    assert.deepEqual(i('muda o pedido do design: usa fundo Claro'), { kind: 'bot-change', bot: 'design', nota: 'usa fundo Claro' });
    assert.deepEqual(i('design, muda: usa fundo claro'), { kind: 'bot-change', bot: 'design', nota: 'usa fundo claro' });
    assert.deepEqual(i('para o bot design'), { kind: 'bot-stop', bot: 'design' });
    assert.notEqual(i('quais são as regras do Meta Ads?')?.kind, 'bot-rules');
    assert.equal(i('cancela o vídeo 3')?.kind, 'job-cancel');
  });

  test('entra no prompt do bot certo; tirar pelo número; repetida e vazia não entram; arquivo estragado não some calado', async () => {
    const m = montar(() => PRONTO);
    assert.match(m.regras.adicionar('chefe', 'nunca prometa  prazo'), /^Anotei para o bot chefe: "nunca prometa prazo"/);
    assert.match(m.regras.adicionar('todos', 'sem inglês'), /^Anotei para todos os bots/);
    m.regras.adicionar('design', 'nunca use roxo');
    assert.match(m.regras.adicionar('chefe', 'Nunca prometa prazo'), /já tem/);
    assert.match(m.regras.adicionar('chefe', ' '), /vazia/);
    await (await m.orquestra.pedir('chefe', 'a')).depois;
    assert.match(m.prompts[0]!, /# Regras que o Joel deu para você[^\n]*\n- sem inglês\n- nunca prometa prazo\n/);
    assert.doesNotMatch(m.prompts[0]!, /roxo/);
    assert.match(m.regras.listar('chefe'), /O bot chefe: 1\. nunca prometa prazo/);
    assert.match(m.regras.tirar('chefe', 1), /Tirei/);
    assert.match(m.regras.tirar('chefe', 1), /não tem a regra 1/);
    const f = join(mkdtempSync(join(tmpdir(), 'night-r-')), 'x.json');
    writeFileSync(f, '{estragado');
    assert.throws(() => new RegrasDoDono(f).doBot('chefe'));
  });
});
