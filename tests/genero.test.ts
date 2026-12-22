// A voz de cada bot e o gênero que vem dela: pelo som, pela conta ou pelo dono, nunca pelo nome.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { generoPelaDescricao, generoPeloTom, linhaDoGenero, pedeGenero, Vozes } from '../src/bots/genero.ts';
import { VozAoVivo, vozesDaConta, type RpcCliente } from '../src/app/voz-ao-vivo.ts';
import { regraDoBot } from '../src/app/voz-bots.ts';
import { ficha, fim, montarCasa, type Roteiro } from './casa-ajuda.ts';
// @ts-expect-error a tela é JavaScript puro
import { tomDoSom } from '../src/app/tela/tom.js';

const novas = () => new Vozes(path.join(mkdtempSync(path.join(tmpdir(), 'vozes-')), 'vozes.json'));

/** Uma vogal: o tom e os harmônicos dele, com um pouco de vibrato e pausas. */
function fala(hz: number, taxa = 24_000, s = 3): Float32Array {
  const x = new Float32Array(taxa * s); let fase = 0;
  for (let i = 0; i < x.length; i++) {
    fase += (2 * Math.PI * hz * (1 + 0.05 * Math.sin(i / taxa * 12))) / taxa;
    const v = Math.floor(i / (taxa * 0.4)) % 3 === 2 ? 0 : 1;
    x[i] = v * 0.2 * (0.6 * Math.sin(fase) + Math.sin(2 * fase + 1) + 0.7 * Math.sin(3 * fase) + 0.4 * Math.sin(5 * fase + 2));
  }
  return x;
}

test('o tom sai do som, e o meio-termo não decide', () => {
  for (const hz of [95, 120, 200, 240]) { const m = tomDoSom(fala(hz), 24_000) as number; assert.ok(Math.abs(m - hz) < hz * 0.07, `${hz} deu ${m}`); }
  assert.equal(tomDoSom(new Float32Array(48_000), 24_000), null);
  assert.equal(generoPeloTom(110), 'masculino'); assert.equal(generoPeloTom(210), 'feminino'); assert.equal(generoPeloTom(152), null); assert.equal(generoPeloTom(NaN), null);
});

test('a descrição só vale quando diz; o som passa por cima dela e o dono por cima de tudo', () => {
  assert.equal(generoPelaDescricao('Warm female voice'), 'feminino'); assert.equal(generoPelaDescricao('A man, calm'), 'masculino'); assert.equal(generoPelaDescricao('Bright and upbeat'), null);
  assert.equal(pedeGenero('feminina'), 'feminino'); assert.equal(pedeGenero('masculino'), 'masculino'); assert.equal(pedeGenero('juniper'), null);
  const v = novas();
  assert.equal(v.de('hanul'), null, 'nome sozinho não diz nada');
  assert.ok(v.anotar('hanul', { genero: 'masculino', fonte: 'conta' })); assert.ok(v.anotar('hanul', { genero: 'feminino', fonte: 'som', hz: 205 }));
  assert.equal(v.anotar('hanul', { genero: 'masculino', fonte: 'conta' }), false); assert.equal(v.de('hanul')?.genero, 'feminino');
  v.anotar('hanul', { genero: 'masculino', fonte: 'dono' }); assert.equal(v.anotar('hanul', { genero: 'feminino', fonte: 'som' }), false); assert.equal(v.de('hanul')?.genero, 'masculino');
  v.anotar('hanul', { genero: null, fonte: 'dono' }); assert.equal(v.de('hanul'), null);
});

test('bot novo: voz livre do gênero pedido; acabaram, divide a menos usada', () => {
  const v = novas();
  assert.deepEqual(v.escolher(['cove', 'juniper', 'maple'], ['juniper'], 'feminino'), { voz: 'maple', repetida: 0 });
  assert.deepEqual(v.escolher(['juniper', 'maple'], ['juniper', 'juniper', 'maple'], 'feminino'), { voz: 'maple', repetida: 1 });
  assert.equal(v.escolher(['rio', 'cove'], []).voz, 'cove', 'prefere a que já se sabe como soa');
});

test('o prompt e a voz dizem como ele fala de si e dos colegas', () => {
  const t = linhaDoGenero({ nome: 'design', genero: 'feminino' }, [{ nome: 'design', genero: 'feminino' }, { nome: 'dr-night', genero: 'masculino' }, { nome: 'olheiro', genero: null }]);
  assert.match(t, /Fale de você no feminino/); assert.match(t, /no masculino \(o, ele\): Dr\. Lune/); assert.doesNotMatch(t, /Olheiro|: Design/);
  assert.equal(linhaDoGenero({ nome: 'x', genero: null }, []), '');
  assert.match(regraDoBot({ nome: 'design', titulo: 't', voz: 'juniper', personalidade: null, genero: 'feminino' }), /fala de você no feminino/i);
});

