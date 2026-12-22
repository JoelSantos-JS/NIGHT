// Onde o Dr. Eclipse guarda as propostas e as execuções das rotinas (migração 017).

import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { abrirPool } from '../../memory/banco.ts';
import { DEFAULT_DATABASE_URL, migrate } from '../../memory/pg-memory.ts';

export const TIPOS_PROPOSTA = ['regra_bot', 'skill_muda', 'skill_nova', 'regra_dura', 'bot_novo', 'rotina'] as const;
export type TipoProposta = (typeof TIPOS_PROPOSTA)[number];
export type EstadoProposta = 'rascunho' | 'testando' | 'no_painel' | 'aprovada' | 'rejeitada' | 'depois' | 'aplicada' | 'desfeita' | 'recusada';

/** A mudança é sempre texto: acrescentar numa seção, trocar um trecho ou criar um arquivo novo. */
export interface Mudanca {
  arquivo: string;
  acao: 'acrescentar' | 'substituir' | 'criar';
  /** Para acrescentar: a seção (# Nunca, ## Passos...). Sem ela, vai no fim do arquivo. */
  secao?: string;
  /** Para substituir: o trecho exato que sai. */
  de?: string;
  texto: string;
}

export interface CorpoProposta {
  problema: string;
  provas: string[];
  mudanca: Mudanca | null;
  /** Se a regra pode virar checagem (fase 6), qual. */
  viraChecagem?: string | null;
  /** O número que a proposta deve mover e como saber na semana seguinte. */
  metrica?: string | null;
  /** O que o bot respondeu na conversa 1 a 1. */
  conversaComBot?: string | null;
}

export interface Proposta {
  id: string;
  numero: number;
  tipo: TipoProposta;
  bot: string | null;
  classe: string;
  casos: string[];
  proposta: CorpoProposta;
  teste: { casos: number; antes: number; depois: number; motores: string[] } | null;
  estado: EstadoProposta;
  arquivo: string | null;
  conteudoAntes: string | null;
  conteudoDepois: string | null;
  versaoAntes: string | null;
  versaoDepois: string | null;
  aprovadaPor: 'joel' | 'dr-night' | null;
  motivo: string | null;
  criadoEm: string;
  decididoEm: string | null;
}

export interface NovaProposta {
  tipo: TipoProposta;
  bot: string | null;
  classe: string;
  casos: string[];
  proposta: CorpoProposta;
  estado?: EstadoProposta;
  motivo?: string | null;
}

export interface Leitura {
  id: string;
  rotina: string;
  desde: string;
  ate: string;
  rodadasLidas: number;
  achou: number;
  tokens: number | null;
  pulou: boolean;
  resumo?: string | null;
}

export interface DrStore {
  criar(p: NovaProposta): Promise<Proposta>;
  proposta(numero: number): Promise<Proposta | null>;
  /** Mais nova primeiro. */
  propostas(filtro?: { estados?: EstadoProposta[]; classe?: string; limite?: number }): Promise<Proposta[]>;
  atualizar(id: string, patch: Partial<Pick<Proposta, 'estado' | 'teste' | 'arquivo' | 'conteudoAntes' | 'conteudoDepois' | 'versaoAntes' | 'versaoDepois' | 'aprovadaPor' | 'motivo' | 'proposta'>> & { decidido?: boolean }): Promise<Proposta>;
  registrarLeitura(l: Omit<Leitura, 'id'>): Promise<Leitura>;
  /** Última execução da rotina (para "desde a última leitura"). */
  ultimaLeitura(rotina: string): Promise<Leitura | null>;
  leituras(filtro?: { rotina?: string; limite?: number }): Promise<Leitura[]>;
  close(): Promise<void>;
}

export class MemoriaDrStore implements DrStore {
  private lista: Proposta[] = [];
  private execucoes: Leitura[] = [];
  private seq = 0;

  async criar(p: NovaProposta): Promise<Proposta> {
    const nova: Proposta = {
      id: randomUUID(), numero: ++this.seq, tipo: p.tipo, bot: p.bot, classe: p.classe, casos: p.casos, proposta: p.proposta, teste: null,
      estado: p.estado ?? 'no_painel', arquivo: p.proposta.mudanca?.arquivo ?? null, conteudoAntes: null, conteudoDepois: null,
      versaoAntes: null, versaoDepois: null, aprovadaPor: null, motivo: p.motivo ?? null, criadoEm: new Date().toISOString(), decididoEm: null,
    };
    this.lista.push(nova);
    return structuredClone(nova);
  }

  async proposta(numero: number): Promise<Proposta | null> {
    const p = this.lista.find((x) => x.numero === numero);
    return p ? structuredClone(p) : null;
  }

  async propostas(f: { estados?: EstadoProposta[]; classe?: string; limite?: number } = {}): Promise<Proposta[]> {
    return this.lista.filter((p) => (!f.estados || f.estados.includes(p.estado)) && (!f.classe || p.classe === f.classe))
      .slice().reverse().slice(0, f.limite ?? 50).map((p) => structuredClone(p));
  }

  async atualizar(id: string, patch: Parameters<DrStore['atualizar']>[1]): Promise<Proposta> {
    const p = this.lista.find((x) => x.id === id);
    if (!p) throw new Error(`proposta ${id} não existe`);
    const { decidido, ...resto } = patch;
    Object.assign(p, resto, decidido ? { decididoEm: new Date().toISOString() } : {});
    return structuredClone(p);
  }

  async registrarLeitura(l: Omit<Leitura, 'id'>): Promise<Leitura> {
    const nova = { ...l, id: randomUUID() };
    this.execucoes.push(nova);
    return { ...nova };
  }

