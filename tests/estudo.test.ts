// O estudo da semana: cada bot que trabalhou melhora uma habilidade dele, com uma linha, e na outra semana diz se valeu.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { lerJsonCodex } from '../src/bots/transcricao.ts';
import { Estudo, type Trabalho } from '../src/casa/estudo.ts';
import { ficha, fim, montarCasa, type Roteiro } from './casa-ajuda.ts';

const trab = (n: number): Trabalho[] => Array.from({ length: n }, (_, i) => ({ quando: '2026-12-24T10:00:00Z', pedido: `pedido ${i}`, como: 'pronto', correcao: i ? null : 'muito longo', faltou: [] }));
function monta() {
  const x = { agora: new Date(2026, 11, 23, 12), pedidos: [] as string[][], mudou: [] as Parameters<ConstructorParameters<typeof Estudo>[0]['mudar']>[], desfez: [] as string[], impede: null as string | null, feitos: { design: 3, video: 2, radar: 1, novo: 9 } as Record<string, number> };
  const e = new Estudo({ arquivo: join(mkdtempSync(join(tmpdir(), 'est-')), 'e.json'), agora: () => x.agora, impede: async () => x.impede, bots: () => [{ nome: 'design', skills: ['pagina'] }, { nome: 'video', skills: ['corte', 'pagina'] }, { nome: 'radar', skills: ['ler'] }, { nome: 'novo', skills: [] }],
    trabalhos: async (b) => trab(x.feitos[b]!), pedir: async (...a) => { x.pedidos.push(a); }, mudar: async (...a) => { x.mudou.push(a); return { id: `m${x.mudou.length}` }; }, desfazer: async (id) => { x.desfez.push(id); return 'Voltou.'; } });
  return { x, e };
}
const r = { habilidade: 'pagina', de: '', para: 'Texto curto.', linha: 'Título em até 8 palavras', porque: 'o pedido 0 voltou por longo' };

test('só na sexta, um por vez, e só quem trabalhou e tem habilidade', async () => {
  const { x, e } = monta(); assert.equal(await e.tick(), null, 'no dia em que instalou, não'); x.agora = new Date(2026, 11, 25, 5, 50); assert.equal(await e.tick(), null);
  x.agora = new Date(2026, 11, 25, 6, 5); assert.equal(await e.tick(), 'design'); assert.equal(await e.tick(), null, 'espera o primeiro fechar'); assert.match(x.pedidos[0]![3]!, /ele corrigiu: muito longo/);
  assert.match(await e.pronto('design', r), /já vale/); x.impede = 'pausado'; assert.equal(await e.tick(), null); x.impede = null; assert.equal(await e.tick(), 'video'); assert.match(x.pedidos[1]![3]!, /design, em pagina: Título em até 8 palavras/, 'um aprende com o outro');
  await e.pronto('video', { nada_novo: true }); assert.equal(await e.tick(), null); assert.equal(e.ver().linhas.length, 1); assert.equal(x.pedidos.length, 2);
});
test('computador desligado na sexta: estuda quando abrir; desligado no botão: não', async () => {
  const { x, e } = monta(); await e.tick(); x.agora = new Date(2026, 11, 28, 15); e.ligar(false); assert.equal(await e.tick(), null); e.ligar(true); assert.equal(await e.tick(), 'design');
});
test('quem terminou sem fechar o estudo não segura os outros', async () => {
  const { x, e } = monta(); await e.tick(); x.agora = new Date(2026, 11, 25, 7); assert.equal(await e.tick(), 'design'); x.agora = new Date(2026, 11, 25, 7, 5); assert.equal(await e.tick(), null); x.agora = new Date(2026, 11, 25, 7, 11); assert.equal(await e.tick(), 'video'); await assert.rejects(e.pronto('design', r), /não há estudo aberto/);
});
test('só mexe na habilidade dele, em pouca coisa, e sem estudo aberto não muda nada', async () => {
  const { x, e } = monta(); await assert.rejects(e.pronto('design', r), /não há estudo aberto/); await e.estudar('design');
  await assert.rejects(e.pronto('design', { ...r, habilidade: 'corte' }), /habilidade sua/); await assert.rejects(e.pronto('design', { ...r, para: 'x'.repeat(1300) }), /cresceu demais/); await assert.rejects(e.pronto('design', { ...r, porque: '' }), /porquê/); assert.equal(x.mudou.length, 0);
});
test('na outra semana ele julga: não valeu, volta como era', async () => {
  const { x, e } = monta(); await e.estudar('design'); await e.pronto('design', r); await e.estudar('design'); assert.match(x.pedidos[1]![3]!, /Sua mudança da vez passada/);
  await assert.rejects(e.pronto('design', { nada_novo: true, a_passada_valeu: 'nao' }), /por que valeu/); assert.match(await e.pronto('design', { nada_novo: true, a_passada_valeu: 'nao', por_que_valeu: 'os títulos ficaram vagos' }), /voltou como era/);
  assert.deepEqual(x.desfez, ['m1']); assert.equal(e.ver().linhas[0]!.valeu, 'nao'); assert.equal(await e.voltar(e.ver().linhas[0]!.id), 'Isso já voltou como era.');
});
test('o estudo semanal descarta as rodadas de mini agente, frente e síntese gravadas no banco', async t => {
  const c = await montarCasa(() => fim('Pronto.'), [ficha('dr-night', { comanda: true })]);
  t.after(() => c.fechar());
  await c.fazer('habilidade-escrever', { nome: 'pagina', texto: '---\nname: pagina\ndescription: Monta páginas.\n---\n1. Confira o título.' });
  await c.fazer('bot-salvar', { ficha: ficha('design', { skills: ['pagina'] }) });
  const bot = c.casa.bot('design')!;
  await c.botStore.registrar(bot);
  for (const origem of ['mini', 'pesquisa', 'sintese'] as const) {
    const r = await c.botStore.iniciarRodada({ bot, pedido: 'Consultar preços', origem });
    await c.botStore.terminarRodada(r.id, { estado: 'terminou', transcricao: lerJsonCodex(''), resultado: 'Pronto.', veredito: 'pronto' });
  }
  assert.deepEqual(await c.casa.estudo.juntar(), []);
});

