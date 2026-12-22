// Abre o login do Claude Code ou do Codex numa janela de terminal. O DarkLune nunca vê a senha: quem cuida é a CLI.
import { spawn } from 'node:child_process';

export const INSTALAR = {
  claude: 'https://code.claude.com/docs/en/setup',
  codex: 'https://github.com/openai/codex',
};
const ARGS = { claude: ['auth', 'login'], codex: ['login'] };

/** Comando que abre a janela (função pura, para teste). null = sem jeito de abrir terminal: mostre o comando. */
export function comandoDeEntrar(agente, bin, plataforma = process.platform) {
  if (!(agente in ARGS)) throw new Error('agente desconhecido');
  const args = ARGS[agente];
  if (plataforma === 'win32') {
    // start "título" programa: abre um console novo. /k deixa a janela aberta para a pessoa ver o resultado.
    return { bin: 'cmd.exe', args: ['/d', '/c', 'start', `"Entrar no ${agente === 'claude' ? 'Claude' : 'Codex'}"`, 'cmd.exe', '/d', '/k', `"${bin}" ${args.join(' ')}`], verbatim: true };
  }
  return null;
}

export function abrirEntrar(agente, bin) {
  const c = comandoDeEntrar(agente, bin);
  if (!c) return { aberto: false, comando: `${bin} ${ARGS[agente].join(' ')}` };
  spawn(c.bin, c.args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: c.verbatim }).unref();
  return { aberto: true };
}
