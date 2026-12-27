import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { VozAoVivo } from '../src/app/voz-ao-vivo.ts';
import { VozDireta } from '../src/app/voz-direta.ts';
import { fim, montarCasa } from './casa-ajuda.ts';

const turno = (id: string, transcript?: string, role = 'user') => ({ type: transcript ? 'turn.done' : 'turn.created', turn: { id, role, transcript } });
for (const caso of ['início', 'eco', 'delegação']) test(caso, async (t) => {
  const falas: string[] = [], pedidos: string[] = [];
  let pendente = false;
  const v = new VozAoVivo({ pedir: async (x) => { pedidos.push(x); return { texto: '' }; }, criarCliente: () => new VozDireta({
    abrirVoz: async (_sdp, _regra, voz) => ({ sdp: 'v=0 resposta', voz }),
  }) });
  const { sessionId } = await v.iniciar('v=0', { ouvirCartao: () => pendente ? async (x) => { falas.push(x); return { texto: '', calado: true }; } : undefined });
  t.after(async () => { await v.pararTudo(); });
  const enviar = (...eventos: Record<string, unknown>[]) => v.receberCanal(sessionId, eventos);
  if (caso === 'início') {
    enviar(turno('a'));
    pendente = true;
    enviar(turno('b'), turno('a', 'sim'), turno('c', 'claro'), turno('b', 'autorizo'));
    assert.deepEqual(falas, ['autorizo']);
  } else if (caso === 'eco') {
    pendente = true;
    enviar(turno('bot', undefined, 'assistant'), turno('a'), turno('bot', 'Agora, pode continuar com isso.', 'assistant'),
      turno('a', 'sim'), turno('b'), turno('b', 'Pode continuar!'), turno('c'), turno('c', 'autorizo'));
    enviar(turno('d'));
    v.anunciar({ tipo: 'falando', bot: 'chefe' });
    v.anunciar({ tipo: 'falando', bot: null });
    enviar(turno('d', 'tudo bem'));
    assert.deepEqual(falas, ['autorizo']);
  } else {
    const delegar = (id: string, text: string) => ({ type: 'delegation.created', item: { id: 'd' + id, turn_id: id, content: [{ text }] } });
    pendente = true;
    enviar(turno('a'), turno('a', 'Quanto deu?'));
    pendente = false;
    enviar({ type: 'delegation.created', item: { id: 'sem-id-do-turno', content: [{ text: 'Some tudo' }] } });
    enviar(turno('b'), delegar('a', 'Qual o total?'), turno('b', 'E ontem?'), delegar('b', 'Total de ontem?'));
    await new Promise((ok) => setImmediate(ok));
    assert.deepEqual(falas, ['Quanto deu?']);
    assert.deepEqual(pedidos, ['Total de ontem?']);
  }
});

