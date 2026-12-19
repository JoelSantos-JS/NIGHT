// Onde ficam os bots registrados e as rodadas (migração 014_bots.sql). A versão em memória serve aos testes e ao
// NIGHT sem banco; a do PostgreSQL é a de verdade.

import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { DEFAULT_DATABASE_URL, migrate } from '../memory/pg-memory.ts';
import type { Conferencia } from './checagem.ts';
import type { Bot } from './registry.ts';
import type { Transcricao } from './transcricao.ts';

export type EstadoRodada = 'rodando' | 'terminou' | 'falhou';
export type Veredito = 'pronto' | 'continuar' | 'perguntar' | 'bloqueado';

export interface Rodada {
  id: string;
  bot: string;
  botHash: string;
  tarefaId: string | null;
  motor: string;
  pedido: string;
  estado: EstadoRodada;
  transcricao: Partial<Transcricao>;
  skillsLidas: string[];
  resultado: string | null;
  veredito: Veredito | null;
  correcaoDoDono: string | null;
  /** 0 = primeira rodada do pedido; 1 e 2 = voltas pedidas pela conferência. */
  volta: number;
  conferencia: Conferencia | null;
  tokens: { entrada: number; saida: number; cache: number } | null;
  inicio: string;
  fim: string | null;
}

export interface NovaRodada {
  bot: Bot;
  pedido: string;
  tarefaId?: string | null;
  volta?: number;
}

export interface FimDaRodada {
  estado: Exclude<EstadoRodada, 'rodando'>;
  transcricao: Transcricao;
  resultado: string;
  veredito: Veredito | null;
  conferencia?: Conferencia | null;
}

export interface BotStore {
  /** Grava (ou atualiza) o bot como está no BOT.md agora. */
  registrar(bot: Bot): Promise<void>;
  iniciarRodada(nova: NovaRodada): Promise<Rodada>;
  terminarRodada(id: string, fim: FimDaRodada): Promise<Rodada>;
  rodada(id: string): Promise<Rodada | null>;
  /** Mais nova primeiro. */
  rodadas(filtro?: { bot?: string; limite?: number }): Promise<Rodada[]>;
  /** O que o Joel corrigiu depois da entrega: é o sinal mais forte para o Dr. Night. */
  corrigir(id: string, correcao: string): Promise<void>;
  close(): Promise<void>;
}

export class MemoriaBotStore implements BotStore {
  readonly bots = new Map<string, { nome: string; hash: string }>();
  private readonly lista: Rodada[] = [];

  async registrar(bot: Bot): Promise<void> {
    this.bots.set(bot.nome, { nome: bot.nome, hash: bot.hash });
  }

  async iniciarRodada(nova: NovaRodada): Promise<Rodada> {
    if (!this.bots.has(nova.bot.nome)) throw new Error(`bot "${nova.bot.nome}" não registrado`);
    const r: Rodada = {
      id: randomUUID(), bot: nova.bot.nome, botHash: nova.bot.hash, tarefaId: nova.tarefaId ?? null, motor: nova.bot.motor,
      pedido: nova.pedido, estado: 'rodando', transcricao: {}, skillsLidas: [], resultado: null, veredito: null,
      correcaoDoDono: null, volta: nova.volta ?? 0, conferencia: null, tokens: null, inicio: new Date().toISOString(), fim: null,
    };
    this.lista.push(r);
    return { ...r };
  }

  async terminarRodada(id: string, fim: FimDaRodada): Promise<Rodada> {
    const r = this.lista.find((x) => x.id === id);
    if (!r) throw new Error(`rodada ${id} não existe`);
    if (r.estado !== 'rodando') throw new Error(`rodada ${id} já terminou`);
    Object.assign(r, {
      estado: fim.estado, transcricao: fim.transcricao, skillsLidas: fim.transcricao.skillsLidas, resultado: fim.resultado,
      veredito: fim.veredito, conferencia: fim.conferencia ?? null, tokens: fim.transcricao.tokens, fim: new Date().toISOString(),
    });
    return { ...r };
  }

  async rodada(id: string): Promise<Rodada | null> {
    const r = this.lista.find((x) => x.id === id);
    return r ? { ...r } : null;
  }

  async rodadas(filtro: { bot?: string; limite?: number } = {}): Promise<Rodada[]> {
    return this.lista.filter((r) => !filtro.bot || r.bot === filtro.bot).reverse().slice(0, filtro.limite ?? 50).map((r) => ({ ...r }));
  }

