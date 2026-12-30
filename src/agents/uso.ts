// Fase 8 (economia de tokens), passo 1: medir. Cada chamada às CLIs conta quantos tokens gastou e quanto veio do
// cache. Quem grava (o banco) se inscreve com aoUsar; sem inscrito, a contagem não vai a lugar nenhum.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';

export interface UsoDeTokens {
  bot?: string;
  rotina?: string;
  rodadaId?: string;
  contaId?: string;
  /** chat, pesquisa, pesquisa-pc, bot:<nome>, juiz, transcricao, resumo-conversa... */
  origem: string;
  modelo: string;
  /** Entrada total (inclui o que veio do cache). */
  entrada: number;
  saida: number;
  /** Parte da entrada lida do cache. */
  cache: number;
}

// O ambiente de uma conta sabe de quem é, sem levar isso para o programa da IA.
const donas = new WeakMap<object, string>();
export const marcarConta = <T extends object>(env: T, id: string): T => { donas.set(env, id); return env; };
export const contaDoAmbiente = (env?: object): string | undefined => env && donas.get(env);

type Ouvinte = (u: UsoDeTokens) => void;
const ouvintes = new Set<Ouvinte>();
const medicao = new AsyncLocalStorage<{ tokens: number; chamadas: number }>();
export async function medirUso<T>(f: () => Promise<T>) {
  const uso = { tokens: 0, chamadas: 0 };
  const inicio = performance.now();
  const valor = await medicao.run(uso, f);
  return { valor, medida: { ...uso, ms: Math.round(performance.now() - inicio) } };
}

export function aoUsar(fn: Ouvinte): () => void {
  ouvintes.add(fn);
  return () => { ouvintes.delete(fn); };
}

export function contarUso(u: UsoDeTokens): void {
  const m = medicao.getStore();
  if (m) { m.tokens += u.entrada - u.cache + u.saida; m.chamadas++; }
  // Uma consulta recusada por limite conta como tentativa, sem inventar tokens.
  if (!(u.entrada > 0 || u.saida > 0) && !u.origem.startsWith('Claude · ')) return;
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

interface Contas { entrada: number; saida: number; cache: number }

/**
 * Numa conversa retomada, o `turn.completed` do Codex traz o total desde o começo dela, e não o da fala (medido em 26/12:
 * 19.570, 39.339 e 59.308 em três "alô" seguidos). Aqui fica o último total de cada conversa, em arquivo, para contar só
 * a diferença. Total menor que o anterior quer dizer que ele passou a informar por fala: vale como veio.
 */
export class TotaisDoCodex {
  private m: Map<string, Contas> | null = null;
  constructor(private readonly arquivo: string) {}
  desta(sessao: string, total: Contas, retomada: boolean): Contas {
    this.m ??= this.ler();
    const antes = retomada ? this.m.get(sessao) : undefined;
    this.m.delete(sessao); this.m.set(sessao, { entrada: total.entrada, saida: total.saida, cache: total.cache });
    while (this.m.size > 3000) this.m.delete(this.m.keys().next().value!);
    try { mkdirSync(path.dirname(this.arquivo), { recursive: true }); writeFileSync(this.arquivo, JSON.stringify([...this.m])); } catch { /* medir nunca derruba a rodada */ }
    if (!antes || total.saida < antes.saida || total.entrada + total.cache < antes.entrada + antes.cache) return total;
    return { entrada: Math.max(0, total.entrada - antes.entrada), saida: total.saida - antes.saida, cache: Math.max(0, total.cache - antes.cache) };
  }
  private ler(): Map<string, Contas> {
    try { return new Map(JSON.parse(readFileSync(this.arquivo, 'utf8')) as [string, Contas][]); } catch { return new Map(); }
  }
}
