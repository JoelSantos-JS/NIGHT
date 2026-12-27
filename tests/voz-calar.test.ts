import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VozAoVivo } from '../src/app/voz-ao-vivo.ts';
import { VozDireta } from '../src/app/voz-direta.ts';

const pausa = (ms = 0) => new Promise<void>((ok) => setTimeout(ok, ms));
const turno = (type: string, id: string, role = 'assistant') => ({ type, turn: { id, role } });

function montar() {
  const v = new VozAoVivo({
    pedir: async () => ({ texto: '' }),
    esperaInicioMs: 15,
    esperaMs: 5,
    criarCliente: () => new VozDireta({ abrirVoz: async (_sdp, _regra, voz) => ({ sdp: 'v=0 resposta', voz }) }),
  });
  const canal = () => v.canalDesde(0).map((c) => c.e);
  return { v, canal };
}

test('calar corta a fala que soa e joga fora as que esperavam; a fala seguinte funciona', async () => {
  const { v, canal } = montar();
  const { sessionId } = await v.iniciar('v=0');
  try {
    const primeira = v.dizer('primeira');
    const segunda = v.dizer('segunda');
    const terceira = v.dizer('terceira');
    await pausa();
    v.receberCanal(sessionId, [turno('turn.created', 'a')]);
    v.calar();
    assert.ok(canal().some((e) => e.type === 'som.cortar'), 'mandou a voz largar a fala');
    await Promise.all([primeira, segunda, terceira]);
    await pausa(30);
    assert.equal(canal().filter((e) => e.channel === 'speakable').length, 1, 'só a primeira chegou a ser dita; as da fila foram descartadas');
    const nova = v.dizer('depois do corte');
    await pausa();
    v.receberCanal(sessionId, [turno('turn.created', 'b'), turno('turn.done', 'b')]);
    assert.equal(await nova, true);
    assert.equal(canal().filter((e) => e.channel === 'speakable').length, 2);
  } finally { await v.pararTudo(); }
});

test('calar sem ninguém falando não manda nada ao canal', async () => {
  const { v, canal } = montar();
  await v.iniciar('v=0');
  try {
    v.calar();
    assert.ok(!canal().some((e) => e.type === 'som.cortar'));
  } finally { await v.pararTudo(); }
});
