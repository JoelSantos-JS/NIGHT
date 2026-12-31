// Onde ficam as transcrições (migração 018): a base de vídeos que o Joel e os bots consultam.

import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { abrirPool } from '../memory/banco.ts';
import { DEFAULT_DATABASE_URL, migrate } from '../memory/pg-memory.ts';
import type { Fonte } from './fonte.ts';
import type { Trecho } from './legendas.ts';
import type { Criativo, Ponto } from './resumo.ts';

/** O que o DarkLune viu no vídeo. */
export interface Visual {
  temVideo?: boolean;
  /** Tem som, mas a transcrição falhou. Não é o mesmo que vídeo sem fala, e a próxima consulta tenta de novo. */
  semOuvir?: boolean;
  formato?: string;
  largura?: number;
  altura?: number;
  cortes?: number;
  /** Quando cada cena nova começa, em segundos. */
  cenas?: number[];
  cortesPorMinuto?: number;
  quadros?: number;
  olho?: string;
  criativo?: Criativo | null;
}

export type EstadoTranscricao = 'trabalhando' | 'pronta' | 'espera' | 'falhou' | 'cancelada';

export interface Transcricao {
  id: string;
  numero: number;
  fonte: Fonte | 'arquivo';
  externalId: string;
  url: string | null;
  estado: EstadoTranscricao;
  erro: string | null;
  titulo: string;
  autor: string | null;
  duracaoS: number | null;
  idioma: string | null;
  origemTexto: 'legenda' | 'legenda-auto' | 'stt' | null;
  texto: string;
  /** "[tela mm:ss] cena | texto: ..." quando o DarkLune viu o vídeo. */
  textoTela: string;
  visual: Visual;
  /** Quem ouviu o áudio (faster-whisper:small, groq...), quando não havia legenda. */
  motorStt: string | null;
  resumoPt: string;
  pontos: Ponto[];
  tags: string[];
  uso: string;
  criadoEm: string;
}

export interface Achado {
  transcricao: Transcricao;
  /** Os melhores trechos para a busca, com o tempo. */
  trechos: Trecho[];
}

export type Conteudo = Pick<Transcricao, 'titulo' | 'autor' | 'duracaoS' | 'idioma' | 'origemTexto' | 'texto' | 'resumoPt' | 'pontos' | 'tags' | 'uso'>
  & Partial<Pick<Transcricao, 'textoTela' | 'visual' | 'motorStt'>>;

export interface TranscricaoStore {
  porExterno(fonte: string, externalId: string): Promise<Transcricao | null>;
  porNumero(numero: number): Promise<Transcricao | null>;
  /** Cria (ou reabre a que falhou, ficou em espera ou foi cancelada) como "trabalhando". */
  iniciar(l: { fonte: Fonte | 'arquivo'; externalId: string; url: string | null }): Promise<Transcricao>;
  estado(id: string, estado: EstadoTranscricao, erro?: string | null): Promise<void>;
  salvar(id: string, c: Conteudo, trechos: Trecho[]): Promise<Transcricao>;
  buscar(texto: string, limite?: number): Promise<Achado[]>;
  trechos(id: string, deS?: number, ateS?: number): Promise<Trecho[]>;
  recentes(limite?: number): Promise<Transcricao[]>;
}

const palavras = (q: string) => q.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').split(/[^\p{L}\p{N}]+/u).filter((p) => p.length > 2);

/** Na memória, para os testes e quando o banco não está. Busca por palavras (sem tsvector). */
export class MemoriaTranscricaoStore implements TranscricaoStore {
  private seq = 0;
  readonly itens = new Map<string, Transcricao>();
  readonly partes = new Map<string, Trecho[]>();

