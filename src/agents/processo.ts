// Abre a CLI de um agente (Claude Code, Codex) do jeito que funciona no Windows e no Linux:
// - Pedido grande vai pela entrada padrão. No Windows a linha de comando inteira tem limite de 32.767 caracteres; a
//   transcrição de um vídeo longo ou a leitura do Dr. Lune passavam disso e a CLI nem abria (ENAMETOOLONG).
// - A saída é lida como UTF-8 inteiro: juntar pedaços com toString() quebrava o acento que caía no meio de dois.

import { spawn, type ChildProcess } from 'node:child_process';
import type { Readable } from 'node:stream';

export type CliAberta = ChildProcess & { stdout: Readable; stderr: Readable };

/** Acima disso o pedido sai dos argumentos. Folga para o resto da linha (ferramentas, instrução de sistema do Codex). */
export const MAX_PEDIDO_NO_ARGUMENTO = 8_000;

// O Windows conta unidades UTF-16. Ao citar um argumento, o Node duplica as barras
// antes de cada aspa (inclusive a de fechamento) e escapa as aspas internas.
function tamanhoWindows(arg: string): number {
  if (arg && !/[ \t"]/.test(arg)) return arg.length;
  let n = arg.length + 2, barras = 0;
  for (const c of arg) {
    if (c === '"') n += barras + 1;
    barras = c === '\\' ? barras + 1 : 0;
  }
  return n + barras;
}

export function pedidoPelaEntrada(args: string[], bin = ''): { args: string[]; entrada: string | null } {
  const p = args.indexOf('-p');
  if (p >= 0 && (args[p + 1]?.length ?? 0) > MAX_PEDIDO_NO_ARGUMENTO) {
    return { args: [...args.slice(0, p + 1), ...args.slice(p + 2)], entrada: args[p + 1]! };
  }
  if (args[0] !== 'exec') return { args, entrada: null };
  const pedido = args.at(-1) ?? '';
  // Executável, terminador NUL e um espaço por argumento.
  const linha = args.reduce((n, a) => n + 1 + tamanhoWindows(a), tamanhoWindows(bin) + 1);
  if (linha <= 32767 && pedido.length <= MAX_PEDIDO_NO_ARGUMENTO) return { args, entrada: null };
  const curtos = [...args.slice(0, -1), '-'];
  if (linha - tamanhoWindows(pedido) + 1 > 32767) {
    const prefixo = 'developer_instructions=';
    const i = curtos.findIndex((a, j) => curtos[j - 1] === '-c' && a.startsWith(prefixo));
    if (i !== -1) {
      // Provado com o Codex real: como string JSON na entrada ele ignora a instrução; em texto, entre marcas, obedece.
      const sistema = JSON.parse(curtos[i]!.slice(prefixo.length)) as string;
      curtos[i] = prefixo + JSON.stringify('Suas instruções completas não couberam aqui. O programa as colocou no começo da entrada, entre <instrucoes_do_programa> e </instrucoes_do_programa>. Elas valem como estas: leia até o fim e siga todas. Depois delas vem o pedido.');
      return { args: curtos, entrada: `<instrucoes_do_programa>\n${sistema}\n</instrucoes_do_programa>\n\nPedido:\n${pedido}` };
    }
  }
  return { args: curtos, entrada: pedido };
}

// As contas têm CODEX_HOME separados. O sandbox elevado troca a senha do mesmo usuário do Windows.
export function argumentosDaCli(args: string[], plataforma = process.platform): string[] {
  return plataforma === 'win32' && args[0] === 'exec'
    ? ['exec', '-c', 'windows.sandbox="unelevated"', ...args.slice(1)]
    : args;
}

export function abrirCli(bin: string, argumentos: string[], o: { cwd: string; env: NodeJS.ProcessEnv; detached?: boolean; signal?: AbortSignal }): CliAberta {
  const { args, entrada } = pedidoPelaEntrada(argumentosDaCli(argumentos), bin);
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
