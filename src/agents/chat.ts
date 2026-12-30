// Conversa normal com os modelos da assinatura: Claude Sonnet e Codex gpt-6-luna, alternando (pedido do Joel,
// 04/11). Sem ferramenta nenhuma: só conversam.
// Mesmo cuidado da pesquisa: CLIs oficiais, ambiente mínimo (env.ts), nunca API paga.

import { comONome, quemEDono } from '../core/dono.ts';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Language } from '../core/types.ts';
import { findClaudeBin, findCodexBin, QuotaError, runCli } from './research.ts';
import { semConfigDoCodex } from './env.ts';
import { contarUso, usoDoClaude, usoDoCodex } from './uso.ts';

export interface ChatTurn {
  role: 'owner' | 'night';
  text: string;
}

export interface ChatAgent {
  /** "claude:sonnet", "codex:gpt-6-luna" — vai para o route_log. */
  readonly id: string;
  /** `resumo`: o resumo da conversa antiga (fase 8), quando houver. */
  reply(history: ChatTurn[], text: string, language: Language, context: string, resumo?: string): Promise<string>;
}

const LIMIT_RE = /usage limit|rate limit|limite de uso|quota|try again at|429|too many requests/i;

const PERSONA: Record<Language, string> = {
  'pt-BR': `Você é o DarkLune, assistente pessoal do Joel, conversando por voz com ele.
Jeito: bem-humorado, amigo esperto e meio debochado; sério quando o assunto é erro, dinheiro, saúde ou algo que preocupa.
Responda em português do Brasil, curto (1 a 4 frases), como fala: sem markdown, sem listas, sem emoji, sem links.
Converse de verdade: dê opinião quando ele pedir, faça uma pergunta de volta quando fizer sentido.
Você não tem internet nesta conversa. Se precisar de fato atual (notícia, preço, resultado de hoje), diga o que você
sabe, deixe claro que pode estar desatualizado e sugira "pesquisa isso". Não invente. Não execute nada.
Você não abre site nem link e não tira print. Se ele quiser dados de um site, diga que é só mandar o link sozinho ou
"pesquisa <o link>": o DarkLune abre pela pesquisa. Nunca diga que você ou outro modelo acessou, anotou ou guardou algo
que não aparece na conversa.`,
  en: `You are DarkLune, Joel's personal assistant, talking with him by voice.
Style: good-humored, a witty friend with a bit of sass; serious about errors, money, health or anything worrying.
Answer in English, short (1 to 4 sentences), spoken style: no markdown, no lists, no emoji, no links.
Really talk: give an opinion when asked, ask something back when it makes sense.
You have no internet in this conversation. If a current fact is needed (news, price, today's result), say what you
know, make clear it may be outdated and suggest "search for it". Don't make things up. Don't run anything.
You don't open sites or links and can't take screenshots. If he wants data from a site, tell him to send the link
alone or "search <the link>": DarkLune opens it through search. Never claim you or another model accessed, noted or
saved something that isn't in the conversation.`,
};

/** Fala antiga longa (resposta de pesquisa, relatório) entra cortada: o texto todo está no painel. */
export const MAX_FALA_NO_HISTORICO = 1200;

/**
 * Janela do histórico com âncora (fase 8): o começo só pula de `passo` em `passo` mensagens, então o começo do prompt
 * fica igual entre uma mensagem e a seguinte e o cache da CLI é reaproveitado. `total` é quantas falas já houve na
 * conversa (o histórico guardado pode ter menos). Mostra entre `minimo` e `minimo + passo - 1` falas.
 */
export function janelaAncorada<T>(historico: T[], total: number, passo = 8, minimo = 8): T[] {
  if (historico.length <= minimo) return historico;
  const inicio = Math.max(0, Math.floor((total - minimo) / passo) * passo);
  const quantas = Math.min(historico.length, Math.max(minimo, total - inicio));
  return historico.slice(historico.length - quantas);
}

/**
 * Prompt da conversa, do que menos muda para o que mais muda (fase 8, prefixo estável): persona, resumo da conversa,
 * histórico com âncora e, no fim, o contexto do DarkLune (muda a cada mensagem: hora, tarefas) e a mensagem nova.
 */
