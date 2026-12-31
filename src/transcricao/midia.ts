// Fase 7 completa: o que o DarkLune tira do arquivo de vídeo com ffmpeg (formato, cortes de cena, quadros e o áudio em
// 16 kHz mono para o Whisper). Reaproveita a análise de referência de src/video (ffprobe e detecção de cena).

import { existsSync, mkdirSync, readdirSync, renameSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Executar } from '../bots/runner.ts';
import { parseSceneCuts, sceneCutDetectArgs } from '../video/reference.ts';
import { parseProbe, probeArgs, type ProbeInfo } from '../video/review.ts';

export const binFfmpeg = () => process.env.NIGHT_FFMPEG || 'ffmpeg';
export const binFfprobe = () => process.env.NIGHT_FFPROBE || 'ffprobe';
export type Foto = { t: number; jpeg: Buffer };
export const MAX_FOTOS = 6;
export const MAX_BYTES_FOTOS = 1536 * 1024;
const escalaFoto = "scale='min(768,iw)':'min(768,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2";

export function conferirHorarios(ts: number[] | undefined, inicio = 0, fim = Infinity) {
  if (ts === undefined) return;
  if (!Array.isArray(ts) || !ts.length || ts.length > MAX_FOTOS || new Set(ts).size !== ts.length ||
      ts.some(t => !Number.isFinite(t) || t < inicio || t >= fim)) throw new Error('Use de 1 a 6 horários distintos, em segundos dentro do trecho.');
}

/** Copia só o que vai para a resposta, antes de apagar a pasta de trabalho. */
export async function fotosDosQuadros(qs: { arquivo: string; t: number }[], sinal: AbortSignal, reduzir?: Executar) {
  const fotos: Foto[] = [];
  let bytes = 0;
  const selecao = qs.length <= MAX_FOTOS ? qs : Array.from({ length: MAX_FOTOS }, (_, i) => qs[Math.round(i * (qs.length - 1) / (MAX_FOTOS - 1))]!);
  for (const q of selecao) {
    sinal.throwIfAborted();
    let arquivo = q.arquivo;
    if (reduzir) {
      arquivo += '.mini.jpg';
      const r = await rodar(reduzir, binFfmpeg(), ['-loglevel', 'error', '-y', '-i', q.arquivo, '-frames:v', '1', '-vf', escalaFoto, '-q:v', '4', arquivo], path.dirname(arquivo), sinal);
      if (r.code !== 0) continue;
    }
    const tamanho = (await stat(arquivo).catch(() => null))?.size;
    if (!tamanho || tamanho > 384 * 1024 || bytes + tamanho > MAX_BYTES_FOTOS) continue;
    const jpeg = await readFile(arquivo, { signal: sinal });
    if (jpeg.length !== tamanho || jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg.at(-2) !== 0xff || jpeg.at(-1) !== 0xd9) continue;
    fotos.push({ t: q.t, jpeg });
    bytes += jpeg.length;
  }
  return fotos;
}

/** Um anexo é uma mídia autocontida. Não abra manifestos nem referências de rede. */
export function leitorLocal(executar: Executar, caminho: string): Executar {
  return (cmd, sinal) => {
    const i = cmd.args.indexOf(caminho);
    if (i < 0) return executar(cmd, sinal);
    const args = [...cmd.args];
    args.splice(args[i - 1] === '-i' ? i - 1 : i, 0, '-protocol_whitelist', 'file',
      '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,wav,mp3,ogg,flac,aac');
    return executar({ ...cmd, args }, sinal);
  };
}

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

/** WebM de gravador pode vir sem duração. Lê o relógio dos pacotes, sem recodificar. */
export async function sondarAnexo(executar: Executar, caminho: string, sinal: AbortSignal, maxSegundos = 5400) {
  const info = await sondar(executar, caminho, sinal);
  if (!info.hasAudio && !info.hasVideo) throw new Error('O arquivo não tem áudio nem vídeo.');
  if (!(info.durationSec > 0) || !Number.isFinite(info.durationSec)) {
    const r = await rodar(executar, binFfmpeg(), ['-nostdin', '-v', 'error', '-i', caminho, '-map', '0:v?', '-map', '0:a?',
      '-c', 'copy', '-t', String(maxSegundos + 1), '-progress', 'pipe:1', '-nostats', '-f', 'null', '-'], path.dirname(caminho), sinal);
    const tempo = r.stdout.split('\n').findLast(l => l.startsWith('out_time_us='));
    const segundos = Number(tempo?.split('=')[1]) / 1e6;
    if (r.code !== 0 || !(segundos > 0) || !Number.isFinite(segundos)) throw new Error('Não consegui medir a duração do anexo.');
    return { ...info, durationSec: segundos };
  }
  return info;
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
  if (!(duracao > 0) || !Number.isFinite(duracao)) return [];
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
  // Um corte pode coincidir com a grade. Aproveita a ponta final que ainda couber.
  if (max === MAX_FOTOS) {
    for (let t = Math.ceil(fim * 10) - 1; t > 0 && escolhidos.length < max; t -= 11) por(t / 10);
  }
  if (!escolhidos.length && max > 0) escolhidos.push(0);
  return escolhidos.sort((a, b) => a - b).slice(0, max);
}

