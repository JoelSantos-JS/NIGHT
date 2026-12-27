// Abre a CLI de um agente (Claude Code, Codex) do jeito que funciona no Windows e no Linux:
// - Pedido grande vai pela entrada padrão. No Windows a linha de comando inteira tem limite de 32.767 caracteres; a
//   transcrição de um vídeo longo ou a leitura do Dr. Lune passavam disso e a CLI nem abria (ENAMETOOLONG).
// - A saída é lida como UTF-8 inteiro: juntar pedaços com toString() quebrava o acento que caía no meio de dois.

import { spawn, type ChildProcess } from 'node:child_process';
import type { Readable } from 'node:stream';

export type CliAberta = ChildProcess & { stdout: Readable; stderr: Readable };

/** Acima disso o pedido sai dos argumentos. Folga para o resto da linha (ferramentas, instrução de sistema do Codex). */
export const MAX_PEDIDO_NO_ARGUMENTO = 8_000;

/** Tira o pedido grande dos argumentos: `claude -p <pedido>` vira `claude -p`; `codex exec ... <pedido>` vira `... -`. */
export function pedidoPelaEntrada(args: string[]): { args: string[]; entrada: string | null } {
  const p = args.indexOf('-p');
  if (p >= 0 && (args[p + 1]?.length ?? 0) > MAX_PEDIDO_NO_ARGUMENTO) {
    return { args: [...args.slice(0, p + 1), ...args.slice(p + 2)], entrada: args[p + 1]! };
  }
  const ultimo = args.at(-1) ?? '';
  if (args[0] === 'exec' && (ultimo.length > MAX_PEDIDO_NO_ARGUMENTO || args.join(' ').length > 28_000)) return { args: [...args.slice(0, -1), '-'], entrada: ultimo };
  return { args, entrada: null };
}

// As contas têm CODEX_HOME separados. O sandbox elevado troca a senha do mesmo usuário do Windows.
export function argumentosDaCli(args: string[], plataforma = process.platform): string[] {
  return plataforma === 'win32' && args[0] === 'exec'
    ? ['exec', '-c', 'windows.sandbox="unelevated"', ...args.slice(1)]
    : args;
}

export function abrirCli(bin: string, argumentos: string[], o: { cwd: string; env: NodeJS.ProcessEnv; detached?: boolean }): CliAberta {
  const { args, entrada } = pedidoPelaEntrada(argumentosDaCli(argumentos));
  const child = spawn(bin, args, { ...o, stdio: [entrada === null ? 'ignore' : 'pipe', 'pipe', 'pipe'], windowsHide: true }) as CliAberta;
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  if (entrada !== null) {
    // A CLI pode sair antes de ler tudo (sem login): o erro que conta é o código de saída, não o EPIPE.
    child.stdin?.on('error', () => {});
    child.stdin?.end(entrada);
  }
  return child;
}
