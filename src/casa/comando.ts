// Um comando que o bot pediu e o Joel aprovou, rodando na pasta do bot com o ambiente mínimo (sem chaves nem tokens).
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { agentEnv } from '../agents/env.ts';

const MAX = 20_000;
export const TEMPO_MS = 10 * 60_000;

export function rodarComando(comando: string, pasta: string, sinal?: AbortSignal, tempoMs = TEMPO_MS): Promise<{ codigo: number | null; saida: string; parado: 'tempo' | 'joel' | null }> {
  mkdirSync(pasta, { recursive: true });
  return new Promise((ok, erro) => {
    if (sinal?.aborted) return ok({ codigo: null, saida: '', parado: 'joel' });
    const win = process.platform === 'win32';
    const f = win ? spawn(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `"${comando}"`], { cwd: pasta, env: agentEnv(), windowsHide: true, windowsVerbatimArguments: true, stdio: ['ignore', 'pipe', 'pipe'] })
      : spawn('/bin/sh', ['-c', comando], { cwd: pasta, env: agentEnv(), detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let saida = ''; let parado: 'tempo' | 'joel' | null = null;
    // Guarda o fim: é onde o erro costuma estar.
    const junta = (d: string) => { saida += d; if (saida.length > MAX * 2) saida = saida.slice(-MAX); };
    f.stdout.setEncoding('utf8').on('data', junta); f.stderr.setEncoding('utf8').on('data', junta);
    const matar = () => { if (!f.pid) return; if (win) spawnSync('taskkill', ['/PID', String(f.pid), '/T', '/F'], { windowsHide: true }); else { try { process.kill(-f.pid, 'SIGKILL'); } catch { f.kill('SIGKILL'); } } };
    const desistiu = () => { parado = 'joel'; matar(); };
    const t = setTimeout(() => { parado = 'tempo'; matar(); }, tempoMs);
    sinal?.addEventListener('abort', desistiu, { once: true });
    const limpar = () => { clearTimeout(t); sinal?.removeEventListener('abort', desistiu); };
    f.on('error', (e) => { limpar(); erro(new Error(`não consegui rodar: ${e.message}`)); });
    f.on('close', (codigo) => { limpar(); ok({ codigo, saida: saida.length > MAX ? `...${saida.slice(-MAX)}` : saida, parado }); });
  });
}
