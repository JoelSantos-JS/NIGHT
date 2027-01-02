import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ArtifactStore } from '../src/artifacts/store.ts';
import { bocaDaFala } from '../src/video/boca.ts';
import { elencoPadrao, VOZES } from '../src/video/conversa.ts';
import { validateManifest, type VideoManifest } from '../src/video/manifest.ts';
import { Narrator, type Synth } from '../src/video/narrate.ts';
import { planRender } from '../src/video/render.ts';
import { buildRemotionProps } from '../src/video/remotion-render.ts';
import { buildScriptPrompt, generateManifest } from '../src/video/script.ts';
import { escreverWav, juntar, lerWav, nivelar, semPontas, type Audio } from '../src/video/wav.ts';
import { manifestoDaConversa } from '../scripts/demo-conversa.ts';
import { readFileSync } from 'node:fs';

const TAXA = 24_000;
const tom = (s: number, forca = 9000, mudo = 0): Audio => {
  const amostras = new Int16Array(Math.round((s + 2 * mudo) * TAXA));
  for (let i = Math.round(mudo * TAXA); i < Math.round((mudo + s) * TAXA); i++) amostras[i] = Math.round(Math.sin(i * 0.05) * forca);
  return { taxa: TAXA, amostras };
};
const erros = (m: unknown) => { const r = validateManifest(m); return r.ok ? [] : r.errors.map(e => `${e.campo}: ${e.problema}`); };

test('WAV: vai e volta, corta o silêncio das pontas e junta com os tempos certos', () => {
  const a = tom(0.5, 9000, 0.4);
  assert.deepEqual(lerWav(escreverWav(a)), a);
  const c = semPontas(a);
  assert.ok(Math.abs(c.amostras.length / TAXA - 0.56) < 0.01);
  const j = juntar([{ audio: c, antes: 0.1 }, { audio: c, antes: 0.5 }], 0.2);
  assert.ok(Math.abs(j.tempos[1]!.inicio - j.tempos[0]!.fim - 0.5) < 0.001);
  assert.throws(() => semPontas({ taxa: TAXA, amostras: new Int16Array(900) }), /muda/);
  assert.throws(() => lerWav(Buffer.from('nada')), /WAV/);
});

test('volume: voz baixa e voz alta saem na mesma altura, sem estourar', () => {
  const rms = (a: Audio) => Math.sqrt(a.amostras.reduce((n, x) => n + (x / 32768) ** 2, 0) / a.amostras.length);
  const baixa = nivelar(tom(0.5, 3000)), alta = nivelar(tom(0.5, 20000));
  assert.ok(Math.abs(rms(baixa) - rms(alta)) < 0.01, `${rms(baixa)} ${rms(alta)}`);
  const pico = tom(0.5, 2000); pico.amostras[3000] = 32000;
  assert.ok(Math.max(...nivelar(pico).amostras) <= 0.89 * 32767 + 1);
});

test('boca: fechada no silêncio, abre com o som, arredonda no O e não treme', () => {
  assert.match(bocaDaFala({ taxa: TAXA, amostras: new Int16Array(TAXA) }, 'oi'), /^0+$/);
  const { audio } = juntar([{ audio: tom(0.5), antes: 0.3 }, { audio: tom(0.5), antes: 0.4 }], 0.2);
  const b = bocaDaFala(audio, 'casa');
  assert.match(b, /^0{8,10}[123]+0{8,13}[123]+0+$/);
  assert.match(bocaDaFala(tom(0.6), 'ooo'), /4{6,}/);
  assert.equal(bocaDaFala(audio, 'casa'), b);
  for (const x of b.slice(1, -2).matchAll(/(\d)\1*/g)) assert.ok(x[0].length >= 2 || x.index === 0, b);
});

test('manifesto: falas mandam na narração e cada erro diz onde está', () => {
  const m = manifestoDaConversa('j', 'vertical');
  const r = validateManifest({ ...m, cenas: m.cenas.map(c => ({ ...c, narracao: 'outra coisa' })) });
  assert.ok(r.ok);
  assert.match(r.manifest.cenas[0]!.narracao, /^Bia, o mercado/);
  assert.deepEqual(validateManifest(JSON.parse(JSON.stringify(r.manifest))), r);
  const com = (f: (x: any) => void) => { const c = structuredClone(m) as any; f(c); return erros(c).join('\n'); };
  assert.match(com(x => { x.cenas[0].falas[1].de = 'zeca'; }), /falas\[1\]\.de: personagem não existe: zeca/);
  assert.match(com(x => { x.cenas[0].falas[0].emocao = 'louco'; }), /falas\[0\]\.emocao: esperava um de/);
  assert.match(com(x => { x.cenas[0].falas[0].texto = 'a'.repeat(300); }), /220/);
  assert.match(com(x => { x.cenas[0].falas[1].de = 'tonho'; }), /no máximo 2/);
  assert.match(com(x => { delete x.cenas[1].falas; }), /precisa de falas/);
  assert.match(com(x => { x.cenas[0].cenario = 'marte'; }), /cenario/);
  assert.match(com(x => { x.personagens[1].voz = '../x'; }), /personagens\[1\]\.voz/);
  assert.match(com(x => { delete x.personagens; }), /precisa de personagens/);
  for (const i of ['pt-BR', 'en'] as const) for (const p of elencoPadrao(i)) assert.ok((VOZES[i] as readonly string[]).includes(p.voz));
});

