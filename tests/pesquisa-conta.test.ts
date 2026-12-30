import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setImmediate as turno } from 'node:timers/promises';
import { Contas, type Conta, type Ia } from '../src/agents/contas.ts';
import { pesquisar } from '../src/agents/pesquisa.ts';
import { capacidade, Capacidade } from '../src/bots/capacidade.ts';
import { QuotaError } from '../src/agents/research.ts';
// @ts-expect-error A extensão é JavaScript puro.
import { Abas } from '../extensao/abas.js';

const conta = (id: string, nome: string, mais = {}) => ({ id, ia: id.split('-')[0] as Ia, nome, ligada: true, estado: 'pronto', limiteAte: null, ...mais }) as Conta;
function lista(contas: Conta[]) {
  const limites: string[] = [];
  return { limites, contas: {
    unica: (ia: Ia) => contas.filter(c => c.ia === ia && c.ligada).length === 1,
    escolher: (ia: Ia) => contas.find(c => c.ia === ia && !limites.includes(c.id) && !c.limiteAte) ?? null,
    ambiente: (id: string) => ({ CONTA: id }), limite: (id: string) => { limites.push(id); },
    lerLimite: () => null, listar: async () => contas,
  } };
}
const contas = [conta('claude-a', 'Claude 1'), conta('claude-b', 'Claude 2'), conta('codex-a', 'Trabalho')];

test('a pesquisa usa a conta que o dono escolheu pelo nome', async () => {
  const { contas: c } = lista(contas), usadas: string[] = [];
  const criar = (_: Ia, env: Record<string, string>) => ({ ask: async () => { usadas.push(env.CONTA!); return { answer: 'Achei.', ms: 1 }; } });
  assert.match((await pesquisar('x', { contas: c, criar }, 'claude 2')).texto, /Achei\.[^]*Claude 2/);
  assert.equal((await pesquisar('x', { contas: c, criar }, 'codex')).ia, 'codex');
  assert.equal((await pesquisar('x', { contas: c, criar })).ia, 'claude');
  assert.deepEqual(usadas, ['claude-b', 'codex-a', 'claude-a']);
  await assert.rejects(pesquisar('x', { contas: c, criar }, 'outra'), /Conectadas: Claude 1/);
});

test('a pesquisa usa a fila da conta e, cancelada na espera, não chama a IA', async t => {
  const vagas = new Capacidade(() => 0);
  t.mock.method(capacidade, 'usar', vagas.usar.bind(vagas));
  const fim = new AbortController(), trava = Promise.withResolvers<void>();
  const ocupado = vagas.usar({ tipo: 'fundo', sinal: fim.signal, conta: 'outra' }, () => trava.promise);
  let chamadas = 0;
  const p = pesquisar('x', { contas: lista(contas).contas, sinal: fim.signal, criar: () => ({
    ask: async () => { chamadas++; return { answer: 'ok', ms: 1 }; },
  }) });
  const fila = vagas.esperas();
  fim.abort(); trava.resolve();
  await Promise.allSettled([ocupado]);
  await assert.rejects(p, { name: 'AbortError' });
  assert.equal(fila[0]?.quantidade, 1);
  assert.equal(chamadas, 0);
});

test('o sinal de parada chega à pesquisa em execução', async () => {
  const fim = new AbortController();
  let recebido: AbortSignal | undefined;
  const p = pesquisar('x', { contas: lista(contas).contas, sinal: fim.signal, criar: () => ({
    ask: async (_, __, ___, op) => { recebido = op?.sinal; fim.abort(); return { answer: 'tarde', ms: 1 }; },
  }) });
  await assert.rejects(p, { name: 'AbortError' });
  assert.equal(recebido, fim.signal);
});

test('a pesquisa automática respeita a reserva da conta escolhida', async () => {
  const fim = new AbortController(), leituras: string[] = [];
  let chamadas = 0;
  const p = pesquisar('x', { contas: lista(contas).contas, sinal: fim.signal,
    reserva: async (c: Conta) => { leituras.push(c.id); return { ate: Date.now() + 60_000, limite: 0 }; },
    criar: () => ({ ask: async () => { chamadas++; return { answer: 'ok', ms: 1 }; } }),
  }, 'Trabalho');
  await turno();
  fim.abort();
  await assert.rejects(p, { name: 'AbortError' });
  assert.deepEqual(leituras, ['codex-a']);
  assert.equal(chamadas, 0);
});

test('na ferramenta de uma rotina, a pesquisa pula a reserva ou avisa sem prender o bot', async () => {
  const fim = new AbortController(), sinal = fim.signal, usadas: Ia[] = [];
  const pedir = (livre: boolean) => capacidade.usar({ conta: 'pai', tipo: 'fundo', sinal }, () =>
    capacidade.ceder(() => pesquisar('x', { contas: lista([contas[0]!, contas[2]!]).contas, sinal,
      reserva: async c => ({ ate: livre && c.ia === 'codex' ? 0 : Date.now() + 86_400_000, limite: 0 }),
      criar: ia => ({ ask: async () => { usadas.push(ia); return { answer: 'ok', ms: 1 }; } }),
    })));
  try {
    const resposta = pedir(true);
    await turno();
    if (capacidade.esperas().length) fim.abort();
    assert.match((await resposta).texto, /Claude 1.*reserv/i);
    const semSaldo = assert.rejects(pedir(false), /Claude 1.*reserv.*Trabalho.*reserv/i);
    await turno();
    if (capacidade.esperas().length) fim.abort();
    await semSaldo;
    assert.deepEqual(usadas, ['codex']);
  } finally { fim.abort(); }
});

