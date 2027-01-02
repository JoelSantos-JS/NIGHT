// Vídeo de prova do modelo conversa-2d, com a voz do serviço do DarkLune:
//   node --import tsx scripts/demo-conversa.ts [em-pe|deitado] [pasta]
// Não usa IA de texto nem rede: o roteiro está aqui embaixo e é nosso.
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ArtifactStore } from '../src/artifacts/store.ts';
import { SpeechService } from '../src/speech/speech-service.ts';
import { VideoAgent } from '../src/video/agent.ts';
import { buildBrief } from '../src/video/brief.ts';
import { elencoPadrao, juntarFalas, type Fala } from '../src/video/conversa.ts';
import { estimateDuration, type VideoManifest } from '../src/video/manifest.ts';
import { Narrator, type Synth } from '../src/video/narrate.ts';

const f = (de: string, texto: string, emocao: Fala['emocao'], gesto: Fala['gesto'] = 'parado', mais: Partial<Fala> = {}): Fala => ({ de, texto, emocao, gesto, camera: 'auto', ...mais });
const CENAS: { cenario: string; falas: Fala[] }[] = [
  { cenario: 'cozinha', falas: [
    f('nilo', 'Bia, o mercado quis me cobrar a sacola!', 'bravo', 'explica'),
    f('bia', 'Quanto?', 'neutro'),
    f('nilo', 'Dez centavos!', 'bravo', 'aponta'),
    f('bia', 'E cadê a compra?', 'desconfiado'),
    f('nilo', 'Deixei lá.', 'sem-graca', 'cruza-bracos', { pausa: 0.55 }),
    f('bia', 'Você deixou a compra inteira?', 'surpreso', 'da-de-ombros'),
    f('nilo', 'Por princípio!', 'feliz', 'comemora'),
    f('bia', 'E a gente janta o quê?', 'bravo', 'explica'),
    f('nilo', 'Princípio.', 'sem-graca', 'da-de-ombros', { pausa: 0.7, camera: 'perto' }),
  ] },
  { cenario: 'loja', falas: [
    f('nilo', 'Voltei pela compra.', 'sem-graca', 'mao-na-cabeca'),
    f('tonho', 'Guardei tudo para o senhor.', 'feliz'),
    f('nilo', 'Que maravilha! Quanto eu devo?', 'feliz', 'comemora'),
    f('tonho', 'Nada. Só os dez centavos da sacola.', 'neutro', 'explica', { pausa: 0.6, camera: 'perto' }),
  ] },
];

export function manifestoDaConversa(jobId: string, formato: 'vertical' | 'horizontal'): VideoManifest {
  const cenas = CENAS.map((c, i) => ({
    n: i + 1, narracao: juntarFalas(c.falas), duracaoEstimadaSeg: estimateDuration(juntarFalas(c.falas), 'pt-BR'), afirmacoes: [], visual: `Conversa em ${c.cenario}`,
    promptImagem: '', papelImagem: 'ilustracao' as const, realistaGeradaPorIA: false, assetRef: null, ...c,
  }));
  return {
    version: 'cenas/1', jobId, titulo: 'A sacola de dez centavos', fontes: [], cenas, motorVisual: 'remotion', templateVisual: 'conversa-2d', personagens: elencoPadrao('pt-BR'),
    brief: buildBrief({ tema: 'A sacola de dez centavos', formato, estilo: 'conversa-2d', duracaoAlvoSeg: Math.max(15, Math.round(cenas.reduce((n, c) => n + c.duracaoEstimadaSeg, 0))) }),
  };
}

export async function fazerDemo(synth: Synth, formato: 'vertical' | 'horizontal', pasta: string): Promise<string> {
  await mkdir(pasta, { recursive: true });
  const jobId = `demo-conversa-${formato}`;
  const store = new ArtifactStore(join(pasta, 'artefatos'));
  const narrator = new Narrator(synth, store, { workDir: join(pasta, 'trabalho') });
  let etapa = Date.now();
  const agente = new VideoAgent({
    store, narrator, workDir: join(pasta, 'trabalho'), images: { find: async () => null },
    aoAndar: (_, m) => { console.log(`${((Date.now() - etapa) / 1000).toFixed(1)} s · ${m}`); etapa = Date.now(); },
  });
  const { runId } = await agente.start({ contract: 'worker/1', jobId, kind: 'video', params: { manifest: manifestoDaConversa(jobId, formato) }, limits: {} });
  await agente.whenDone(runId);
  const r = await agente.result(runId);
  if (r.state !== 'succeeded' || r.error) throw new Error(r.error ?? r.message ?? r.state);
  return join(store.root, jobId, `${jobId}.mp4`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const voz = new SpeechService({ NIGHT_SPEECH_SO_FALA: '1' });
  await voz.start();
  try {
    const formato = process.argv[2] === 'deitado' ? 'horizontal' : 'vertical';
    console.log(await fazerDemo((t, l, a, o) => voz.synthesizeToFile(t, l, a, o), formato, resolve(process.argv[3] ?? join(tmpdir(), 'darklune-demo'))));
  } finally { await voz.close(); }
}
