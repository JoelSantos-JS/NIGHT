import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ofertas, PADRAO } from '../src/garimpo/nota.ts';
import { paraAbrir } from '../src/garimpo/garimpo.ts';
import { marcar, temNumero } from '../src/garimpo/palavras.ts';
import { fraseInteira } from '../src/garimpo/fora.ts';
import { rubrica } from '../src/garimpo/rubrica.ts';
import type { Anuncio } from '../src/garimpo/ler.ts';

const hoje = Date.UTC(2026, 11, 29);
const ad = (id: string, m: Partial<Anuncio> = {}): Anuncio => ({
  id, paginaId: id, pagina: 'Serralheria Metal Forte', curtidas: null, inicio: hoje - 293 * 864e5, variacoes: 3,
  titulo: 'Pack de projetos', texto: 'Projetos prontos por R$ 10', link: `https://${id}.example/`, dominio: id + '.example',
  img: '', video: false, termos: ['projetos'], rodada: true, ...m,
});

test('página 5, todas as viradas de faixa. O 80 repetido vale 2 como no Radar', () => {
  const casos = [
    [[1, 0], [10, 0], [11, 1], [30, 1], [31, 2], [80, 2], [81, 3]],
    [[0, 0], [6, 0], [7, 1], [30, 1], [31, 2]],
    [[1, 0], [2, 1], [3, 1], [4, 2], [5, 2]],
    [[36.99, 0], [37, 1], [67, 1], [67.01, 2]],
  ] as const;
  casos.forEach((faixa, i) => {
    for (const [v, esperado] of faixa) {
      const conta = rubrica(Math.floor(v), true, Math.floor(v), Math.floor(v) || 1, v || null, 'R$', false, true).conta;
      assert.equal(conta[i]!.pontos, esperado, conta[i]!.criterio + ' ' + v);
    }
  });
  const r = rubrica(94, true, 41, 3, 97, 'R$', true, true);
  assert.deepEqual(r.conta.map(c => [c.criterio, c.de]), [['anuncios', 3], ['dias', 2], ['nicho', 2], ['preco', 2], ['pdf', 1]]);
  assert.equal(r.justificativa, '3+2+1+2+1 = 9. 94 anúncios ativos, 41 dias no ar, 3 anunciantes no nicho, origem R$ 97, entregável em PDF.');
  assert.equal(rubrica(94, true, 41, 5, 97, 'R$', true, true).nota, 10);
  assert.equal(rubrica(94, true, 41, 5, 97, 'R$', false, true).nota, 9);
  assert.equal(rubrica(94, true, 41, 5, 97, 'R$', true, false).lista, 'resto');
});

test('Serralheria com 293 dias, 3 variações e R$ 10 aparece em nicho. Dados ausentes não ganham números', () => {
  const [o] = ofertas([ad('metal')], { ...PADRAO, tipos: ['fisico'], regua: 'firme' }, {}, hoje);
  assert.deepEqual([o!.lista, o!.passou, o!.nota, o!.dias, o!.variacoes, o!.preco, o!.serve], ['nicho', true, 3, 293, 3, 10, null]);
  assert.deepEqual(o!.conta.map(c => c.pontos), [0, 2, 0, 0, 1]);
  const [sem] = ofertas([ad('quiz', { inicio: null, titulo: 'Curso', texto: '' })], PADRAO, {}, hoje);
  assert.equal(sem!.lista, 'resto');
  assert.match(sem!.justificativa, /pelo menos 1 anúncio ativo/);
  for (const c of sem!.conta.slice(1)) assert.deepEqual([c.texto, c.pontos], ['não visível', 0]);
});

