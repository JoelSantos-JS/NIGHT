import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error a tela é JS puro
import { filtrarOfertas, lotesDeCartoes, nichosDe, primeiras } from '../src/app/tela/garimpo-filtro.js';

test('lotes de até 60 chaves cabem no GET mesmo com nome em outro alfabeto', () => {
  const chaves = Array.from({ length: 120 }, (_, i) => i < 60 ? String(i) : 'pagina:' + '語'.repeat(100) + i);
  const lotes = [...lotesDeCartoes(chaves)];
  assert.equal(lotes[0].length, 60);
  assert.deepEqual(lotes.flat(), chaves);
  for (const l of lotes) assert.ok(new URLSearchParams({ chaves: JSON.stringify(l) }).toString().length < 13000);
});

test('filtra antes das 60 e reserva lugar para cada país sem perder a ordem', () => {
  const br = Array.from({ length: 80 }, (_, id) => ({ id, paises: ['BR'], lingua: 'pt', brasileiro: false }));
  const it = { id: 80, paises: ['IT'], lingua: 'it', brasileiro: true };
  const es = { id: 81, paises: ['ES'], lingua: 'es', brasileiro: false };
  const todas = [...br, it, es];
  const l = primeiras(filtrarOfertas(todas));
  assert.equal(l.length, 60);
  assert.deepEqual(l, [...br.slice(0, 58), it, es]);
  assert.deepEqual(filtrarOfertas(todas, 'IT'), [it]);
  assert.deepEqual(filtrarOfertas(todas, '', 'es'), [es]);
  assert.deepEqual(filtrarOfertas(todas, '', '', true), [it]);
  assert.deepEqual(filtrarOfertas(todas, 'ES', 'es', true), []);
});

test('o nicho usa o nome inteiro e cruza país, língua e pista de brasileiro antes de limitar cada lista', () => {
  const base = { paises: ['BR'], lingua: 'pt', brasileiro: false, nicho: 'Couro', lista: 'principal' };
  const pequena = { ...base, paises: ['PT'], lista: 'nicho', brasileiro: true };
  const todas = [...Array.from({ length: 61 }, (_, id) => ({ ...base, id })), pequena, { ...pequena, nicho: 'Couro sintético' }];
  const couro = filtrarOfertas(todas, '', '', false, 'Couro');
  assert.equal(couro.length, 62);
  assert.deepEqual(filtrarOfertas(todas, 'PT', 'pt', true, 'Couro'), [pequena]);
  assert.deepEqual(filtrarOfertas(todas, 'PT', 'it', true, 'Couro'), []);
});

test('o gosto só desempata ofertas com a mesma nota', () => {
  const a = { nota: 6, gosto: 10 }, b = { nota: 9, gosto: 2 }, c = { nota: 9, gosto: 5 };
  assert.deepEqual(filtrarOfertas([a, b, c]), [c, b, a]);
});

test('procura literal nas ofertas lidas, inclusive no anúncio e nas letras enfeitadas', () => {
  const a = { paises: ['BR'], lingua: 'pt', nicho: 'Música', angulo: 'Tocar violão', titulo: '𝐏𝐚𝐠𝐮𝐞 1+1', nome: 'Lição', texto: 'Módulo extra', gancho: 'Sem afinação' };
  const b = { ...a, paises: ['PT'] };
  for (const termo of ['MUSICA', ' violao ', 'pague 1+1', 'licao', 'MÓDULO EXTRA', 'afinacao']) {
    assert.deepEqual(filtrarOfertas([a, b], 'BR', 'pt', false, 'Música', termo), [a], termo);
  }
  assert.deepEqual(filtrarOfertas([a], '', '', false, '', 'pague.*'), []);
});

test('ordena pelos cinco critérios sem confundir preço, dias ou anúncios ausentes com zero', () => {
  const a = { nota: 8, dias: 15, ativos: 32, preco: 37, gosto: 7 };
  const b = { nota: 6, dias: 60, ativos: 0, preco: 10, gosto: 9 };
  const c = { nota: 9, dias: null, ativos: null, preco: null, gosto: 5 };
  const todas = [a, b, c];
  const ordem = (o: string) => filtrarOfertas(todas, '', '', false, '', '', o);
  assert.deepEqual(ordem('nota'), [c, a, b]);
  assert.deepEqual(ordem('dias'), [b, a, c]);
  assert.deepEqual(ordem('ativos'), [a, b, c]);
  assert.deepEqual(ordem('preco'), [b, a, c]);
  assert.deepEqual(ordem('gosto'), [b, a, c]);
  assert.deepEqual(todas, [a, b, c]);
});

test('Menor preço agrupa por moeda, real primeiro e preço desconhecido no fim da moeda', () => {
  const real = { moeda: 'R$', preco: 20 }, euro = { moeda: '€', preco: 15 };
  const caros = { ...real, preco: 50 }, barato = { ...euro, preco: 5 }, sem = { ...real, preco: null };
  assert.deepEqual(filtrarOfertas([euro, sem, caros, real, barato], '', '', false, '', '', 'preco'), [real, caros, sem, barato, euro]);
});

test('conta os nichos de todas as ofertas e dá prioridade aos mais frequentes', () => {
  const todas = ['Costura', 'Áudio', '', 'Moldes', 'Moldes'].map(nicho => ({ nicho, noNicho: 8 }));
  assert.deepEqual(nichosDe(todas), [['Moldes', 2], ['Áudio', 1], ['Costura', 1]]);
});
