import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import pg from 'pg';
import { startNightServer, type CoordinatorLike, type ServerDeps } from '../src/app/server.ts';
import { BotInvalido, lerBot, type Bot } from '../src/bots/registry.ts';
import { TEST_URL } from './helpers.ts';
import { AgendaDosBots, lerQuando, lerRotinas, MemoriaRotinaStore, pedidoDaRotina, PgRotinaStore, ultimoHorarioDaRotina, type QuemRodaRotina } from '../src/bots/rotinas.ts';

const CORPO = (rotinas: string) => `# Papel
Lê resultados.

# Entradas
- O pedido.

# Saída
- resumo.md

# Pronto quando
- Números com fonte.

# Nunca
- Gastar.

# Rotinas
${rotinas}`;

function botCom(rotinas: string, nome = 'trafego'): Bot {
  const pasta = mkdtempSync(join(tmpdir(), 'rotinas-'));
  mkdirSync(join(pasta, nome));
  const arq = join(pasta, nome, 'BOT.md');
  writeFileSync(arq, `---\nnome: ${nome}\ntitulo: Tráfego\nmotor: claude\n---\n\n${CORPO(rotinas)}\n`);
  return lerBot(arq);
}

describe('rotinas por bot: o formato', () => {
  test('lê dias, faixas, todo dia e dia do mês', () => {
    assert.deepEqual(lerQuando('seg-sex'), { dias: [1, 2, 3, 4, 5], diaDoMes: null });
    assert.deepEqual(lerQuando('sex-seg'), { dias: [0, 1, 5, 6], diaDoMes: null }, 'faixa que vira a semana');
    assert.deepEqual(lerQuando('seg,qui'), { dias: [1, 4], diaDoMes: null });
    assert.deepEqual(lerQuando('todo-dia'), { dias: [0, 1, 2, 3, 4, 5, 6], diaDoMes: null });
    assert.deepEqual(lerQuando('dia-1'), { dias: [], diaDoMes: 1 });
    assert.equal(typeof lerQuando('dia-31'), 'string', 'só até 28, que todo mês tem');
    assert.equal(typeof lerQuando('segunda'), 'string');
  });

  test('BOT.md com rotinas: lê cada linha com hash; erro recusa o bot', () => {
    const bot = botCom('- manha: seg-sex 07:30 | Leia ontem e os 7 dias.\n- fechamento: dia-1 09:00 | Feche o mês.');
    const r = lerRotinas(bot.nome, bot.secoes.Rotinas);
    assert.ok(Array.isArray(r));
    assert.equal(r.length, 2);
    assert.equal(r[0]!.id, 'trafego/manha');
    assert.equal(r[0]!.hora, '07:30');
    assert.match(r[0]!.hash, /^[0-9a-f]{64}$/);
    assert.throws(() => botCom('- manha: seg-sex 7h30 | x'), BotInvalido);
    assert.throws(() => botCom('- manha: seg-sex 25:00 | x'), BotInvalido);
    assert.throws(() => botCom('- manha: seg 07:00 | a\n- manha: ter 07:00 | b'), /duas vezes/);
    assert.throws(() => botCom(`- manha: seg 07:00 | ${'x'.repeat(601)}`), /600/);
  });

  test('mudar horário ou pedido muda o hash', () => {
    const a = lerRotinas('t', '- manha: seg 07:30 | Leia.') as { hash: string }[];
    const b = lerRotinas('t', '- manha: seg 07:31 | Leia.') as { hash: string }[];
    const c = lerRotinas('t', '- manha: seg 07:30 | Leia tudo.') as { hash: string }[];
    assert.notEqual(a[0]!.hash, b[0]!.hash);
    assert.notEqual(a[0]!.hash, c[0]!.hash);
  });

  test('último horário: semana e dia do mês', () => {
    const qua = new Date(2026, 11, 16, 10, 0); // quarta 16/12 10:00
    assert.equal(ultimoHorarioDaRotina({ dias: [1, 2, 3, 4, 5], diaDoMes: null, hora: '07:30' }, qua)?.getDate(), 16);
    assert.equal(ultimoHorarioDaRotina({ dias: [1, 2, 3, 4, 5], diaDoMes: null, hora: '11:00' }, qua)?.getDate(), 15, 'hoje ainda não chegou');
    assert.equal(ultimoHorarioDaRotina({ dias: [], diaDoMes: 1, hora: '09:00' }, qua)?.getDate(), 1);
  });

  test('o pedido da rotina avisa que roda sem o Joel e não deixa gastar nem publicar', () => {
    const [r] = lerRotinas('trafego', '- manha: seg-sex 07:30 | Leia ontem.') as Parameters<typeof pedidoDaRotina>[0][];
    const p = pedidoDaRotina(r!);
    assert.match(p, /sem o Joel olhando/);
    assert.match(p, /não gaste dinheiro, não publique/);
    assert.match(p, /Nunca invente número/);
    assert.match(p, /Leia ontem\.$/);
  });
});

