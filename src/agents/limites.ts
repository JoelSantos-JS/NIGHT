// O limite de tokens por dia que o Joel escolhe na tela Gasto. Vale só para o que roda sem ele pedir (rotina, gatilho,
// vigia): o que ele pede nunca trava. Fica em NIGHT_DATA/gasto.json; sem arquivo, vale NIGHT_TETO_TOKENS_DIA.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export class LimitesDeGasto {
  constructor(private readonly arquivo: string, private readonly padrao = Number(process.env.NIGHT_TETO_TOKENS_DIA ?? 0) || 0) {}
  /** 0 = sem limite. */
  get tetoDia(): number {
    try { const v = (JSON.parse(readFileSync(this.arquivo, 'utf8')) as { tetoDia?: unknown }).tetoDia; if (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0) return v; } catch { /* sem arquivo */ }
    return this.padrao;
  }
  guardar(tetoDia: number): void {
    if (!Number.isSafeInteger(tetoDia) || tetoDia < 0 || tetoDia > 1e12) throw new Error('escolha um limite de tokens por dia');
    mkdirSync(path.dirname(this.arquivo), { recursive: true });
    writeFileSync(`${this.arquivo}.tmp`, JSON.stringify({ tetoDia })); renameSync(`${this.arquivo}.tmp`, this.arquivo);
  }
}
