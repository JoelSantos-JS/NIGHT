import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import { runInNewContext } from 'node:vm';

const ciclo = () => new Promise<void>(ok => setImmediate(ok));
const fonte = (nome: string) => readFileSync('src/app/tela/' + nome + '.js', 'utf8').replace(/^import .*$/gm, '').replaceAll('export ', '');

function painel(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  const voz = fonte('voz'), conversa = fonte('conversa');
  const avisos: string[] = [], enviados: any[] = [], arquivos: File[] = [];
  const elementos: any[] = [], falha = { enviar: false, subir: false };
  const h = (tag: string, props: any, ...filhos: any[]) => {
    const e = { tag, filhos, style: {}, dataset: {}, addEventListener() {}, replaceWith() {}, pause() {}, focus() {}, remove() { this.removido = true; }, ...props };
    elementos.push(e);
    return e;
  };
  const botao = (nome: string) => elementos.findLast(e => e.filhos.includes(nome) && e.tag.startsWith('button'));
  const mic = { enabled: true, parou: false, stop() { this.parou = true; }, clone() { return { ...this }; } };
  const outro = mic.clone(), som = mic.clone();
  const stream = { getAudioTracks: () => [mic] };
  const navegador = { mediaDevices: { getUserMedia: async () => stream } };
  let atual: any;
  class Gravador {
    static isTypeSupported() { return true; }
    state = 'inactive';
    constructor(readonly s: any) { atual = this; }
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      queueMicrotask(() => {
        (this as any).ondataavailable({ data: new Blob(['minha voz']) });
        (this as any).onstop();
      });
    }
  }
  const api = runInNewContext(fonte('recado') + voz.slice(voz.indexOf('const V ='), voz.indexOf('function faixa()')) +
    voz.slice(voz.indexOf('function reconectar('), voz.indexOf('async function refazer(')) +
    conversa.slice(conversa.indexOf('function painel('), conversa.indexOf('async function conversa(')) +
    '\n({ V, microfones, gravarNaLigacao, reconectar, compositor, gravando, painel })', {
    navigator: navegador, MediaRecorder: Gravador, MediaStream: class { constructor(readonly faixas: any[]) {} },
    addEventListener() {}, queueMicrotask, setTimeout, setInterval, clearInterval, clearTimeout, Date, File, URL, AbortController,
    crypto, h, icone() {}, faixa() {}, refazer() {}, recado: (s: string) => avisos.push(s),
    subir: async (a: File) => { arquivos.push(a); if (falha.subir) throw Error('upload'); return { arquivo: a.name }; },
    fazer: async (_: string, d: any) => { enviados.push(d); if (falha.enviar) throw Error('rede'); return { id: d.idPedido }; },
    ler: async () => { throw Error('lista'); }, document: { addEventListener() {} }, juntar() {}, app: { resumo: {} },
    matchMedia: () => ({ matches: true }), window: {}, rascunhos: new Map(),
    trocar() {}, requestAnimationFrame() {}, $: () => ({ append() {}, addEventListener() {}, removeEventListener() {} }),
  });
  Object.assign(api.V, { ligada: true, conversa: 'grupo:um', livre: true, lead: 'a', palavra: 'a', mic: stream,
    falantes: { b: { silencio: outro } }, audio: { srcObject: { getAudioTracks: () => [som] }, volume: 1 } });
  return { ...api, mic, outro, som, botao, enviados, arquivos, avisos, navegador, gravador: () => atual, elementos, falha };
}

