// Muda o tom da voz sem mudar a duração, para dois personagens com a mesma voz não parecerem um só.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { binFfmpeg } from '../transcricao/midia.ts';

export async function mudarTom(entrada: string, saida: string, semitons: number, taxa: number): Promise<void> {
  const f = 2 ** (semitons / 12);
  await promisify(execFile)(binFfmpeg(), ['-v', 'error', '-y', '-i', entrada, '-af',
    `asetrate=${Math.round(taxa * f)},aresample=${taxa},atempo=${(1 / f).toFixed(5)}`, '-ac', '1', '-c:a', 'pcm_s16le', saida], { timeout: 60_000, windowsHide: true });
}
