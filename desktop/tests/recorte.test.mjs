import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { receberRecorte } from '../../src/app/tela/recorte.js';
import { atalho, fonte, pixels, recortar, congelar } from '../lib/recorte.mjs';

test('segundo monitor à esquerda a 150%, arrasto invertido e limites', () => {
  const monitor = { id: 8, bounds: { x: -1280, y: -120, width: 1280, height: 720 }, scaleFactor: 1.5 };
  assert.equal(fonte([{ display_id: '1' }, { display_id: '8', id: 'certo' }], monitor).id, 'certo');
  assert.equal(fonte([{ display_id: '1' }], monitor), undefined);
  const foto = { width: 1920, height: 1080 };
  // Coordenadas do ponteiro relativas à janela, nunca à origem do monitor principal.
  assert.deepEqual(pixels({ x: 203, y: 110 }, { x: 101, y: 40 }, monitor.bounds, foto),
    { x: 152, y: 60, width: 153, height: 105 });
  assert.deepEqual(pixels({ x: 1272, y: 712 }, { x: 1340, y: 800 }, monitor.bounds, foto),
    { x: 1908, y: 1068, width: 12, height: 12 });
  assert.equal(pixels({ x: 0, y: 0 }, { x: 0, y: 4 }, monitor.bounds, foto), null);
  assert.equal(pixels({ x: 0, y: 0 }, { x: 1280, y: 720 }, monitor.bounds, foto), null);
});

test('só copia os pixels marcados, solta o quadro e para a captura antes de perguntar', async () => {
  const video = { play: async () => {}, videoWidth: 5, videoHeight: 4 };
  let parou = false;
  const stream = { getTracks: () => [{ stop() { parou = true; } }] };
  const tela = { getContext: () => ({ drawImage: v => assert.equal(v, video) }) };
  await congelar(tela, video, stream);
  assert.ok(parou);
  assert.equal(video.srcObject, null);
  assert.equal(tela.width, 5);
  let copia;
  const parte = { getContext: () => ({ drawImage: (t, ...args) => { assert.equal(t, tela); copia = args; } }) };
  recortar(tela, parte, { x: 2, y: 1, width: 2, height: 3 });
  assert.deepEqual(copia, [2, 1, 2, 3, 0, 0, 2, 3]);
  assert.deepEqual([parte.width, parte.height, tela.width, tela.height], [2, 3, 0, 0]);
  video.play = async () => { throw new Error('falhou'); };
  parou = false;
  await assert.rejects(congelar(tela, video, stream));
  assert.ok(parou);
});

test('atalho ocupado avisa, mantém o anterior e permite trocar', () => {
  const avisos = [], soltos = [];
  const atalhos = { register: t => t !== 'ocupado', unregister: t => soltos.push(t) };
  const trocar = atalho(atalhos, () => {}, t => avisos.push(t));
  assert.equal(trocar('primeiro'), 'primeiro');
  assert.equal(trocar('ocupado'), 'primeiro');
  assert.deepEqual(avisos, ['ocupado']);
  assert.deepEqual(soltos, []);
  assert.equal(trocar('livre'), 'livre');
  assert.deepEqual(soltos, ['primeiro']);
});