test('o nicho conta anunciantes distintos. A lista principal precede nicho e resto, inclusive no limite de 6', () => {
  const anuncios = [ad('a'), ad('b', { paginaId: 'a' }), ad('c', { inicio: hoje - 30 * 864e5 }), ad('d')];
  const marcas = Object.fromEntries(['a', 'b', 'c', 'd'].map(id => [id + '.example', { serve: id !== 'd', nicho: id === 'a' ? 'Metal' : 'metal', expert: true }]));
  const l = ofertas(anuncios, PADRAO, {}, hoje, { marcas, totais: { 'BR|a': { total: 31, em: hoje }, 'BR|d': { total: 99, em: hoje } } });
  assert.ok(l.every(o => o.noNicho === 3 && o.expert));
  assert.deepEqual(l.map(o => [o.lista, o.nota]), [['nicho', 4], ['nicho', 4], ['resto', 7], ['resto', 3]]); // dois sites na mesma página: o total não é de nenhum
  const um = ofertas(anuncios.filter(a => a.id !== 'b'), PADRAO, {}, hoje, { marcas, totais: { 'BR|a': { total: 81, em: hoje } } });
  assert.deepEqual([um[0]!.lista, um[0]!.nota, um[0]!.ativos], ['principal', 7, 81]);
  const sem = ofertas(anuncios, PADRAO, {}, hoje, { marcas });
  assert.deepEqual(sem.map(o => o.lista), ['nicho', 'nicho', 'resto', 'resto']);
});

test('fotos primeiro do que serve, depois da rodada, com link de venda e 7 dias. A marca manda, inclusive se o palpite errou', () => {
  const anuncios = ['wa.me', 'api.whatsapp.com', 'm.facebook.com', 'instagram.com', 'fb.me'].map((host, i) => ad(String(i), { link: 'https://' + host }));
  anuncios.push(ad('antiga', { rodada: false }), ad('sem', { link: '' }), ad('loja'), ad('foto'), ad('cedo', { inicio: hoje - 6 * 864e5 }),
    ad('curso', { titulo: '', texto: 'Frete grátis', inicio: hoje - 7 * 864e5 }), ad('mais', { variacoes: 5 }), ad('menos'));
  const l = ofertas(anuncios, PADRAO, { 'foto.example': { texto: '', final: '', preco: null, recorrente: false, foto: 'f'.repeat(64) } }, hoje,
    { marcas: { 'loja.example': { serve: false }, 'curso.example': { serve: true } } });
  assert.deepEqual(paraAbrir(l).map(o => o.anuncioId), ['curso', 'mais', 'menos', 'antiga']);
});

test('o preço que a IA leu vale mais que o palpite, se o número está escrito. Faturamento não vira preço', () => {
  const a = ad('ebook', { texto: 'Fature R$ 3.000 por mês com este e-book. Só R$ 19,90' });
  const x = { anuncios: [a], paginas: {}, lidos: {}, palavras: {}, vistas: [] } as any;
  const ver = () => ofertas([a], PADRAO, {}, hoje, x)[0]!;
  const marcar1 = (preco: unknown) => marcar(x, [ver()], [{ oferta: 'ebook.example', serve: true, preco }]);
  marcar1(19.9); assert.equal(ver().preco, 19.9);
  marcar1(47); assert.equal(ver().preco, 19.9);
  marcar1(null); assert.equal(ver().preco, null);
  const paginas = { [`BR|${a.link}`]: { texto: 'Por R$ 37', final: '', preco: 37, recorrente: false } };
  const comPagina = () => ofertas([a], PADRAO, paginas, hoje, x)[0]!.preco;
  assert.equal(comPagina(), 37);
  x.marcas['ebook.example'].pagina = 'texto'; assert.equal(comPagina(), null);
  for (const [t, n] of [['R$ 3.000', 3000], ['R$ 1.234,50', 1234.5], ['por 47.', 47], ['19.90', 19.9]] as const) assert.ok(temNumero(t, n), t);
  assert.equal(temNumero('R$ 147', 47), false);
});

test('fora do Brasil o preço vale pelo que custa em real, e a frase de venda se procura inteira', () => {
  const pontos = (n: number, m: string) => rubrica(94, true, 41, 5, n, m, true, true).conta[3]!;
  assert.equal(pontos(27, 'R$').pontos, 0);
  assert.equal(pontos(27, '$').pontos, 2);
  assert.equal(pontos(7, '€').pontos, 1);
  assert.equal(pontos(199, 'MXN').pontos, 1);
  assert.match(pontos(27, '$').texto, /\$ 27$/);
  assert.ok(fraseInteira('US', '7 day guarantee'));
  assert.ok(!fraseInteira('US', 'printable'));
  assert.ok(!fraseInteira('US', 'crochet patterns'));
});
