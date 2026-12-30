import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import { runInNewContext } from 'node:vm';

const ciclo = () => new Promise<void>(ok => setImmediate(ok));
function painel(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const js = readFileSync('src/app/tela/voz.js', 'utf8');
  const pedidos: any[] = [], falas: any[] = [], avisos: string[] = [], leituras: string[] = [];
  let abertas = 0, maximo = 0;
  class Conexao {
    connectionState = 'new';
    iceGatheringState = 'complete';
    localDescription = { sdp: 'v=0 oferta' };
    canal: any = { readyState: 'open', send(s: string) { leituras.push(JSON.parse(s).texto); } };
    constructor() { maximo = Math.max(maximo, ++abertas); }
    createDataChannel() { return this.canal; }
    close() { if (this.connectionState !== 'closed') abertas--; this.connectionState = 'closed'; this.canal.onclose?.(); }
    addTrack() {}
    async createOffer() {}
    async setLocalDescription() {}
    async setRemoteDescription() {
      this.connectionState = 'connected'; this.canal.onopen?.();
      if (!estado.semInicio) this.canal.onmessage({ data: '{"type":"session.started"}' });
    }
  }
  const mic = { enabled: false, stop() {}, clone() { return { ...this }; } };
  const estado: any = { lotes: [], canal: { ok: true }, eventos: { ativa: true }, iniciar: { sessionId: 'a', sdp: 'v=0', direta: true, livre: true, ritmo: 'calma' } };
  const api = runInNewContext(js.slice(js.indexOf('const V ='), js.indexOf('function faixa()')) +
    js.slice(js.indexOf('const RITMOS'), js.indexOf('// ---------- Transcrição ao vivo')) +
    js.slice(js.indexOf('function falando('), js.indexOf("addEventListener('pagehide'")).replace('export ', '') +
    '\n({ V, abrirCanal, porNoCanal, vigiarConexao, consultar, desligar, mudarRitmo, ritmo, ajustarVozes, passarPalavra, ligar })', {
    navigator: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [mic], getAudioTracks: () => [mic] }) } },
    setTimeout, clearTimeout, clearInterval, setInterval, AbortController, AbortSignal, performance, console,
    RTCPeerConnection: Conexao, MediaStream: class {}, gravando: () => false, faixa() {}, recado: (x: string) => avisos.push(x),
    h: (...args: any[]) => args, app: { bot: () => ({}), ir: (rota: string) => { estado.rota = rota; } },
    janela: (titulo: string, corpo: any) => { avisos.push(titulo); estado.botao = corpo(() => {}); },
    postar: async (rota: string, dados: any) => {
      const acao = rota.split('/').at(-1)!;
      if (acao === 'iniciar') pedidos.push(dados);
      if (acao === 'canal') { estado.lotes.push(dados.eventos.length); falas.push(...dados.eventos); }
      if (acao === 'ritmo') return { ok: true, ritmo: dados.ritmo };
      if (estado[acao] instanceof Error) throw estado[acao];
      return estado[acao];
    },
  });
  const { V } = api;
  Object.assign(V, { pc: new Conexao(), ligada: true, direta: true, livre: true, iniciada: true, mudo: true, sessao: 'a', ritmo: 'calma',
    mic: { getTracks: () => [mic], getAudioTracks: () => [mic] }, chamados: ['outro'], lead: 'bot', palavra: 'bot',
    quem: { bot: 'bot' }, conversa: 'grupo:teste', legenda: [{ quem: 'voce', texto: 'assunto anterior' }] });
  api.abrirCanal(V.pc, V, () => 'bot');
  V.pronto();
  api.vigiarConexao(V.pc);
  const mudar = (s: string) => { V.pc.connectionState = s; V.pc.onconnectionstatechange(); };
  const dizer = () => V.pc.canal.onmessage({ data: JSON.stringify({ type: 'turn.created', turn: { role: 'user', id: 'x' } }) });
  return { ...api, estado, pedidos, falas, leituras, mic, avisos, mudar, dizer, maximo: () => maximo, passar: (ms: number) => t.mock.timers.tick(ms) };
}