class Quem implements QuemRodaRotina {
  feitos: { bot: string; pedido: string }[] = [];
  ocupados: string[] = [];
  falha = false;
  constructor(private readonly lista: Bot[]) {}
  bots() { return this.lista; }
  rodando() { return this.ocupados; }
  async rodarRotina(bot: string, pedido: string) {
    this.feitos.push({ bot, pedido });
    if (this.falha) throw new Error('CLI caiu');
    return `pronto ${bot}`;
  }
}

describe('rotinas por bot: nascem pausadas e só rodam depois do sim', () => {
  const bot = botCom('- manha: seg-sex 07:30 | Leia ontem.');

  test('relógio e Rodar agora comparam só a mesma rotina, inclusive depois de uma falha e de dois dias calmos', async () => {
    const agora = new Date(2026, 11, 14, 6);
    const pedidos: string[] = [], entregas: [string, boolean | undefined][] = [];
    const store = new MemoriaRotinaStore(() => agora);
    const id = 'trafego/manha';
    await store.decidir('outro/manha', 'outro', 'pausada');
    await store.guardarResultado('outro/manha', 'outro bot');
    const respostas = ['Pendência 42' + 'a'.repeat(600) + 'fim do trecho', null, 'SEM_NOVIDADE', 'SEM_NOVIDADE', 'Nova entrega'];
    const agenda = new AgendaDosBots({
      bots: () => [bot], rodando: () => [],
      rodarRotina: async (_, p) => { pedidos.push(p); const x = respostas.shift(); if (x === null) throw Error('sem rede'); return x!; },
    }, store, { agora: () => agora, aoTerminar: (_, t, quieta) => entregas.push([t, quieta]) });
    await agenda.decidir(id, 'ligar');
    for (let i = 0; i < 4; i++) {
      agora.setDate(agora.getDate() + 1);
      agora.setHours(8);
      assert.deepEqual(await agenda.tick(), [id]);
    }
    await (await agenda.rodarJa(id)).depois;
    assert.doesNotMatch(pedidos[0]!, /Referência anterior/);
    for (const p of pedidos.slice(1)) {
      assert.match(p, /Pendência 42/);
      assert.doesNotMatch(p, /fim do trecho|outro bot/);
      assert.match(p, /relatório completo/);
      assert.ok(p.endsWith('Leia ontem.'));
    }
    assert.match(entregas[1]![0], /sem rede/);
    assert.ok(entregas.slice(2, 4).every(([t, quieta]) => t.startsWith('Nada mudou desde a última vez.') && quieta));
    assert.equal(entregas[4]![1], false);
    assert.equal((await agenda.listar())[0]!.ultimoResultado, 'Nova entrega');
  });

  test('nova fica pausada e nunca roda sem o sim', async () => {
    let agora = new Date(2026, 11, 16, 8, 0);
    const quem = new Quem([bot]);
    const agenda = new AgendaDosBots(quem, new MemoriaRotinaStore(() => agora), { agora: () => agora });
    assert.deepEqual((await agenda.listar()).map((r) => r.situacao), ['nova']);
    assert.deepEqual(await agenda.tick(), []);
    agora = new Date(2026, 11, 17, 8, 0);
    assert.deepEqual(await agenda.tick(), []);
    assert.equal(quem.feitos.length, 0);
  });

  test('ligada roda no próximo horário (não no de antes do sim), uma vez, e avisa o fim', async () => {
    let agora = new Date(2026, 11, 16, 8, 0); // quarta, depois das 07:30
    const quem = new Quem([bot]);
    const avisos: string[] = [];
    const agenda = new AgendaDosBots(quem, new MemoriaRotinaStore(() => agora), { agora: () => agora, aoTerminar: (_r, t) => avisos.push(t) });
    assert.match(await agenda.decidir('trafego/manha', 'ligar'), /ligada/);
    assert.deepEqual(await agenda.tick(), [], 'o horário de hoje foi antes do sim');
    agora = new Date(2026, 11, 17, 7, 31);
    assert.deepEqual(await agenda.tick(), ['trafego/manha']);
    assert.deepEqual(await agenda.tick(), [], 'não repete no mesmo horário');
    assert.equal(quem.feitos.length, 1);
    assert.match(quem.feitos[0]!.pedido, /sem o Joel olhando/);
    assert.deepEqual(avisos, ['Rotina Manha (trafego): pronto trafego']);
    assert.equal((await agenda.listar())[0]!.ultimoResultado, 'pronto trafego');
  });

  test('mudar a linha no BOT.md volta a pausar até um novo sim', async () => {
    const agora = new Date(2026, 11, 16, 6, 0);
    const store = new MemoriaRotinaStore(() => agora);
    const a = new AgendaDosBots(new Quem([bot]), store, { agora: () => agora });
    await a.decidir('trafego/manha', 'ligar');
    const mudado = botCom('- manha: seg-sex 07:30 | Leia ontem e publique.');
    const quem = new Quem([mudado]);
    const b = new AgendaDosBots(quem, store, { agora: () => new Date(2026, 11, 16, 8, 0) });
    assert.equal((await b.listar())[0]!.situacao, 'mudou');
    assert.deepEqual(await b.tick(), []);
    assert.equal(quem.feitos.length, 0);
  });

  test('pausar para; bot ocupado espera; falha marca e espera o próximo horário', async () => {
    let agora = new Date(2026, 11, 16, 6, 0);
    const quem = new Quem([bot]);
    const agenda = new AgendaDosBots(quem, new MemoriaRotinaStore(() => agora), { agora: () => agora });
    await agenda.decidir('trafego/manha', 'ligar');
    agora = new Date(2026, 11, 16, 7, 40);
    quem.ocupados = ['trafego'];
    assert.deepEqual(await agenda.tick(), [], 'não roda por cima de um pedido');
    quem.ocupados = [];
    quem.falha = true;
    assert.deepEqual(await agenda.tick(), ['trafego/manha']);
    assert.match((await agenda.listar())[0]!.ultimoResultado ?? '', /falhou: CLI caiu/);
    assert.deepEqual(await agenda.tick(), [], 'falha não repete a cada minuto');
    await agenda.decidir('trafego/manha', 'pausar');
    agora = new Date(2026, 11, 17, 7, 40);
    assert.deepEqual(await agenda.tick(), []);
    assert.match(await agenda.decidir('outro/x', 'ligar'), /Não achei/);
  });
});