test('as vozes do serviço em Python são as mesmas daqui', () => {
  const py = readFileSync(new URL('../services/speech/night_speech/__main__.py', import.meta.url), 'utf8');
  const bloco = py.slice(py.indexOf('VIDEO_VOICES'), py.indexOf('SPEAK_ONLY'));
  const la = [...bloco.matchAll(/"([a-z]{2}_[a-z]+)"/g)].map(x => x[1]).sort();
  assert.deepEqual(la, [...VOZES['pt-BR'], ...VOZES.en].sort());
});

test('narração: cada fala com a sua voz, só a linha mudada é refeita, e a boca chega ao estúdio', async t => {
  const pasta = mkdtempSync(join(tmpdir(), 'night-conv-')); t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const pedidos: [string, string | undefined][] = [], tons: number[] = [];
  const synth: Synth = async (texto, _l, arquivo, o) => { pedidos.push([texto, o?.voz]); writeFileSync(arquivo, escreverWav(tom(0.3 + texto.length / 60, 9000, 0.3))); return { audioSeconds: 1 }; };
  const store = new ArtifactStore(join(pasta, 'a'));
  const n = new Narrator(synth, store, { workDir: join(pasta, 't'), tom: async (e, s, x) => { tons.push(x); writeFileSync(s, readFileSync(e)); } });
  const m: VideoManifest = manifestoDaConversa('j', 'vertical');
  const r = await n.narrateAll('j', m);
  assert.equal(pedidos.length, 13);
  assert.deepEqual(pedidos.slice(0, 2).map(x => x[1]), ['pm_santa', 'pf_dora']);
  assert.deepEqual(tons, [-1.5, -1.5]);
  const de = await n.narrateAll('j', m);
  assert.equal(pedidos.length, 13);
  assert.ok(de.scenes.every(s => s.reused));
  assert.deepEqual(de.scenes[0]!.falas, r.scenes[0]!.falas);
  const outro = structuredClone(m); outro.cenas[0]!.falas![1]!.texto = 'Quanto mesmo?';
  await n.narrateAll('j', outro);
  assert.deepEqual(pedidos.slice(13), [['Quanto mesmo?', 'pf_dora']]);

  const plan = planRender(m, { imagePathFor: () => '', audioFor: c => { const s = r.scenes[c - 1]!; return { path: s.file, durationSec: s.durationSec, falas: s.falas }; } }, { outDir: pasta, allowMissingImages: true });
  const props = buildRemotionProps(plan, m);
  const f = props.scenes[0]!.falas!;
  assert.equal(props.templateId, 'conversa-2d');
  assert.deepEqual([f[0]!.de, f[0]!.gesto, props.personagens!.length], ['nilo', 'explica', 3]);
  for (let i = 1; i < f.length; i++) assert.ok(f[i]!.inicioSec > f[i - 1]!.fimSec);
  assert.ok(f.every(x => Math.abs(x.boca.length - (x.fimSec - x.inicioSec) * 30) <= 1.01));
});

test('roteiro: o pedido explica o diálogo e a ficha do elenco é sempre a nossa', async () => {
  const m = manifestoDaConversa('j', 'vertical');
  const pedido = buildScriptPrompt({ jobId: 'j', brief: m.brief })[0]!.content;
  for (const x of ['"falas"', '"nilo"', 'cozinha', 'última fala']) assert.ok(pedido.includes(x), x);
  const r = await generateManifest({ generator: async () => JSON.stringify({ ...m, personagens: [{ id: 'x' }], templateVisual: 'stickman-2d' }) }, { jobId: 'j', brief: m.brief });
  assert.ok(r.status === 'ok');
  assert.deepEqual([r.manifest.personagens, r.manifest.templateVisual], [elencoPadrao('pt-BR'), 'conversa-2d']);
});