test('o fechamento e a entrega da mesma fala viajam juntos, na ordem e sem espera', async t => {
  const p = painel(t);
  p.dizer();
  await p.V.conta;
  p.V.pc.canal.onmessage({ data: JSON.stringify({ type: 'delegation.created', item: { id: 'd', turn_id: 'x', content: [{ text: 'Confira' }] } }) });
  await p.V.conta;
  assert.deepEqual(p.estado.lotes, [1, 2]);
  assert.deepEqual(p.falas.map((e: any) => e.type), ['turn.created', 'turn.done', 'delegation.created']);
  assert.equal(p.falas[1].turn.id, p.falas[2].item.turn_id);
  assert.deepEqual(p.avisos, []);
  await p.desligar();
});

test('recusa do envio não passa em silêncio nem repete a ordem', async t => {
  const p = painel(t);
  p.estado.canal = { ok: false };
  p.dizer();
  p.V.pc.canal.onmessage({ data: JSON.stringify({ type: 'delegation.created', item: { id: 'd', turn_id: 'x', content: [{ text: 'Confira' }] } }) });
  await p.V.conta;
  assert.equal(p.avisos.length, 1);
  assert.match(p.avisos[0], /envio/);
  assert.deepEqual(p.estado.lotes, [1, 2]);
  await p.desligar();
});

test('uma ligação nova não entra na fila de envio da anterior', async t => {
  const p = painel(t);
  const presa = Promise.withResolvers<void>();
  p.V.conta = presa.promise;
  const fim = p.desligar();
  p.passar(800);
  await fim;
  await p.ligar('dr-night');
  p.dizer();
  await ciclo();
  assert.equal(p.falas.length, 1);
  presa.resolve();
  await p.desligar();
});

test('o painel volta a escutar o servidor já no ciclo seguinte e mostra o estado do trabalho', async t => {
  const p = painel(t);
  p.estado.eventos = { ativa: true, eventos: [{ n: 1, tipo: 'trabalho', ativo: true }] };
  await p.consultar();
  assert.equal(p.V.trabalhando, true);
  p.estado.eventos = { ativa: true, eventos: [{ n: 2, tipo: 'trabalho', ativo: false }] };
  p.passar(1);
  await ciclo();
  assert.equal(p.V.trabalhando, false);
  await p.desligar();
});

for (const som of [false, true]) test('a geração sozinha não prende a próxima resposta, áudio presente = ' + som, async t => {
  const p = painel(t);
  p.V.audio = { muted: false, volume: 1, remove() {} };
  p.V.pc.getReceivers = () => [{ track: { kind: 'audio' }, getSynchronizationSources: () => [{ audioLevel: Number(som) }] }];
  for (const texto of ['Primeira', 'Segunda']) p.porNoCanal('a', { channel: 'speakable', texto });
  p.V.pc.canal.onmessage({ data: '{"type":"turn.created","turn":{"role":"assistant","id":"a1"}}' });
  p.passar(6000);
  assert.deepEqual(p.leituras, som ? ['Primeira'] : ['Primeira', 'Segunda']);
  assert.equal(p.avisos.length, som ? 0 : 1);
  if (!som) {
    assert.match(p.avisos[0], /som/);
    await p.V.conta;
    assert.equal(p.falas.find((e: any) => e.type === 'som.acabou' && e.id === 'a1')?.semAudio, true);
    p.V.pc.canal.onmessage({ data: '{"type":"turn.done","turn":{"role":"assistant","id":"a1"}}' });
    p.passar(500);
    assert.equal(p.V.leitura.partes[0].texto, 'Segunda');
  }
  await p.desligar();
});

