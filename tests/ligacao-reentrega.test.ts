import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

for (const [pausa, turno, tardia, semOrigem, repeticao] of [
  [0, 'u'], [2500, 'u'], [2500, undefined], [0, undefined, 'depois'], [0, undefined, 'antes'],
  [0, undefined, 'antes', true],
  [0, undefined, 'antes', true, 'turno'],
  [0, undefined, 'antes', true, 'transcrição'],
] as const)
test(repeticao ? `reenvio de ${repeticao} após turn.done não reabre a fala` :
  semOrigem ? 'resumo e transcrição sem id após turn.done atendem uma única fala pendente' :
  tardia ? `reentrega sem id não repete o pedido com turn.done ${tardia} do resumo` :
  `resumo e transcrição geram um só pedido após ${pausa} ms (${turno ?? 'sem id de turno'})`, async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const js = readFileSync('src/app/tela/voz.js', 'utf8');
  const eventos: any[] = [];
  const { V, abrirCanal } = runInNewContext(js.slice(js.indexOf('const V ='), js.indexOf('function aoSom')) +
    '\n({ V, abrirCanal })', {
    setTimeout, clearTimeout, setInterval, clearInterval, performance, faixa() {},
    postar: async (_: string, dados: { eventos: unknown[] }) => eventos.push(...dados.eventos),
  });
  const c = { readyState: 'open', send() {}, onmessage: (_: { data: string }) => {} };
  const pc = { createDataChannel: () => c };
  Object.assign(V, { pc, sessao: 'lune', livre: true, direta: true, pelaTranscricao: true, tempos: [] });
  abrirCanal(pc, V, () => 'lune');
  V.pronto();
  const ouvir = (e: object) => c.onmessage({ data: JSON.stringify(e) });
  const entregar = (id: string, text: string, origem: string | undefined = turno) => ouvir({ type: 'delegation.created',
    item: { id, user_bidi_turn_id: origem, content: [{ text }] } });
  const frase = 'A biblioteca recebeu novos livros.';
  ouvir({ type: 'turn.created', turn: { id: 'u', role: 'user' } });
  ouvir({ type: 'input_transcript.added', item: { text: frase } });
  if (pausa) t.mock.timers.tick(pausa);
  const fim = { type: 'turn.done', turn: { id: 'u', role: 'user', transcript: frase } };
  if (tardia === 'antes') ouvir(fim);
  entregar('1', 'Chegaram livros à biblioteca', tardia === 'antes' && !semOrigem ? 'u' : turno);
  if (tardia === 'depois') ouvir(fim);
  if (repeticao === 'turno') ouvir({ type: 'turn.created', turn: { id: 'u', role: 'user' } });
  if (repeticao === 'transcrição') ouvir({ type: 'input_transcript.added', item: { turn_id: 'u', text: frase } });
  entregar('2', frase);
  if (tardia) ouvir({ type: 'turn.created', turn: { id: 'v', role: 'user' } });
  entregar('3', 'Que horas são?');
  ouvir({ type: 'turn.created', turn: { id: 'novo', role: 'user' } });
  ouvir({ type: 'input_transcript.added', item: { text: frase } });
  if (tardia) entregar('atrasada', 'Resumo anterior', 'u');
  entregar('4', frase, 'novo');
  await V.conta;
  assert.deepEqual(eventos.filter(e => e.type === 'delegation.created').map(e => e.item.id), ['1', '3', '4']);
  assert.deepEqual(eventos.filter(e => e.type === 'turn.done').map(e => e.turn.transcript), [frase, 'Que horas são?', frase]);
});