  async porExterno(fonte: string, externalId: string) { return [...this.itens.values()].find((t) => t.fonte === fonte && t.externalId === externalId) ?? null; }
  async porNumero(numero: number) { return [...this.itens.values()].find((t) => t.numero === numero) ?? null; }
  async iniciar(l: { fonte: Fonte | 'arquivo'; externalId: string; url: string | null }) {
    const velha = await this.porExterno(l.fonte, l.externalId);
    if (velha) { velha.estado = 'trabalhando'; velha.erro = null; return velha; }
    const t: Transcricao = {
      id: randomUUID(), numero: ++this.seq, ...l, estado: 'trabalhando', erro: null, titulo: '', autor: null, duracaoS: null, idioma: null,
      origemTexto: null, texto: '', textoTela: '', visual: {}, motorStt: null, resumoPt: '', pontos: [], tags: [], uso: '', criadoEm: new Date().toISOString(),
    };
    this.itens.set(t.id, t);
    return t;
  }
  async estado(id: string, estado: EstadoTranscricao, erro: string | null = null) {
    const t = this.itens.get(id);
    if (t) { t.estado = estado; t.erro = erro; }
  }
  async salvar(id: string, c: Conteudo, trechos: Trecho[]) {
    const t = this.itens.get(id)!;
    Object.assign(t, { textoTela: '', visual: {}, motorStt: null }, c, { estado: 'pronta', erro: null });
    this.partes.set(id, trechos);
    return t;
  }
  async buscar(texto: string, limite = 5) {
    const ps = palavras(texto);
    if (!ps.length) return [];
    const nota = (s: string) => { const w = palavras(s); return ps.filter((p) => w.some((x) => x.startsWith(p))).length; };
    return [...this.itens.values()].filter((t) => t.estado === 'pronta' && t.fonte !== 'arquivo')
      .map((t) => ({ t, n: nota(`${t.titulo} ${t.resumoPt} ${t.tags.join(' ')} ${t.uso} ${t.texto} ${t.textoTela}`) }))
      .filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, limite)
      .map(({ t }) => ({ transcricao: t, trechos: (this.partes.get(t.id) ?? []).map((p) => ({ p, n: nota(p.texto) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 3).map((x) => x.p).sort((a, b) => a.inicio - b.inicio) }));
  }
  async trechos(id: string, deS = 0, ateS = Infinity) { return (this.partes.get(id) ?? []).filter((p) => p.fim >= deS && p.inicio <= ateS); }
  async recentes(limite = 20) { return [...this.itens.values()].filter(t => t.fonte !== 'arquivo').sort((a, b) => b.numero - a.numero).slice(0, limite); }
}

const deLinha = (r: any): Transcricao => ({
  id: r.id, numero: r.numero, fonte: r.fonte, externalId: r.external_id, url: r.url, estado: r.estado, erro: r.erro, titulo: r.titulo,
  autor: r.autor, duracaoS: r.duracao_s, idioma: r.idioma, origemTexto: r.origem_texto, texto: r.texto, resumoPt: r.resumo_pt,
  textoTela: r.texto_tela ?? '', visual: r.visual ?? {}, motorStt: r.motor_stt ?? null,
  pontos: r.pontos ?? [], tags: r.tags ?? [], uso: r.uso, criadoEm: new Date(r.criado_em).toISOString(),
});

export class PgTranscricaoStore implements TranscricaoStore {
  private constructor(private readonly pool: pg.Pool) {}

  static async open(connectionString = process.env.NIGHT_DATABASE_URL ?? DEFAULT_DATABASE_URL): Promise<PgTranscricaoStore> {
    const pool = abrirPool(connectionString, 2);
    await migrate(pool);
    return new PgTranscricaoStore(pool);
  }

  async close(): Promise<void> { await this.pool.end(); }