test('na casa: o bot lê, melhora a habilidade de verdade, o dono vê a linha e desfaz', async () => {
  let roteiro: Roteiro = () => fim('Status: pronto\nResultado: feito\nProva: li'); let nomes: string[] = [];
  const c = await montarCasa((x) => roteiro(x), [ficha('dr-night', { comanda: true })], {});
  try {
    await c.fazer('habilidade-escrever', { nome: 'pagina', texto: '---\nname: pagina\ndescription: Monta página de venda.\n---\n\n# Passos\n\n1. Faça o título.\n' });
    await c.fazer('bot-salvar', { ficha: ficha('design', { skills: ['pagina'] }) }); await c.conversar('bot:design', 'faz uma página de bolo'); await c.conversar('bot:design', 'faz uma página de crochê');
    roteiro = async ({ porta, pedido }) => { nomes = (await porta!.pedir('tools/list')).result.tools.map((t: any) => t.name); if (!/Estudo da semana/.test(pedido)) return fim('oi'); assert.match((await porta!.usar('habilidade_ler', { nome: 'pagina' })).texto, /Faça o título/); const x = await porta!.usar('estudo_pronto', { ...r, de: '1. Faça o título.', para: '1. Faça o título, em até 8 palavras.' }); assert.match(x.texto, /já vale/); return fim('Título em até 8 palavras daqui para frente.'); };
    assert.match((await c.fazer('estudo-agora')).texto, /Um bot vai estudar/); const l = (await c.ate(async () => { const e = await c.ler('estudo'); return e.linhas.length ? e : null; })).linhas[0]; assert.equal(l.linha, 'Título em até 8 palavras');
    assert.match((await c.ler('habilidade', { nome: 'pagina' })).texto, /em até 8 palavras/); await c.fazer('estudo-voltar', { id: l.id }); assert.doesNotMatch((await c.ler('habilidade', { nome: 'pagina' })).texto, /8 palavras/);
    await c.conversar('bot:design', 'oi'); assert.ok(!nomes.includes('estudo_pronto'), 'fora do estudo a ferramenta não existe');
  } finally { await c.fechar(); }
});