describe('rotinas por bot no painel', () => {
  const http = (port: number, method: string, path: string, body?: string, headers: Record<string, string> = {}) => new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers: { ...(body ? { 'Content-Length': Buffer.byteLength(body), 'Content-Type': 'application/json' } : {}), ...headers } }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: data }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });

  test('aparece em Decisões com Ligar; ligar só com token; frase não liga', async () => {
    const agora = new Date(2026, 11, 16, 6, 0);
    const quem = new Quem([botCom('- manha: seg-sex 07:30 | Leia ontem.')]);
    const agenda = new AgendaDosBots(quem, new MemoriaRotinaStore(() => agora), { agora: () => agora });
    const frases: string[] = [];
    const coord: CoordinatorLike = {
      handle: async (t) => { frases.push(t); return { text: 'ok', language: 'pt-BR', intent: 'chat', model: 'f' }; },
      decidir: async () => ({ text: 'coordenador', language: 'pt-BR', intent: 'chat', model: 'f' }),
      pendingRunInfo: () => null,
    };
    const deps: ServerDeps = {
      makeCoordinator: () => coord,
      memory: { listJobs: async () => [], listTasks: async () => [], listPendingApprovals: async () => [], getProject: async () => null },
      rotinas: { listar: () => agenda.listar(), decidir: (id, a) => agenda.decidir(id, a) },
    };
    const s = await startNightServer(deps, { port: Number(process.env.NIGHT_TEST_PORT) || 0 });
    try {
      const token = /name="night-token" content="([0-9a-f]+)"/.exec((await http(s.port, 'GET', '/painel')).body)![1]!;
      const origin = `http://127.0.0.1:${s.port}`;
      const estado = JSON.parse((await http(s.port, 'GET', '/api/estado')).body);
      const item = estado.decisoes.find((d: { titulo: string }) => d.titulo.startsWith('trafego: manha'));
      assert.equal(item.grupo, 'Rotina esperando o seu sim');
      assert.deepEqual(item.acoes[0].campos, { tipo: 'rotina', id: 'trafego/manha', acao: 'ligar' });
      const semToken = await http(s.port, 'POST', '/api/decidir', JSON.stringify({ tipo: 'rotina', id: 'trafego/manha', acao: 'ligar', token: 'x' }), { Origin: origin });
      assert.equal(semToken.status, 403);
      assert.equal((await agenda.listar())[0]!.situacao, 'nova');
      const ok = await http(s.port, 'POST', '/api/decidir', JSON.stringify({ tipo: 'rotina', id: 'trafego/manha', acao: 'ligar', token }), { Origin: origin });
      assert.match(JSON.parse(ok.body).texto, /ligada/);
      assert.equal((await agenda.listar())[0]!.situacao, 'ligada');
      const ruim = await http(s.port, 'POST', '/api/decidir', JSON.stringify({ tipo: 'rotina', id: '../x', acao: 'ligar', token }), { Origin: origin });
      assert.equal(JSON.parse(ruim.body).texto, 'decisão de rotina incompleta');
      const depois = JSON.parse((await http(s.port, 'GET', '/api/estado')).body).decisoes.find((d: { titulo: string }) => d.titulo.startsWith('trafego: manha'));
      assert.equal(depois.grupo, 'Rotinas ligadas');
      assert.equal(depois.acoes[0].rotulo, 'Pausar');
    } finally {
      await s.close();
    }
  });
});

