// Liga a fábrica ao que já faz vídeo no DarkLune: o banco de trabalhos, o executor e a pasta de artefatos.
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ArtifactStore } from '../artifacts/store.ts';
import type { Memory } from '../core/interfaces.ts';
import type { JobRunner } from '../jobs/runner.ts';
import { listVideoTemplates } from '../video/templates.ts';
import type { OficinaDeVideo } from './trabalhador.ts';

export function oficinaDaCasa(memory: Memory, runner: JobRunner, store: ArtifactStore): OficinaDeVideo {
  return {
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
        if (nomes.has(arquivo) && existsSync(caminho)) return { arquivo, caminho, previa };
      }
      return null;
    },
  };
}

/** Modelos que a fábrica faz sozinha: os que não esperam imagem de fora. A conversa vem primeiro. */
export const modelosDaFabrica = () => listVideoTemplates().filter((t) => t.imagens !== 'required')
  .sort((a, b) => Number(b.id === 'conversa-2d') - Number(a.id === 'conversa-2d'))
  .map((t) => ({ id: t.id, nome: t.nome, formatos: t.formatos.map((f) => (f === 'vertical' ? 'em-pe' as const : 'deitado' as const)) }));