  async corrigir(id: string, correcao: string): Promise<void> {
    const r = this.lista.find((x) => x.id === id);
    if (!r) throw new Error(`rodada ${id} não existe`);
    r.correcaoDoDono = correcao;
  }

  async close(): Promise<void> {}
}

type Row = Record<string, any>;
const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

const paraRodada = (r: Row): Rodada => ({
  id: r.id, bot: r.bot, botHash: r.bot_hash, tarefaId: r.tarefa_id, motor: r.motor, pedido: r.pedido, estado: r.estado,
  transcricao: r.transcricao ?? {}, skillsLidas: r.skills_lidas ?? [], resultado: r.resultado, veredito: r.veredito,
  correcaoDoDono: r.correcao_do_dono, volta: r.volta ?? 0, conferencia: r.conferencia ?? null,
  tokens: r.tokens_entrada === null ? null : { entrada: r.tokens_entrada, saida: r.tokens_saida ?? 0, cache: r.tokens_cache ?? 0 },
  inicio: iso(r.inicio)!, fim: iso(r.fim),
});

export class PgBotStore implements BotStore {
  private constructor(private readonly pool: pg.Pool) {}

  static async open(connectionString = process.env.NIGHT_DATABASE_URL ?? DEFAULT_DATABASE_URL): Promise<PgBotStore> {
    const pool = new pg.Pool({ connectionString, max: 2 });
    await migrate(pool);
    return new PgBotStore(pool);
  }

  async registrar(bot: Bot): Promise<void> {
    await this.pool.query(
      `INSERT INTO bots (nome, titulo, motor, arquivo, hash) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (nome) DO UPDATE SET titulo = EXCLUDED.titulo, motor = EXCLUDED.motor, arquivo = EXCLUDED.arquivo,
         hash = EXCLUDED.hash, ativo = true, visto_em = now()`,
      [bot.nome, bot.titulo, bot.motor, bot.arquivo, bot.hash],
    );
  }

  async iniciarRodada(nova: NovaRodada): Promise<Rodada> {
    const { rows } = await this.pool.query(
      `INSERT INTO bots_rodadas (id, bot, bot_hash, tarefa_id, motor, pedido, volta) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [randomUUID(), nova.bot.nome, nova.bot.hash, nova.tarefaId ?? null, nova.bot.motor, nova.pedido, nova.volta ?? 0],
    );
    return paraRodada(rows[0]!);
  }

  async terminarRodada(id: string, fim: FimDaRodada): Promise<Rodada> {
    const t = fim.transcricao;
    const { rows } = await this.pool.query(
      `UPDATE bots_rodadas SET estado = $2, transcricao = $3, skills_lidas = $4, resultado = $5, veredito = $6,
         tokens_entrada = $7, tokens_saida = $8, tokens_cache = $9, conferencia = $10, skill_ignorada = $11, fim = now()
       WHERE id = $1 AND estado = 'rodando' RETURNING *`,
      [id, fim.estado, JSON.stringify(t), t.skillsLidas, fim.resultado, fim.veredito,
        t.tokens?.entrada ?? null, t.tokens?.saida ?? null, t.tokens?.cache ?? null,
        fim.conferencia ? JSON.stringify(fim.conferencia) : null, fim.conferencia?.skillIgnorada ?? null],
    );
    if (!rows[0]) throw new Error(`rodada ${id} não existe ou já terminou`);
    return paraRodada(rows[0]);
  }

  async rodada(id: string): Promise<Rodada | null> {
    const { rows } = await this.pool.query('SELECT * FROM bots_rodadas WHERE id = $1', [id]);
    return rows[0] ? paraRodada(rows[0]) : null;
  }

  async rodadas(filtro: { bot?: string; limite?: number } = {}): Promise<Rodada[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM bots_rodadas WHERE ($1::text IS NULL OR bot = $1) ORDER BY inicio DESC, id LIMIT $2`,
      [filtro.bot ?? null, filtro.limite ?? 50],
    );
    return rows.map(paraRodada);
  }

  async corrigir(id: string, correcao: string): Promise<void> {
    const r = await this.pool.query('UPDATE bots_rodadas SET correcao_do_dono = $2 WHERE id = $1', [id, correcao]);
    if (r.rowCount === 0) throw new Error(`rodada ${id} não existe`);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