describe('rotinas por bot no PostgreSQL', () => {
  test('guarda o sim com o hash, a execução e o resultado', async () => {
    const store = await PgRotinaStore.open(TEST_URL);
    try {
      const id = `teste/r${Date.now() % 100000}`;
      const preferencias = { titulo: 'Resumo da manhã', whatsapp: true, resumoManha: true };
      await store.decidir(id, 'h1', 'ligada', preferencias);
      await store.decidir(id, 'h1', 'pausada');
      assert.deepEqual((await store.todos()).find(r => r.id === id)?.preferencias, preferencias);
      await store.marcarExecucao(id, '2026-12-16T10:30:00.000Z');
      await store.guardarResultado(id, 'feito');
      await store.decidir(id, 'h2', 'pausada');
      const r = (await store.todos()).find((x) => x.id === id)!;
      assert.equal(r.hash, 'h2');
      assert.equal(r.preferencias, undefined);
      assert.equal(r.estado, 'pausada');
      assert.equal(r.ultimaExecucao, '2026-12-16T10:30:00.000Z');
      assert.equal(r.ultimoResultado, 'feito');
    } finally {
      await store.close();
    }
  });
});

describe('teto de tokens e pausa geral das rotinas (lista do DougBot, item 9)', () => {
  test('no PostgreSQL o resumo do teto entra na mesma fila dos registros de uso', async t => {
    const { PgUsoStore } = await import('../src/agents/uso-store.ts');
    // Intercepta a abertura antes de conectar. Com duas conexões a leitura pode passar na frente do INSERT.
    let max;
    t.mock.method(pg.Pool.prototype, 'connect', async function (this: pg.Pool) {
      max = this.options.max;
      throw new Error('sem rede');
    });
    await assert.rejects(PgUsoStore.open('postgres://localhost/teste'), /sem rede/);
    assert.equal(max, 1);
  });

  test('pausa geral para todas; voltar libera', async () => {
    let agora = new Date(2026, 11, 16, 6, 0);
    const quem = new Quem([botCom('- manha: seg-sex 07:30 | Leia ontem.')]);
    const agenda = new AgendaDosBots(quem, new MemoriaRotinaStore(() => agora), { agora: () => agora });
    await agenda.decidir('trafego/manha', 'ligar');
    assert.match(await agenda.pausarTudo(true), /Pausei todas/);
    assert.equal(await agenda.pausadaTudo(), true);
    agora = new Date(2026, 11, 16, 7, 40);
    assert.deepEqual(await agenda.tick(), []);
    assert.equal((await agenda.listar())[0]!.situacao, 'ligada', 'a pausa geral não desliga a rotina');
    await agenda.pausarTudo(false);
    assert.deepEqual(await agenda.tick(), ['trafego/manha']);
  });

  test('teto atingido: a rotina não roda, avisa uma vez e espera o próximo horário', async () => {
    let agora = new Date(2026, 11, 16, 6, 0);
    const quem = new Quem([botCom('- manha: seg-sex 07:30 | Leia ontem.')]);
    const avisos: string[] = [];
    const agenda = new AgendaDosBots(quem, new MemoriaRotinaStore(() => agora), { agora: () => agora, aoTerminar: (_r, t) => avisos.push(t), teto: async () => 'o teto de 100 tokens em 24 horas foi atingido' });
    await agenda.decidir('trafego/manha', 'ligar');
    agora = new Date(2026, 11, 16, 7, 40);
    assert.deepEqual(await agenda.tick(), ['trafego/manha']);
    assert.deepEqual(await agenda.tick(), []);
    assert.equal(quem.feitos.length, 0);
    assert.deepEqual(avisos, ['Rotina Manha (trafego) não rodou: o teto de 100 tokens em 24 horas foi atingido']);
  });

  test('o teto conta só os tokens novos (sem cache) das últimas 24 horas; sem teto, nunca para', async () => {
    const { MemoriaUsoStore, motivoDoTeto, tokensNovos } = await import('../src/agents/uso-store.ts');
    const uso = new MemoriaUsoStore();
    await uso.gravar({ origem: 'bot:trafego', modelo: 'claude', entrada: 10_000, saida: 500, cache: 9_000 });
    await uso.gravar({ origem: 'chat', modelo: 'claude', entrada: 200, saida: 100, cache: 0 });
    assert.equal(tokensNovos(await uso.resumo(1)), 1_800);
    assert.equal(await motivoDoTeto(uso, 0), null);
    assert.equal(await motivoDoTeto(uso, 5_000), null);
    assert.match((await motivoDoTeto(uso, 1_000))!, /teto de 1\.000 tokens em 24 horas foi atingido \(1\.800 usados\)/);
  });
});
