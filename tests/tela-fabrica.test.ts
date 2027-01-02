import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error a tela é JS puro
import { ETAPAS, gasto, grupos, lua, minutos, nota } from '../src/app/tela/fabrica.js';
import { ETAPAS as DO_SERVIDOR } from '../src/fabrica/fila.ts';

test('a tela e o servidor contam as mesmas etapas', () => assert.deepEqual(ETAPAS, [...DO_SERVIDOR]));

test('cada vídeo aparece em um bloco só, e o que dá para assistir vem antes do que travou', () => {
  const v = (id: string, estado: string, arquivo?: string) => ({ id, estado, arquivo });
  const g = grupos([v('a', 'falhou'), v('b', 'esperando', 'x.mp4'), v('c', 'fazendo'), v('d', 'fila'), v('e', 'pausado'), v('f', 'pronto')]);
  const ids = (l: { id: string }[]) => l.map(x => x.id);
  assert.deepEqual([ids(g.pede), ids(g.anda), ids(g.fila), ids(g.prontos)], [['b', 'a'], ['c'], ['d', 'e'], ['f']]);
});

test('a lua enche com as etapas: nova, metade e cheia', () => {
  assert.equal(lua('ideia'), '');
  assert.match(lua('voz'), /A 0\.00 9/);
  assert.match(lua('pronto'), /Z$/);
  assert.equal(new Set(ETAPAS.map(lua)).size, ETAPAS.length);
});

test('nota, duração e tempo gasto', () => {
  assert.deepEqual([nota(12.4), nota(31), nota(undefined), minutos(48), minutos(125), minutos(120), gasto({ voz: 7, animacao: 60 })], ['12,4x', '31x', '', '48 s', '2 min 5 s', '2 min', 67]);
});
