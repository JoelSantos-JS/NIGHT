// Ambiente mínimo para os processos dos agentes (Claude Code, Codex). Revisão do Codex, 04/11:
// herdar o ambiente do DarkLune levaria junto chaves e, pior, uma ANTHROPIC_API_KEY/OPENAI_API_KEY faria a CLI
// cobrar por API em vez de usar a assinatura (blueprint §9: nunca API paga sem o Joel pedir).
// Lista fechada do que passa; todo o resto (inclusive NIGHT_DATABASE_URL, PG*, *_TOKEN) fica de fora.

import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

/**
 * Codex: CODEX_BIN, senão o da extensão do VS Code mais nova, senão o instalado pelo npm, senão "codex" do PATH.
 * No Windows vale só o .exe: o codex.cmd do npm não abre sem shell.
 */
export function findCodexBin(): string | null {
  if (process.env.CODEX_BIN) return process.env.CODEX_BIN;
  const daExtensao = codexDoVsCode(path.join(homedir(), '.vscode', 'extensions'));
  if (daExtensao) return daExtensao;
  if (process.platform === 'win32') {
    const npm = path.join(process.env.APPDATA ?? '', 'npm', 'node_modules', '@openai', 'codex');
    for (const raiz of [path.join(npm, 'node_modules', '@openai', 'codex-win32-x64'), path.join(npm, '..', 'codex-win32-x64'), npm]) {
      const bin = path.join(raiz, 'vendor', 'x86_64-pc-windows-msvc', 'bin', 'codex.exe');
      if (existsSync(bin)) return bin;
    }
  }
  return noPath(process.platform === 'win32' ? 'codex.exe' : 'codex');
}

function noPath(nome: string): string | null {
  for (const pasta of (process.env.PATH ?? '').split(path.delimiter)) {
    if (pasta && existsSync(path.join(pasta, nome))) return path.join(pasta, nome);
  }
  return null;
}

function codexDoVsCode(ext: string): string | null {
  if (!existsSync(ext)) return null;
  const dirs = readdirSync(ext).filter((d) => d.startsWith('openai.chatgpt-')).sort().reverse();
  for (const d of dirs) {
    const bin = path.join(ext, d, 'bin', 'windows-x86_64', 'codex.exe');
    if (existsSync(bin)) return bin;
  }
  return null;
}

const ALLOWED = new Set([
  'systemroot', 'windir', 'comspec', 'path', 'pathext', 'temp', 'tmp',
  'userprofile', 'homedrive', 'homepath', 'home', 'appdata', 'localappdata',
  'programdata', 'programfiles', 'programfiles(x86)', 'programw6432', 'commonprogramfiles',
  'number_of_processors', 'processor_architecture', 'os', 'username', 'userdomain', 'computername',
  'lang', 'lc_all', 'tz',
  // onde as CLIs guardam o login da assinatura (OAuth), se o Joel tiver mudado o padrão
  'codex_home', 'claude_config_dir',
  // o pnpm/npm dos testes do projeto
  'pnpm_home', 'nvm_home', 'nvm_symlink',
]);

/** Nunca passa, mesmo que alguém ponha na lista acima por engano. */
const NEVER = /(api_?key|token|secret|password|passwd|credential|auth|cookie|session|database_url|^pg|^aws_|^azure_|^gcp_|^google_|^anthropic|^openai|^claude_code|^claudecode)/i;

export function agentEnv(source: NodeJS.ProcessEnv = process.env, codex = findCodexBin()): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined) continue;
    if (ALLOWED.has(key.toLowerCase()) && !NEVER.test(key)) env[key] = value;
  }
  if (codex && path.isAbsolute(codex)) {
    const bin = path.dirname(codex);
    const rg = [path.join(bin, 'codex-path'), path.join(bin, '..', 'path'), path.join(bin, '..', 'codex-path')]
      .find(dir => existsSync(path.join(dir, 'rg.exe')));
    const key = Object.keys(env).find(k => k.toLowerCase() === 'path') ?? 'PATH';
    const atual = env[key];
    if (rg && !atual?.split(path.delimiter).includes(rg)) env[key] = atual ? atual + path.delimiter + rg : rg;
  }
  return env;
}
