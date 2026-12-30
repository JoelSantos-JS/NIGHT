// yt-dlp (Unlicense): metadados e legendas. Roda com --ignore-config (sem cookies nem login de config do usuário),
// o link depois de "--" (não vira opção) e sem baixar o vídeo.

import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import type { Executar } from '../bots/runner.ts';
import type { Escolha } from './legendas.ts';
import { sondar } from './midia.ts';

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
  is_live?: boolean | null;
  /** O site não disse a duração: saiu do áudio, que já ficou inteiro na pasta. */
  medida?: boolean;
}

export class FalhaDoYtDlp extends Error {
  constructor(readonly tipo: 'sem-ytdlp' | 'login' | 'indisponivel' | 'limite' | 'outro', mensagem: string) {
    super(mensagem);
  }
}

export const binYtDlp = () => process.env.NIGHT_YTDLP || 'yt-dlp';

export function conferirLimite(mensagem: string) {
  const recusa = /\b(?:403|429)\b/.exec(mensagem) ?? /too many requests|confirm you.re not a bot|captcha|verificação|limite de acesso/i.exec(mensagem);
  if (!recusa) return;
  const motivo = /tunnel connection failed|proxy/i.test(mensagem)
    ? 'Este computador não deixa chegar no site do vídeo' : 'Limite de acesso ou verificação';
  throw new FalhaDoYtDlp('limite', motivo + ' (' + recusa[0] + ')');
}

/** O YouTube passou a exigir um motor de JavaScript. O yt-dlp só usa o Deno sozinho; o DarkLune já roda num Node, então empresta o dele. */
async function chamar(executar: Executar, args: string[], cwd: string, sinal: AbortSignal) {
  args = ['--ignore-config', '--retries', '0', '--extractor-retries', '0', ...args.slice(1)];
  const s = await executar({ bin: binYtDlp(), args, cwd, env: process.env }, sinal);
  conferirLimite(s.stderr);
  if (s.code === 0 || !/javascript runtime|js runtime|challenge solving|nsig|n challenge/i.test(s.stderr)) return s;
  const segunda = await executar({ bin: binYtDlp(), args: ['--ignore-config', '--js-runtimes', `node:${process.execPath}`, ...args.filter((a) => a !== '--ignore-config')], cwd, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }, sinal);
  conferirLimite(segunda.stderr);
  return segunda;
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
  try { m = JSON.parse(s.stdout); }
  catch { throw new FalhaDoYtDlp('outro', 'O yt-dlp não devolveu os dados do vídeo.'); }
  if (m._type === 'playlist') throw new FalhaDoYtDlp('outro', 'O link é de uma lista; mande o link de um vídeo só.');
  // O Instagram costuma não dizer a duração (30/12). O áudio inteiro é pequeno e já serve para a transcrição.
  if (!m.duration && !m.is_live) {
    const audio = await baixarAudio(executar, url, cwd, sinal);
    m.duration = (await sondar(executar, audio, sinal)).durationSec;
    m.medida = true;
  }
  return m;
}

export function baixarLegenda(executar: Executar, url: string, e: Escolha, pasta: string, sinal: AbortSignal) {
  return baixarMidia(executar, url, pasta, sinal, 'legenda', ['--skip-download', e.auto ? '--write-auto-subs' : '--write-subs',
    '--sub-langs', e.idioma, '--sub-format', 'vtt/srt/best']);
}

type Faixa = { inicio: number; fim: number };
const recorte = (f?: Faixa) => f ? ['--download-sections', `*${f.inicio}-${f.fim}`, '--force-keyframes-at-cuts'] : [];

export function baixarAudio(executar: Executar, url: string, pasta: string, sinal: AbortSignal, faixa?: Faixa): Promise<string> {
  return baixarMidia(executar, url, pasta, sinal, 'audio', ['-f', 'ba/b', ...recorte(faixa)]);
}

// A transcrição tradicional também tira o áudio deste arquivo.
export function baixarVideo(executar: Executar, url: string, pasta: string, sinal: AbortSignal) {
  return baixarMidia(executar, url, pasta, sinal, 'video', ['-f', 'bv*[height<=480]+ba/b[height<=480]/wv*+ba/w/b', '--merge-output-format', 'mp4']);
}

class AcimaDoLimite extends Error {}

export async function baixarImagem(executar: Executar, url: string, pasta: string, sinal: AbortSignal, faixa: Faixa, tela: boolean, duracao: number) {
  const altura = tela ? 1080 : 480;
  const formato = ['-f', 'bv*[height<=' + altura + ']/b[height<=' + altura + ']'];
  const curto = duracao > 900 && faixa.fim - faixa.inicio <= 60;
  const baixar = async (cortar: boolean) => ({
    video: await baixarMidia(executar, url, pasta, sinal, cortar ? 'recorte' : 'video', cortar ? [...formato, ...recorte(faixa)] : formato),
    inicio: cortar ? 0 : faixa.inicio,
  });
  try { return await baixar(curto); } catch (e) {
    sinal.throwIfAborted();
    if (!curto && !(e instanceof AcimaDoLimite)) throw e;
    return baixar(!curto);
  }
}

async function baixarMidia(executar: Executar, url: string, pasta: string, sinal: AbortSignal, nome: string, formato: string[]): Promise<string> {
  const padrao = nome === 'legenda' ? /^legenda\..+\.(vtt|srt)$/i : new RegExp(`^${nome}\\.(?!part$|ytdl$)[a-z0-9]+$`, 'i');
  const encontrar = () => existsSync(pasta) && readdirSync(pasta).find(f => padrao.test(f));
  const ja = encontrar();
  if (ja) return path.join(pasta, ja);
  const s = await chamar(executar, ['--ignore-config', '--no-playlist', '--no-warnings', '--max-filesize', '400M', ...formato, '-o', path.join(pasta, `${nome}.%(ext)s`), '--', url], pasta, sinal);
  if (/larger than max-filesize|exceeds? (?:the )?max(?:imum)? file ?size/i.test(s.stdout + '\n' + s.stderr)) throw new AcimaDoLimite('Arquivo acima de 400 MB.');
  if (s.code !== 0) throw explicar(s.stderr, s.code);
  const arquivo = encontrar();
  if (!arquivo) throw new FalhaDoYtDlp('outro', 'O yt-dlp terminou sem gravar o arquivo de ' + (nome === 'audio' ? 'áudio' : nome) + '.');
  return path.join(pasta, arquivo);
}
