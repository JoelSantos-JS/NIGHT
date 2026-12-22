// Painel que se atualiza: a página é do bot, os dados quem troca é o programa, no mesmo arquivo.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Paineis, porDados } from '../src/casa/paineis.ts';
import { ficha, fim, montarCasa, type Roteiro } from './casa-ajuda.ts';

const HTML = '<h1>Vendas</h1><script type="application/json" id="dados">{}</script><script>desenha(JSON.parse(dados.textContent))</script>';
const dados = (arq: string) => JSON.parse(/id="dados">([\s\S]*?)<\/script>/.exec(readFileSync(arq, 'utf8'))![1]!);

test('o dado entra no bloco e nunca vira código', () => {
  const s = porDados(HTML, { x: '</script><img onerror=1> $& $1' })!; assert.equal(s.match(/<\/script>/g)!.length, 2); assert.doesNotMatch(s, /<img/); assert.match(s, /desenha\(/);
  assert.equal(JSON.parse(/id="dados">([\s\S]*?)<\/script>/.exec(s)![1]!).x, '</script><img onerror=1> $& $1'); assert.equal(porDados('<p>sem bloco</p>', {}), null);
});

test('enche na hora, troca no horário, guarda o último dado bom e respeita a pausa', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'painel-')); const arq = join(pasta, 'v.html'); writeFileSync(arq, HTML);
  let agora = Date.parse('2026-12-22T10:00:00Z'); let vendas = 3; let cai = false; let impede: string | null = null;
  const p = new Paineis({ arquivo: join(pasta, 'p.json'), caminho: (_b, a) => join(pasta, a), impede: async () => impede, agora: () => agora, buscar: async (u) => { if (cai || u.includes('fora')) throw new Error('a página respondeu 500'); return { corpo: JSON.stringify({ vendas }), tipo: 'application/json' }; } });
  await assert.rejects(p.criar({ bot: 'radar', arquivo: 'v.html', nome: 'V', fontes: [{ nome: 'a', url: 'https://fora.com' }] }), /nenhuma fonte respondeu/); assert.equal(p.listar().length, 0);
  await assert.rejects(p.criar({ bot: 'radar', arquivo: 'v.html', nome: 'V', fontes: [{ nome: 'x y', url: 'https://a.com' }] }), /nome de fonte/);
  const c = await p.criar({ bot: 'radar', arquivo: './v.html', nome: 'Vendas', fontes: [{ nome: 'loja', url: 'https://a.com' }], minutos: 1 }); assert.equal(c.minutos, 15); assert.equal(dados(arq).fontes.loja.vendas, 3);
  vendas = 9; assert.equal(await p.tick(), 0); agora += 16 * 60_000; impede = 'pausado'; assert.equal(await p.tick(), 0); impede = null; assert.equal(await p.tick(), 1); assert.equal(dados(arq).fontes.loja.vendas, 9);
  writeFileSync(arq, readFileSync(arq, 'utf8').replace('Vendas', 'Vendas de hoje')); cai = true; agora += 16 * 60_000; await p.tick(); const d = dados(arq);
  assert.equal(d.fontes.loja.vendas, 9); assert.match(d.erros.loja, /500/); assert.equal(d.atualizadoEm, '2026-12-22T10:16:00.000Z', 'não finge que atualizou'); assert.match(readFileSync(arq, 'utf8'), /Vendas de hoje/, 'o desenho que o bot mudou fica'); assert.match(p.listar()[0]!.erro!, /500/);
});

test('na casa: o bot liga, o dono vê no Início e desliga; app que ele não tem não entra', async () => {
  let n = 1; let r: any; let roteiro: Roteiro = () => fim('oi');
  const c = await montarCasa((x) => roteiro(x), [ficha('dr-night', { comanda: true, criaBots: true }), ficha('radar')], { buscarPagina: async () => ({ corpo: `{"n":${n}}`, tipo: 'application/json' }) });
  try {
    const pasta = join(c.data, 'bots', 'radar'); mkdirSync(pasta, { recursive: true }); writeFileSync(join(pasta, 'placar.html'), HTML);
    roteiro = async ({ porta }) => { r = [await porta!.usar('painel_ligar', { arquivo: 'placar.html', nome: 'Placar', fontes: [{ nome: 'x', app: 'loja', ferramenta: 'list_sales' }] }), await porta!.usar('painel_ligar', { arquivo: '../dr-night/BOT.html', nome: 'P', fontes: [{ nome: 'x', endereco: 'https://a.com' }] }), await porta!.usar('painel_ligar', { arquivo: 'placar.html', nome: 'Placar', fontes: [{ nome: 'x', endereco: 'https://a.com' }] })]; return fim('No ar.'); };
    await c.conversar('bot:radar', 'faz um placar'); assert.ok(r[0].erro); assert.ok(r[1].erro); assert.match(r[2].texto, /No ar: Placar/);
    const [p] = (await c.ler('inicio')).paineis; assert.equal(p.nome, 'Placar'); n = 5; await c.fazer('painel-agora', { id: p.id }); assert.equal(dados(join(pasta, 'placar.html')).fontes.x.n, 5);
    await c.fazer('painel-parar', { id: p.id, ligar: false }); assert.equal((await c.ler('rotinas')).paineis[0].ligado, false); await c.fazer('painel-tirar', { id: p.id }); assert.equal((await c.ler('inicio')).paineis.length, 0);
  } finally { await c.fechar(); }
});
