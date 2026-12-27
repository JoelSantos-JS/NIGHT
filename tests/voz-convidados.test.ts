import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VozAoVivo, type RespostaNight } from '../src/app/voz-ao-vivo.ts';
import { DO_NAVEGADOR, VozDireta } from '../src/app/voz-direta.ts';

const pausa = (ms = 0) => new Promise<void>((ok) => setTimeout(ok, ms));
const turno = (type: string, id: string, role = 'assistant') => ({ type, turn: { id, role } });
const delegar = (text: string) => ({ type: 'delegation.created', item: { id: 'd1', content: [{ text }] } });

function montar(pedir: () => Promise<RespostaNight> = async () => ({ texto: '' })) {
  const v = new VozAoVivo({
    pedir,
    esperaInicioMs: 15,
    esperaMs: 5,
    criarCliente: () => new VozDireta({
      abrirVoz: async (_sdp, _regra, voz) => ({ sdp: 'v=0 resposta', voz }),
    }),
  });
  const canal = () => v.canalDesde(0).map((c) => c.e);
  return { v, canal };
}

test('a voz direta sem turno do assistente devolve false', async () => {
  const { v } = montar();
  const { sessionId } = await v.iniciar('v=0');
  try {
    assert.ok(DO_NAVEGADOR.includes('turn.created'));
    const fala = v.dizer('oi');
    await pausa();
    v.receberCanal(sessionId, [turno('turn.created', 'u', 'user'), turno('turn.done', 'u', 'user')]);
    assert.equal(await fala, false);
  } finally { await v.pararTudo(); }
});

test('turn.created segura a fila até o turn.done do mesmo assistente, mesmo sem transcrição', async () => {
  const { v, canal } = montar();
  const { sessionId } = await v.iniciar('v=0');
  try {
    const primeira = v.dizer('primeira');
    const segunda = v.dizer('segunda');
    await pausa();
    v.receberCanal(sessionId, [turno('turn.created', 'a'), turno('turn.done', 'outro')]);
    await pausa(25);
    assert.equal(canal().filter((e) => e.channel === 'speakable').length, 1);
    v.receberCanal(sessionId, [turno('turn.done', 'a')]);
    assert.equal(await primeira, true);
    await pausa();
    v.receberCanal(sessionId, [turno('turn.done', 'a'), turno('turn.done', 'b')]);
    assert.equal(await segunda, true);
    assert.equal(canal().filter((e) => e.channel === 'speakable').length, 2);
  } finally { await v.pararTudo(); }
});

test('se cair depois de começar, a fala não é oferecida de novo', async () => {
  const { v } = montar();
  const { sessionId } = await v.iniciar('v=0');
  const fala = v.dizer('já comecei');
  await pausa();
  v.receberCanal(sessionId, [turno('turn.created', 'a'), { type: 'session.closed' }]);
  assert.equal(await fala, true);
});

test('delegação calada não produz filler nem resposta vazia e preserva depois', async () => {
  let soltar!: (r: RespostaNight) => void;
  const { v, canal } = montar(() => new Promise((ok) => { soltar = ok; }));
  const { sessionId } = await v.iniciar('v=0', { semAviso: () => true });
  try {
    v.receberCanal(sessionId, [delegar('Radar, oi')]);
    await pausa(15);
    assert.ok(!canal().some((e) => e.channel === 'speakable'));
    soltar({ texto: '', calado: true, depois: Promise.resolve('Terminei o trabalho.') });
    await pausa();
    const recado = canal().find((e) => e.type === 'delegation.context.append');
    assert.equal(recado?.channel, 'commentary');
    assert.equal(recado?.delegation_item_id, 'd1');
    assert.match(JSON.stringify(recado), /silêncio/);
    assert.equal(canal().filter((e) => e.channel === 'speakable').length, 1);
    assert.match(JSON.stringify(canal().at(-1)), /Terminei o trabalho/);
    assert.deepEqual(v.eventosDesde(0).filter((e) => e.tipo === 'resposta').map((e) => e.texto), ['Terminei o trabalho.']);
  } finally { await v.pararTudo(); }
});

test('trocar o destinatário manda apenas recados silenciosos', async () => {
  const { v, canal } = montar();
  await v.iniciar('v=0');
  try {
    const antes = canal().length;
    v.conversandoCom('Radar');
    v.conversandoCom(null);
    const recados = canal().slice(antes);
    assert.equal(recados.length, 2);
    assert.ok(recados.every((e) => e.channel === 'commentary'));
    assert.match(JSON.stringify(recados[0]), /Radar.*cumprimentos/);
    assert.match(JSON.stringify(recados[1]), /Retome as regras normais/);
  } finally { await v.pararTudo(); }
});

test('a aba antiga não acompanha a nova e a última ainda recebe o fim com erro', async () => {
  const { v } = montar();
  const a = await v.iniciar('v=0');
  const b = await v.iniciar('v=0');
  try {
    assert.equal(v.outraSessao(a.sessionId), true);
    assert.equal(v.outraSessao(a.sessionId, true), true);
    assert.equal(v.outraSessao(b.sessionId), false);
    assert.equal(v.outraSessao(undefined), false);
    assert.equal(v.outraSessao(undefined, true), false);
    assert.equal(v.receberCanal(a.sessionId, [delegar('não entregar')]), false);
    const rpc = (v as unknown as { sessao: { rpc: VozDireta } }).sessao.rpc;
    rpc.emit('saiu', 'conexão perdida');
    assert.equal(v.ativa, false);
    assert.equal(v.outraSessao(b.sessionId), true);
    assert.equal(v.outraSessao(b.sessionId, true), false);
    assert.equal(v.outraSessao(a.sessionId, true), true);
    const fim = v.eventosDesde(0).at(-1);
    assert.ok(fim?.tipo === 'fim');
    assert.match(fim.erro ?? '', /conexão perdida/);
  } finally { await v.pararTudo(); }
});