/** Extrai JPEGs. Depois de um salto, o primeiro quadro real pode vir um pouco mais tarde. */
export async function extrairQuadros(executar: Executar, video: string, instantes: number[], pasta: string, sinal: AbortSignal, destino?: 'agente' | 'tela'): Promise<{ arquivo: string; t: number }[]> {
  mkdirSync(pasta, { recursive: true });
  const escala = destino === 'agente' ? escalaFoto : destino === 'tela' ? 'scale=1024:-2' : 'scale=512:-2';
  const out: { arquivo: string; t: number }[] = [];
  for (const [i, t] of instantes.entries()) {
    sinal.throwIfAborted();
    const arquivo = path.join(pasta, `${destino ? 'amostra' : 'quadro'}-${String(i + 1).padStart(2, '0')}-${t.toFixed(3)}s.jpg`);
    let instante = t;
    if (!existsSync(arquivo)) {
      const s = await rodar(executar, binFfmpeg(), ['-hide_banner', '-loglevel', 'info', '-y', '-ss', t.toFixed(3), '-i', video,
        '-frames:v', '1', '-vf', escala + ',showinfo', '-q:v', '4', arquivo], pasta, sinal);
      if (s.code !== 0) continue;
      const atraso = Number(/\bn:\s*0\s+pts:\s*-?\d+\s+pts_time:([\d.e+-]+)/.exec(s.stderr)?.[1]);
      if (Number.isFinite(atraso)) instante = Number(t.toFixed(3)) + atraso;
    }
    if (existsSync(arquivo)) out.push({ arquivo, t: instante });
  }
  return out;
}

/** O nome vem do relógio do ffmpeg em milissegundos. Distribui o limite pelo trecho inteiro. */
export async function amostrar(executar: Executar, video: string, pasta: string, segundos: number, tela: boolean, sinal: AbortSignal, inicio = 0, paraAgente = false) {
  mkdirSync(pasta, { recursive: true });
  const limite = tela ? 10 : 14;
  const colher = async (chaves: boolean) => {
    sinal.throwIfAborted();
    const prefixo = chaves ? 'chave' : 'cena';
    const intervalo = Math.max(0.5, segundos / (limite * 4));
    const distancia = 't-prev_selected_t';
    const escolha = chaves ? '1' : `gt(scene,0.18)+gte(${distancia},${segundos / limite})`;
    const filtro = `select='isnan(prev_selected_t)+gte(${distancia},${intervalo})*(${escolha})',`
      + (tela ? 'scale=1024:-2' : paraAgente ? escalaFoto : 'scale=512:-2') + `,mpdecimate${tela ? '=hi=128:lo=64' : ''}`;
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
export async function paraWav(executar: Executar, entrada: string, saida: string, sinal: AbortSignal, faixa?: { inicio: number; fim: number }): Promise<string> {
  const corte = faixa ? ['-ss', String(faixa.inicio), '-t', String(faixa.fim - faixa.inicio)] : [];
  // Cancelado no meio, o nome final não existe e a próxima consulta converte de novo.
  const parte = saida.replace(/\.wav$/, '') + '.parte.wav';
  const s = await rodar(executar, binFfmpeg(), ['-hide_banner', '-loglevel', 'error', '-y', ...corte, '-i', entrada, '-vn', '-ac', '1', '-ar', '16000', parte], path.dirname(saida), sinal);
  sinal.throwIfAborted();
  if (s.code !== 0 || !existsSync(parte)) throw new Error(`o ffmpeg não tirou o áudio: ${s.stderr.trim().slice(-200)}`);
  renameSync(parte, saida);
  return saida;
}