for (const ouviu of [false, true]) test('troca de transporte após turn.created, áudio medido = ' + ouviu, async t => {
  const p = painel(t);
  p.V.audio = { muted: false, volume: 1, remove() {} };
  p.V.pc.getReceivers = () => [{ track: { kind: 'audio' }, getSynchronizationSources: () => [{ audioLevel: Number(ouviu) }] }];
  const e = { channel: 'speakable', texto: 'Preço conferido', entregaId: 7 };
  p.porNoCanal('a', e);
  p.V.pc.canal.onmessage({ data: '{"type":"turn.created","turn":{"role":"assistant","id":"a1"}}' });
  p.passar(100);
  p.mudar('failed');
  await ciclo();
  assert.deepEqual(p.leituras, ouviu ? [e.texto] : [e.texto, e.texto]);
  p.porNoCanal('a', e);
  assert.equal(p.leituras.length, ouviu ? 1 : 2);
  await p.desligar();
});

for (const ouviu of [false, true]) test('sessão nova só transfere resultados inaudíveis e pode reutilizar o id, áudio medido = ' + ouviu, async t => {
  const p = painel(t);
  const { V } = p;
  V.audio = { muted: false, volume: 1, remove() {} };
  const medir = (nivel: number) => V.pc.getReceivers = () => [{ track: { kind: 'audio' }, getSynchronizationSources: () => [{ audioLevel: nivel }] }];
  medir(Number(ouviu));
  const e = { channel: 'speakable', entregaId: 1 };
  p.porNoCanal('a', { ...e, texto: 'Parte 1', continua: true });
  p.porNoCanal('a', { ...e, texto: 'Parte 2' });
  p.passar(100);
  p.porNoCanal('a', { channel: 'speakable', texto: 'Papo', turnoPapo: 'anterior' });
  p.porNoCanal('a', { ...e, entregaId: 2, texto: 'Na fila' });
  p.estado.iniciar.sessionId = 'b';
  p.mudar('failed');
  await ciclo();
  p.estado.eventos = { ativa: true, eventos: [{ tipo: 'chamar', bots: [] }] };
  await p.consultar();
  const partes = ['Parte 1', 'Parte 2'];
  const antigas = ouviu ? ['Na fila'] : [...partes, 'Na fila'];
  assert.deepEqual(p.leituras, [...partes, ...antigas.slice(0, ouviu ? 1 : 2)]);
  medir(1);
  p.passar(100);
  p.porNoCanal('b', { ...e, texto: 'Nova' });
  for (let i = 0; i < (ouviu ? 1 : 2); i++) p.passar(6100);
  assert.deepEqual(p.leituras, [...partes, ...antigas, 'Nova']);
  assert.equal(V.audio.muted, false);
  await p.desligar();
});

for (const voltou of [true, false]) test('o resultado aguarda quem tiver a palavra, convidado voltou = ' + voltou, async t => {
  const p = painel(t);
  p.estado.falante = { sessionId: 'f', sdp: 'v=0' };
  p.ajustarVozes(['outro']); p.passarPalavra('outro'); await ciclo();
  p.porNoCanal('f', { channel: 'speakable', entregaId: 1, texto: 'Resultado' });
  p.estado.iniciar.sessionId = 'b';
  p.estado.falante = voltou ? { sessionId: 'g', sdp: 'v=0' } : Error();
  p.mudar('failed'); await ciclo();
  assert.deepEqual(p.leituras, ['Resultado']);
  p.estado.eventos = { ativa: true, eventos: [{ tipo: 'chamar', bots: ['outro'] }, { tipo: 'palavra', bot: 'outro' }] };
  await p.consultar(); await ciclo();
  if (!voltou) {
    p.estado.eventos = { ativa: true, eventos: [{ tipo: 'palavra', bot: 'bot' }] };
    await p.consultar();
  }
  assert.equal(p.V.leitura?.s, voltou ? 'g' : 'b');
  assert.deepEqual(p.leituras, ['Resultado', 'Resultado']);
  await p.desligar();
});

test('uma segunda queda antes do som ainda leva a entrega para a próxima sessão', async t => {
  const p = painel(t);
  p.porNoCanal('a', { channel: 'speakable', entregaId: 1, texto: 'Resultado' });
  p.mudar('failed'); await ciclo(); await p.consultar();
  p.estado.iniciar.sessionId = 'b';
  p.mudar('failed'); await ciclo();
  p.estado.eventos = { ativa: true, eventos: [{ tipo: 'chamar', bots: [] }] };
  await p.consultar();
  assert.equal(p.V.leitura?.s, 'b');
  assert.deepEqual(p.leituras, ['Resultado', 'Resultado', 'Resultado']);
  await p.desligar();
});

