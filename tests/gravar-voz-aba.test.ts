import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { runInNewContext } from 'node:vm';
import { setImmediate as passar } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { ligarPeloNavegador } from '../src/casa/gravar-voz.ts';

// Executa a própria função passada ao Playwright. Só o relógio da aba avança a cada consulta.
function simular(t: TestContext, falha: string) {
  let agora = 0, fechou = 0;
  const montou = Promise.withResolvers<void>();
  const faixa = { readyState: 'live', onended: null as null | (() => void) };
  // Tempos medidos na voz real: a última palavra sai uns 0,5 s antes do som acabar e o end_ms sobra uns 2 s.
  const turn = { role: 'assistant', transcript: 'Oi', start_ms: 600, end_ms: 4600 };
  const canal = { readyState: 'open', onmessage: (_: { data: string }) => {}, send() {
    canal.onmessage({ data: JSON.stringify({ type: 'turn.created', turn }) });
  } };
  class Gravador {
    state = 'inactive';
    ondataavailable?: (e: { data: Blob }) => void;
    onstop?: () => void;
    onerror?: () => void;
    start() {
      this.state = 'recording';
      if (falha === 'erro') this.onerror?.();
      if (falha === 'espontânea') this.stop();
    }
    stop() {
      if (this.state === 'inactive') return;
      this.state = 'inactive';
      this.ondataavailable?.({ data: new Blob(['som']) });
      if (falha === 'durante stop') faixa.onended?.();
      if (falha !== 'sem stop') this.onstop?.();
    }
  }
  const janela = {};
  const pagina = {
    route() {}, goto() {}, exposeFunction(nome: string, f: Function) { Object.assign(janela, { [nome]: f }); },
    evaluate(f: Function | string, args: object) {
      if (typeof f === 'string') return;
      montou.resolve();
      if (falha === 'travou') return new Promise(() => {});
      return runInNewContext('(' + f + ')(args)', {
        args, window: janela, Blob, btoa, __name: (f: Function) => f, performance: { now: () => agora },
        setTimeout: (f: () => void, ms: number) => {
          agora += ms;
          const texto = agora === 1520 ? 'Oi' : agora === 2400 ? '\n\n' : '';
          if (texto) canal.onmessage({ data: JSON.stringify({ type: 'output_transcript.added', item: { text: texto } }) });
          if (agora === 1600) canal.onmessage({ data: JSON.stringify({ type: 'turn.done', turn }) });
          if (agora === 600) {
            if (falha === 'sessão') canal.onmessage({ data: '{"type":"session.closed"}' });
            if (falha === 'faixa') { faixa.readyState = 'ended'; faixa.onended?.(); }
          }
          queueMicrotask(f);
        },
        MediaRecorder: Gravador, Audio: class { async play() {} },
        RTCPeerConnection: class {
          iceGatheringState = 'complete'; localDescription = { sdp: 'oferta' };
          ontrack!: (e: object) => void;
          addTrack() {} createDataChannel() { return canal; } createOffer() {} setLocalDescription() {}
          setRemoteDescription() { this.ontrack({ streams: [{}], track: faixa }); } close() {}
        },
        AudioContext: class {
          resume() {} close() {} createGain() { return { gain: {} }; }
          createOscillator() { return { start() {}, connect: () => ({ connect() {} }) }; }
          createMediaStreamDestination() { return { stream: { getAudioTracks: () => [{}] } }; }
          createMediaStreamSource() { return { connect() {} }; }
          createAnalyser() { return { getFloatTimeDomainData(onda: Float32Array) {
            onda[0] = falha !== 'mudo' && agora < (falha === 'corte' ? 400 : 2000) ? 1 : 0;
          } }; }
        },
      });
    },
  };
  t.mock.method(chromium, 'launch', async () => ({ newPage: async () => pagina, close: async () => { fechou++; } }));
  const ligar = ligarPeloNavegador(() => 'simulado');
  const controle = new AbortController();
  return { controle, montou: montou.promise, get fechou() { return fechou; }, gravar: () => ligar(async () => 'resposta', ['fala'], 6000, controle.signal) };
}

for (const [falha, motivo] of Object.entries({
  'sessão': /ligação fechou/, 'faixa': /faixa/, 'durante stop': /faixa/, 'corte': /som acabou/,
  'erro': /falha no gravador/, 'espontânea': /parou sozinho/, 'sem stop': /tempo/, 'travou': /tempo/,
  'mudo': /som acabou/, 'nenhuma': null,
})) {
  test('aba do gravador, falha simulada = ' + falha, async t => {
    const aba = simular(t, falha);
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const captura = aba.gravar().catch((e: Error) => ({ erro: e.message, som: '' }));
    // O navegador é carregado de verdade: espere a aba existir. O relógio só anda no que depende do prazo.
    await aba.montou;
    for (let i = 0; i < 20; i++) await passar();
    if (falha === 'sem stop' || falha === 'travou') t.mock.timers.tick(6001);
    const r = await captura;
    assert.equal(aba.fechou, 1);
    if (!motivo) assert.equal(r.som, btoa('som'));
    else { assert.match(r.erro ?? '', motivo); assert.equal(r.som, ''); }
  });
}

test('cancelar fecha a aba pendente sem esperar o prazo', async t => {
  const aba = simular(t, 'travou');
  const captura = assert.rejects(aba.gravar(), /conta mudou/);
  await passar();
  aba.controle.abort(new Error('conta mudou'));
  await captura;
  assert.equal(aba.fechou, 1);
});
