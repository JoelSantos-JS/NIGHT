// Liga a fábrica ao que já faz vídeo no DarkLune: o banco de trabalhos, o executor e a pasta de artefatos.
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { ArtifactStore } from '../artifacts/store.ts';
import type { Memory } from '../core/interfaces.ts';
import type { JobRunner } from '../jobs/runner.ts';
import type { Synth } from '../video/narrate.ts';
import { listVideoTemplates } from '../video/templates.ts';
import { mudarTom } from '../video/tom.ts';
import { escreverWav, lerWav, nivelar, semPontas } from '../video/wav.ts';
import type { OficinaDeVideo } from './trabalhador.ts';

export function oficinaDaCasa(memory: Memory, runner: JobRunner, store: ArtifactStore, mais: { duracao?: (caminho: string) => Promise<number>; amostra?: OficinaDeVideo['amostra'] } = {}): OficinaDeVideo {
  return {
    ...(mais.amostra ? { amostra: mais.amostra } : {}),
    criar: async (idempotencyKey, params) => (await memory.createJob({ kind: 'video', origin: 'fabrica', idempotencyKey, params })).job,
    ver: (id) => memory.getJob(id),
    rodar: (id) => runner.run(id),
    cancelar: (id) => runner.cancel(id),
    roteiro: async (id) => {
      try { return JSON.parse(await readFile(join(store.root, store.ref(id).slice('artefatos:'.length), 'manifesto.json'), 'utf8')); } catch { return null; }
    },
    saida: async (id) => {
      const nomes = new Set((await store.manifest(id))?.items.map((i) => i.name));
      for (const [arquivo, previa] of [[`${id}.mp4`, false], [`${id}-preview.mp4`, true]] as const) {
        const caminho = join(store.root, id, arquivo);
        if (nomes.has(arquivo) && existsSync(caminho)) {
          const duracao = await mais.duracao?.(caminho).catch(() => undefined);
          return { arquivo, caminho, previa, ...(duracao ? { duracao } : {}) };
        }
      }
      return null;
    },
  };
}

/** Modelos que a fábrica faz sozinha: os que não esperam imagem de fora. A conversa vem primeiro. */
export const modelosDaFabrica = () => listVideoTemplates().filter((t) => t.imagens !== 'required')
  .sort((a, b) => Number(b.id === 'conversa-2d') - Number(a.id === 'conversa-2d'))
  .map((t) => ({ id: t.id, nome: t.nome, formatos: t.formatos.map((f) => (f === 'vertical' ? 'em-pe' as const : 'deitado' as const)) }));

/** Uma frase curta com a voz e o tom do personagem, para ouvir na tela antes de usar. */
export const amostraDaVoz = (synth: Synth, pasta: string): NonNullable<OficinaDeVideo['amostra']> => async (p, idioma) => {
  const base = join(pasta, `amostra-${randomUUID()}`), cru = `${base}.wav`, pronto = `${base}-tom.wav`;
  await mkdir(pasta, { recursive: true });
  try {
    await synth(idioma === 'en' ? `Hi, I'm ${p.nome}. I did not do it.` : `Oi, eu sou ${p.nome}. Não fui eu.`, idioma === 'en' ? 'en' : 'pt-BR', cru, { voz: p.voz });
    if (p.tom) await mudarTom(cru, pronto, p.tom, lerWav(await readFile(cru)).taxa);
    return escreverWav(nivelar(semPontas(lerWav(await readFile(p.tom ? pronto : cru)))));
  } finally { await Promise.all([rm(cru, { force: true }), rm(pronto, { force: true })]); }
};