test('a consulta sem o cartão pendente reabre a saída mesmo sem escuta.fim', async t => {
  const p = painel(t);
  p.V.audio = { muted: false, volume: 1, remove() {} };
  p.V.pedidos = [{ id: 'pedido' }];
  p.dizer();
  assert.equal(p.V.audio.muted, true);
  p.estado.eventos.aprovacoes = [];
  await p.consultar();
  assert.equal(p.V.audio.muted, false);
  await p.desligar();
});

test('desligar fecha o microfone de imediato e suaviza a saída antes de remover o áudio', async t => {
  const p = painel(t);
  p.V.mudo = false;
  p.V.palavra = 'outro';
  const copia = { enabled: true, stop() {} };
  const audio = p.V.audio = { volume: 1, muted: false, srcObject: {}, remove() {} };
  p.V.falantes.outro = { silencio: copia };
  const fim = p.desligar();
  assert.equal(copia.enabled, false);
  p.passar(40);
  assert.equal(p.V.ligada, false);
  assert.ok(audio.volume > 0 && audio.volume < 1);
  p.passar(40);
  await fim;
  assert.equal(audio.volume, 0);
  assert.equal(p.V.audio, null);
});

test('queda troca só o transporte, preserva mudo, assunto, presentes e ids de transcrição', async t => {
  const p = painel(t);
  p.dizer();
  const antiga = p.V.pc;
  p.mudar('failed');
  antiga.onconnectionstatechange();
  await ciclo();
  assert.ok(p.V.volta);
  assert.equal(p.pedidos.length, 1);
  assert.equal(p.pedidos[0].sessionId, 'a');
  assert.equal(p.pedidos[0].canal, 'grupo:teste');
  assert.equal(p.pedidos[0].com[0], 'outro');
  assert.equal(p.pedidos[0].ritmo, 'calma');
  assert.match(p.pedidos[0].historico, /assunto anterior/);
  await p.consultar();
  assert.equal(p.V.volta, null);
  assert.equal(p.mic.enabled, false);
  assert.equal(p.maximo(), 1);
  p.dizer();
  await p.V.conta;
  assert.deepEqual(p.falas.map((e: any) => e.turn.id), ['fala-1', 'fala-2']);
  await p.desligar();
});

test('oscilação curta e erro de eventos poupam o áudio, desconexão prolongada refaz uma vez', async t => {
  const p = painel(t);
  p.mudar('disconnected'); p.passar(3000); p.mudar('connected'); p.passar(4000);
  p.estado.eventos = Error();
  await p.consultar();
  assert.ok(p.V.volta);
  p.estado.eventos = { ativa: true };
  await p.consultar();
  assert.equal(p.V.volta, null);
  assert.equal(p.pedidos.length, 0);
  p.mudar('disconnected'); p.passar(6100);
  await ciclo();
  assert.equal(p.pedidos.length, 1);
  await p.desligar();
});

test('reinício troca sessão, limpa cursores e mantém legenda e velocidade escolhida enquanto voltava', async t => {
  const p = painel(t);
  p.estado.eventos = { ativa: false, sumiu: true };
  p.estado.iniciar.sessionId = 'b';
  p.V.desde = 90; p.V.desdeCanal = 87;
  await p.consultar();
  p.mudarRitmo();
  await ciclo();
  assert.equal(p.V.sessao, 'b');
  assert.equal(p.V.desde + p.V.desdeCanal, 0);
  p.estado.eventos = { ativa: true, eventos: [{ tipo: 'chamar', bots: [] }] };
  await p.consultar();
  await ciclo();
  assert.equal(p.V.legenda.length, 1);
  assert.equal(p.V.ritmo, 'normal');
  assert.equal(p.V.mudo, true);
  await p.desligar();
});

