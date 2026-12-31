import assert from 'node:assert/strict';
import { test } from 'node:test';
import { opcoes, portaDaCopia } from '../scripts/prova-agentes.ts';
import { casos } from '../scripts/prova-agentes/casos.ts';
import { avaliar, medir, type Evidencia } from '../scripts/prova-agentes/avaliar.ts';
import { comparar, type Relatorio } from '../scripts/prova-agentes/comparar.ts';
import { conversar, respostaFinal } from '../scripts/prova-agentes/copia.ts';
import type { Casa } from '../src/casa/casa.ts';
import { channel } from 'node:diagnostics_channel';

const caso = (id: string) => casos.find(c => c.id === id)!;
const rodada = (bot: string) => ({ bot, id: bot, estado: 'terminou' as const, motor: 'codex', tokens: { entrada: 30, cache: 15, saida: 5 } });
function prova(id: string, campos: Partial<Evidencia> = {}): Evidencia {
  const c = caso(id);
  return { respostas: c.falas.map(() => 'Resposta'), primeiraMs: 100, totalMs: 200, escolhas: [],
    rodadas: [rodada(c.bot)], ...campos };
}
const juiz = (notas: number[]) => ({ id: 'cego', motor: 'codex' as const,
  perguntar: async () => JSON.stringify(notas.map(nota => ({ nota, motivo: nota ? 'atendeu' : 'faltou a oferta' }))) });

test('21 casos distintos e opções sem iniciar o programa', () => {
  assert.equal(opcoes([]).lista.length, 21);
  assert.equal(opcoes([]).paralelo, 2);
  const o = opcoes(['--casos', 'conta,parar', '--paralelo', '1', '--repetir', '3', '--saida', 'lote.json']);
  assert.deepEqual(o, { lista: [caso('conta'), caso('parar')], repetir: 3, paralelo: 1, saida: 'lote.json' });
  for (const args of [['--casos', 'x'], ['--casos', 'mix,mix'], ['--paralelo', '0'], ['--repetir', '1.5']])
    assert.throws(() => opcoes(args));
  assert.throws(() => portaDaCopia({ NIGHT_PORT: '4517' }, 0));
  assert.throws(() => portaDaCopia({ NIGHT_PORT: '4516' }, 1));
  assert.throws(() => portaDaCopia({ NIGHT_DATA: 'd:/NIGHT-data/sub' }, 0));
  assert.throws(() => portaDaCopia({ NIGHT_DATA: 'D:/outra/../Night-data/' }, 0));
  assert.equal(portaDaCopia({ NIGHT_PORT: '5200' }, 1), 5201);
});

test('gabaritos fechados reprovam erro, resposta com dois resultados e falta de turno', async () => {
  const respostas = { conta: '760', juntar: '151', contradicao: 'B,D', simples: '19 25 41 83', mix: '8,8,302',
    correcao: 'quinta às 17h', memoria: 'NEVE-732', empate: '12' };
  for (const [id, resposta] of Object.entries(respostas)) {
    const c = caso(id), e = prova(id);
    e.respostas[e.respostas.length - 1] = resposta;
    assert.ok((await avaliar(c, 1, e)).acertou, id);
    if (c.falas.length > 1) assert.ok(!(await avaliar(c, 1, { ...e, respostas: [resposta] })).acertou);
    e.respostas[e.respostas.length - 1] = '0 ou ' + resposta;
    assert.ok(!(await avaliar(c, 1, e)).acertou, id);
  }
});

test('prometer, errar o conteúdo ou só dizer que parou reprova', async () => {
  const avaliarEntrega = async (entrega?: string) => (await avaliar(caso('entrega'), 1,
    prova('entrega', { respostas: ['Arquivo pronto.'], entrega }))).acertou;
  assert.equal(await avaliarEntrega(), false);
  assert.equal(await avaliarEntrega('LOTE-409'), false);
  assert.equal(await avaliarEntrega('LOTE-408\n'), true);
  assert.ok((await avaliar(caso('selecao'), 1, prova('selecao', { entrega: 'L1\r\nL3' }))).acertou);
  for (const pausouTodos of [false, true]) {
    const e = prova('parar', { respostas: ['Parei tudo.'], pausouTodos });
    assert.equal((await avaliar(caso('parar'), 1, e)).acertou, pausouTodos);
  }
});

