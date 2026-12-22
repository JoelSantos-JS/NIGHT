// yt-dlp (Unlicense): metadados e legendas. Roda com --ignore-config (sem cookies nem login de config do usuário),
// o link depois de "--" (não vira opção) e sem baixar o vídeo.

import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import type { Executar } from '../bots/runner.ts';
import type { Escolha } from './legendas.ts';

export interface Metadados {
  id?: string;
  title?: string;
  uploader?: string | null;
  channel?: string | null;
  duration?: number | null;
  language?: string | null;
  subtitles?: Record<string, { ext?: string }[]>;
  automatic_captions?: Record<string, { ext?: string }[]>;
  _type?: string;
}

export class FalhaDoYtDlp extends Error {
  constructor(readonly tipo: 'sem-ytdlp' | 'login' | 'indisponivel' | 'outro', mensagem: string) {
    super(mensagem);
  }
}

export const binYtDlp = () => process.env.NIGHT_YTDLP || 'yt-dlp';

/** O YouTube passou a exigir um motor de JavaScript. O yt-dlp só usa o Deno sozinho; o DarkLune já roda num Node, então empresta o dele. */
async function chamar(executar: Executar, args: string[], cwd: string, sinal: AbortSignal) {
  const s = await executar({ bin: binYtDlp(), args, cwd, env: process.env }, sinal);
  if (s.code === 0 || !/javascript runtime|js runtime|challenge solving|nsig|n challenge/i.test(s.stderr)) return s;
  return executar({ bin: binYtDlp(), args: ['--ignore-config', '--js-runtimes', `node:${process.execPath}`, ...args.filter((a) => a !== '--ignore-config')], cwd, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }, sinal);
}

/** Erro do yt-dlp em português, com o que o Joel pode fazer. */
export function explicar(stderr: string, codigo: number | null): FalhaDoYtDlp {
  if (/ENOENT|not found|não é reconhecido|is not recognized/i.test(stderr) && codigo === null) {
    return new FalhaDoYtDlp('sem-ytdlp', 'O yt-dlp não está instalado neste PC. Instale (pip install yt-dlp, ou winget install yt-dlp) ou aponte NIGHT_YTDLP para o yt-dlp.exe.');
  }
  if (/tunnel connection failed|getaddrinfo|name resolution|network is unreachable|proxy/i.test(stderr)) return new FalhaDoYtDlp('outro', 'este computador não deixa chegar no site do vídeo (rede ou proxy bloqueando)');
  if (/sign in|log ?in|login required|private|cookies|age[- ]restricted|confirm your age|members[- ]only/i.test(stderr)) {
    return new FalhaDoYtDlp('login', 'O vídeo pede login (privado, idade ou só para membros). Não entro com a sua conta: baixe o vídeo e me mande o arquivo.');
  }
  if (/unavailable|removed|does not exist|404|no video|there'?s no video/i.test(stderr)) {
    return new FalhaDoYtDlp('indisponivel', 'O vídeo não está disponível (apagado, sem vídeo no post ou bloqueado na região).');
  }
  const ultima = stderr.trim().split(/\r?\n/).filter((l) => /ERROR/i.test(l)).pop() ?? stderr.trim().split(/\r?\n/).pop() ?? '';
  return new FalhaDoYtDlp('outro', `O yt-dlp falhou: ${ultima.replace(/^ERROR:\s*/i, '').slice(0, 200) || `código ${codigo}`}`);
}

export async function metadados(executar: Executar, url: string, cwd: string, sinal: AbortSignal): Promise<Metadados> {
  const s = await chamar(executar, ['--ignore-config', '-J', '--no-playlist', '--skip-download', '--no-warnings', '--', url], cwd, sinal);
  if (s.code !== 0) throw explicar(s.stderr, s.code);
  let m: Metadados;
  try {
    m = JSON.parse(s.stdout) as Metadados;
  } catch {
    throw new FalhaDoYtDlp('outro', 'O yt-dlp não devolveu os dados do vídeo.');
  }
  if (m._type === 'playlist') throw new FalhaDoYtDlp('outro', 'O link é de uma lista; mande o link de um vídeo só.');
  return m;
}

/** Baixa só a legenda escolhida para a pasta; devolve o caminho do arquivo. */
export async function baixarLegenda(executar: Executar, url: string, e: Escolha, pasta: string, sinal: AbortSignal): Promise<string> {
  const s = await chamar(executar, ['--ignore-config', '--skip-download', '--no-playlist', '--no-warnings', e.auto ? '--write-auto-subs' : '--write-subs',
      '--sub-langs', e.idioma, '--sub-format', 'vtt/srt/best', '-o', path.join(pasta, 'legenda.%(ext)s'), '--', url], pasta, sinal);
  if (s.code !== 0) throw explicar(s.stderr, s.code);
  const arquivo = existsSync(pasta) ? readdirSync(pasta).find((f) => /^legenda\..+\.(vtt|srt)$/i.test(f)) : undefined;
  if (!arquivo) throw new FalhaDoYtDlp('outro', 'O yt-dlp terminou mas não gravou a legenda.');
  return path.join(pasta, arquivo);
}

/** Baixa só o áudio (quando não há legenda e ninguém pediu para ver o vídeo). */
export async function baixarAudio(executar: Executar, url: string, pasta: string, sinal: AbortSignal): Promise<string> {
  return baixarMidia(executar, url, pasta, sinal, 'audio', ['-f', 'ba/b']);
}

/** Baixa o vídeo em qualidade baixa (até 480p; basta para ver o que aparece e ler o texto da tela), com o áudio. */
export async function baixarVideo(executar: Executar, url: string, pasta: string, sinal: AbortSignal): Promise<string> {
  return baixarMidia(executar, url, pasta, sinal, 'video',
    ['-f', 'bv*[height<=480]+ba/b[height<=480]/wv*+ba/w/b', '--merge-output-format', 'mp4']);
}

async function baixarMidia(executar: Executar, url: string, pasta: string, sinal: AbortSignal, nome: string, formato: string[]): Promise<string> {
  const ja = existsSync(pasta) ? readdirSync(pasta).find((f) => new RegExp(`^${nome}\\.(?!part$|ytdl$)[a-z0-9]+$`, 'i').test(f)) : undefined;
  if (ja) return path.join(pasta, ja);
  const s = await chamar(executar, ['--ignore-config', '--no-playlist', '--no-warnings', '--max-filesize', '400M', ...formato, '-o', path.join(pasta, `${nome}.%(ext)s`), '--', url], pasta, sinal);
  if (s.code !== 0) throw explicar(s.stderr, s.code);
  const arquivo = readdirSync(pasta).find((f) => new RegExp(`^${nome}\\.(?!part$|ytdl$)[a-z0-9]+$`, 'i').test(f));
  if (!arquivo) throw new FalhaDoYtDlp('outro', `O yt-dlp terminou mas não gravou o ${nome === 'video' ? 'vídeo' : 'áudio'}.`);
  return path.join(pasta, arquivo);
}
