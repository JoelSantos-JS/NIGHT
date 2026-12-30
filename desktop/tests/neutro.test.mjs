import assert from 'node:assert/strict';
import { test } from 'node:test';
import { neutro } from '../scripts/neutro.mjs';

test('os textos do pacote falam com o dono, em frase que continua certa', () => {
  assert.equal(neutro('Só com o OK do Joel. Peça ao Joel. Aprovado pelo Joel.'), 'Só com o OK do dono. Peça ao dono. Aprovado pelo dono.');
  assert.equal(neutro('Fale com Joel. Joel decide, e Joel pode mudar.'), 'Fale com o dono. O dono decide, e o dono pode mudar.');
  assert.equal(neutro("role === 'owner' ? 'Joel' : 'DarkLune'"), "role === 'owner' ? 'Dono' : 'DarkLune'");
  assert.equal(neutro("You are Joel's assistant"), "You are the owner's assistant");
  assert.equal(neutro('Joelma e joelho'), 'Joelma e joelho');
});