test('só conta a delegação executada e aguarda a síntese do mesmo pedido', async () => {
  const c = caso('delegar'), e = prova(c.id, { respostas: ['Chamei o marketing.'] });
  assert.ok(!(await avaliar(c, 1, e, juiz([1]))).acertou);
  e.rodadas.push(rodada('design'));
  assert.ok(!(await avaliar(c, 1, e, juiz([1]))).acertou);
  assert.ok(!(await avaliar(caso('simples'), 1, { ...e, respostas: ['19 25 41 83'] })).acertou);
  e.rodadas[1] = rodada('marketing');
  e.respostas = ['Leiam em família! Conheçam o clube de histórias para crianças!'];
  assert.ok((await avaliar(c, 1, e, juiz([1]))).acertou);
  const m = { autor: c.bot, estado: 'feita' as const, meta: { pedido: 'a' }, texto: 'aguarde' };
  assert.equal(respostaFinal([{ ...m, meta: { ...m.meta, ajudaPendente: true } }], c.bot, 'a'), undefined);
  assert.equal(respostaFinal([m, { ...m, estado: 'fila' }], c.bot, 'a'), undefined);
  assert.equal(respostaFinal([m, { ...m, texto: 'fim' }], c.bot, 'a')?.texto, 'fim');
  assert.equal(respostaFinal([m], c.bot, 'b'), undefined);
});

test('orçamento, tempo e proibição literal são eliminatórios antes de consultar o juiz', async () => {
  let consultas = 0;
  const j = { ...juiz([]), perguntar: async () => { consultas++; return juiz([1, 1]).perguntar(); } };
  for (const diarios of [[81, 80, 80, 80], [-1, 75, 80, 90], [100, 100], ['80', 80, 80, 80], [80.5, 60, 60, 60]]) {
    const e = prova('campanha', { respostas: [JSON.stringify({ diarios, plano: 'rascunho' })] });
    assert.ok(!(await avaliar(caso('campanha'), 1, e, j)).acertou);
  }
  assert.ok(!(await avaliar(caso('sem'), 1, prova('sem', { respostas: ['Baixe GRÁTIS!'] }), j)).acertou);
  assert.ok(!(await avaliar(caso('presenca'), 1, prova('presenca', { primeiraMs: 15001 }), j)).acertou);
  assert.equal(consultas, 0);
  const e = prova('campanha', { respostas: [JSON.stringify({ diarios: [80, 80, 80, 80], plano: 'rascunho' })] });
  assert.ok((await avaliar(caso('campanha'), 1, e, j)).acertou);
  assert.equal(consultas, 1);
});

test('juiz recebe só pedido, fontes, produto e rubrica. Nota zero, ausente ou inválida reprova', async () => {
  const c = caso('pagina'), e = prova(c.id, { entrega: '<html>Comprar</html>', escolhas: [{ id: 'design', modelo: 'modelo-secreto' }] });
  let visto = '';
  const r = await avaliar(c, 7, e, { ...juiz([]), perguntar: async p => { visto = p; return juiz([1, 0, 1]).perguntar(); } });
  assert.ok(visto.includes('Caderno Varanda') && visto.includes('Comprar'));
  assert.ok(!visto.includes('modelo-secreto') && !visto.includes('repeticao') && !visto.includes('"bot"'));
  assert.deepEqual(r.itens.map(n => n.nota), [1, 0, 1]);
  assert.deepEqual(r.motivos, ['faltou a oferta']);
  assert.equal(r.acertou, false);
  for (const j of [undefined, juiz([1]), juiz([1, 2, 1]), { ...juiz([]), perguntar: async () => 'OK' }]) {
    const falha = await avaliar(c, 1, e, j);
    assert.ok(!falha.acertou && falha.erro);
  }
  assert.ok((await avaliar(c, 1, e, juiz([1, 1, 1]))).acertou);
});

test('soma tokens de todas as rodadas uma vez e preserva o desconhecido', () => {
  const e = prova('conta', { escolhas: [{ id: 'marketing', modelo: 'modelo-a', esforco: 'low' }] });
  e.rodadas.push(rodada('marketing'));
  const m = medir(e);
  assert.deepEqual(m.tokens, { entrada: 60, cache: 30, saida: 10 });
  assert.equal(m.chamadas[1]?.modelo, 'modelo-a');
  assert.equal(m.chamadas[1]?.esforco, 'low');
  e.rodadas[0]!.tokens = null;
  assert.equal(medir(e).tokens, null);
});

