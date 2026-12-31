import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
// @ts-expect-error script da habilidade, sem tipos
import * as sonorizar from '../skills/editar-video/scripts/sonorizar.mjs';
import { buildBrief } from '../src/video/brief.ts';
import { MANIFEST_VERSION, readyForFinalRender, sceneCacheKey, validateManifest } from '../src/video/manifest.ts';
import { renderWithRemotion, type RemotionStudioProps } from '../src/video/remotion-render.ts';
import { planRender } from '../src/video/render.ts';
import { buildScriptPrompt } from '../src/video/script.ts';
import { SONS, VOLUME_SOM_PADRAO, fracaoDoSom, gerarSom, momentoDaPalavra } from '../src/video/sons.ts';
import { resolveTemplateForStyle } from '../src/video/templates.ts';

const brief = buildBrief({ tema: 'Por que tudo cai junto', plataforma: 'youtube', duracaoAlvoSeg: 20, estilo: 'tech-em-obras' });

function manifesto(sons: unknown, extra: Record<string, unknown> = {}) {
  return validateManifest({
    version: MANIFEST_VERSION, jobId: 'sons-1', brief, titulo: 'Caiu', motorVisual: 'remotion', templateVisual: 'tech-em-obras', fontes: [],
    cenas: [1, 2].map((n) => ({
      n, narracao: 'O servidor caiu de novo', duracaoEstimadaSeg: 10, afirmacoes: [], visual: 'terminal', promptImagem: '',
      papelImagem: 'ilustracao', realistaGeradaPorIA: false, assetRef: null, ...(n === 1 ? { sons } : {}),
    })),
    ...extra,
  });
}

describe('efeitos sonoros por cena', () => {
  test('cada som é um WAV audível, sem estouro, com fim em silêncio e sempre igual', () => {
    for (const nome of SONS) {
      const wav = gerarSom(nome);
      assert.equal(wav.toString('latin1', 0, 4) + wav.toString('latin1', 8, 12), 'RIFFWAVE', nome);
      assert.equal(wav.readUInt32LE(40), wav.length - 44, nome);
      let pico = 0;
      for (let i = 44; i < wav.length; i += 2) pico = Math.max(pico, Math.abs(wav.readInt16LE(i)));
      assert.ok(pico > 25_000 && pico < 27_000, `${nome}: pico ${pico}`);
      assert.ok(Math.abs(wav.readInt16LE(wav.length - 2)) < 600, `${nome}: estala no fim`);
      assert.ok(wav.equals(gerarSom(nome)), nome);
    }
  });

  test('a habilidade editar-video toca os mesmos sons do estúdio', () => {
    assert.deepEqual(sonorizar.SONS, SONS);
    for (const nome of SONS) assert.ok(gerarSom(nome).equals(sonorizar.gerarSom(nome)), `${nome} mudou num lugar só`);
    assert.deepEqual(sonorizar.lerPedido('impacto=1.2:0.5'), { som: 'impacto', em: 1.2, volume: 0.5 });
    assert.equal(sonorizar.lerPedido('pop=3').volume, VOLUME_SOM_PADRAO);
    for (const ruim of ['pop', 'pop=', 'buzina=2', 'pop=1:2']) assert.throws(() => sonorizar.lerPedido(ruim), ruim);
  });

  test('o som entra na palavra; sem ela, no momento', () => {
    const fala = 'O servidor caiu de novo.';
    assert.equal(momentoDaPalavra(fala, 'O'), 0);
    assert.equal(momentoDaPalavra(fala, 'NOVO'), 16 / 21);
    assert.equal(momentoDaPalavra(fala, 'subiu'), null);
    assert.equal(fracaoDoSom({ som: 'pop', naPalavra: 'subiu', momento: 0.5 }, fala), 0.5);
    assert.equal(fracaoDoSom({ som: 'pop' }, fala), 0);
  });

  test('o manifesto recusa som ruim e avisa quando a palavra não existe ou o motor não toca', () => {
    for (const ruim of ['pop', [{ som: 'buzina' }], [{ som: 'pop', momento: 2 }], [{ som: 'pop', volume: -1 }], Array(5).fill({ som: 'pop' })]) {
      const r = manifesto(ruim);
      assert.ok(!r.ok && r.errors.some((e) => e.campo.startsWith('cenas[0].sons')), JSON.stringify(ruim));
    }
    const semPalavra = manifesto([{ som: 'pop', naPalavra: 'subiu' }]);
    assert.ok(semPalavra.ok && semPalavra.avisos.some((a) => a.includes('subiu')));
    const ffmpeg = manifesto([{ som: 'pop' }], { motorVisual: 'ffmpeg' });
    assert.ok(ffmpeg.ok && ffmpeg.avisos.some((a) => a.includes('não tocam')));
  });

  test('trocar o som não refaz a voz', () => {
    const a = manifesto([{ som: 'pop' }]);
    const b = manifesto([{ som: 'erro' }]);
    assert.ok(a.ok && b.ok);
    assert.equal(sceneCacheKey(a.manifest.cenas[0]!, brief), sceneCacheKey(b.manifest.cenas[0]!, brief));
  });

  test('o render grava os arquivos e usa a duração real da voz', async () => {
    const outDir = await mkdtemp(join(tmpdir(), 'night-sons-'));
    try {
      const r = manifesto([{ som: 'impacto', naPalavra: 'caiu' }, { som: 'pop', momento: 0.5, volume: 0.2 }]);
      assert.ok(r.ok);
      const plan = planRender(r.manifest, { imagePathFor: () => '', audioFor: (n) => ({ path: `/tmp/${n}.wav`, durationSec: 4 }) }, { outDir, preview: true, allowMissingImages: true });
      await renderWithRemotion(plan, r.manifest, { run: async () => ({ code: 0, stderr: '' }) });
      assert.deepEqual((await readdir(join(outDir, 'sons'))).sort(), ['impacto.wav', 'pop.wav']);
      const props = JSON.parse(await readFile(plan.outPath.replace(/\.mp4$/, '-props.json'), 'utf8')) as RemotionStudioProps;
      assert.deepEqual(props.scenes[0]?.sons, [
        { url: join(outDir, 'sons', 'impacto.wav'), emSec: (10 / 20) * 4, volume: VOLUME_SOM_PADRAO },
        { url: join(outDir, 'sons', 'pop.wav'), emSec: 2, volume: 0.2 },
      ]);
      assert.equal(props.scenes[1]?.sons, undefined);
    } finally {
      await rm(outDir, { recursive: true, force: true });
    }
  });
});

test('tech-em-obras: resolve pelo pedido, sai sem imagem e o roteiro conhece os sons', () => {
  for (const pedido of ['tecnologia com humor', 'vídeo tech engraçado', 'programação', 'tech-em-obras']) {
    assert.equal(resolveTemplateForStyle(pedido)?.id, 'tech-em-obras', pedido);
  }
  const r = manifesto(undefined);
  assert.ok(r.ok);
  assert.deepEqual(readyForFinalRender(r.manifest), { pronto: true, pendencias: [] });
  const sistema = buildScriptPrompt({ jobId: 'x', brief })[0]!.content;
  for (const nome of SONS) assert.ok(sistema.includes(`${nome} (`), nome);
  assert.match(sistema, /"templateVisual": "tech-em-obras"/);
});
