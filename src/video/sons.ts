// Efeitos sonoros por cena, para todos os templates do estúdio.
// Origem: cada som é calculado neste arquivo (senoide, ruído e envelope). Não há gravação,
// amostra nem pacote de terceiros, então o vídeo pode ser vendido sem licença de som.
// O ruído usa semente fixa: o mesmo nome gera sempre o mesmo arquivo.

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const TAXA = 48_000;
/** Pico igual para todos: a diferença de volume fica só no manifesto. */
const PICO = 0.8;
/** Baixo o bastante para a narração continuar clara. */
export const VOLUME_SOM_PADRAO = 0.35;
export const MAX_SONS_POR_CENA = 4;

type Onda = (t: number, ruido: () => number) => number;
interface Receita {
  quando: string;
  duracaoSeg: number;
  onda: Onda;
}

const TAU = Math.PI * 2;
const seno = (hz: number, t: number): number => Math.sin(TAU * hz * t);
const quadrada = (hz: number, t: number): number => (seno(hz, t) >= 0 ? 1 : -1);
/** Senoide que vai de `de` a `ate` Hz em `dur` segundos, sem estalo de fase. */
const varredura = (de: number, ate: number, dur: number, t: number): number =>
  Math.sin(TAU * (de * t + ((ate - de) * t * t) / (2 * dur)));
/** Começa em `inicio`, cai pela metade a cada `meia` segundos. */
const golpe = (t: number, inicio: number, meia: number): number =>
  t < inicio ? 0 : Math.min(1, (t - inicio) / 0.002) * 2 ** (-(t - inicio) / meia);
const sinoEm = (t: number, inicio: number, hz: number): number =>
  golpe(t, inicio, 0.16) * (seno(hz, t) + 0.5 * seno(hz * 2.76, t) + 0.25 * seno(hz * 5.4, t));

const RECEITAS = {
  whoosh: {
    quando: 'troca de cena, algo que passa rápido',
    duracaoSeg: 0.45,
    onda: (t, r) => Math.sin((Math.PI * t) / 0.45) ** 2 * (r() * 0.7 + r() * varredura(300, 1800, 0.45, t)),
  },
  pop: {
    quando: 'item ou selo que aparece',
    duracaoSeg: 0.14,
    onda: (t) => golpe(t, 0, 0.025) * varredura(320, 1100, 0.14, t),
  },
  clique: {
    quando: 'botão, escolha',
    duracaoSeg: 0.08,
    onda: (t, r) => golpe(t, 0, 0.004) * r() + 0.6 * golpe(t, 0.035, 0.006) * seno(2400, t),
  },
  teclado: {
    quando: 'texto ou código sendo digitado',
    duracaoSeg: 1,
    onda: (t, r) => {
      let v = 0;
      for (const em of [0.02, 0.13, 0.21, 0.36, 0.45, 0.53, 0.7, 0.78, 0.9]) {
        v += golpe(t, em, 0.006) * (r() + 0.5 * seno(1500 + em * 900, t));
      }
      return v;
    },
  },
  erro: {
    quando: 'falha, resposta errada',
    duracaoSeg: 0.5,
    onda: (t) => (t < 0.18 || (t > 0.24 && t < 0.46) ? 0.6 * quadrada(130, t) + 0.4 * quadrada(155, t) : 0),
  },
  sino: {
    quando: 'acerto, aviso que chegou',
    duracaoSeg: 1.1,
    onda: (t) => sinoEm(t, 0, 1046) + sinoEm(t, 0.12, 1568),
  },
  impacto: {
    quando: 'revelação, número grande',
    duracaoSeg: 1.1,
    onda: (t, r) => golpe(t, 0, 0.18) * varredura(110, 34, 1.1, t) + 0.35 * golpe(t, 0, 0.03) * r(),
  },
  subida: {
    quando: 'tensão antes da virada',
    duracaoSeg: 1.4,
    onda: (t, r) => (t / 1.4) ** 2 * (0.7 * varredura(180, 1400, 1.4, t) + 0.4 * r()),
  },
  risco: {
    quando: 'interrupção, "espera aí"',
    duracaoSeg: 0.5,
    onda: (t, r) =>
      Math.sin((Math.PI * t) / 0.5) * (0.6 * varredura(1900, 260, 0.5, t) * Math.abs(seno(9, t)) + 0.5 * r() * Math.abs(seno(7, t))),
  },
  caixa: {
    quando: 'dinheiro, preço',
    duracaoSeg: 1.1,
    onda: (t, r) => 0.8 * golpe(t, 0, 0.02) * r() + 0.6 * golpe(t, 0.09, 0.02) * r() + sinoEm(t, 0.17, 2093),
  },
  glitch: {
    quando: 'tela travando, sistema caindo',
    duracaoSeg: 0.4,
    onda: (t, r) => {
      const passo = Math.floor(t / 0.04);
      if (passo % 3 === 2) return 0;
      return 0.6 * quadrada(200 + ((passo * 377) % 1300), t) + 0.4 * r();
    },
  },
  trombone: {
    quando: 'fracasso cômico no fim da piada',
    duracaoSeg: 1.7,
    onda: (t) => {
      const nota = t < 0.36 ? [311, 0] : t < 0.72 ? [294, 0.36] : [277, 0.72];
      const hz = nota[0]!;
      const local = t - nota[1]!;
      const treme = hz === 277 ? 0.9 * Math.sin(TAU * 5.5 * local) : 0;
      let v = 0;
      for (let h = 1; h <= 6; h++) v += Math.sin(TAU * hz * h * local + treme * h) / h;
      return Math.min(1, local / 0.03) * v * (hz === 277 ? Math.max(0, 1 - local / 0.98) : Math.min(1, (0.36 - local) / 0.04));
    },
  },
} as const satisfies Record<string, Receita>;