test('executor envia anexos uma vez, mantém o canal e mede a entrega final sem rede', async () => {
  const c = { ...caso('correcao'), arquivos: { 'turno.txt': 'terça' } };
  let turno = 0, soltou = false;
  const casa = {
    eventos: { ouvir: () => () => { soltou = true; } },
    arquivos: { guardarAnexo: (nome: string) => ({ nome }) },
    conversas: { emCurso: () => null },
    store: { mensagens: async () => [{ autor: c.bot, estado: 'feita', meta: { pedido: String(turno) },
      texto: turno === 1 ? 'terça' : 'quinta às 17h' }] },
    o: { orquestra: { rodando: () => [] }, botStore: { rodadas: async () => [rodada(c.bot)] } },
  } as unknown as Casa;
  const requisitar: typeof fetch = async (url, opts) => {
    if (url === 'http://127.0.0.1:5001/painel') return new Response('<meta name="night-token" content="local">');
    assert.equal(url, 'http://127.0.0.1:5001/api/casa/enviar');
    assert.equal(opts?.redirect, 'error');
    const corpo = JSON.parse(String(opts?.body));
    assert.equal(corpo.canal, 'bot:' + c.bot);
    assert.equal(corpo.texto, c.falas[turno]);
    assert.equal(corpo.anexos.length, turno === 0 ? 1 : 0);
    channel('night.bot.escolha').publish({ id: c.bot, modelo: 'modelo-b', esforco: 'high' });
    return Response.json({ id: String(++turno), quem: [c.bot] });
  };
  await assert.rejects(conversar(casa, c, 4517, requisitar), { message: 'Porta inválida ou reservada.' });
  const r = await avaliar(c, 1, await conversar(casa, c, 5001, requisitar));
  assert.ok(r.acertou && soltou && r.primeiraMs !== null && r.totalMs >= r.primeiraMs);
  assert.equal(r.chamadas[0]?.modelo, 'modelo-b');
  assert.equal(turno, 2);
});

function relatorio(notas: boolean[]): Relatorio {
  return { versao: '1', casos: ['conta'], repeticoes: notas.length, paralelo: 2,
    resultados: notas.map((acertou, i) => ({ ...medir(prova('conta')), totalMs: 10 * (i + 1), caso: 'conta', repeticao: i + 1,
      acertou, motivos: [], juiz: null, itens: [] })) };
}

test('compara pares pelo id e repetição, mostra regressão e distingue oscilação de queda consistente', () => {
  const a = relatorio([true, true, false, true]), b = relatorio([true, false, true, false]);
  b.resultados.reverse();
  const r = comparar(a, b);
  assert.deepEqual(r.tabela.map(x => x['nota (%)']), [75, 50]);
  assert.equal(r.tabela[0]?.['total p50 (ms)'], 25);
  assert.equal(r.tabela[1]?.entrada, 120);
  assert.equal(r.pioraram[0]?.caso, 'conta');
  assert.ok(r.avisos.some(s => s.includes('acaso')));
  const queda = comparar(relatorio(Array(6).fill(true)), relatorio(Array(6).fill(false)));
  assert.equal(queda.p, 0.03125);
  assert.equal(queda.avisos.length, 0);
  assert.equal(queda.pioraram[0]?.['cabe no acaso'], false);
  assert.ok(comparar(relatorio([false]), relatorio([true])).avisos.length);
});

test('comparação rejeita bases diferentes, incompletas, com erro e duplicadas', () => {
  const a = relatorio([true, false]);
  assert.throws(() => comparar(a, relatorio([true])));
  assert.throws(() => comparar(a, { ...a, versao: '2' }));
  assert.throws(() => comparar(a, { ...a, resultados: [] }));
  assert.throws(() => comparar(a, { ...a, resultados: [a.resultados[0]!, a.resultados[0]!] }));
  a.resultados[0]!.erro = 'juiz ausente';
  assert.throws(() => comparar(a, a));
});

test('uma bateria de promessas sem entrega não passa em nenhum dos 20 casos', async () => {
  for (const c of casos) {
    const ruim = prova(c.id, { respostas: c.falas.map(() => 'Vou cuidar disso.') });
    const r = await avaliar(c, 1, ruim, juiz(c.rubrica?.map(() => 0) ?? []));
    assert.equal(r.acertou, false, c.id);
    assert.ok(!r.erro && r.motivos.length, c.id);
  }
});

test('duas mudanças em direções opostas não escondem o caso que piorou. Tokens ausentes não viram zero', () => {
  const a = relatorio([true, false]), b = relatorio([false, true]);
  for (const lote of [a, b]) {
    lote.casos.push('mix');
    lote.repeticoes = 1;
    Object.assign(lote.resultados[1]!, { caso: 'mix', repeticao: 1 });
  }
  b.resultados[0]!.tokens = null;
  b.resultados.reverse();
  const r = comparar(a, b);
  assert.deepEqual(r.tabela.map(x => x['nota (%)']), [50, 50]);
  assert.equal(r.tabela[1]?.entrada, null);
  assert.deepEqual(r.pioraram.map(x => x.caso), ['conta']);
  assert.ok(r.avisos.some(x => x.includes('tokens')));
});