test('"sim" logo depois de o bot dizer "diga sim" vale; falar por cima pede para repetir', async (t) => {
  const falas: string[] = [], ditas: string[] = [];
  const v = new VozAoVivo({ pedir: async () => ({ texto: '' }), criarCliente: () => new VozDireta({ abrirVoz: async (_s, _r, voz) => ({ sdp: 'v=0 resposta', voz }) }) });
  const { sessionId } = await v.iniciar('v=0', { ouvirCartao: () => async (x) => { falas.push(x); return { texto: '', calado: true }; } });
  t.after(async () => { await v.pararTudo(); });
  (v as unknown as { falar(s: unknown, texto: string): void }).falar = (_s, texto) => { ditas.push(texto); };
  const enviar = (...e: Record<string, unknown>[]) => v.receberCanal(sessionId, e);
  enviar(turno('bot', undefined, 'assistant'), turno('bot', 'Posso criar? Diga sim.', 'assistant'));
  await new Promise((ok) => setTimeout(ok, 1300));
  enviar(turno('a'), turno('a', 'sim'));
  assert.deepEqual(falas, ['sim']);
  enviar(turno('bot2', undefined, 'assistant'), turno('b'), turno('b', 'autorizo'));
  assert.deepEqual(falas, ['sim']);
  assert.deepEqual(ditas, ['Falamos ao mesmo tempo. Pode repetir?']);
});
test('a mesma frase enviada duas vezes é atendida uma vez e em silêncio', async (t) => {
  const pedidos: string[] = [], respostas: Record<string, unknown>[] = [];
  const v = new VozAoVivo({ pedir: async (x) => { pedidos.push(x); return { texto: 'Feito.' }; }, criarCliente: () => {
    const d = new VozDireta({ abrirVoz: async (_s, _r, voz) => ({ sdp: 'v=0 resposta', voz }) });
    const r = d.responder.bind(d); d.responder = (id, x) => { respostas.push(x as Record<string, unknown>); r(id, x); };
    return d;
  } });
  const { sessionId } = await v.iniciar('v=0', {});
  t.after(async () => { await v.pararTudo(); });
  const delegar = (id: string) => ({ type: 'delegation.created', item: { id, user_bidi_turn_id: 'a', content: [{ text: 'Como está a obra?' }] } });
  v.receberCanal(sessionId, [turno('a'), delegar('1'), delegar('2')]);
  await new Promise((ok) => setTimeout(ok, 50));
  assert.deepEqual(pedidos, ['Como está a obra?']);
  assert.equal(respostas.length, 2);
  assert.equal(respostas.filter((r) => r.calado).length, 1);
});
test('a ligação conserva o cartão editado ao reconstruir o painel', () => {
  const js = readFileSync('src/app/tela/voz.js', 'utf8');
  const cartoes: any[] = [];
  const peca = (nome = '', ...args: any[]) => {
    const e: any = { nome, args, dataset: {}, children: [], classList: { toggle() {} }, contains: () => false, querySelector() {}, replaceChildren() { e.children = []; }, append(x: any) { e.children.push(x); }, remove() {} };
    if (nome === 'div.call-pedidos') cartoes.splice(0, 9, ...args[1]);
    return e;
  };
  const tela = runInNewContext(js.slice(js.indexOf('const V ='), js.indexOf('// ---------- Velocidade da fala')) + '\n({ V, faixa })', {
    $: () => null, document: { body: { append() {} } }, app: { bot() {} }, h: peca, ritmo: () => 'normal', RITMOS: { normal: 'Fala normal' },
    transcricao: peca, pintarFalas() {}, comoSeLe: () => '', cartaoDeAprovacao: () => ({}), nomeDe() {}, pararTudo() {}, icone() {}, avatar: peca,
  });
  tela.V.ligada = true; tela.V.pedidos.push({ id: 'a' }); tela.faixa();
  cartoes[0].texto = 'corrigido';
  tela.V.pequena = true; tela.faixa();
  tela.V.pequena = false; tela.V.pedidos.push({ id: 'b' }); tela.faixa();
  assert.equal(cartoes[0].texto, 'corrigido');
});