  async ultimaLeitura(rotina: string): Promise<Leitura | null> {
    const r = this.execucoes.filter((x) => x.rotina === rotina).sort((a, b) => a.ate.localeCompare(b.ate)).at(-1);
    return r ? { ...r } : null;
  }

  async leituras(f: { rotina?: string; limite?: number } = {}): Promise<Leitura[]> {
    return this.execucoes.filter((x) => !f.rotina || x.rotina === f.rotina).slice().reverse().slice(0, f.limite ?? 200).map((x) => ({ ...x }));
  }

  async close(): Promise<void> {}
}

type Row = Record<string, any>;
const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);
const paraProposta = (r: Row): Proposta => ({
  id: r.id, numero: r.numero, tipo: r.tipo, bot: r.bot, classe: r.classe, casos: r.casos ?? [], proposta: r.proposta, teste: r.teste,
  estado: r.estado, arquivo: r.arquivo, conteudoAntes: r.conteudo_antes, conteudoDepois: r.conteudo_depois, versaoAntes: r.versao_antes,
  versaoDepois: r.versao_depois, aprovadaPor: r.aprovada_por, motivo: r.motivo, criadoEm: iso(r.criado_em)!, decididoEm: iso(r.decidido_em),
});
const paraLeitura = (r: Row): Leitura => ({
  id: r.id, rotina: r.rotina, desde: iso(r.desde)!, ate: iso(r.ate)!, rodadasLidas: r.rodadas_lidas, achou: r.achou, tokens: r.tokens, pulou: r.pulou,
  resumo: r.resumo,
});

const COLUNAS: Record<string, string> = {
  estado: 'estado', teste: 'teste', arquivo: 'arquivo', conteudoAntes: 'conteudo_antes', conteudoDepois: 'conteudo_depois',
  versaoAntes: 'versao_antes', versaoDepois: 'versao_depois', aprovadaPor: 'aprovada_por', motivo: 'motivo', proposta: 'proposta',
};

export class PgDrStore implements DrStore {
  private constructor(private readonly pool: pg.Pool) {}

  static async open(connectionString = process.env.NIGHT_DATABASE_URL ?? DEFAULT_DATABASE_URL): Promise<PgDrStore> {
    const pool = abrirPool(connectionString, 2);
    await migrate(pool);
    return new PgDrStore(pool);
  }

  async criar(p: NovaProposta): Promise<Proposta> {
    const { rows } = await this.pool.query(
      `INSERT INTO dr_propostas (id, tipo, bot, classe, casos, proposta, estado, arquivo, motivo) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [randomUUID(), p.tipo, p.bot, p.classe, p.casos, JSON.stringify(p.proposta), p.estado ?? 'no_painel', p.proposta.mudanca?.arquivo ?? null, p.motivo ?? null],
    );
    return paraProposta(rows[0]!);
  }

  async proposta(numero: number): Promise<Proposta | null> {
    const { rows } = await this.pool.query('SELECT * FROM dr_propostas WHERE numero = $1', [numero]);
    return rows[0] ? paraProposta(rows[0]) : null;
  }

  async propostas(f: { estados?: EstadoProposta[]; classe?: string; limite?: number } = {}): Promise<Proposta[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM dr_propostas WHERE ($1::text[] IS NULL OR estado = ANY($1)) AND ($2::text IS NULL OR classe = $2)
       ORDER BY criado_em DESC, numero DESC LIMIT $3`,
      [f.estados ?? null, f.classe ?? null, f.limite ?? 50],
    );
    return rows.map(paraProposta);
  }

  async atualizar(id: string, patch: Parameters<DrStore['atualizar']>[1]): Promise<Proposta> {
    const sets: string[] = [];
    const valores: unknown[] = [id];
    for (const [k, v] of Object.entries(patch)) {
      if (k === 'decidido') continue;
      const col = COLUNAS[k];
      if (!col) throw new Error(`campo ${k} não muda`);
      valores.push(k === 'teste' || k === 'proposta' ? (v === null ? null : JSON.stringify(v)) : v);
      sets.push(`${col} = $${valores.length}`);
    }
    if (patch.decidido) sets.push('decidido_em = now()');
    if (!sets.length) throw new Error('nada para atualizar');
    const { rows } = await this.pool.query(`UPDATE dr_propostas SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, valores);
    if (!rows[0]) throw new Error(`proposta ${id} não existe`);
    return paraProposta(rows[0]);
  }

  async registrarLeitura(l: Omit<Leitura, 'id'>): Promise<Leitura> {
    const { rows } = await this.pool.query(
      `INSERT INTO dr_leituras (id, rotina, desde, ate, rodadas_lidas, achou, tokens, pulou, resumo) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [randomUUID(), l.rotina, l.desde, l.ate, l.rodadasLidas, l.achou, l.tokens, l.pulou, l.resumo ?? null],
    );
    return paraLeitura(rows[0]!);
  }

  async ultimaLeitura(rotina: string): Promise<Leitura | null> {
    const { rows } = await this.pool.query('SELECT * FROM dr_leituras WHERE rotina = $1 ORDER BY ate DESC LIMIT 1', [rotina]);
    return rows[0] ? paraLeitura(rows[0]) : null;
  }

  async leituras(f: { rotina?: string; limite?: number } = {}): Promise<Leitura[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM dr_leituras WHERE ($1::text IS NULL OR rotina = $1) ORDER BY ate DESC LIMIT $2', [f.rotina ?? null, f.limite ?? 200]);
    return rows.map(paraLeitura);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
