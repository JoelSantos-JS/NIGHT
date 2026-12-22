import { abrirPool, ehEmbutido } from '../src/memory/banco.ts';
import type { ChatAgent, ChatTurn } from '../src/agents/chat.ts';
import type { Classificador } from '../src/core/interfaces.ts';
import type { Language } from '../src/core/types.ts';

export const TEST_URL = process.env.NIGHT_TEST_DATABASE_URL ?? 'postgres://night@localhost:5433/night_test';

/** Consulta direta no banco de teste (PostgreSQL ou embutido), fora das classes do DarkLune. */
export function clienteDeTeste(url: string = TEST_URL) {
  const pool = abrirPool(url, 1);
  return { connect: async () => {}, query: (q: string, v?: unknown[]) => pool.query(q, v), end: () => pool.end() };
}

/** Zera o schema do banco de teste. Recusa qualquer banco que não termine em _test. */
export async function resetTestDb(url: string = TEST_URL): Promise<void> {
  const db = ehEmbutido(url) ? url : new URL(url).pathname.slice(1);
  if (!db.endsWith('_test')) throw new Error(`recusando zerar "${db}": não é banco de teste`);
  const client = clienteDeTeste(url);
  await client.connect();
  try {
    await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  } finally {
    await client.end();
  }
}

export async function truncateAll(url: string = TEST_URL): Promise<void> {
  const c = clienteDeTeste(url);
  await c.connect();
  try {
    await c.query('TRUNCATE offer_links, radar_feedback, radar_offers, radar_candidates, radar_cursors, job_events, jobs, route_log, approvals, task_events, tasks, ideas, projects, advisor_opinions');
  } finally {
    await c.end();
  }
}

/**
 * Modelo falso: serve de classificador do roteador (json: true) e de agente de conversa. Devolve o que a função mandar
 * e guarda cada chamada; na conversa, as mensagens são o contexto (system), o histórico e a fala.
 */
export class FakeLlm implements Classificador, ChatAgent {
  readonly id = 'fake:chat';
  calls: { messages: { role: string; content: string }[]; json: boolean }[] = [];
  constructor(private readonly answer: (messages: { role: string; content: string }[], json: boolean) => string = () => 'ok') {}
  async perguntar(prompt: string): Promise<string> {
    return this.chamar([{ role: 'user', content: prompt }], true);
  }
  async reply(history: ChatTurn[], text: string, language: Language, context: string): Promise<string> {
    return this.chamar([
      { role: 'system', content: `[${language}] ${context}` },
      ...history.map((t) => ({ role: t.role === 'owner' ? 'user' : 'assistant', content: t.text })),
      { role: 'user', content: text },
    ], false);
  }
  private chamar(messages: { role: string; content: string }[], json: boolean): string {
    this.calls.push({ messages, json });
    return this.answer(messages, json);
  }
}

/** Pesquisador falso: devolve a resposta, ou lança o erro, e guarda as perguntas. */
export class FakeResearcher {
  questions: string[] = [];
  contexts: (string | undefined)[] = [];
  roots: (string | undefined)[] = [];
  constructor(readonly id: string, private readonly behavior: string | Error) {}
  async ask(question: string, _language?: string, context?: string, opts?: { root?: string }): Promise<{ answer: string; ms: number }> {
    this.questions.push(question);
    this.contexts.push(context);
    this.roots.push(opts?.root);
    if (this.behavior instanceof Error) throw this.behavior;
    return { answer: this.behavior, ms: 1234 };
  }
}