for (const fim of ['Terminar', 'Cancelar']) test('microfone exclusivo e volta para quem está com a palavra após ' + fim, async t => {
  const p = painel(t);
  p.gravarNaLigacao('Grave um áudio para Ana');
  await ciclo();
  const copia = p.gravador().s.faixas[0];
  assert.notEqual(copia, p.mic);
  assert.ok(copia.enabled);
  assert.ok(!p.mic.enabled && !p.outro.enabled && !p.som.enabled);
  p.V.palavra = 'b';
  p.microfones();
  assert.ok(!p.mic.enabled && !p.outro.enabled);
  p.botao(fim).onclick();
  await ciclo();
  assert.ok(copia.parou && !p.mic.parou && !p.mic.enabled && p.outro.enabled && p.som.enabled);
  assert.equal(p.V.audio.volume, 1);
  assert.equal(p.gravando(), false);
  if (fim !== 'Terminar') return assert.equal(p.arquivos.length, 0);
  assert.equal(await p.arquivos[0].text(), 'minha voz');
  assert.equal(p.enviados[0].canal, 'grupo:um');
  assert.equal(p.enviados[0].texto, 'Grave um áudio para Ana');
  assert.equal(p.enviados[0].anexos[0].arquivo, 'recado.weba');
});

test('perder eventos não interrompe a gravação, perder áudio deixa a ligação muda', async t => {
  const p = painel(t);
  p.gravarNaLigacao(); await ciclo();
  p.reconectar('eventos');
  assert.ok(p.gravando() && !p.mic.enabled && !p.outro.enabled);
  p.reconectar('failed'); await ciclo();
  assert.ok(!p.gravando() && p.V.mudo && !p.mic.enabled && !p.outro.enabled);
  assert.match(p.avisos[0], /microfone/);
  p.V.mudo = false; p.microfones();
  assert.ok(p.mic.enabled);
});

for (const origem of ['ligação', 'caixa']) test(origem + ' guarda áudio, destino e pedido até a confirmação', async t => {
  const p = painel(t);
  p.V.pequena = true;
  p.falha.subir = true;
  p.falha.enviar = true;
  if (origem === 'ligação') p.gravarNaLigacao('Pedido');
  else {
    p.painel({}, { id: 'bot:outro' }, 'fio');
    p.elementos.find((e: any) => e.tag === 'textarea').value = 'Pedido';
    p.botao('Gravar recado').onclick();
    assert.ok(p.V.pequena);
  }
  await ciclo();
  assert.ok(!p.mic.enabled && !p.outro.enabled);
  p.botao('Terminar').onclick(); await ciclo();
  if (origem === 'caixa') await p.elementos.find((e: any) => e.tag === 'form.escreve').onsubmit({ preventDefault() {} });
  assert.ok(p.botao('Tentar de novo') && p.botao('Descartar'));
  p.falha.subir = false;
  p.botao('Tentar de novo').onclick(); await ciclo();
  const [d] = p.enviados;
  assert.ok(d.idPedido);
  assert.equal(d.texto, 'Pedido');
  assert.equal(d.canal, origem === 'ligação' ? 'grupo:um' : 'bot:outro');
  if (origem === 'caixa') assert.equal(d.fio, 'fio');
  p.falha.enviar = false;
  p.botao('Tentar de novo').onclick(); await ciclo();
  assert.deepEqual(p.enviados, [d, d]);
  assert.equal(p.arquivos.length, 2);
  assert.equal(await p.arquivos.at(-1).text(), 'minha voz');
});

test('falha ao atualizar a lista não devolve o envio aceito', async t => {
  const p = painel(t);
  p.V.ligada = false;
  p.painel({}, { id: 'bot:um' }, 'fio');
  p.botao('Gravar recado').onclick(); await ciclo();
  p.botao('Terminar').onclick(); await ciclo();
  const enviar = () => p.elementos.find((e: any) => e.tag === 'form.escreve').onsubmit({ preventDefault() {} });
  await enviar(); await enviar();
  assert.equal(p.enviados.length, 1);
  assert.ok(p.elementos.filter((e: any) => e.tag === 'div.recado').every((e: any) => e.removido));
});

test('resposta sem o id do recado não confirma o envio', async () => {
  const js = fonte('nucleo');
  const fazer = runInNewContext(js.slice(js.indexOf('const pedir ='), js.indexOf('/** Recado curto')) + '\nfazer',
    { TOKEN: '', fetch: async () => new Response('') });
  await assert.rejects(fazer('enviar', { idPedido: crypto.randomUUID() }), /não respondeu direito/);
});