test('a consulta que voltou antes da internet não cancela o prazo do áudio desconectado', async t => {
  const p = painel(t);
  p.mudar('disconnected');
  p.estado.eventos = Error();
  await p.consultar();
  p.estado.eventos = { ativa: true };
  await p.consultar();
  p.passar(6100); await ciclo();
  assert.equal(p.pedidos.length, 1);
  await p.desligar();
});

test('desligar vence uma resposta atrasada', async t => {
  const p = painel(t);
  const pendente = Promise.withResolvers<object>();
  p.estado.iniciar = pendente.promise;
  p.mudar('failed'); await ciclo();
  await p.desligar();
  pendente.resolve({ sessionId: 'tarde', sdp: 'v=0' });
  await ciclo(); p.passar(130000);
  assert.equal(p.V.pc, null);
  assert.equal(p.V.sessao, null);
  assert.equal(p.pedidos.length, 1);
  assert.equal(p.avisos.length, 0);
});

test('falha de áudio persistente tenta de novo e desliga após dois minutos', async t => {
  const p = painel(t);
  p.estado.iniciar = Error();
  p.mudar('failed'); await ciclo();
  p.passar(3100); await ciclo();
  assert.equal(p.pedidos.length, 2);
  p.passar(117000); await ciclo();
  assert.equal(p.V.ligada, false);
  assert.match(p.avisos[0], /2 minutos/);
});

test('primeira abertura sem confirmação também tem prazo para tentar de novo', async t => {
  const p = painel(t);
  await p.desligar();
  p.estado.semInicio = true;
  await p.ligar('dr-night');
  p.passar(15000); await ciclo();
  assert.equal(p.pedidos.length, 2);
  assert.equal(p.pedidos[1].retomar, true);
  await p.desligar();
});

test('canal aberto sem session.started e modelo recusado não renovam os dois minutos', async t => {
  const p = painel(t);
  p.estado.semInicio = true;
  p.mudar('failed'); await ciclo();
  const prazo = p.V.volta;
  for (let i = 0; i < 3; i++) {
    await p.consultar();
    assert.equal(p.V.volta, prazo);
    p.V.pc.canal.onmessage({ data: '{"type":"error","error":{"param":"model"}}' });
    await ciclo();
    p.V.pc.canal.onclose();
    p.passar(15000); await ciclo();
  }
  p.passar(75000); await ciclo();
  assert.equal(p.V.ligada, false);
  assert.match(p.avisos[0], /2 minutos/);
});

test('convidado com a palavra recupera a cópia do microfone numa queda de três segundos', async t => {
  const p = painel(t);
  p.V.mudo = false;
  p.estado.falante = { sessionId: 'f', sdp: 'v=0' };
  p.ajustarVozes(['outro']); p.passarPalavra('outro'); await ciclo();
  const f = p.V.falantes.outro;
  p.mudar('disconnected');
  f.pc.canal.onclose();
  p.estado.falante.sessionId = 'g';
  p.passar(3000); p.mudar('connected'); await ciclo();
  assert.equal(p.pedidos.length, 0);
  assert.equal(p.V.falantes.outro?.sessao, 'g');
  assert.equal(p.V.falantes.outro.silencio.enabled, true);
  assert.equal(p.mic.enabled, false);
  await p.desligar();
});

