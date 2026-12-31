#!/usr/bin/env node
// Põe efeito sonoro num vídeo pronto. Uso: sonorizar.mjs <video> <saida.mp4> som=segundo[:volume] ... | sonorizar.mjs --lista
// Os sons são calculados aqui, sem gravação de ninguém: podem ir em vídeo que vende.
// As receitas são as mesmas de src/video/sons.ts; tests/video-sons.test.ts reprova se uma mudar sem a outra.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const TAXA = 48_000;
/** Pico igual para todos: a diferença de volume fica só no manifesto. */
const PICO = 0.8;
const VOLUME = 0.35;

const TAU = Math.PI * 2;
const seno = (hz, t) => Math.sin(TAU * hz * t);
const quadrada = (hz, t) => (seno(hz, t) >= 0 ? 1 : -1);
/** Senoide que vai de `de` a `ate` Hz em `dur` segundos, sem estalo de fase. */
const varredura = (de, ate, dur, t) =>
  Math.sin(TAU * (de * t + ((ate - de) * t * t) / (2 * dur)));
/** Começa em `inicio`, cai pela metade a cada `meia` segundos. */
const golpe = (t, inicio, meia) =>
  t < inicio ? 0 : Math.min(1, (t - inicio) / 0.002) * 2 ** (-(t - inicio) / meia);
const sinoEm = (t, inicio, hz) =>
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
      const hz = nota[0] ;
      const local = t - nota[1] ;
      const treme = hz === 277 ? 0.9 * Math.sin(TAU * 5.5 * local) : 0;
      let v = 0;
      for (let h = 1; h <= 6; h++) v += Math.sin(TAU * hz * h * local + treme * h) / h;
      return Math.min(1, local / 0.03) * v * (hz === 277 ? Math.max(0, 1 - local / 0.98) : Math.min(1, (0.36 - local) / 0.04));
    },
  },
};

/** WAV PCM 16 bits mono. */
export function gerarSom(nome) {
  const receita= RECEITAS[nome];
  let semente = 0x9e3779b9;
  for (const letra of nome) semente = Math.imul(semente ^ letra.charCodeAt(0), 0x01000193) >>> 0;
  const ruido = () => {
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
    wav.writeInt16LE(Math.round(((amostras[i] * PICO) / maior) * 32767), 44 + i * 2);
  }
  return wav;
}

export const SONS = Object.keys(RECEITAS);

/** "impacto=1.2:0.5" vira { som, em, volume }. */
export function lerPedido(texto) {
  const m = /^([a-z]+)=(\d+(?:\.\d+)?)(?::(\d+(?:\.\d+)?))?$/.exec(texto);
  if (!m) throw new Error(`não entendi "${texto}"; escreva som=segundo, como impacto=1.2`);
  if (!SONS.includes(m[1])) throw new Error(`não tenho o som "${m[1]}"; tenho: ${SONS.join(', ')}`);
  const volume = m[3] === undefined ? VOLUME : Number(m[3]);
  if (volume > 1) throw new Error(`volume de "${texto}" vai de 0 a 1`);
  return { som: m[1], em: Number(m[2]), volume };
}

const roda = (bin, args) => { const r = spawnSync(bin, args, { encoding: 'utf8', maxBuffer: 1 << 26 }); if (r.error) throw new Error(`não achei o ${bin} neste computador`); return r; };

function main() {
  const [video, saida, ...resto] = process.argv.slice(2);
  if (video === '--lista') { for (const s of SONS) console.log(`${s}: ${RECEITAS[s].quando}`); return; }
  if (!video || !saida || !resto.length) { console.error('uso: sonorizar.mjs <video> <saida.mp4> som=segundo[:volume] ... (ou --lista)'); process.exit(3); }
  if (path.resolve(video) === path.resolve(saida)) throw new Error('a saída precisa ser outro arquivo');
  const pedidos = resto.map(lerPedido);
  const info = JSON.parse(roda('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', video]).stdout || '{}');
  const duracao = Number(info.format?.duration); if (!(duracao > 0)) throw new Error('não consegui ler o vídeo');
  const fora = pedidos.find((p) => p.em >= duracao); if (fora) throw new Error(`${fora.som}=${fora.em} passa do fim (${duracao.toFixed(1)}s)`);
  const temSom = info.streams.some((s) => s.codec_type === 'audio');
  const pasta = mkdtempSync(path.join(tmpdir(), 'sons-'));
  try {
    const base = temSom ? [] : ['-f', 'lavfi', '-t', String(duracao), '-i', 'anullsrc=r=48000:cl=stereo'];
    const primeira = temSom ? 1 : 2;
    const entradas = pedidos.flatMap((p) => { const f = path.join(pasta, `${p.som}.wav`); writeFileSync(f, gerarSom(p.som)); return ['-i', f]; });
    const filtros = pedidos.map((p, i) => `[${primeira + i}:a]aformat=channel_layouts=stereo,volume=${p.volume},adelay=${Math.round(p.em * 1000)}:all=1[s${i}]`);
    // normalize=0: o amix padrão abaixaria a voz a cada som somado. O limitador segura o pico.
    filtros.push(`[${temSom ? 0 : 1}:a]aresample=48000,aformat=channel_layouts=stereo[voz];[voz]${pedidos.map((_, i) => `[s${i}]`).join('')}amix=inputs=${pedidos.length + 1}:duration=first:normalize=0,alimiter=limit=0.95:level=0[a]`);
    const r = roda('ffmpeg', ['-hide_banner', '-nostats', '-y', '-i', video, ...base, ...entradas, '-filter_complex', filtros.join(';'), '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', saida]);
    if (r.status !== 0) throw new Error(`o ffmpeg parou: ${r.stderr.trim().split('\n').at(-1)}`);
  } finally { rmSync(pasta, { recursive: true, force: true }); }
  console.log(`${saida}: ${pedidos.length} sons`);
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) { try { main(); } catch (e) { console.error(`FALHOU ${e.message}`); process.exit(1); } }
