import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error a tela é JS puro
import { filtrarOfertas } from '../src/app/tela/garimpo-filtro.js';

test('filtra antes das 60 e reserva lugar para cada país sem perder a ordem', () => {
  const br = Array.from({ length: 80 }, (_, id) => ({ id, paises: ['BR'], lingua: 'pt', brasileiro: false }));
  const it = { id: 80, paises: ['IT'], lingua: 'it', brasileiro: true };
  const es = { id: 81, paises: ['ES'], lingua: 'es', brasileiro: false };
  const todas = [...br, it, es];
  const l = filtrarOfertas(todas);
  assert.equal(l.length, 60);
  assert.deepEqual(l, [...br.slice(0, 58), it, es]);
  assert.deepEqual(filtrarOfertas(todas, 'IT'), [it]);
  assert.deepEqual(filtrarOfertas(todas, '', 'es'), [es]);
  assert.deepEqual(filtrarOfertas(todas, '', '', true), [it]);
  assert.deepEqual(filtrarOfertas(todas, 'ES', 'es', true), []);
});
