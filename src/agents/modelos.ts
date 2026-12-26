// Qual modelo pensa em cada pedido. Decisão do Joel, 26/12: a conversa e o que é simples vão no 5.5, que gasta menos; o
// próprio bot sobe para o 5.6 quando o trabalho é difícil (ferramenta pensar_fundo). Nenhuma palavra do pedido decide isto.
// Medido em 26/12, frase curta no Claude: 5.5 em 3 s, 5.6 em 6 a 7 s.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Motor } from '../bots/registry.ts';

export type Nivel = 'leve' | 'forte';
export interface ModeloDaIA { leve: string; forte: string }
export type EscolhaDeModelos = Record<Motor, ModeloDaIA>;

export const PADRAO: EscolhaDeModelos = {
  claude: { leve: 'claude-sonnet-5-5', forte: 'claude-opus-5-6' },
  codex: { leve: 'gpt-6.3-astra', forte: 'gpt-6.3-astra' },
};
/** O que dá para escolher em Ajustes. Vazio = o padrão da conta. */
export const OPCOES: Record<Motor, { id: string; nome: string; obs: string }[]> = {
  claude: [
    { id: 'claude-haiku-5-5', nome: 'Haiku 5.5', obs: 'o mais leve' },
    { id: 'claude-sonnet-5-5', nome: 'Sonnet 5.5', obs: 'rápido, gasta pouco' },
    { id: 'claude-sonnet-5-6', nome: 'Sonnet 5.6', obs: 'mais inteligente' },
    { id: 'claude-opus-5-6', nome: 'Opus 5.6', obs: 'o mais inteligente, gasta mais' },
  ],
  codex: [
    { id: 'gpt-6.2-sol', nome: 'GPT-6.2 Sol', obs: 'o padrão da conta' },
    { id: 'gpt-6.3-astra', nome: 'GPT-6.3 Astra', obs: 'mais inteligente' },
  ],
};
/** Quanto o Codex pensa em cada nível (o padrão da conta é high, lento para conversa). */
export const ESFORCO: Record<Nivel, string> = { leve: 'medium', forte: 'high' };

export class Modelos {
  private atual: EscolhaDeModelos;
  constructor(private readonly arquivo: string) { this.atual = this.ler(); }

  private ler(): EscolhaDeModelos {
    const v = structuredClone(PADRAO);
    if (!existsSync(this.arquivo)) return v;
    try {
      const j = JSON.parse(readFileSync(this.arquivo, 'utf8')) as Partial<Record<Motor, Partial<ModeloDaIA>>>;
      for (const m of ['claude', 'codex'] as const) for (const n of ['leve', 'forte'] as const) { const x = j[m]?.[n]; if (typeof x === 'string' && valido(x)) v[m][n] = x; }
    } catch { /* arquivo estragado: vale o padrão */ }
    return v;
  }
  ver(): EscolhaDeModelos { return structuredClone(this.atual); }
  de(motor: Motor, nivel: Nivel): string { return this.atual[motor][nivel]; }
  /** Subir muda alguma coisa nesta IA? */
  sobe(motor: Motor): boolean { return motor === 'codex' || this.atual[motor].leve !== this.atual[motor].forte; }
  escolher(motor: Motor, nivel: Nivel, modelo: string): void {
    if (!PADRAO[motor] || !(nivel in PADRAO[motor])) throw new Error('escolha uma IA e um nível que existem');
    if (!valido(modelo)) throw new Error('esse nome de modelo não serve');
    const nova = structuredClone(this.atual); nova[motor][nivel] = modelo;
    mkdirSync(path.dirname(this.arquivo), { recursive: true });
    writeFileSync(`${this.arquivo}.novo`, JSON.stringify(nova, null, 1)); renameSync(`${this.arquivo}.novo`, this.arquivo);
    this.atual = nova;
  }
}
const valido = (x: string): boolean => /^[a-z][a-z0-9.\-[\]]{2,60}$/i.test(x);