test('grupo em ligação e cópia obrigatória antes de apagar', async (t) => {
  const c = await montarCasa(() => fim('ok'));
  t.after(() => c.fechar());
  const criar = async () => (await c.fazer('grupo-novo', { nome: 'Teste', bots: ['chefe'] })).id;
  const apagar = (id: string) => c.fazer('grupo-apagar', { ids: [id] });
  const pasta = join(c.data, 'grupos-apagados');
  await t.test('protege o canal ativo', async () => {
    const canal = await criar();
    c.casa.ligacao = { canal, aberta: () => ['chefe'], mexer: async () => '' };
    try { await assert.rejects(apagar(canal), /ligação/); } finally { c.casa.ligacao = null; }
    assert.ok(await c.casa.store.canal(canal));
  });
  await t.test('guarda grupo e fio e limita a 50 cópias', async () => {
    mkdirSync(pasta, { recursive: true });
    for (let i = 0; i < 50; i++) writeFileSync(join(pasta, String(i).padStart(13, '0') + '-antigo.json'), '{}');
    const canal = await criar();
    const m = await c.casa.store.criarMensagem({ canal, autor: 'chefe', texto: 'oi' });
    await c.casa.store.criarMensagem({ canal, autor: 'chefe', texto: 'resposta', fio: m.id });
    assert.match((await apagar(canal)).texto ?? '', /cópia/);
    const arquivos = readdirSync(pasta).sort();
    assert.equal(arquivos.length, 50);
    const copia = JSON.parse(readFileSync(join(pasta, arquivos.at(-1)!), 'utf8'));
    assert.equal(copia.grupo.id, canal);
    assert.equal(copia.mensagens[1].fio, m.id);
  });
  await t.test('se falhar a gravação, preserva o grupo', async () => {
    const canal = await criar();
    const arquivo = join(c.data, 'arquivo');
    writeFileSync(arquivo, '');
    c.casa.o.data = arquivo;
    await assert.rejects(apagar(canal));
    assert.ok(await c.casa.store.canal(canal));
  });
});

function painelDaRecusa() {
  const js = readFileSync('src/app/tela/voz.js', 'utf8');
  const aberturas: string[] = [];
  class Conexao {
    canal: any = {};
    localDescription = { sdp: 'v=0' };
    createDataChannel() { return this.canal; }
    close() { this.canal.onclose?.(); }
    addTrack() {}
    async createOffer() {}
    async setLocalDescription() {}
    async setRemoteDescription() {}
  }
  const { V, abrirCanal } = runInNewContext(js.slice(js.indexOf('const V ='), js.indexOf('function aoSom')) +
    js.slice(js.indexOf('function falando('), js.indexOf('async function ligar(')).replace('export ', '') +
    '\n({ V, abrirCanal })', {
    clearInterval, clearTimeout, setTimeout, faixa() {}, esperarIce() {}, RTCPeerConnection: Conexao, MediaStream: class {},
    ligar() { aberturas.push('outra ligação'); },
    postar: async (rota: string, dados: any) => {
      if (rota.endsWith('/iniciar')) aberturas.push(dados.reabrir);
      return { sdp: 'v=0' };
    },
  });
  Object.assign(V, { ligada: true, livre: true, direta: true, mic: { getTracks: () => [] } });
  const abrir = (dono: any, nome: string) => {
    dono.sessao = nome;
    dono.pc = new Conexao();
    abrirCanal(dono.pc, dono, () => nome);
    return () => dono.pc.canal.onmessage({ data: JSON.stringify({ type: 'error', error: { code: 'model_not_found' } }) });
  };
  return { V, abrir, aberturas };
}

test('recuperação pendente não toca na próxima ligação', async () => {
  const { V, abrir, aberturas } = painelDaRecusa();
  const pendente = Promise.withResolvers<void>();
  V.conta = pendente.promise;
  abrir(V, 'antiga')();
  V.vez++;
  abrir(V, 'nova');
  pendente.resolve();
  await new Promise(ok => setImmediate(ok));
  assert.deepEqual(aberturas, []);
  assert.equal(V.sessao, 'nova');
});

for (const livre of [true, false]) test('recusa reabre só a voz afetada uma vez, livre = ' + livre, async () => {
  const { V, abrir, aberturas } = painelDaRecusa();
  V.livre = livre;
  const principal = abrir(V, 'principal');
  const convidado = abrir(V.falantes.produto = {}, 'produto');
  const outra = livre ? V : V.falantes.produto;
  const pc = outra.pc;
  const recusar = livre ? convidado : principal;
  recusar();
  await new Promise(ok => setImmediate(ok));
  recusar();
  await new Promise(ok => setImmediate(ok));
  assert.deepEqual(aberturas, [livre ? 'produto' : 'principal']);
  assert.equal(outra.pc, pc);
});
