import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Contas, type Conta, type Ia } from '../src/agents/contas.ts';
import { pesquisar } from '../src/agents/pesquisa.ts';
import { QuotaError } from '../src/agents/research.ts';
// @ts-expect-error A extensão é JavaScript puro.
import { Abas } from '../extensao/abas.js';

const conta = (id: string, nome: string, mais = {}) => ({ id, ia: id.split('-')[0] as Ia, nome, ligada: true, estado: 'pronto', limiteAte: null, ...mais }) as Conta;
function lista(contas: Conta[]) {
  const limites: string[] = [];
  return { limites, contas: {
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