for (const caso of ['som depois do prazo', 'fim perto do prazo'] as const) test('o som atrasado fica com a resposta certa: ' + caso, async t => {
  const p = painel(t);
  let nivel = 0;
  p.V.audio = { muted: false, volume: 1, remove() {} };
  p.V.pc.getReceivers = () => [{ track: { kind: 'audio' }, getSynchronizationSources: () => [{ audioLevel: nivel }] }];
  for (const [i, texto] of ['Primeira', 'Segunda'].entries()) p.porNoCanal('a', { channel: 'speakable', texto, entregaId: i + 1 });
  const evento = (type: string, id: string) => p.V.pc.canal.onmessage({ data: JSON.stringify({ type, turn: { role: 'assistant', id } }) });
  const iniciou = async () => { await p.V.conta; return p.falas.filter((e: any) => e.type === 'som.iniciou').map((e: any) => e.entregaId); };
  evento('turn.created', 'a1');
  if (caso === 'fim perto do prazo') {
    p.passar(5900);
    evento('turn.done', 'a1');
    p.passar(150);
    assert.deepEqual(p.leituras, ['Primeira'], 'a cauda ainda espera o som');
    nivel = 1;
    p.passar(120);
    assert.deepEqual(await iniciou(), [1]);
  } else {
    p.passar(6000);
    nivel = 1;
    p.passar(200);
    assert.deepEqual(await iniciou(), [], 'o som velho não conta como a segunda resposta');
    evento('turn.created', 'a2');
    p.passar(200);
    assert.deepEqual(await iniciou(), [2]);
  }
  await p.desligar();
});

test('a lista da sessão nova libera o microfone mesmo com a consulta antiga presa', async t => {
  const p = painel(t);
  p.V.mudo = false;
  const presa = Promise.withResolvers<object>();
  p.estado.eventos = presa.promise;
  const antiga = p.consultar();
  p.estado.iniciar.sessionId = 'b';
  p.estado.eventos = { ativa: true, eventos: [{ tipo: 'chamar', bots: [] }] };
  p.mudar('failed');
  await ciclo();
  assert.equal(p.mic.enabled, false);
  p.passar(1);
  await ciclo();
  assert.equal(p.mic.enabled, true);
  assert.equal(p.V.volta, null);
  presa.resolve({ ativa: false });
  await antiga;
  assert.equal(p.V.sessao, 'b');
  await p.desligar();
});

test('na sessão nova o microfone espera a lista de presentes e volta ao líder se vazia', async t => {
  const p = painel(t);
  p.V.mudo = false; p.passarPalavra('outro');
  p.estado.eventos = { ativa: false, sumiu: true };
  p.estado.iniciar.sessionId = 'b';
  await p.consultar(); await ciclo();
  assert.equal(p.mic.enabled, false);
  assert.equal(p.V.chamados.length, 0);
  p.estado.eventos = { ativa: true, eventos: [{ tipo: 'ritmo', ritmo: 'calma', n: 2 }] };
  await p.consultar();
  assert.equal(p.mic.enabled, false);
  assert.equal(p.V.desde, 0, 'a consulta seguinte ainda precisa buscar a lista anterior ao evento 2');
  assert.ok(p.V.volta, 'a volta ainda tem prazo se a lista nunca chegar');
  p.estado.eventos = { ativa: true, eventos: [{ tipo: 'chamar', bots: [] }] };
  await p.consultar();
  assert.equal(p.V.palavra, 'bot');
  assert.equal(p.mic.enabled, true);
  await p.desligar();
});

test('a volta espera a transcrição do microfone quando a entrega chega primeiro', async t => {
  const p = painel(t);
  p.mudar('failed'); await ciclo(); await p.consultar();
  p.dizer();
  const dizer = (e: object) => p.V.pc.canal.onmessage({ data: JSON.stringify(e) });
  dizer({ type: 'delegation.created', item: { id: 'd', turn_id: 'x', content: [{ text: 'pedido do histórico' }] } });
  await p.V.conta;
  assert.equal(p.falas.length, 1);
  dizer({ type: 'turn.done', turn: { role: 'user', id: 'x', transcript: 'Minha nova fala' } });
  await p.V.conta;
  assert.equal(p.falas[1].turn.transcript, 'Minha nova fala');
  assert.equal(p.falas[2].item.turn_id, p.falas[1].turn.id);
  await p.desligar();
});

