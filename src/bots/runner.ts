// Runtime dos bots (fase 1 do guia): roda o Claude ou o Codex sempre do mesmo jeito, com o BOT.md como instrução de
// sistema, sem as configurações e servidores MCP da máquina, com as skills do bot nas pastas que cada CLI lê e com a
// conversa inteira gravada em bots_rodadas.
//
// O jeito de abrir processo segue o de src/agents/coding.ts (ambiente limpo pelo agentEnv, mata a árvore inteira no
// tempo máximo). A diferença é que aqui o bot trabalha na pasta dele, fora de qualquer repositório.

import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { agentEnv } from '../agents/env.ts';
import { abrirCli } from '../agents/processo.ts';
import { contarUso } from '../agents/uso.ts';
import { findClaudeBin, findCodexBin } from '../agents/research.ts';
import { DetectorDeCirculo } from './circulo.ts';
import { acharArquivos } from './arquivos.ts';
import { comProva, conferir, juizPara, pedidoDeVolta, type Conferencia, type Juiz } from './checagem.ts';
import { pedidoDoBot, promptDoBot } from './prompt.ts';
import { comandosDePublicacao, lerSaida, validarEntrega } from './regras.ts';
import { carregarBots, type Bot, type Motor, type Registro } from './registry.ts';
import { resumoDasSkills, sincronizarSkills, type OrigemSkills } from './skills.ts';
import type { BotStore, Rodada, Veredito } from './store.ts';
import { lerBlocoFinal, lerJsonCodex, lerStreamClaude, type Transcricao } from './transcricao.ts';

const TEMPO_MAXIMO_MS = 30 * 60_000;

export interface Comando {
  bin: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  /** Cada pedaço do stdout assim que sai (o estado ao vivo do bot: a ferramenta de agora). */
  aoSair?: (pedaco: string) => void;
}

/** O que um bot está fazendo agora (night_status e painel). */
export interface AoVivo {
  bot: string;
  tarefaId: string;
  pedido: string;
  volta: number;
  /** ISO: quando a rodada (volta) começou. */
  desde: string;
  /** A última ferramenta que a CLI chamou, com o alvo encurtado. */
  ferramenta: string | null;
  ferramentaEm: string | null;
  chamadas: number;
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
  /** Pasta bots/: com ela, recarregar() relê os BOT.md (o Dr. Night chama depois de aplicar uma mudança). */
  pastaBots?: string;
  store: BotStore;
  /** Onde ficam as pastas das skills, em ordem (skills/ do NIGHT, depois openbot/skills). */
  pastaSkills: OrigemSkills;
  /** Raiz do repositório do NIGHT: os scripts das skills de verificação acham o playwright-core por ela. */
  raizNight?: string;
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
  /** Juiz da conferência por motor do bot; null = só as regras. Padrão: juizPara (o outro fornecedor). */
  juiz?: (motor: Motor) => Juiz | null;
  /** Voltas que a conferência pode pedir antes de marcar bloqueado (padrão 2: três rodadas no total). */
  maxVoltas?: number;
  /** Regras que o Joel deu na conversa para o bot (regras-do-dono.ts), lidas a cada rodada. */
  regrasDoDono?: (bot: string) => string[];
}

export interface OpcoesDaRodada {
  /** Tarefa do quadro (ou id do pedido): todas as voltas ficam com ele. */
  tarefaId?: string | null;
  /** Dados que vão junto marcados como dado (oferta etc.). */
  dados?: string;
  /** 'opiniao' = sala de ideia: só leitura, sem pedido a outro bot, a conferência só olha o bloco final. */
  modo?: 'entrega' | 'opiniao';
}

export interface ResultadoDaRodada {
  rodada: Rodada;
  transcricao: Transcricao;
  /** O veredito final (da conferência). */
  status: Veredito | null;
  resultado: string;
  prova: string;
  /** O que destrava (com bloqueado ou perguntar), da linha Desbloqueia do bot. */
  desbloqueia?: string;
  conferencia: Conferencia;
  /** Quantas rodadas o pedido levou (1 a 3). */
  rodadas: number;
}