export type SomNome = keyof typeof RECEITAS;
export const SONS = Object.keys(RECEITAS) as SomNome[];

export interface SomDaCena {
  som: SomNome;
  /** Palavra da narração em que o som entra; ganha de `momento`. */
  naPalavra?: string;
  /** 0 = começo da cena, 1 = fim. Fração, porque a voz é que decide a duração real. */
  momento?: number;
  /** 0 a 1; padrão VOLUME_SOM_PADRAO. */
  volume?: number;
}

export function ehSom(valor: unknown): valor is SomNome {
  return typeof valor === 'string' && Object.hasOwn(RECEITAS, valor);
}

const limpar = (texto: string): string =>
  texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Fração da cena em que a palavra começa, na mesma conta da legenda; null se não está lá. */
export function momentoDaPalavra(narracao: string, palavra: string): number | null {
  const alvo = limpar(palavra);
  if (alvo === '') return null;
  const palavras = narracao.trim().split(/\s+/);
  const peso = (p: string): number => Math.max(2, p.length);
  const total = palavras.reduce((soma, p) => soma + peso(p), 0);
  let antes = 0;
  for (const p of palavras) {
    if (limpar(p) === alvo) return antes / total;
    antes += peso(p);
  }
  return null;
}

export function fracaoDoSom(som: SomDaCena, narracao: string): number {
  const pelaPalavra = som.naPalavra === undefined ? null : momentoDaPalavra(narracao, som.naPalavra);
  return pelaPalavra ?? som.momento ?? 0;
}

/** WAV PCM 16 bits mono. */
export function gerarSom(nome: SomNome): Buffer {
  const receita: Receita = RECEITAS[nome];
  let semente = 0x9e3779b9;
  for (const letra of nome) semente = Math.imul(semente ^ letra.charCodeAt(0), 0x01000193) >>> 0;
  const ruido = (): number => {
    semente ^= semente << 13;
    semente ^= semente >>> 17;
    semente ^= semente << 5;
    semente >>>= 0;
    return semente / 0x7fffffff - 1;
  };

  const total = Math.round(receita.duracaoSeg * TAXA);
  const amostras = new Float64Array(total);
  let maior = 0;
  for (let i = 0; i < total; i++) {
    // Os últimos 5 ms descem a zero para o corte não estalar.
    const v = receita.onda(i / TAXA, ruido) * Math.min(1, (total - i) / (TAXA * 0.005));
    amostras[i] = v;
    maior = Math.max(maior, Math.abs(v));
  }

  const wav = Buffer.alloc(44 + total * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + total * 2, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(TAXA, 24);
  wav.writeUInt32LE(TAXA * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(total * 2, 40);
  for (let i = 0; i < total; i++) {
    wav.writeInt16LE(Math.round(((amostras[i]! * PICO) / maior) * 32767), 44 + i * 2);
  }
  return wav;
}

/** Caminho fixo por nome: cenas que repetem o som usam o mesmo arquivo. */
export function caminhoDoSom(pasta: string, nome: SomNome): string {
  return join(pasta, `${nome}.wav`);
}

export async function gravarSons(pasta: string, nomes: Iterable<SomNome>): Promise<void> {
  const unicos = new Set(nomes);
  if (unicos.size === 0) return;
  await mkdir(pasta, { recursive: true });
  for (const nome of unicos) await writeFile(caminhoDoSom(pasta, nome), gerarSom(nome));
}

/** Instrução para quem escreve o roteiro. */
export function dicaDeSons(): string {
  const lista = SONS.map((nome) => `${nome} (${RECEITAS[nome].quando})`).join(', ');
  return (
    '"sons" é opcional por cena: [{ "som": "impacto", "naPalavra": "caiu" }]. naPalavra é uma palavra da narração da cena; '
    + `sem ela, use "momento" de 0 a 1. No máximo ${MAX_SONS_POR_CENA} por cena, só onde há corte, virada ou piada; cena sem motivo fica sem som. `
    + `Sons: ${lista}.`
  );
}
