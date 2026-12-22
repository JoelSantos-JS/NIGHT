// Fase 7 completa: o que o DarkLune tira do arquivo de vídeo com ffmpeg (formato, cortes de cena, quadros e o áudio em
// 16 kHz mono para o Whisper). Reaproveita a análise de referência de src/video (ffprobe e detecção de cena).

import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import type { Executar } from '../bots/runner.ts';
import { parseSceneCuts, sceneCutDetectArgs } from '../video/reference.ts';
import { parseProbe, probeArgs, type ProbeInfo } from '../video/review.ts';

export const binFfmpeg = () => process.env.NIGHT_FFMPEG || 'ffmpeg';
export const binFfprobe = () => process.env.NIGHT_FFPROBE || 'ffprobe';

const rodar = async (executar: Executar, bin: string, args: string[], cwd: string, sinal: AbortSignal) => {
  const s = await executar({ bin, args, cwd, env: process.env }, sinal);
  if (s.code === null && /ENOENT/.test(s.stderr)) throw new Error(`${path.basename(bin)} não está instalado neste PC (o DarkLune usa o ffmpeg para ver o vídeo)`);
  return s;
};

export async function sondar(executar: Executar, video: string, sinal: AbortSignal): Promise<ProbeInfo> {
  const s = await rodar(executar, binFfprobe(), probeArgs(video), path.dirname(video), sinal);
  if (s.code !== 0) throw new Error(`o ffprobe não leu o vídeo: ${s.stderr.trim().slice(-200)}`);
  return parseProbe(s.stdout);
}

/** Instantes das mudanças de cena (cortes). Sem ffmpeg funcionando, lista vazia. */
export async function cortes(executar: Executar, video: string, sinal: AbortSignal, limiar = 0.35): Promise<number[]> {
  const s = await rodar(executar, binFfmpeg(), sceneCutDetectArgs(video, limiar), path.dirname(video), sinal);
  return s.code === 0 ? parseSceneCuts(s.stderr) : [];
}

/**
 * Quais quadros olhar: os 3 primeiros segundos (o gancho), logo depois de cada corte e, se sobrar, espaçados no resto.
 * Sem dois quadros a menos de 1 s um do outro, no máximo `max`.
 */
export function instantesDosQuadros(duracao: number, cortesS: number[], max = 24): number[] {
  if (!(duracao > 0)) return [];
  const fim = Math.max(0, duracao - 0.2);
  const escolhidos: number[] = [];
  const cabe = (t: number) => escolhidos.every((x) => Math.abs(x - t) >= 1);
  const por = (t: number) => { if (escolhidos.length < max && t < fim && cabe(t)) { escolhidos.push(Math.round(t * 10) / 10); return true; } return false; };
  for (const t of [0.3, 1.5, 2.8]) por(t);
  // Logo depois de cada corte (a cena nova); se colar num quadro já escolhido, um pouco mais adiante na mesma cena.
  for (const [i, c] of cortesS.entries()) {
    const proximo = cortesS[i + 1] ?? Infinity;
    if (!por(c + 0.3) && c + 1.2 < proximo) por(c + 1.2);
  }
  // Preenche os vazios grandes (vídeo sem corte, fala longa) com quadros espaçados.
  const passo = Math.max(1.5, duracao / Math.max(1, max - escolhidos.length + 1));
  for (let t = passo; t < fim && escolhidos.length < max; t += passo) {
    if (cabe(t)) escolhidos.push(Math.round(t * 10) / 10);
  }
  return escolhidos.sort((a, b) => a - b).slice(0, max);
}

/** Extrai os quadros em JPEG de 512 px de largura (leve para o modelo de visão). */
export async function extrairQuadros(executar: Executar, video: string, instantes: number[], pasta: string, sinal: AbortSignal): Promise<{ arquivo: string; t: number }[]> {
  mkdirSync(pasta, { recursive: true });
  const out: { arquivo: string; t: number }[] = [];
  for (const [i, t] of instantes.entries()) {
    const arquivo = path.join(pasta, `quadro-${String(i + 1).padStart(2, '0')}-${t.toFixed(1)}s.jpg`);
    if (!existsSync(arquivo)) {
      const s = await rodar(executar, binFfmpeg(), ['-hide_banner', '-loglevel', 'error', '-y', '-ss', t.toFixed(2), '-i', video,
        '-frames:v', '1', '-vf', 'scale=512:-2', '-q:v', '4', arquivo], pasta, sinal);
      if (s.code !== 0) continue;
    }
    if (existsSync(arquivo)) out.push({ arquivo, t });
  }
  return out;
}

/** Áudio em WAV 16 kHz mono (o que o Whisper quer). */
export async function paraWav(executar: Executar, entrada: string, saida: string, sinal: AbortSignal): Promise<string> {
  const s = await rodar(executar, binFfmpeg(), ['-hide_banner', '-loglevel', 'error', '-y', '-i', entrada, '-vn', '-ac', '1', '-ar', '16000', saida], path.dirname(saida), sinal);
  if (s.code !== 0 || !existsSync(saida)) throw new Error(`o ffmpeg não tirou o áudio: ${s.stderr.trim().slice(-200)}`);
  return saida;
}

export const acharNaPasta = (pasta: string, re: RegExp) => (existsSync(pasta) ? readdirSync(pasta).find((f) => re.test(f)) : undefined);
