// Runtime dos bots (fase 1 do guia): roda o Claude ou o Codex sempre do mesmo jeito, com o BOT.md como instrução de
// sistema, sem as configurações e servidores MCP da máquina, com as skills do bot nas pastas que cada CLI lê e com a
// conversa inteira gravada em bots_rodadas.
//
// O jeito de abrir processo segue o de src/agents/coding.ts (ambiente limpo pelo agentEnv, mata a árvore inteira no
// tempo máximo). A diferença é que aqui o bot trabalha na pasta dele, fora de qualquer repositório.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { agentEnv } from '../agents/env.ts';
import { findClaudeBin, findCodexBin } from '../agents/research.ts';
import { pedidoDoBot, promptDoBot } from './prompt.ts';
import type { Bot, Registro } from './registry.ts';
import { resumoDasSkills, sincronizarSkills } from './skills.ts';
import type { BotStore, Rodada, Veredito } from './store.ts';
import { lerBlocoFinal, lerJsonCodex, lerStreamClaude, type Transcricao } from './transcricao.ts';

const TEMPO_MAXIMO_MS = 30 * 60_000;

export interface Comando {
  bin: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
}

export interface Saida {
  code: number | null;
  stdout: string;
  stderr: string;
  /** Morto pelo tempo máximo ou por cancelar(). */
  morto: boolean;
}

/** Quem roda o processo: o padrão abre a CLI de verdade; os testes passam um falso. */
export type Executar = (cmd: Comando, sinal: AbortSignal) => Promise<Saida>;

export interface BotRunnerOptions {
  registro: Registro;
  store: BotStore;
  /** Onde ficam as pastas das skills (hoje openbot/skills). */
  pastaSkills: string;
  /** Pasta de trabalho de todos os bots (NIGHT_DATA/bots); cada um usa <pasta>/<pasta_saida>. */
  pastaTrabalho: string;
  claudeBin?: string;
  codexBin?: string | null;
  /** Modelos: vazio = o padrão da conta. */
  claudeModelo?: string;
  codexModelo?: string;
  /** Configuração MCP para o Claude (--mcp-config). Sem ela, o bot roda sem servidor MCP nenhum. */
  mcpConfig?: string | null;
  tempoMaximoMs?: number;
  executar?: Executar;
}

export interface ResultadoDaRodada {
  rodada: Rodada;
  transcricao: Transcricao;
  status: Veredito | null;
  resultado: string;
  prova: string;
}

function matarArvore(pid: number): void {
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
  else {
    try { process.kill(-pid, 'SIGKILL'); } catch { /* já saiu */ }
  }
}

export function executarDeVerdade(tempoMaximoMs: number): Executar {
  return (cmd, sinal) => new Promise((resolve) => {
    const child = spawn(cmd.bin, cmd.args, {
      cwd: cmd.cwd, env: cmd.env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
      detached: process.platform !== 'win32',
    });
    let stdout = '';
    let stderr = '';
    let morto = false;
    const matar = () => { morto = true; if (child.pid) matarArvore(child.pid); };
    if (sinal.aborted) matar(); else sinal.addEventListener('abort', matar, { once: true });
    const timer = setTimeout(matar, tempoMaximoMs);
    child.stdout.on('data', (d: Buffer) => { stdout += d.toString(); });
    child.stderr.on('data', (d: Buffer) => { stderr = (stderr + d.toString()).slice(-8000); });
    const fim = (code: number | null) => {
      clearTimeout(timer);
      sinal.removeEventListener('abort', matar);
      resolve({ code, stdout, stderr, morto });
    };
    child.on('error', (e) => { stderr += String(e); fim(null); });
    child.on('close', fim);
  });
}

/** Ferramentas do Claude por autonomia. "Skill" sempre ligada: é ela que carrega o SKILL.md. */
export function ferramentasClaude(bot: Bot): { tools: string; permitidas: string[]; proibidas: string[] } {
  const leitura = ['Read', 'Glob', 'Grep', 'Skill'];
  const proibidas = ['WebFetch', 'WebSearch', 'Bash(git push:*)', 'Bash(curl:*)', 'Bash(wget:*)', 'Bash(ssh:*)', 'Bash(scp:*)',
    'Bash(rm -rf:*)', 'Bash(npm publish:*)', 'Bash(vercel:*)', 'Bash(netlify:*)'];
  if (bot.autonomia === 'investigar') return { tools: leitura.join(','), permitidas: leitura, proibidas };
  const escrita = [...leitura, 'Edit', 'Write', 'Bash'];
  return {
    tools: escrita.join(','),
    permitidas: [...escrita.filter((t) => t !== 'Bash'), 'Bash(ls:*)', 'Bash(python:*)', 'Bash(python3:*)', 'Bash(py:*)', 'Bash(node:*)', 'Bash(mkdir:*)'],
    proibidas,
  };
}