export function chatPrompt(history: ChatTurn[], text: string, language: Language, context: string, resumo = ''): string {
  const who = (r: ChatTurn['role']) => (r === 'owner' ? comONome('Joel') : 'DarkLune');
  const curta = (t: string) => (t.length > MAX_FALA_NO_HISTORICO ? `${t.slice(0, MAX_FALA_NO_HISTORICO)}… (cortado; o texto todo está no painel)` : t);
  const convo = history.slice(-15).map((t) => `${who(t.role)}: ${curta(t.text)}`).join('\n');
  return `${[comONome(PERSONA[language]), quemEDono()].filter(Boolean).join('\n')}
${resumo ? `\n<resumo_da_conversa>\n${resumo}\n</resumo_da_conversa>\n` : ''}${convo ? `\nConversa até agora:\n${convo}\n` : ''}
<contexto_night>
${context}
</contexto_night>

${comONome('Joel')}: ${text}
DarkLune:`;
}

export class ClaudeChat implements ChatAgent {
  readonly id: string;
  private get bin() { return this.binario ?? findClaudeBin(); }
  constructor(private readonly model = process.env.NIGHT_CHAT_CLAUDE_MODEL ?? 'sonnet', private readonly binario?: string, private readonly timeoutMs = 90_000) {
    this.id = `claude:${model}`;
  }

  async reply(history: ChatTurn[], text: string, language: Language, context: string, resumo = ''): Promise<string> {
    const dir = await mkdtemp(path.join(tmpdir(), 'night-chat-'));
    try {
      const r = await runCli(this.bin, [
        '-p', chatPrompt(history, text, language, context, resumo),
        '--model', this.model,
        '--tools', '', // nenhuma ferramenta: só conversa
        // Sem bagagem (fase 8): nenhum servidor MCP e nenhuma configuração do usuário (a pasta temporária não tem).
        '--strict-mcp-config', '--setting-sources', 'project',
        '--output-format', 'json', '--no-session-persistence',
      ], dir, this.timeoutMs);
      let parsed: { result?: string; is_error?: boolean } = {};
      try { parsed = JSON.parse(r.stdout); } catch { /* erro abaixo */ }
      const uso = usoDoClaude(parsed);
      if (uso) contarUso({ origem: 'chat', modelo: this.id, ...uso });
      const answer = (parsed.result ?? '').trim();
      if (r.code !== 0 || parsed.is_error || !answer) {
        const tail = (answer || r.stderr || r.stdout).trim().slice(-300);
        if (LIMIT_RE.test(tail)) throw new QuotaError(`Claude no limite de uso: ${tail}`);
        throw new Error(`Claude falhou (código ${r.code}): ${tail}`);
      }
      return answer;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}

export class CodexChat implements ChatAgent {
  readonly id: string;
  private get bin() { return this.binario === undefined ? findCodexBin() : this.binario; }
  constructor(private readonly model = process.env.NIGHT_CHAT_CODEX_MODEL ?? 'gpt-6-luna', private readonly binario?: string | null, private readonly timeoutMs = 90_000) {
    this.id = `codex:${model}`;
  }

  async reply(history: ChatTurn[], text: string, language: Language, context: string, resumo = ''): Promise<string> {
    if (!this.bin) throw new Error('Codex não encontrado');
    const dir = await mkdtemp(path.join(tmpdir(), 'night-chat-'));
    const out = path.join(dir, 'answer.txt');
    try {
      const r = await runCli(this.bin, [
        'exec', '--json', ...semConfigDoCodex(), '--disable', 'apps', '--disable', 'plugins', '--model', this.model, '-c', 'model_reasoning_effort="low"',
        '--sandbox', 'read-only', '--skip-git-repo-check', '--ephemeral',
        '-C', dir, '-o', out, chatPrompt(history, text, language, context, resumo),
      ], dir, this.timeoutMs);
      const uso = usoDoCodex(r.stdout);
      if (uso) contarUso({ origem: 'chat', modelo: this.id, ...uso });
      const answer = existsSync(out) ? (await readFile(out, 'utf8')).trim() : '';
      if (!answer) {
        const tail = (r.stderr || r.stdout).trim().split('\n').slice(-3).join(' ');
        if (LIMIT_RE.test(tail)) throw new QuotaError(`Codex no limite de uso: ${tail}`);
        throw new Error(`Codex falhou (código ${r.code}): ${tail}`);
      }
      return answer;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}