test('a gravação não enviada volta ao reabrir a mesma caixa e pode ser descartada', async t => {
  const p = painel(t);
  p.V.ligada = false;
  const abrir = (fio: string) => p.compositor({ id: 'teste' }, fio, (d: unknown) => p.enviados.push(d));
  const caixa = abrir('fio');
  p.botao('Gravar recado').onclick(); await ciclo();
  p.botao('Terminar').onclick(); await ciclo();
  const descartar = p.botao('Descartar');
  caixa.sair();
  abrir('outro').sair();
  assert.equal(p.botao('Descartar'), descartar);
  const deVolta = abrir('fio');
  assert.notEqual(p.botao('Descartar'), descartar);
  p.botao('Descartar').onclick();
  await deVolta.e.onsubmit({ preventDefault() {} });
  assert.equal(p.enviados.length, 0);
});

test('voltar à caixa durante o envio não cria outro pedido', async t => {
  const p = painel(t);
  p.V.ligada = false;
  const abrir = () => p.compositor({ id: 'teste' }, 'fio', (d: unknown) => p.enviados.push(d));
  const enviar = (caixa: any) => caixa.e.onsubmit({ preventDefault() {} });
  const caixa = abrir();
  p.botao('Gravar recado').onclick(); await ciclo();
  p.botao('Terminar').onclick(); await ciclo();
  const pedido = enviar(caixa);
  caixa.sair();
  const nova = abrir();
  await enviar(nova);
  await pedido;
  assert.equal(p.enviados.length, 1);
});

test('limites de tempo e tamanho liberam a ligação mantendo o mudo anterior', async t => {
  const p = painel(t);
  p.V.mudo = true;
  p.gravarNaLigacao(); await ciclo();
  t.mock.timers.tick(600000); await ciclo();
  assert.match(p.avisos[0], /10 minutos/);
  assert.equal(await p.arquivos[0].text(), 'minha voz', 'no limite, o que ele falou fica');
  p.gravarNaLigacao(); await ciclo();
  p.gravador().ondataavailable({ data: { size: 10 * 1024 * 1024 + 1 } }); await ciclo();
  assert.match(p.avisos.at(-1)!, /10 MB/);
  assert.ok(!p.mic.enabled && !p.outro.enabled && p.som.enabled && !p.gravando());
  assert.equal(p.arquivos.length, 1);
});

test('caixa escrita permite ouvir, descartar, enviar com ou sem texto e voltar após permissão negada', async t => {
  const p = painel(t);
  p.V.ligada = false;
  const caixa = p.compositor({ id: 'a' }, null, (d: any) => p.enviados.push(d));
  const gravar = async () => { p.botao('Gravar recado').onclick(); await ciclo(); };
  const permitir = p.navegador.mediaDevices.getUserMedia;
  p.navegador.mediaDevices.getUserMedia = async () => { throw Error(); };
  await gravar();
  assert.match(p.avisos[0], /microfone/);
  p.navegador.mediaDevices.getUserMedia = permitir;
  const enviar = () => caixa.e.onsubmit({ preventDefault() {} });
  for (const texto of [null, '', 'Para Ana']) {
    await gravar();
    t.mock.timers.tick(2000);
    assert.equal(p.elementos.findLast((e: any) => e.tag === 'strong').textContent, '0:02');
    p.botao('Terminar').onclick(); await ciclo();
    assert.ok(p.elementos.findLast((e: any) => e.tag === 'audio').controls);
    if (texto === null) p.botao('Descartar').onclick();
    else p.elementos.find((e: any) => e.tag === 'textarea').value = texto;
    await enviar();
  }
  assert.deepEqual(p.enviados.map((d: any) => d.texto), ['', 'Para Ana']);
  assert.ok(p.enviados.every((d: any) => d.anexos.length === 1));
});