// Roda o mesmo código da janela, sem Electron. Cada pixel da tela falsa é o seu índice.
function janela(ligacao = false) {
  const elementos = {};
  const $ = s => elementos[s] ??= { style: {}, disabled: false, setAttribute() {}, focus() {}, hidden: ['form', 'article'].includes(s) };
  const foto = $('#foto'), parte = $('#parte');
  Object.assign(foto, { width: 10, height: 10, getBoundingClientRect: () => ({ width: 8, height: 8 }), setPointerCapture() {} });
  const enviados = [];
  parte.getContext = () => ({ drawImage(tela, x, y, w, h) {
    parte.bytes = new Uint8Array(w * h).map((_, i) => (y + Math.floor(i / w)) * tela.width + x + i % w);
  } });
  parte.toBlob = ok => ok(new Blob([parte.bytes]));
  $('#bot').add = o => { if (o.selected || !$('#bot').value) Object.assign($('#bot'), { value: o.value, selectedOptions: [o] }); };
  const estado = { bots: [['agenda', 'Agenda'], ['dr-night', 'Dr. Lune']], tema: 'claro', sessao: ligacao ? 'call' : null, frases: {} };
  const painel = receberRecorte(() => estado, async f => {
    enviados.push([...new Uint8Array(await f.arrayBuffer())]);
    return { arquivo: f.name };
  }, async (rota, dados) => { enviados.push({ rota, ...dados }); return { texto: 'Terça' }; });
  const window = { close() { window.fechou = true; }, recorte: {
    aoAbrir(fn) { window.abrir = fn; }, marcou() {}, perguntar: painel,
  } };
  const js = readFileSync(new URL('../telas/recorte.js', import.meta.url), 'utf8').replace(/^import .*$/m, '');
  let agora = 0;
  runInNewContext(js, { window, Date: { now: () => agora }, setInterval: fn => { window.avancar = ms => { agora += ms; fn(); }; }, clearInterval() {}, document: { querySelector: $, documentElement: { dataset: {} } }, pixels, recortar,
    innerWidth: 8, innerHeight: 8, Option: class { constructor(text, value, _, selected) { Object.assign(this, { text, value, selected }); } } });
  const evento = { preventDefault() {} };
  return { enviados, estado, window, $, async abrir() { window.abrir({ ...await painel(), x: 0, y: 0 }); },
    tecla: key => window.onkeydown({ ...evento, key }), enviar: () => $('form').onsubmit(evento),
    arrastar() {
      foto.onpointerdown({ isPrimary: true, pointerId: 1, clientX: 4, clientY: 4 });
      foto.onpointerup({ pointerId: 1, clientX: 2, clientY: 2 });
    } };
}

test('Esc antes ou depois de marcar não sobe nada', async () => {
  for (const depois of [false, true]) {
    const j = janela();
    await j.abrir();
    if (depois) j.arrastar();
    j.tecla('Escape');
    assert.equal(j.window.fechou, true);
    assert.equal(j.$('#foto').width, 0);
    assert.deepEqual(j.enviados, []);
  }
});

test('a 125%, só o pedaço vai como arquivo, uma vez, para Dr. Lune', async () => {
  const j = janela();
  await j.abrir();
  j.arrastar();
  assert.equal(j.$('#foto').width, 0);
  assert.deepEqual(j.enviados, []);
  j.$('#pergunta').value = 'Qual dia?';
  await Promise.all([j.enviar(), j.enviar()]);
  assert.deepEqual(j.enviados, [[33, 34, 43, 44], { rota: 'perguntar-recorte', texto: 'Qual dia?', bot: 'dr-night', sessao: null, anexos: [{ arquivo: 'recorte.png' }] }]);
  assert.equal(j.$('article').textContent, 'Terça');
});

test('teclado marca dois cantos e prioriza a ligação, mudança antes do Enter impede upload', async () => {
  for (const mudou of [true, false]) {
    const j = janela(true);
    await j.abrir();
    for (const tecla of ['Enter', 'ArrowRight', 'ArrowDown', 'Enter']) j.tecla(tecla);
    assert.ok(j.$('#bot').disabled);
    if (mudou) j.estado.sessao = 'outra';
    j.$('#pergunta').value = 'E aqui?';
    await j.enviar();
    if (mudou) { assert.deepEqual(j.enviados, []); assert.match(j.$('#aviso').textContent, /ligação mudou/); }
    else assert.equal(j.enviados[1].sessao, 'call');
  }
});

