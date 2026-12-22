#!/usr/bin/env node
// Tira silêncio e trechos escolhidos de uma gravação. Uso: cortar.mjs <video> <pasta> [--silencio 0.6] [--folga 0.12] [--volume -35] [--tirar a-b,c-d]
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** Do que falta e do que sobra: os trechos que ficam. `folga` deixa um respiro de cada lado da fala. */
export function trechosQueFicam(duracao, silencios, tirar, folga) {
  const fora = [...silencios.map(([a, b]) => [a <= 0.01 ? 0 : a + folga, b >= duracao - 0.01 ? duracao : b - folga]), ...tirar].filter(([a, b]) => b - a > 0.05).sort((x, y) => x[0] - y[0]);
  const fica = []; let em = 0;
  for (const [a, b] of fora) { if (a - em > 0.15) fica.push([em, a]); em = Math.max(em, b); }
  if (duracao - em > 0.15) fica.push([em, duracao]);
  return fica.map(([a, b]) => [Math.round(a * 1000) / 1000, Math.round(b * 1000) / 1000]);
}
const roda = (bin, args) => { const r = spawnSync(bin, args, { encoding: 'utf8', maxBuffer: 1 << 28 }); if (r.error) throw new Error(`não achei o ${bin} neste computador`); return r; };

function main() {
  const [video, pasta, ...resto] = process.argv.slice(2);
  if (!video || !pasta) { console.error('uso: cortar.mjs <video> <pasta> [--silencio s] [--folga s] [--volume dB] [--tirar a-b,c-d]'); process.exit(3); }
  const op = (n, d) => { const i = resto.indexOf(`--${n}`); return i < 0 ? d : resto[i + 1]; };
  const dura = Number(op('silencio', 0.6)); const folga = Number(op('folga', 0.12)); const volume = Number(op('volume', -35));
  const tirar = String(op('tirar', '')).split(',').filter(Boolean).map((t) => t.split('-').map(Number)).filter(([a, b]) => b > a);
  const info = JSON.parse(roda('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', video]).stdout || '{}');
  const duracao = Number(info.format?.duration); if (!(duracao > 0)) throw new Error('não consegui ler a gravação');
  if (!info.streams.some((s) => s.codec_type === 'audio')) throw new Error('a gravação não tem som');
  const log = roda('ffmpeg', ['-hide_banner', '-nostats', '-i', video, '-af', `silencedetect=noise=${volume}dB:d=${dura}`, '-f', 'null', '-']).stderr;
  const ini = [...log.matchAll(/silence_start: (-?[\d.]+)/g)].map((m) => Math.max(0, Number(m[1]))); const fim = [...log.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]));
  const fica = trechosQueFicam(duracao, ini.map((a, i) => [a, fim[i] ?? duracao]), tirar, folga);
  if (!fica.length) throw new Error('nada sobrou: o volume da gravação é baixo? Tente --volume -45');
  mkdirSync(pasta, { recursive: true });
  const novo = fica.reduce((n, [a, b]) => n + b - a, 0);
  writeFileSync(path.join(pasta, 'cortes.json'), `${JSON.stringify({ video, antes: duracao, depois: Math.round(novo * 100) / 100, cortes: fica.length - 1, fica, tirar }, null, 2)}\n`);
  // Um filtro só, num arquivo: a lista de uma gravação longa não cabe na linha de comando do Windows.
  const f = fica.map(([a, b], i) => `[0:v]trim=${a}:${b},setpts=PTS-STARTPTS[v${i}];[0:a]atrim=${a}:${b},asetpts=PTS-STARTPTS,afade=t=in:d=0.01,afade=t=out:st=${Math.max(0, b - a - 0.01).toFixed(3)}:d=0.01[a${i}]`).join(';\n');
  const filtro = path.join(pasta, 'filtro.txt'); writeFileSync(filtro, `${f};\n${fica.map((_, i) => `[v${i}][a${i}]`).join('')}concat=n=${fica.length}:v=1:a=1[v][a]`);
  const saida = path.join(pasta, 'cortado.mp4');
  const r = roda('ffmpeg', ['-hide_banner', '-nostats', '-y', '-i', video, '-filter_complex_script', filtro, '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', saida]);
  if (r.status !== 0) throw new Error(`o ffmpeg parou: ${r.stderr.trim().split('\n').at(-1)}`);
  console.log(`${saida}: de ${duracao.toFixed(1)}s para ${novo.toFixed(1)}s, ${fica.length - 1} cortes`);
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) { try { main(); } catch (e) { console.error(`FALHOU ${e.message}`); process.exit(1); } }