  async porExterno(fonte: string, externalId: string) {
    const { rows } = await this.pool.query('SELECT * FROM transcricoes WHERE fonte = $1 AND external_id = $2', [fonte, externalId]);
    return rows[0] ? deLinha(rows[0]) : null;
  }
  async porNumero(numero: number) {
    const { rows } = await this.pool.query('SELECT * FROM transcricoes WHERE numero = $1', [numero]);
    return rows[0] ? deLinha(rows[0]) : null;
  }
  async iniciar(l: { fonte: Fonte | 'arquivo'; externalId: string; url: string | null }) {
    const { rows } = await this.pool.query(
      `INSERT INTO transcricoes (id, fonte, external_id, url) VALUES ($1, $2, $3, $4)
       ON CONFLICT (fonte, external_id) DO UPDATE SET estado = 'trabalhando', erro = NULL, url = EXCLUDED.url
       RETURNING *`, [randomUUID(), l.fonte, l.externalId, l.url]);
    return deLinha(rows[0]);
  }
  async estado(id: string, estado: EstadoTranscricao, erro: string | null = null) {
    await this.pool.query('UPDATE transcricoes SET estado = $2, erro = $3 WHERE id = $1', [id, estado, erro]);
  }
  async salvar(id: string, c: Conteudo, trechos: Trecho[]) {
    const cli = await this.pool.connect();
    try {
      await cli.query('BEGIN');
      const { rows } = await cli.query(
        `UPDATE transcricoes SET estado = 'pronta', erro = NULL, titulo = $2, autor = $3, duracao_s = $4, idioma = $5, origem_texto = $6,
           texto = $7, resumo_pt = $8, pontos = $9, tags = $10, tags_texto = $12, uso = $11,
           texto_tela = $13, visual = $14, motor_stt = $15 WHERE id = $1 RETURNING *`,
        [id, c.titulo, c.autor, c.duracaoS, c.idioma, c.origemTexto, c.texto, c.resumoPt, JSON.stringify(c.pontos), c.tags, c.uso, c.tags.join(' '),
          c.textoTela ?? '', JSON.stringify(c.visual ?? {}), c.motorStt ?? null]);
      await cli.query('DELETE FROM transcricao_trechos WHERE transcricao_id = $1', [id]);
      for (const [i, t] of trechos.entries()) {
        await cli.query('INSERT INTO transcricao_trechos (transcricao_id, idx, inicio_s, fim_s, tipo, texto) VALUES ($1, $2, $3, $4, $5, $6)',
          [id, i, t.inicio, t.fim, t.tipo ?? 'fala', t.texto]);
      }
      await cli.query('COMMIT');
      return deLinha(rows[0]);
    } catch (err) {
      await cli.query('ROLLBACK');
      throw err;
    } finally {
      cli.release();
    }
  }
  async buscar(texto: string, limite = 5) {
    const q = "websearch_to_tsquery('portuguese', $1) || websearch_to_tsquery('english', $1)";
    const { rows } = await this.pool.query(
      `SELECT *, ts_rank(search, ${q}) AS nota FROM transcricoes WHERE estado = 'pronta' AND fonte <> 'arquivo' AND search @@ (${q})
       ORDER BY nota DESC, criado_em DESC LIMIT $2`, [texto, limite]);
    const out: Achado[] = [];
    for (const r of rows) {
      const { rows: ts } = await this.pool.query(
        `SELECT inicio_s, fim_s, texto, tipo FROM transcricao_trechos WHERE transcricao_id = $2 AND search @@ (${q})
         ORDER BY ts_rank(search, ${q}) DESC LIMIT 3`, [texto, r.id]);
      out.push({ transcricao: deLinha(r), trechos: ts.map((t) => ({ inicio: t.inicio_s, fim: t.fim_s, texto: t.texto, tipo: t.tipo })).sort((a, b) => a.inicio - b.inicio) });
    }
    return out;
  }
  async trechos(id: string, deS = 0, ateS = 1e9) {
    const { rows } = await this.pool.query(
      'SELECT inicio_s, fim_s, texto, tipo FROM transcricao_trechos WHERE transcricao_id = $1 AND fim_s >= $2 AND inicio_s <= $3 ORDER BY idx', [id, deS, ateS]);
    return rows.map((t) => ({ inicio: t.inicio_s, fim: t.fim_s, texto: t.texto, tipo: t.tipo }));
  }
  async recentes(limite = 20) {
    const { rows } = await this.pool.query("SELECT * FROM transcricoes WHERE fonte <> 'arquivo' ORDER BY numero DESC LIMIT $1", [limite]);
    return rows.map(deLinha);
  }
}