test('pesquisa não usa uma conta desligada durante a consulta de saldo', async () => {
  const c = conta('codex-a', 'Trabalho');
  let chamadas = 0;
  const p = pesquisar('x', { contas: lista([c]).contas,
    reserva: async () => { c.ligada = false; return { ate: 0, limite: 0 }; },
    criar: () => ({ ask: async () => { chamadas++; return { answer: 'ok', ms: 1 }; } }),
  }, 'codex');
  await assert.rejects(p, /Trabalho indisponível/);
  assert.equal(chamadas, 0);
});

test('a pesquisa do chat e da voz passa com a vaga de fundo da conta ocupada', async t => {
  const v = new Capacidade(() => 0);
  t.mock.method(capacidade, 'usar', v.usar.bind(v));
  const sinal = new AbortController().signal, trava = Promise.withResolvers<void>();
  const ocupado = v.usar({ tipo: 'fundo', sinal, conta: 'codex-a', unica: true }, () => trava.promise);
  try {
    for (const tipo of ['dono', 'voz'] as const) for (const ia of ['codex', 'claude'] as const) {
      const filho = v.usar({ tipo, sinal, conta: 'codex-a' }, () => v.ceder(() => pesquisar('x', {
        contas: lista(contas).contas, reserva: async () => assert.fail('usou a reserva do fundo'),
        criar: () => ({ ask: async () => ({ answer: 'ok', ms: 1 }) }),
      }, ia)));
      await turno();
      assert.deepEqual(v.esperas(), []);
      assert.equal((await filho).ia, ia);
    }
  } finally { trava.resolve(); await ocupado; }
});

test('no limite passa para a próxima conta e depois para a outra IA, dizendo o que houve', async () => {
  const { contas: c, limites } = lista(contas);
  const criar = (ia: Ia) => ({ ask: async () => { if (ia === 'claude') throw new QuotaError('limite'); return { answer: 'Do ChatGPT.', ms: 1 }; } });
  const r = await pesquisar('x', { contas: c, criar });
  assert.deepEqual(limites, ['claude-a', 'claude-b']);
  assert.match(r.texto, /Do ChatGPT\.[^]*Trabalho[^]*Claude 1 no limite; Claude 2 no limite/);
  await assert.rejects(pesquisar('x', { contas: c, criar: () => ({ ask: async () => { throw Error('fora'); } }) }), /Não consegui pesquisar/);
});

test('a conta marcada como primeira ganha das outras até encher, e só há uma por IA', async t => {
  const pasta = mkdtempSync(join(tmpdir(), 'contas-')), arquivo = join(pasta, 'contas.json');
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const reg = (id: string, p: string | null) => ({ id, ia: 'codex', nome: id, pasta: p, ligada: true, limiteAte: null });
  writeFileSync(arquivo, JSON.stringify([reg('codex-padrao', null), reg('codex-b', join(pasta, 'b'))]));
  const c = new Contas({ arquivo, raiz: join(pasta, 'contas') });
  for (const id of ['codex-padrao', 'codex-b']) (c as any).situacoes.set(id, { estado: 'pronto' });
  const uso = (n: number) => (id: string) => id === 'codex-b' ? n : 10;
  assert.equal(c.escolher('codex', null, uso(60))!.id, 'codex-padrao');
  c.mudar('codex-b', { primeira: true });
  for (const id of ['codex-padrao', 'codex-b']) (c as any).situacoes.set(id, { estado: 'pronto' });
  assert.equal(c.escolher('codex', 'codex-padrao', uso(60))!.id, 'codex-b');
  assert.deepEqual([0, 1, 2].map(i => c.escolher('codex', null, uso(60), false, i)?.id), ['codex-b', 'codex-padrao', 'codex-b']);
  assert.equal(c.escolher('codex', null, uso(98), false, 1)?.id, 'codex-padrao');
  assert.equal(c.escolher('codex', null, uso(98))!.id, 'codex-padrao');
  c.mudar('codex-padrao', { primeira: true });
  assert.deepEqual(JSON.parse(readFileSync(arquivo, 'utf8')).filter((x: any) => x.primeira).map((x: any) => x.id), ['codex-padrao']);
});

function navegador(abertas: any[]) {
  const chamadas: any[] = [];
  const api = {
    tabs: { query: async () => abertas, get: async (id: number) => ({ ...abertas.find(a => a.id === id), groupId: 5, status: 'complete' }),
      group: async (d: any) => { chamadas.push(d); return 5; } },
    tabGroups: { get: async () => ({ windowId: 1 }), update: async () => {} },
    storage: { session: { set: async () => {} } },
    scripting: { executeScript: async ({ args: [d] }: any) => { chamadas.push(d.acao); return [{ result: { ok: true, texto: 'Feito.' } }]; } },
  };
  return { api, chamadas };
}

test('com o dono olhando, o bot pega a aba dita, clica nela e não a tira da janela', async () => {
  const { api, chamadas } = navegador([
    { id: 1, windowId: 1, active: false, title: 'Correio', url: 'https://mail.exemplo.com/' },
    { id: 2, windowId: 3, active: true, title: 'Rune Hunters — Lobby', url: 'https://jogo.exemplo.com/duelo' },
  ]);
  const abas = new Abas(api);
  const r = await abas.agir({ acao: 'pegar', texto: 'rune hunter' });
  assert.equal(r.aba, 2);
  assert.deepEqual(chamadas[0], { tabIds: [2], createProperties: { windowId: 3 } });
  assert.equal((await abas.agir({ acao: 'clicar', item: 1, efeito: 'nenhum' })).ok, true);
  assert.ok(chamadas.includes('clicar'));
  const duvida = await abas.agir({ acao: 'pegar', texto: 'exemplo' });
  assert.match(duvida.texto, /Mais de uma aba[^]*1: Correio[^]*2: Rune/);
  assert.deepEqual([...abas.ids], [2]);
});