test('bandeja e atalho usam a mesma janela, só a janela local pode abrir o monitor e uma vez', async () => {
  const js = readFileSync(new URL('../lib/apontar.mjs', import.meta.url), 'utf8')
    .replace(/^import .*$/gm, '').replace('export ', '').replace('import.meta.dirname', "'.'");
  const bounds = { x: -1280, y: 0, width: 1280, height: 720 };
  const monitor = { id: 2, bounds, workArea: bounds, scaleFactor: 1.5 };
  const mouse = { x: -800, y: 54 };
  let capturar, abrir, perguntar, iniciou, visivel, ultima, consultas = 0;
  const wc = Object.assign(new EventEmitter(), {
    mainFrame: {}, setWindowOpenHandler() {},
    ipc: Object.assign(new EventEmitter(), { handle(_, fn) { perguntar = fn; } }),
    send(_, info) { iniciou = info; },
    async executeJavaScript(codigo) {
      assert.equal(codigo, 'congelarMonitor(1920,1080)');
      const pedir = frame => new Promise(ok => capturar({ frame }, ok));
      assert.equal((await pedir({})).video, undefined);
      assert.equal((await pedir(wc.mainFrame)).video.display_id, '2');
      assert.equal((await pedir(wc.mainFrame)).video, undefined);
    },
  });
  let destruida = false, cancelou;
  class BrowserWindow extends EventEmitter {
    destroy() { destruida = true; this.emit('closed'); }
    webContents = wc;
    loadFile() { return Promise.resolve(); }
    setBounds(b) { ultima = b; }
    isDestroyed() { return destruida; }
    setOpacity(n) { visivel = n; }
    show() {}
    focus() {}
  }
  const painel = Object.assign(new EventEmitter(), { ipc: new EventEmitter(), isDestroyed: () => false, send(_, retorno, dados) {
    if (dados?.cancelar) { cancelou = retorno; return; }
    if (dados?.pendente) return;
    this.ipc.emit(retorno, {}, dados ? { texto: 'Feito' } : { bots: [['dr-night', 'Dr. Lune']], frases: {} });
  } });
  const apontar = runInNewContext(js + '\n apontar', {
    BrowserWindow, atalho, fonte, path, app: new EventEmitter(), setTimeout: (fn, ms) => setTimeout(fn, ms).unref(), clearTimeout, lerAjustes: () => ({}),
    session: { fromPartition: () => ({ setDisplayMediaRequestHandler(fn) { capturar = fn; } }) },
    screen: { getCursorScreenPoint: () => mouse, getDisplayNearestPoint: p => p === mouse && monitor },
    globalShortcut: { register(_, fn) { abrir = fn; return true; } },
    desktopCapturer: { async getSources(o) {
      consultas++;
      assert.equal(o.thumbnailSize.width, 0);
      return [{ display_id: '1' }, { display_id: '2' }];
    } },
  });
  const { menu } = apontar(Object.assign(new EventEmitter(), { webContents: painel, isDestroyed: () => true }), '', () => {}, () => '');
  assert.equal(menu()[0].click, abrir);
  assert.equal(consultas, 0);
  await abrir();
  assert.equal(consultas, 1);
  assert.equal(ultima, bounds);
  assert.equal(visivel, 1);
  assert.equal(iniciou.x, 480);
  assert.ok((await perguntar({}, {})).erro);
  wc.ipc.emit('marcou', {}, 1200, 700);
  assert.ok(ultima.x + ultima.width <= 0 && ultima.y + ultima.height <= 720);
  assert.equal((await perguntar({}, {})).texto, 'Feito');
  const leitura = perguntar({}, { pendente: true });
  await abrir();
  assert.equal(destruida, true);
  assert.equal(cancelou, 'recorte-3');
  await leitura;
  assert.equal(painel.ipc.listenerCount(cancelou), 0);
});

test('a pergunta mostra o tempo e Cancelar fecha a caixa', async () => {
  const j = janela();
  await j.abrir();
  j.arrastar();
  j.$('#pergunta').value = 'Qual dia?';
  const leitura = j.enviar();
  assert.match(j.$('#aviso').textContent, /Perguntando.*0 s/);
  j.window.avancar(7000);
  assert.match(j.$('#aviso').textContent, /Perguntando.*7 s/);
  assert.equal(j.$('#mandar').textContent, 'Cancelar');
  assert.equal(j.$('#mandar').disabled, false);
  j.$('#mandar').onclick();
  assert.equal(j.window.fechou, true);
  await leitura;
});

test('o pedido de cancelamento só interrompe o envio do recorte correspondente', async () => {
  let sinal, terminar;
  const espera = new Promise(ok => { terminar = ok; });
  const painel = receberRecorte(() => ({ bots: [['agenda', 'Agenda']] }), async () => ({}),
    async (_rota, _dados, s) => { sinal = s; await espera; return { texto: 'ok' }; });
  const leitura = painel({ png: new Uint8Array(1) }, 'a');
  await painel({ cancelar: true }, 'b');
  assert.equal(sinal?.aborted, false);
  await painel({ cancelar: true }, 'a');
  assert.equal(sinal.aborted, true);
  terminar();
  await leitura;
});
