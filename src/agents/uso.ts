// Fase 8 (economia de tokens), passo 1: medir. Cada chamada às CLIs conta quantos tokens gastou e quanto veio do
// cache. Quem grava (o banco) se inscreve com aoUsar; sem inscrito, a contagem não vai a lugar nenhum.

export interface UsoDeTokens {
  /** chat, pesquisa, pesquisa-pc, bot:<nome>, juiz, transcricao, resumo-conversa... */
  origem: string;
  modelo: string;
  /** Entrada total (inclui o que veio do cache). */
  entrada: number;
  saida: number;
  /** Parte da entrada lida do cache. */
  cache: number;
}

type Ouvinte = (u: UsoDeTokens) => void;
const ouvintes = new Set<Ouvinte>();

export function aoUsar(fn: Ouvinte): () => void {
  ouvintes.add(fn);
  return () => { ouvintes.delete(fn); };
}

export function contarUso(u: UsoDeTokens): void {
  if (!(u.entrada > 0 || u.saida > 0)) return;
  for (const fn of ouvintes) {
    try { fn(u); } catch { /* medir nunca derruba a chamada */ }
  }
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** `usage` da saída JSON do Claude (`--output-format json`). */
export function usoDoClaude(json: unknown): Omit<UsoDeTokens, 'origem' | 'modelo'> | null {
  const u = (json as { usage?: Record<string, unknown> } | null)?.usage;
  if (!u) return null;
  const cache = num(u.cache_read_input_tokens);
  return { entrada: num(u.input_tokens) + num(u.cache_creation_input_tokens) + cache, saida: num(u.output_tokens), cache };
}

/** Soma dos eventos turn.completed da saída `codex exec --json`. */
export function usoDoCodex(stdout: string): Omit<UsoDeTokens, 'origem' | 'modelo'> | null {
  let achou = false;
  const t = { entrada: 0, saida: 0, cache: 0 };
  for (const linha of stdout.split(/\r?\n/)) {
    if (!linha.includes('turn.completed')) continue;
    try {
      const ev = JSON.parse(linha) as { type?: string; usage?: Record<string, unknown> };
      if (ev.type !== 'turn.completed' || !ev.usage) continue;
      achou = true;
      t.entrada += num(ev.usage.input_tokens);
      t.cache += num(ev.usage.cached_input_tokens);
      t.saida += num(ev.usage.output_tokens);
    } catch { /* linha que não é JSON */ }
  }
  return achou ? t : null;
}
