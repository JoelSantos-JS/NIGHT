// Instala o Claude Code ou o Codex pelo instalador oficial de cada um: na pasta da pessoa, sem administrador e sem npm.
// Só roda com o clique do dono, no computador do DarkLune.
import { agentEnv } from './env.ts';
import type { AbrirConta, Ia } from './contas.ts';

// https://code.claude.com/docs/en/setup e https://github.com/openai/codex
const OFICIAL: Record<Ia, string> = { claude: 'https://claude.ai/install', codex: 'https://chatgpt.com/codex/install' };
const PRAZO = 20 * 60_000;

export function comandoDeInstalar(ia: Ia, plataforma = process.platform) {
  return plataforma === 'win32'
    ? { bin: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
      `[Net.ServicePointManager]::SecurityProtocol = 'Tls12'; irm ${OFICIAL[ia]}.ps1 | iex`] }
    : { bin: 'bash', args: ['-o', 'pipefail', '-c', `curl -fsSL ${OFICIAL[ia]}.sh | bash`] };
}

export function instalarIa(ia: Ia, abrir: AbrirConta, prazo = PRAZO): Promise<void> {
  const { bin, args } = comandoDeInstalar(ia);
  return new Promise((ok, falhou) => {
    let saida = '';
    const p = abrir(bin, args, { env: { ...agentEnv(), CODEX_NON_INTERACTIVE: '1' }, windowsHide: true });
    const t = setTimeout(() => { falhou(Error('A instalação passou do tempo. Confira a internet e tente de novo.')); p.kill(); }, prazo);
    const juntar = (d: Buffer) => { saida = (saida + d).slice(-4000); };
    p.stdout.on('data', juntar);
    p.stderr.on('data', juntar);
    p.stdin.on('error', () => {});
    p.stdin.end();
    p.once('error', e => { clearTimeout(t); falhou(e); });
    p.once('close', codigo => {
      clearTimeout(t);
      if (codigo === 0) ok();
      else falhou(Error(saida.trim().split('\n').slice(-6).join('\n').slice(-500) || `O instalador saiu com o código ${codigo}.`));
    });
  });
}