/** Argumentos de cada CLI (função pura: os testes conferem as flags). */
export function comandoDoBot(bot: Bot, o: {
  pedido: string; arquivoPrompt: string; prompt: string; pasta: string; arquivoSaida: string;
  claudeBin: string; codexBin: string | null; claudeModelo?: string; codexModelo?: string; mcpConfig?: string | null;
}): { bin: string; args: string[] } {
  if (bot.motor === 'claude') {
    const f = ferramentasClaude(bot);
    return {
      bin: o.claudeBin,
      args: [
        '-p', o.pedido,
        ...(o.claudeModelo ? ['--model', o.claudeModelo] : []),
        // O BOT.md entra como instrução de sistema, depois das regras do próprio Claude Code.
        '--append-system-prompt-file', o.arquivoPrompt,
        // Só as configurações da pasta do bot (que só tem as skills): nada de hooks, plugins e CLAUDE.md da máquina.
        '--setting-sources', 'project',
        '--strict-mcp-config', ...(o.mcpConfig ? ['--mcp-config', o.mcpConfig] : []),
        '--tools', f.tools,
        '--permission-mode', bot.autonomia === 'investigar' ? 'default' : 'acceptEdits',
        '--allowedTools', ...f.permitidas,
        '--disallowedTools', ...f.proibidas,
        '--output-format', 'stream-json', '--verbose',
        '--no-session-persistence',
      ],
    };
  }
  if (!o.codexBin) throw new Error('Codex não encontrado (extensão do VS Code ou CODEX_BIN)');
  return {
    bin: o.codexBin,
    args: [
      'exec', '--json',
      ...(o.codexModelo ? ['--model', o.codexModelo] : []),
      // developer_instructions é a instrução de sistema do Codex; o valor vai como texto TOML entre aspas.
      '-c', `developer_instructions=${JSON.stringify(o.prompt)}`,
      '--sandbox', bot.autonomia === 'investigar' ? 'read-only' : 'workspace-write',
      '--skip-git-repo-check', '--ephemeral',
      '-C', o.pasta, '-o', o.arquivoSaida, o.pedido,
    ],
  };
}

export class BotRunner {
  private readonly emAndamento = new Map<string, AbortController>();
  private readonly executar: Executar;

  constructor(private readonly o: BotRunnerOptions) {
    this.executar = o.executar ?? executarDeVerdade(o.tempoMaximoMs ?? TEMPO_MAXIMO_MS);
  }

  bots(): Bot[] {
    return [...this.o.registro.bots.values()];
  }

  bot(nome: string): Bot | null {
    return this.o.registro.bots.get(nome) ?? null;
  }

  erros(): string[] {
    return this.o.registro.erros;
  }

  rodando(): string[] {
    return [...this.emAndamento.keys()];
  }

  /** Grava todos os bots lidos no banco (o hash do BOT.md muda quando o arquivo muda). */
  async registrarTodos(): Promise<void> {
    for (const bot of this.bots()) await this.o.store.registrar(bot);
  }

  pastaDoBot(bot: Bot): string {
    return path.join(this.o.pastaTrabalho, bot.pastaSaida);
  }

  /** Mata a rodada em andamento do bot. */
  cancelar(nome: string): boolean {
    const c = this.emAndamento.get(nome);
    if (!c) return false;
    c.abort();
    return true;
  }