for (const rota of ['iniciar', 'eventos', 'parar']) test(rota + ' renova o token inválido uma vez, sem repetir outras ações', async () => {
  const js = readFileSync('src/app/tela/nucleo.js', 'utf8');
  const meta = { content: 'anterior' };
  const usados: string[] = [];
  const postar = runInNewContext("let TOKEN = 'anterior';\n" +
    js.slice(js.indexOf('async function postar('), js.indexOf('export const estado')) + '\npostar', {
    $: () => meta,
    DOMParser: class { parseFromString() { return { querySelector: () => ({ content: 'novo' }) }; } },
    pedir: async (url: string, dados: any) => {
      if (url === '/painel') return new Response('painel');
      const { token } = JSON.parse(dados.body);
      usados.push(token);
      return token === 'novo' ? Response.json({ ativa: true }) : Response.json({ tokenInvalido: !JSON.parse(dados.body).negado }, { status: 403 });
    },
  });
  await postar('/api/decidir', {});
  await postar('/api/voz/' + rota, { negado: true });
  assert.equal((await postar('/api/voz/' + rota, {})).ativa, true);
  assert.equal(meta.content, 'novo');
  assert.deepEqual(usados, ['anterior', 'anterior', 'anterior', 'novo']);
});

test('atualização espera tanto a janela em reconexão como outra aba em ligação', async () => {
  const js = readFileSync('desktop/main.mjs', 'utf8');
  let janela = true, ligacao = false, trabalhando = false, banco = true;
  const ocupada = runInNewContext(js.slice(js.indexOf('const vozNaJanela'), js.indexOf('async function procurarVersao')) + '\nemLigacao', {
    URL, AbortSignal, servidor: { painelUrl: 'http://localhost/painel' },
    janela: { webContents: { executeJavaScript: async () => janela } },
    fetch: async (url: URL) => {
      assert.equal(url.pathname, '/api/casa/saude');
      return Response.json({ ligacao, ocupada: trabalhando, banco, vivo: true });
    },
  });
  assert.ok(await ocupada());
  janela = false; ligacao = true;
  assert.ok(await ocupada());
  ligacao = false; trabalhando = true;
  assert.ok(await ocupada());
  trabalhando = false; banco = false;
  assert.ok(await ocupada());
  banco = true;
  assert.equal(await ocupada(), false);
});

test('canal fechado com consumo esgotado encerra sem nova tentativa e oferece a conversa', async t => {
  const p = painel(t);
  p.estado.iniciar = { limite: true, volta: new Date(2027, 0, 1, 8, 5).toISOString() };
  p.V.pc.canal.onmessage({ data: '{"type":"session.closed"}' });
  await ciclo();
  p.passar(90000); await ciclo();
  assert.equal(p.pedidos.length, 1);
  assert.equal(p.V.ligada, false);
  assert.equal(p.avisos[0], 'A voz da sua conta acabou por agora. Volta às 08:05.');
  assert.equal(p.estado.botao.at(-1), 'Continuar escrevendo');
  p.estado.botao[1].onclick();
  assert.equal(p.estado.rota, '#/conversa/grupo%3Ateste');
});

test('limite já na abertura não inventa hora', async t => {
  const p = painel(t);
  await p.desligar();
  p.estado.iniciar = { limite: true, volta: null };
  await p.ligar('bot');
  assert.equal(p.avisos[0], 'A voz da sua conta acabou por agora.');
  assert.equal(p.V.ligada, false);
});

test('a faixa avisa uma vez em 80% e 95%, sem mandar fala', async t => {
  const p = painel(t);
  const janela = { usado: 79, volta: new Date(2027, 0, 1, 9, 6).toISOString() };
  p.estado.eventos.consumo = [janela];
  await p.consultar(); assert.ok(!p.V.avisoUso);
  for (const usado of [80, 95]) {
    janela.usado = usado;
    await p.consultar();
    assert.equal(p.V.avisoUso, `Voz em ${usado}%. Renova às 09:06.`);
    p.passar(16000); await ciclo();
    await p.consultar();
    assert.ok(!p.V.avisoUso);
  }
  assert.deepEqual(p.leituras, []);
  await p.desligar();
});

test('o fim por limite também chega se os eventos responderem antes da retomada', async t => {
  const p = painel(t);
  p.estado.eventos = { ativa: false, limite: true, volta: null };
  await p.consultar();
  assert.equal(p.V.ligada, false);
  assert.deepEqual(p.avisos, ['A voz da sua conta acabou por agora.']);
});