function matarArvore(pid: number): void {
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
  else {
    try { process.kill(-pid, 'SIGKILL'); } catch { /* já saiu */ }
  }
}

export function executarDeVerdade(tempoMaximoMs: number): Executar {
  return (cmd, sinal) => new Promise((resolve) => {
    const child = abrirCli(cmd.bin, cmd.args, { cwd: cmd.cwd, env: cmd.env, detached: process.platform !== 'win32' });
    let stdout = '';
    let stderr = '';
    let morto = false;
    const matar = () => { morto = true; if (child.pid) matarArvore(child.pid); };
    if (sinal.aborted) matar(); else sinal.addEventListener('abort', matar, { once: true });
    const timer = setTimeout(matar, tempoMaximoMs);
    child.stdout.on('data', (d: Buffer) => {
      const t = d.toString();
      stdout += t;
      try { cmd.aoSair?.(t); } catch { /* quem olha não derruba a rodada */ }
    });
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
  private readonly vivos = new Map<string, AoVivo>();
  private readonly executar: Executar;
  private registro: Registro;

  constructor(private readonly o: BotRunnerOptions) {
    this.executar = o.executar ?? executarDeVerdade(o.tempoMaximoMs ?? TEMPO_MAXIMO_MS);
    this.registro = o.registro;
  }

  bots(): Bot[] {
    return [...this.registro.bots.values()];
  }

  bot(nome: string): Bot | null {
    return this.registro.bots.get(nome) ?? null;
  }

  erros(): string[] {
    return this.registro.erros;
  }

  /**
   * Relê os BOT.md. Rodada em andamento continua com a versão que já tinha (o objeto Bot dela não muda): a mudança
   * vale a partir da próxima rodada.
   */
  recarregar(): void {
    if (this.o.pastaBots) this.registro = carregarBots(this.o.pastaBots, this.o.pastaSkills);
  }

  rodando(): string[] {
    return [...this.emAndamento.keys()];
  }

  /** O que cada bot rodando está fazendo agora. */
  aoVivo(): AoVivo[] {
    return [...this.vivos.values()].map((v) => ({ ...v }));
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

  /**
   * Roda o bot até o fim, com a conferência: se faltar algo, o bot volta com o que falta (no máximo `maxVoltas`
   * vezes); depois disso o pedido fica bloqueado. Cada volta é uma rodada gravada, todas com o mesmo tarefa_id.
   * Um bot faz uma coisa por vez.
   */
  async rodar(nome: string, pedido: string, opts: OpcoesDaRodada = {}): Promise<ResultadoDaRodada> {
    const original = this.bot(nome);
    // Opinião (sala de ideia): o bot só lê, mesmo que normalmente escreva.
    const bot = original && opts.modo === 'opiniao' && original.autonomia !== 'investigar' ? { ...original, autonomia: 'investigar' as const } : original;
    if (!bot) throw new Error(`não existe bot "${nome}"; bots: ${this.bots().map((b) => b.nome).join(', ') || 'nenhum'}`);
    if (this.emAndamento.has(nome)) throw new Error(`o bot ${nome} já está trabalhando em outro pedido`);
    const controle = new AbortController();
    this.emAndamento.set(nome, controle);
    try {
      const tarefaId = opts.tarefaId ?? randomUUID();
      const maxVoltas = this.o.maxVoltas ?? 2;
      const juiz = (this.o.juiz ?? ((m: Motor) => juizPara(m)))(bot.motor);
      let texto = pedido;
      let circulos = 0;
      for (let volta = 0; ; volta++) {
        const r = await this.umaRodada(bot, texto, { tarefaId, volta, dados: opts.dados, ultima: volta >= maxVoltas || circulos > 0, juiz, modo: opts.modo ?? 'entrega' }, controle.signal);
        if (r.conferencia.veredito !== 'continuar' || controle.signal.aborted) return { ...r, rodadas: volta + 1 };
        if (r.conferencia.circulo) circulos++;
        texto = pedidoDeVolta(pedido, r.transcricao.resultado, r.conferencia, volta + 1);
      }
    } finally {
      this.emAndamento.delete(nome);
      this.vivos.delete(nome);
    }
  }

  private async umaRodada(
    bot: Bot, pedido: string, o: { tarefaId: string; volta: number; dados?: string; ultima: boolean; juiz: Juiz | null; modo: 'entrega' | 'opiniao' }, sinal: AbortSignal,
  ): Promise<Omit<ResultadoDaRodada, 'rodadas'>> {
    const temp = mkdtempSync(path.join(tmpdir(), `night-bot-${bot.nome}-`));
    try {
      const pasta = this.pastaDoBot(bot);
      mkdirSync(pasta, { recursive: true });
      sincronizarSkills(this.o.pastaSkills, bot.skills, pasta);
      const skills = resumoDasSkills(this.o.pastaSkills, bot.skills);
      // Na sala de ideia o bot não manda pedido a outro bot: quem junta é o Chefe.
      const contatos = o.modo === 'opiniao' ? [] : bot.podeFalarCom.flatMap((n) => {
        const c = this.bot(n);
        return c ? [{ nome: c.nome, titulo: c.titulo }] : [];
      });
      const regrasDoDono = this.o.regrasDoDono?.(bot.nome) ?? [];
      const prompt = promptDoBot(bot, { pasta, skills, contatos, regrasDoDono });
      const arquivoPrompt = path.join(temp, 'bot.md');
      const arquivoSaida = path.join(temp, 'ultima-mensagem.txt');
      writeFileSync(arquivoPrompt, prompt);
      const textoPedido = pedidoDoBot(pedido, o.dados);
      const { bin, args } = comandoDoBot(bot, {
        pedido: textoPedido, arquivoPrompt, prompt, pasta, arquivoSaida,
        claudeBin: this.o.claudeBin ?? findClaudeBin(),
        codexBin: this.o.codexBin === undefined ? findCodexBin() : this.o.codexBin,
        claudeModelo: this.o.claudeModelo, codexModelo: this.o.codexModelo, mcpConfig: this.o.mcpConfig,
      });
      await this.o.store.registrar(bot);
      const rodada = await this.o.store.iniciarRodada({ bot, pedido, tarefaId: o.tarefaId, volta: o.volta });
      // Os arquivos desta rodada são os que mudaram daqui em diante (2 s de folga para relógio de sistema de arquivos).
      const inicio = Date.now() - 2_000;
      // Em círculo, o NIGHT para só esta rodada (o cancelar do Joel para o pedido inteiro).
      const parar = new AbortController();
      let circulo: string | null = null;
      let saida: Saida;
      try {
        // NIGHT_ROOT não é segredo: os scripts de verificação acham o playwright-core do NIGHT por ele.
        const env = { ...agentEnv(), ...(this.o.raizNight ? { NIGHT_ROOT: this.o.raizNight } : {}) };
        const vivo: AoVivo = { bot: bot.nome, tarefaId: o.tarefaId, pedido: pedido.slice(0, 300), volta: o.volta, desde: new Date().toISOString(), ferramenta: null, ferramentaEm: null, chamadas: 0 };
        this.vivos.set(bot.nome, vivo);
        let resto = '';
        const detector = new DetectorDeCirculo(bot.motor);
        const aoSair = (pedaco: string) => {
          const linhas = (resto + pedaco).split('\n');
          resto = linhas.pop() ?? '';
          for (const l of linhas) {
            if (!l.trim()) continue;
            const t = bot.motor === 'claude' ? lerStreamClaude(l) : lerJsonCodex(l);
            const f = t.ferramentas.at(-1);
            circulo ??= detector.linha(l);
            if (circulo && !parar.signal.aborted) parar.abort();
            if (f) { vivo.ferramenta = `${f.nome}: ${String(f.alvo ?? '').slice(0, 120)}`; vivo.ferramentaEm = new Date().toISOString(); vivo.chamadas += t.ferramentas.length; }
          }
        };
        saida = await this.executar({ bin, args, cwd: pasta, env, aoSair }, AbortSignal.any([sinal, parar.signal]));
      } catch (err) {
        saida = { code: null, stdout: '', stderr: String(err), morto: false };
      }
      const transcricao = bot.motor === 'claude' ? lerStreamClaude(saida.stdout) : lerJsonCodex(saida.stdout);
      if (bot.motor === 'codex' && existsSync(arquivoSaida)) {
        const ultima = readFileSync(arquivoSaida, 'utf8').trim();
        if (ultima) transcricao.resultado = ultima;
      }
      if (saida.stderr.trim()) transcricao.outros.push(...saida.stderr.trim().split(/\r?\n/).slice(-5));
      // Terminou sozinho antes de o processo morrer: o que ele entregou vale.
      const parado = saida.morto && !sinal.aborted ? (circulo as string | null) : null;
      if (parado) transcricao.resultado = `parei o bot porque ele andava em círculo: ${parado}`;
      const falhou = saida.morto || saida.code !== 0 || transcricao.erro || !transcricao.resultado;
      if (!transcricao.resultado) {
        transcricao.resultado = saida.morto ? 'interrompido (tempo máximo ou cancelado)'
          : saida.stderr.trim().split(/\r?\n/).slice(-3).join(' ') || `saiu com código ${saida.code}`;
      }
      if (transcricao.tokens) contarUso({ origem: `bot:${bot.nome}`, modelo: bot.motor, ...transcricao.tokens });
      let conferencia = await conferir({ bot, pedido, skills, transcricao, falhou, modo: o.modo, regrasDoDono }, falhou ? null : o.juiz);
      if (!falhou) conferencia = regrasDuras(bot, pasta, transcricao, conferencia, inicio, o.modo);
      // Círculo: volta uma vez mandando mudar de caminho; na segunda, vai para o Joel.
      if (parado) conferencia = { ...conferencia, veredito: 'continuar', circulo: parado, falta: [`você ${parado}. Não repita: mude de caminho (outro comando, outra ferramenta, um passo menor) ou, se depende do Joel, use Status: perguntar com a linha Desbloqueia`] };
      conferencia = comProva(conferencia, transcricao);
      // Última volta e ainda falta: vai para o painel como bloqueado, com o que faltou.
      if (conferencia.veredito === 'continuar' && (o.ultima || sinal.aborted)) conferencia = { ...conferencia, veredito: 'bloqueado' };
      const bloco = lerBlocoFinal(transcricao.resultado);
      const final = await this.o.store.terminarRodada(rodada.id, {
        estado: falhou ? 'falhou' : 'terminou', transcricao, resultado: transcricao.resultado, veredito: conferencia.veredito, conferencia,
      });
      return { rodada: final, transcricao, status: conferencia.veredito, resultado: bloco.resultado || transcricao.resultado, prova: bloco.prova, ...(bloco.desbloqueia ? { desbloqueia: bloco.desbloqueia } : {}), conferencia };
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }

  /**
   * Para a conversa: responde na hora que o bot começou e devolve em `depois` a mensagem do fim.
   * Erro de pedido (bot que não existe, bot ocupado) volta na hora, sem `depois`.
   */
  async pedir(nome: string, pedido: string, opts: OpcoesDaRodada = {}): Promise<{ texto: string; depois?: Promise<string> }> {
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

/**
 * Regras duras (fase 6): comando de publicação bloqueia a entrega; o esquema de entrega do bot (saida.schema.json)
 * confere os arquivos desta rodada, e o que falha volta ao bot com o conserto, mesmo que a conferência dissesse pronto.
 */
export function regrasDuras(bot: Bot, pasta: string, t: Transcricao, c: Conferencia, desdeMs: number, modo: 'entrega' | 'opiniao' = 'entrega'): Conferencia {
  const publicou = comandosDePublicacao(t);
  if (publicou.length) {
    const falta = [`rodou comando que publica ou mexe fora da máquina: ${publicou.join('; ')}. Publicar e mexer em conta é do Joel`];
    return { ...c, veredito: 'bloqueado', falta, por: 'regras-duras', regras: falta };
  }
  if (modo === 'opiniao' || c.veredito !== 'pronto') return c;
  let saida;
  try {
    saida = lerSaida(path.dirname(bot.arquivo));
  } catch (err) {
    return { ...c, veredito: 'bloqueado', falta: [`o esquema de entrega do bot está quebrado: ${(err as Error).message}`], por: 'regras-duras' };
  }
  const problemas = [...arquivosQueFaltam(bot, pasta, t), ...(saida ? validarEntrega(pasta, saida, desdeMs) : [])];
  if (!problemas.length) return c;
  const falta = problemas.slice(0, 3);
  if (problemas.length > 3) falta[2] = `${falta[2]} (e mais ${problemas.length - 3} problema${problemas.length - 3 > 1 ? 's' : ''} do mesmo tipo: confira todos)`;
  return { ...c, veredito: 'continuar', falta, por: 'regras-duras', regras: problemas };
}

const CITADO = /[\w@~.:\\/-]*[\w-]\.(?:html?|md|json|css|m?js|ts|csv|txt|pdf|png|jpe?g|webp|svg|gif|mp4|xlsx|docx)\b/gi;

/** Arquivo que o bot diz que entregou (linha Resultado) tem que existir na pasta dele (item 6). */
export function arquivosQueFaltam(bot: Bot, pasta: string, t: Transcricao): string[] {
  if (bot.autonomia === 'investigar') return [];
  const citados = [...new Set(lerBlocoFinal(t.resultado).resultado.replace(/https?:\/\/\S+/gi, ' ').match(CITADO) ?? [])];
  return citados.filter((c) => {
    if (path.isAbsolute(c) ? existsSync(c) : (existsSync(path.join(pasta, c)) || existsSync(path.join(path.dirname(pasta), c)))) return false;
    return acharArquivos(pasta, `**/${path.basename(c.replace(/\\/g, '/'))}`).length === 0;
  }).map((c) => `você disse que entregou ${c}, mas esse arquivo não está na sua pasta: crie ou corrija o nome`);
}

/** Mensagem curta do fim da rodada, para a voz e o painel. */
export function mensagemDoFim(bot: Bot, r: ResultadoDaRodada): string {
  const skills = r.transcricao.skillsLidas.length ? ` Skills usadas: ${r.transcricao.skillsLidas.join(', ')}.` : bot.skills.length ? ' Não abriu nenhuma skill.' : '';
  const estado = r.rodada.estado === 'falhou'
    ? 'não terminou'
    : ({ pronto: 'terminou', continuar: 'parou no meio', perguntar: 'tem uma pergunta', bloqueado: 'ficou bloqueado' } as const)[r.status ?? 'continuar'];
  const voltas = r.rodadas > 1 ? ` (${r.rodadas} rodadas: a conferência devolveu ${r.rodadas - 1} vez${r.rodadas > 2 ? 'es' : ''})` : '';
  const falta = r.status === 'bloqueado' && r.conferencia.falta.length ? ` Faltou: ${r.conferencia.falta.join('; ')}.` : '';
  const prova = r.prova ? ` Prova: ${r.prova}` : '';
  // A prova que não depende do bot: verificação que falhou de verdade aparece mesmo se ele não contou.
  const falhas = (r.conferencia.prova ?? []).filter((p) => p.startsWith('falhou'));
  const gravado = falhas.length ? ` Na gravação: ${falhas.slice(0, 2).join('; ')}.` : '';
  const destrava = r.desbloqueia && (r.status === 'bloqueado' || r.status === 'perguntar') ? ` Desbloqueia: ${r.desbloqueia}.` : '';
  return `O bot ${bot.nome} ${estado}${voltas}. ${r.resultado}${prova}${gravado}${falta}${destrava}${skills}`.replace(/\s+/g, ' ').trim();
}