  /** Roda o bot até o fim e grava a rodada. Um bot faz uma coisa por vez. */
  async rodar(nome: string, pedido: string, opts: { tarefaId?: string | null; dados?: string } = {}): Promise<ResultadoDaRodada> {
    const bot = this.bot(nome);
    if (!bot) throw new Error(`não existe bot "${nome}"; bots: ${this.bots().map((b) => b.nome).join(', ') || 'nenhum'}`);
    if (this.emAndamento.has(nome)) throw new Error(`o bot ${nome} já está trabalhando em outro pedido`);
    const controle = new AbortController();
    this.emAndamento.set(nome, controle);
    const temp = mkdtempSync(path.join(tmpdir(), `night-bot-${nome}-`));
    try {
      const pasta = this.pastaDoBot(bot);
      mkdirSync(pasta, { recursive: true });
      sincronizarSkills(this.o.pastaSkills, bot.skills, pasta);
      const prompt = promptDoBot(bot, { pasta, skills: resumoDasSkills(this.o.pastaSkills, bot.skills) });
      const arquivoPrompt = path.join(temp, 'bot.md');
      const arquivoSaida = path.join(temp, 'ultima-mensagem.txt');
      writeFileSync(arquivoPrompt, prompt);
      const textoPedido = pedidoDoBot(pedido, opts.dados);
      const { bin, args } = comandoDoBot(bot, {
        pedido: textoPedido, arquivoPrompt, prompt, pasta, arquivoSaida,
        claudeBin: this.o.claudeBin ?? findClaudeBin(),
        codexBin: this.o.codexBin === undefined ? findCodexBin() : this.o.codexBin,
        claudeModelo: this.o.claudeModelo, codexModelo: this.o.codexModelo, mcpConfig: this.o.mcpConfig,
      });
      await this.o.store.registrar(bot);
      const rodada = await this.o.store.iniciarRodada({ bot, pedido, tarefaId: opts.tarefaId });
      let saida: Saida;
      try {
        saida = await this.executar({ bin, args, cwd: pasta, env: agentEnv() }, controle.signal);
      } catch (err) {
        saida = { code: null, stdout: '', stderr: String(err), morto: false };
      }
      const transcricao = bot.motor === 'claude' ? lerStreamClaude(saida.stdout) : lerJsonCodex(saida.stdout);
      if (bot.motor === 'codex' && existsSync(arquivoSaida)) {
        const ultima = readFileSync(arquivoSaida, 'utf8').trim();
        if (ultima) transcricao.resultado = ultima;
      }
      if (saida.stderr.trim()) transcricao.outros.push(...saida.stderr.trim().split(/\r?\n/).slice(-5));
      const falhou = saida.morto || saida.code !== 0 || transcricao.erro || !transcricao.resultado;
      const bloco = lerBlocoFinal(transcricao.resultado);
      const resultado = transcricao.resultado
        || (saida.morto ? 'interrompido (tempo máximo ou cancelado)' : saida.stderr.trim().split(/\r?\n/).slice(-3).join(' ') || `saiu com código ${saida.code}`);
      const final = await this.o.store.terminarRodada(rodada.id, {
        estado: falhou ? 'falhou' : 'terminou', transcricao, resultado,
        veredito: falhou ? (bloco.status ?? 'bloqueado') : bloco.status,
      });
      return { rodada: final, transcricao, status: final.veredito, resultado: bloco.resultado || resultado, prova: bloco.prova };
    } finally {
      this.emAndamento.delete(nome);
      rmSync(temp, { recursive: true, force: true });
    }
  }

  /**
   * Para a conversa: responde na hora que o bot começou e devolve em `depois` a mensagem do fim.
   * Erro de pedido (bot que não existe, bot ocupado) volta na hora, sem `depois`.
   */
  async pedir(nome: string, pedido: string, opts: { tarefaId?: string | null; dados?: string } = {}): Promise<{ texto: string; depois?: Promise<string> }> {
    const bot = this.bot(nome);
    if (!bot) return { texto: `Não tenho o bot ${nome}. Bots: ${this.bots().map((b) => b.nome).join(', ') || 'nenhum'}.` };
    if (this.emAndamento.has(nome)) return { texto: `O bot ${nome} já está trabalhando em outro pedido. Espere ele terminar ou peça "cancela o bot ${nome}".` };
    const depois = this.rodar(nome, pedido, opts).then(
      (r) => mensagemDoFim(bot, r),
      (err: Error) => `O bot ${nome} não conseguiu rodar: ${err.message}`,
    );
    return { texto: `O bot ${nome} começou: ${bot.titulo.toLowerCase()}. Te aviso quando terminar.`, depois };
  }
}

/** Mensagem curta do fim da rodada, para a voz e o painel. */
export function mensagemDoFim(bot: Bot, r: ResultadoDaRodada): string {
  const skills = r.transcricao.skillsLidas.length ? ` Skills usadas: ${r.transcricao.skillsLidas.join(', ')}.` : bot.skills.length ? ' Não abriu nenhuma skill.' : '';
  const estado = r.rodada.estado === 'falhou'
    ? 'não terminou'
    : ({ pronto: 'terminou', continuar: 'parou no meio', perguntar: 'tem uma pergunta', bloqueado: 'ficou bloqueado' } as const)[r.status ?? 'continuar'];
  const prova = r.prova ? ` Prova: ${r.prova}` : '';
  return `O bot ${bot.nome} ${estado}. ${r.resultado}${prova}${skills}`.replace(/\s+/g, ' ').trim();
}