/** Codex novo: a voz é da conta. `naAbertura` anota qual estava escolhida quando a sessão abriu. */
class CodexNovo extends EventEmitter implements RpcCliente {
  static conta = 'sol'; static naAbertura: string[] = []; static quebra = ''; static descricao = '';
  iniciar(): void {} avisar(): void {} responder(): void {} responderErro(): void {} parar(): void {}
  async pedir(m: string, p: object): Promise<Record<string, unknown>> {
    await new Promise((r) => setTimeout(r, 2));
    if (m === CodexNovo.quebra) throw new Error('não deu');
    if (m === 'initialize') return { userAgent: 'codex/0.179.0 (Linux)' };
    if (m === 'config/read') return { config: { mcp_servers: {} } };
    if (m === 'thread/start') return { thread: { id: 't' } };
    if (m === 'account/voiceSettings/read') return { selected: CodexNovo.conta, voices: ['sol', 'juniper', 'cove'].map((voice) => ({ voice, name: voice, description: CodexNovo.descricao, previewUrl: 'https://cdn.openai.com/a.mp3' })) };
    if (m === 'account/voiceSettings/write') { CodexNovo.conta = (p as { voice: string }).voice; return {}; }
    if (m === 'thread/realtime/start') { assert.equal('voice' in p, false); CodexNovo.naAbertura.push(CodexNovo.conta); setTimeout(() => this.emit('notificacao', { method: 'thread/realtime/sdp', params: { threadId: 't', sdp: 'v=0' } }), 5); }
    return {};
  }
}
const voz = (v: Vozes) => new VozAoVivo({ pedir: async () => ({ texto: '' }), criarCliente: () => new CodexNovo(), vozes: v });

test('Codex novo: cada bot abre com a sua voz, uma troca por vez, e a voz do dono volta', async () => {
  const v = novas(); v.trocarNaConta = true; CodexNovo.naAbertura = []; CodexNovo.conta = 'sol';
  const a = voz(v); const b = voz(v);
  const [ra] = await Promise.all([a.iniciar('v=0', { voz: 'juniper' }), b.iniciar('v=0', { voz: 'cove' })]);
  assert.deepEqual(CodexNovo.naAbertura, ['juniper', 'cove']); assert.equal(CodexNovo.conta, 'sol'); assert.equal(v.vozDaConta, null); assert.equal(a.vozDaSessao(ra.sessionId), 'juniper');
  await a.pararTudo(); await b.pararTudo();
});

test('Codex novo sem a permissão: não mexe na conta e avisa', async () => {
  const v = novas(); CodexNovo.naAbertura = []; CodexNovo.conta = 'sol'; const a = voz(v);
  await a.iniciar('v=0', { voz: 'juniper' }); assert.deepEqual(CodexNovo.naAbertura, ['sol']); assert.match(JSON.stringify(a.eventosDesde(0)), /Vozes do time/); await a.pararTudo();
});

test('a abertura falha ou o programa caiu no meio: a voz do dono volta do mesmo jeito', async () => {
  const v = novas(); v.trocarNaConta = true; CodexNovo.conta = 'sol'; CodexNovo.quebra = 'thread/realtime/start';
  await assert.rejects(voz(v).iniciar('v=0', { voz: 'juniper' })); assert.equal(CodexNovo.conta, 'sol'); CodexNovo.quebra = '';
  // Caiu no meio: a conta ficou com a do bot e a do dono está guardada. Com a troca já desligada, ainda assim volta.
  v.vozDaConta = 'sol'; v.trocarNaConta = false; CodexNovo.conta = 'cove'; const a = voz(v);
  await a.iniciar('v=0', { voz: 'juniper' }); assert.equal(CodexNovo.conta, 'sol'); assert.equal(v.vozDaConta, null); await a.pararTudo();
});

test('as vozes da conta vêm com amostra, e a descrição que diz o gênero vale', async () => {
  CodexNovo.descricao = 'Calm male voice'; const c = await vozesDaConta(() => new CodexNovo()); assert.equal(c.vozes.length, 3); assert.equal(c.vozes[0]!.amostra, 'https://cdn.openai.com/a.mp3'); CodexNovo.descricao = '';
});

test('na casa: o bot sabe o gênero da voz dele, e Dr. Lune cria e troca voz quando o dono pede', async () => {
  let vez = 0; const roteiro: Roteiro = () => (++vez, fim('ok'));
  const c = await montarCasa((x) => roteiro(x), [ficha('dr-night', { comanda: true, criaBots: true, voz: 'cove' }), ficha('design', { voz: 'juniper' })]);
  try {
    const g = c.casa.o.orquestra as unknown as { runner: { o: { casa: { genero(b: string): string } } } };
    assert.match(g.runner.o.casa.genero('design'), /feminino.*Dr\. Lune/s);
    const m = await c.casa.principal.mudarBot('dr-night', 'design', { voz: 'masculina' }, 'ele pediu', 'voz masculina');
    assert.ok(m); assert.equal(c.casa.vozes.de(c.casa.bot('design')!.voz)?.genero, 'masculino'); assert.notEqual(c.casa.bot('design')!.voz, 'cove');
    await assert.rejects(c.casa.principal.mudarBot('dr-night', 'design', { voz: 'inventada' }, 'x', 'y'), /não existe/);
  } finally { await c.fechar(); }
});
