// O Claude Code e o Codex estão instalados e logados? Pergunta às próprias CLIs ("auth status" e "login status"):
// o DarkLune nunca lê o arquivo de login. Não gasta cota. Usado no aviso ao abrir, no painel e no instalador.

import { spawn } from 'node:child_process';
import { agentEnv } from './env.ts';
import { findClaudeBin, findCodexBin } from './research.ts';

export type EstadoDaCli = 'pronto' | 'sem-login' | 'nao-instalado' | 'erro';

export interface ConexaoDaCli {
  agente: 'claude' | 'codex';
  estado: EstadoDaCli;
  versao: string | null;
  /** Uma linha para o painel, com o que fazer quando falta algo. */
  detalhe: string;
}

export interface RespostaDaCli { code: number | null; saida: string; naoExiste: boolean }
export type PerguntarCli = (bin: string, args: string[]) => Promise<RespostaDaCli>;

const TEMPO_MS = 15_000;

export const perguntarDeVerdade: PerguntarCli = (bin, args) => new Promise((resolve) => {
  const child = spawn(bin, args, { env: agentEnv(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let saida = '';
  const juntar = (d: Buffer) => { saida = (saida + d.toString()).slice(-8000); };
  child.stdout.on('data', juntar);
  child.stderr.on('data', juntar);
  const timer = setTimeout(() => child.kill(), TEMPO_MS);
  child.on('error', (e: NodeJS.ErrnoException) => { clearTimeout(timer); resolve({ code: null, saida: e.message, naoExiste: e.code === 'ENOENT' }); });
  child.on('close', (code) => { clearTimeout(timer); resolve({ code, saida, naoExiste: false }); });
});

const versaoEm = (saida: string) => saida.match(/\d+\.\d+\.\d+/)?.[0] ?? null;

async function verClaude(bin: string, perguntar: PerguntarCli): Promise<ConexaoDaCli> {
  const v = await perguntar(bin, ['--version']);
  if (v.naoExiste) return { agente: 'claude', estado: 'nao-instalado', versao: null, detalhe: 'Claude Code não encontrado neste PC. Instale e entre com o seu plano.' };
  const versao = versaoEm(v.saida);
  const s = await perguntar(bin, ['auth', 'status']);
  // Sem login a CLI sai com código 1 e mesmo assim escreve o JSON.
  const logado = s.saida.match(/"loggedIn"\s*:\s*(true|false)/)?.[1];
  if (logado === 'true') return { agente: 'claude', estado: 'pronto', versao, detalhe: `Claude Code ${versao ?? ''} logado`.replace('  ', ' ') };
  if (logado === 'false') return { agente: 'claude', estado: 'sem-login', versao, detalhe: 'Claude Code sem login. No terminal: claude auth login' };
  return { agente: 'claude', estado: 'erro', versao, detalhe: 'O Claude Code não respondeu se está logado. Atualize com: claude update' };
}

async function verCodex(bin: string | null, perguntar: PerguntarCli): Promise<ConexaoDaCli> {
  const falta: ConexaoDaCli = { agente: 'codex', estado: 'nao-instalado', versao: null, detalhe: 'Codex não encontrado neste PC. Instale e entre com a sua conta do ChatGPT.' };
  if (!bin) return falta;
  const v = await perguntar(bin, ['--version']);
  if (v.naoExiste) return falta;
  const versao = versaoEm(v.saida);
  const s = await perguntar(bin, ['login', 'status']);
  if (/not logged in/i.test(s.saida)) return { agente: 'codex', estado: 'sem-login', versao, detalhe: 'Codex sem login. No terminal: codex login' };
  if (s.code === 0) return { agente: 'codex', estado: 'pronto', versao, detalhe: `Codex ${versao ?? ''} logado`.replace('  ', ' ') };
  return { agente: 'codex', estado: 'erro', versao, detalhe: 'O Codex não respondeu se está logado.' };
}

export interface OpcoesDaConexao { claudeBin?: string; codexBin?: string | null; perguntar?: PerguntarCli }

export async function verConexoes(o: OpcoesDaConexao = {}): Promise<ConexaoDaCli[]> {
  const perguntar = o.perguntar ?? perguntarDeVerdade;
  return Promise.all([
    verClaude(o.claudeBin ?? findClaudeBin(), perguntar),
    verCodex(o.codexBin === undefined ? findCodexBin() : o.codexBin, perguntar),
  ]);
}

/** Para o painel, que pergunta de poucos em poucos segundos: abre as CLIs no máximo uma vez a cada `validadeMs`. */
export function conexoesComCache(ver: () => Promise<ConexaoDaCli[]> = () => verConexoes(), validadeMs = 60_000): () => Promise<ConexaoDaCli[]> {
  let em = 0;
  let atual: Promise<ConexaoDaCli[]> | null = null;
  return () => {
    if (!atual || Date.now() - em > validadeMs) {
      em = Date.now();
      atual = ver().catch(() => []);
    }
    return atual;
  };
}

/** Aviso ao abrir: null quando pelo menos um dos dois conversa. */
export function avisoDasConexoes(c: ConexaoDaCli[]): string | null {
  if (c.some((x) => x.estado === 'pronto')) return null;
  return `Aviso: nem o Claude nem o Codex estão prontos, então o DarkLune não conversa ainda. ${c.map((x) => x.detalhe.replace(/\.$/, '')).join('. ')}.`;
}
