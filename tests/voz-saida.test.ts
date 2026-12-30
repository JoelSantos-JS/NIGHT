import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

test('clique após bloqueio retoma as vozes na mesma ligação e preserva quem pode falar', async () => {
  const js = readFileSync('src/app/tela/voz.js', 'utf8');
  const pagina = new EventTarget();
  const avisos: string[] = [];
  let gesto = false;
  const { V, aoSom } = runInNewContext(
    js.slice(js.indexOf('const V ='), js.indexOf('const esperarIce')) +
    '\n({ V, aoSom })', {
      addEventListener: pagina.addEventListener.bind(pagina),
      document: { body: { append() {} } }, escutarTom() {},
      recado: (texto: string) => avisos.push(texto),
    });
  const audio = () => ({
    paused: true, muted: false,
    async play() {
      if (!gesto) throw new DOMException('autoplay', 'NotAllowedError');
      this.paused = false;
    },
  });
  const outra = { audio: audio(), sessao: 'b' };
  const pc = {};
  Object.assign(V, { pc, ligada: true, direta: true, sessao: 'a', som: 'a', audio: audio(), falantes: { outra } });
  const stream = {};
  aoSom(V, stream);
  aoSom(outra, {});
  await new Promise<void>(resolve => setImmediate(resolve));
  gesto = true;
  pagina.dispatchEvent(new Event('click'));
  assert.equal(V.audio.paused, false);
  assert.equal(outra.audio.paused, false);
  assert.equal(V.audio.muted, false);
  assert.equal(outra.audio.muted, true);
  assert.equal(V.pc, pc);
  assert.equal(V.audio.srcObject, stream);
  assert.ok(avisos.length);
});
