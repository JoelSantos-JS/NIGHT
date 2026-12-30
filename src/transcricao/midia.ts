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

/** Extrai JPEGs. Depois de um salto, o primeiro quadro real pode vir um pouco mais tarde. */
export async function extrairQuadros(executar: Executar, video: string, instantes: number[], pasta: string, sinal: AbortSignal): Promise<{ arquivo: string; t: number }[]> {
  mkdirSync(pasta, { recursive: true });
  const out: { arquivo: string; t: number }[] = [];
  for (const [i, t] of instantes.entries()) {
    sinal.throwIfAborted();
    const arquivo = path.join(pasta, `quadro-${String(i + 1).padStart(2, '0')}-${t.toFixed(3)}s.jpg`);
    let instante = t;
    if (!existsSync(arquivo)) {
      const s = await rodar(executar, binFfmpeg(), ['-hide_banner', '-loglevel', 'info', '-y', '-ss', t.toFixed(3), '-i', video,
        '-frames:v', '1', '-vf', `scale=512:-2,showinfo`, '-q:v', '4', arquivo], pasta, sinal);
      if (s.code !== 0) continue;
      const atraso = Number(/\bn:\s*0\s+pts:\s*-?\d+\s+pts_time:([\d.e+-]+)/.exec(s.stderr)?.[1]);
      if (Number.isFinite(atraso)) instante = Number(t.toFixed(3)) + atraso;
    }
    if (existsSync(arquivo)) out.push({ arquivo, t: instante });
  }
  return out;
}

/** O nome vem do relógio do ffmpeg em milissegundos. Distribui o limite pelo trecho inteiro. */
export async function amostrar(executar: Executar, video: string, pasta: string, segundos: number, tela: boolean, sinal: AbortSignal, inicio = 0) {
  mkdirSync(pasta, { recursive: true });
  const limite = tela ? 10 : 14;
  const colher = async (chaves: boolean) => {
    sinal.throwIfAborted();
    const prefixo = chaves ? 'chave' : 'cena';
    const intervalo = Math.max(0.5, segundos / (limite * 4));
    const distancia = 't-prev_selected_t';
    const escolha = chaves ? '1' : `gt(scene,0.18)+gte(${distancia},${segundos / limite})`;
    const filtro = `select='isnan(prev_selected_t)+gte(${distancia},${intervalo})*(${escolha})',`
      + `scale=${tela ? 1024 : 512}:-2,mpdecimate${tela ? '=hi=128:lo=64' : ''}`;
    const r = await rodar(executar, binFfmpeg(), ['-loglevel', 'error', ...(chaves ? ['-skip_frame', 'nokey'] : []),
      ...(inicio ? ['-ss', String(inicio)] : []), '-i', video, '-an', '-t', String(segundos), '-vf', filtro, '-fps_mode', 'passthrough', '-enc_time_base', '1:1000',
      '-frame_pts', '1', '-q:v', '3', prefixo + '-%09d.jpg'], pasta, sinal);
    if (r.code !== 0) {
      if (chaves) return [];
      throw new Error('ffmpeg ' + (r.stderr.trim().slice(-200) || 'código ' + r.code));
    }
    return readdirSync(pasta).filter(f => f.startsWith(prefixo + '-') && /-\d+\.jpg$/.test(f)).sort()
      .map(f => ({ arquivo: path.join(pasta, f), t: Number(f.slice(prefixo.length + 1, -4)) / 1000 }))
      .filter(q => q.t >= 0 && q.t < segundos);
  };
  let qs = tela ? [] : await colher(true);
  if (qs.length < 3) {
    const cenas = await colher(false);
    if (cenas.length) qs = cenas;
  }
  return qs.length <= limite ? qs : Array.from({ length: limite }, (_, i) => qs[Math.round(i * (qs.length - 1) / (limite - 1))]!);
}

/** Áudio em WAV 16 kHz mono (o que o Whisper quer). */
export async function paraWav(executar: Executar, entrada: string, saida: string, sinal: AbortSignal): Promise<string> {
  const s = await rodar(executar, binFfmpeg(), ['-hide_banner', '-loglevel', 'error', '-y', '-i', entrada, '-vn', '-ac', '1', '-ar', '16000', saida], path.dirname(saida), sinal);
  if (s.code !== 0 || !existsSync(saida)) throw new Error(`o ffmpeg não tirou o áudio: ${s.stderr.trim().slice(-200)}`);
  return saida;
}
