// Onde a medição de tokens fica (migração 019) e o resumo que o Joel pede ("quanto gastei de token essa semana?").

import type { ConsumoDaConta } from './consumo.ts';
import type pg from 'pg';
import { abrirPool } from '../memory/banco.ts';
import { DEFAULT_DATABASE_URL, migrate } from '../memory/pg-memory.ts';
import type { UsoDeTokens } from './uso.ts';

export interface LinhaDeUso {
  origem: string;
  chamadas: number;
  entrada: number;
  saida: number;
  cache: number;
}

export interface UsoStore {
  gravar(u: UsoDeTokens): Promise<void>;
  resumo(dias: number): Promise<LinhaDeUso[]>;
}

/** O dia de hoje explicado: de onde veio o gasto e quais pedidos pesaram. Tudo em tokens novos (sem o que veio do cache). */
export interface GastoDeHoje {
  hoje: number;
  ontem: number;
  /** Lido do cache hoje: o plano conta bem menos. */
  reaproveitado: number;
  /** Rotina, gatilho e vigia: rodou sem ele pedir na hora. */
  sozinho: number;
  /** O programa mandou o bot refazer, ou outra IA conferiu a entrega. */
  conferencias: number;
  /** O resto: o que ele pediu, e a conversa. */
  pedido: number;
  maiores: { bot: string; texto: string; tokens: number; vezes: number; em: string }[];
}

export interface UsoNoDia extends LinhaDeUso { dia: string; modelo: string }

/**
 * Tokens "novos" (entrada fora do cache + saída) nas últimas 24 horas, somando todas as origens: é o que pesa na cota.
 * O teto das rotinas (NIGHT_TETO_TOKENS_DIA) compara com isto.
 */
export function tokensNovos(linhas: LinhaDeUso[]): number {
  return linhas.reduce((a, l) => a + Math.max(0, l.entrada - l.cache) + l.saida, 0);
}

/** Motivo para a rotina não rodar, ou null. Sem teto (0 ou vazio), nunca para. */
export async function motivoDoTeto(store: Pick<UsoStore, 'resumo'>, teto: number): Promise<string | null> {
  if (!(teto > 0)) return null;
  const usado = tokensNovos(await store.resumo(1));
  return usado >= teto ? `o teto de ${teto.toLocaleString('pt-BR')} tokens em 24 horas foi atingido (${usado.toLocaleString('pt-BR')} usados); o que você pede continua rodando` : null;
}

/** Junta por origem (bot:design e bot:marketing ficam separados; o resto pelo nome). */
export function somar(usos: (UsoDeTokens & { em?: number })[]): LinhaDeUso[] {
  const m = new Map<string, LinhaDeUso>();
  for (const u of usos) {
    const l = m.get(u.origem) ?? { origem: u.origem, chamadas: 0, entrada: 0, saida: 0, cache: 0 };
    l.chamadas += 1; l.entrada += u.entrada; l.saida += u.saida; l.cache += u.cache;
    m.set(u.origem, l);
  }
  return [...m.values()].sort((a, b) => b.entrada + b.saida - (a.entrada + a.saida));
}

const umaCasa = (x: number) => x.toFixed(1).replace(/\.0$/, '').replace('.', ',');
const mil = (n: number) => (n >= 1_000_000 ? `${umaCasa(n / 1_000_000)} ${n >= 2_000_000 ? 'milhões' : 'milhão'}`
  : n >= 10_000 ? `${Math.round(n / 1000)} mil` : n >= 1000 ? `${umaCasa(n / 1000)} mil` : String(n));

/** Texto curto para a voz e o painel. */
export function textoDoUso(linhas: LinhaDeUso[], dias: number): string {
  if (!linhas.length) return `Nenhuma chamada medida ${dias === 1 ? 'no último dia' : `nos últimos ${dias} dias`}.`;
  const total = linhas.reduce((a, l) => ({ e: a.e + l.entrada, s: a.s + l.saida, c: a.c + l.cache, n: a.n + l.chamadas }), { e: 0, s: 0, c: 0, n: 0 });
  const pct = (c: number, e: number) => (e ? Math.round((100 * c) / e) : 0);
  const partes = linhas.slice(0, 5).map((l) => `${l.origem} ${mil(l.entrada + l.saida)} em ${l.chamadas} chamada${l.chamadas > 1 ? 's' : ''} (${pct(l.cache, l.entrada)}% do cache)`);
  return `${dias === 1 ? 'No último dia' : `Nos últimos ${dias} dias`}: ${mil(total.e)} tokens de entrada e ${mil(total.s)} de saída em ${total.n} chamada${total.n > 1 ? 's' : ''}; ${pct(total.c, total.e)}% da entrada veio do cache. Maiores: ${partes.join('; ')}.`;
}

export class MemoriaUsoStore implements UsoStore {
  readonly usos: (UsoDeTokens & { em: number })[] = [];
  async gravar(u: UsoDeTokens) { this.usos.push({ ...u, em: Date.now() }); }
  async resumo(dias: number) { return somar(this.usos.filter((u) => u.em >= Date.now() - dias * 86_400_000)); }
}

interface Parcela { conta: string; janela: string; parte: number; resta: number; volta: string }
interface Gasto { bot: string; texto: string; rotina: boolean; tokens: number; em: string; parcelas: Parcela[] }

// Cabeçalhos gravados pelo programa antes da coluna rotina.
const antiga = (texto: string) => `${texto} LIKE ANY (ARRAY['⚡%', 'Rotina "%', '(Quem escreveu isto foi%'])`;
function janelasAtivas(contas: ConsumoDaConta[]) {
  return contas.flatMap(c => c.janelas.flatMap(j => {
    const fim = Date.parse(j.volta ?? '');
    if (j.rotulo || !j.minutos || j.minutos > 10080 || !j.usado || !(fim > Date.now())) return [];
    return [{ c, j, desde: fim - j.minutos * 60000, ate: Date.parse(c.em) }];
  }));
}
type Janela = ReturnType<typeof janelasAtivas>[number];
// Chamadas pequenas (juiz, resumo, transcrição) não gravam a conta. Entram no total do serviço,
// para a parte de cada pedido nunca sair maior do que foi.
const modelosDe = (servico: string) => servico === 'claude' ? ['claude%'] : servico === 'codex' ? ['codex%', 'gpt%'] : [];
const parcela = ({ c, j }: Janela, n: number, total: number): Parcela =>
  ({ conta: c.conta || c.nome, janela: j.nome, parte: n * j.usado / total, resta: 100 - j.usado, volta: j.volta! });

export class PgUsoStore implements UsoStore {
  private avisos = new Map<string, { ate: number; promessa: Promise<Parcela | undefined> }>();
  private constructor(private readonly pool: pg.Pool) {}
  static async open(connectionString = process.env.NIGHT_DATABASE_URL ?? DEFAULT_DATABASE_URL): Promise<PgUsoStore> {
    // O resumo do teto não pode ultrapassar um INSERT já enviado pelo contador de uso.
    const pool = abrirPool(connectionString, 1);
    await migrate(pool);
    return new PgUsoStore(pool);
  }
  async close(): Promise<void> { await this.pool.end(); }
  async gravar(u: UsoDeTokens) {
    await this.pool.query('INSERT INTO uso_tokens (origem, modelo, entrada, saida, cache, rodada_id, conta_id, bot, rotina) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
      [u.origem.slice(0, 80), u.modelo.slice(0, 80), Math.round(u.entrada), Math.round(u.saida), Math.round(u.cache), u.rodadaId ?? null, u.contaId ?? null, u.bot ?? null, u.rotina ?? null]);
  }
  private aviso(bot: string, x: Janela) {
    const agora = Date.now();
    for (const [k, a] of this.avisos) if (a.ate <= agora) this.avisos.delete(k);
    const chave = JSON.stringify([bot, x.c.id, x.ate, x.desde, x.j.usado]);
    const anterior = this.avisos.get(chave);
    if (anterior) return anterior.promessa;
    // O grupo sem pedido entra só no total da conta. O primeiro quarto em ordem
    // decrescente preserva o índice floor(0,75 * tamanho) da amostra crescente.
    const promessa = this.pool.query(`WITH rodadas AS MATERIALIZED (
      SELECT id, coalesce(pedido_id,tarefa_id,id) AS pedido FROM bots_rodadas
      WHERE (pedido_bot=$1 OR (pedido_bot IS NULL AND bot=$1)) AND rotina IS NULL
        AND inicio >= now()-interval '7 days' AND NOT (${antiga('coalesce(pedido_texto,pedido)')})
    ), pedidos AS (
      SELECT r.pedido,
             sum(greatest(u.entrada-u.cache,0)+u.saida) AS total,
             sum(greatest(u.entrada-u.cache,0)+u.saida) FILTER (WHERE u.conta_id=$4) AS n
      FROM uso_tokens u LEFT JOIN rodadas r ON r.id=u.rodada_id AND u.rotina IS NULL
      WHERE u.criado_em BETWEEN $2 AND $3 AND (u.conta_id=$4 OR (coalesce(u.conta_id,'')='' AND u.modelo LIKE ANY($5)))
      GROUP BY 1
    ) SELECT sum(total) AS total, percentile_disc(0.25) WITHIN GROUP (ORDER BY n DESC)
        FILTER (WHERE pedido IS NOT NULL AND n>0) AS pesado
      FROM pedidos`, [bot, new Date(x.desde), x.c.em, x.c.id, modelosDe(x.c.servico)]).then(({ rows: [r] }) => {
      if (!r?.pesado) return;
      const p = parcela(x, Number(r.pesado), Number(r.total));
      if (p.parte > p.resta) return p;
    }).catch(e => { this.avisos.delete(chave); throw e; });
    this.avisos.set(chave, { ate: Math.min(agora + 60000, Date.parse(x.j.volta!)), promessa });
    return promessa;
  }

  /** O serviço informa a porcentagem da conta inteira. Rateio só entre medições da mesma conta e janela. */
  async semana(contas: ConsumoDaConta[], bot?: string, filtro?: string) {
    const ativas = janelasAtivas(contas);
    if (bot) {
      const avisos = await Promise.all(ativas.map(x => this.aviso(bot, x)));
      return { aviso: avisos.findLast(Boolean), maiores: [] as Gasto[] };
    }
    const { rows } = await this.pool.query(`SELECT
      coalesce(r.pedido_id,r.tarefa_id,r.id) AS pedido_id, coalesce(r.pedido_bot,r.bot,u.bot) AS bot,
      coalesce(r.pedido_texto,left(r.pedido,140)) AS pedido, coalesce(r.rotina,u.rotina) AS rotina,
      ${antiga('coalesce(r.pedido_texto,r.pedido)')} AS antiga,
      coalesce(r.inicio,u.criado_em) AS inicio, u.conta_id,u.modelo,u.criado_em,
      coalesce(greatest(u.entrada-u.cache,0)+u.saida, coalesce(r.tokens_entrada,0)+coalesce(r.tokens_saida,0)) AS n
    FROM (SELECT * FROM bots_rodadas WHERE inicio >= now()-interval '7 days') r
    FULL JOIN (SELECT * FROM uso_tokens WHERE criado_em >= now()-interval '7 days') u ON u.rodada_id=r.id
    ORDER BY coalesce(r.inicio,u.criado_em)`);
    const grupos = new Map<string, Gasto>();
    const janelas = ativas.map(x => ({ ...x, total: 0, sem: modelosDe(x.c.servico).map(m => m.slice(0, -1)), gastos: new Map<Gasto, number>() }));
    for (const r of rows) {
      const n = Number(r.n);
      if (!(n > 0)) continue;
      if (r.criado_em && !r.conta_id) for (const x of janelas)
        if (r.criado_em >= x.desde && r.criado_em <= x.ate && x.sem.some(m => r.modelo.startsWith(m))) x.total += n;
      let g: Gasto | undefined;
      if (r.pedido_id || r.rotina) {
        const chave = r.rotina ? JSON.stringify([r.bot, r.rotina]) : r.pedido_id;
        g = grupos.get(chave) ?? { bot: r.bot, texto: r.rotina || r.pedido, rotina: !!(r.rotina || r.antiga), tokens: 0, em: r.inicio.toISOString(), parcelas: [] };
        g.tokens += n;
        grupos.set(chave, g);
      }
      for (const x of janelas) {
        if (r.conta_id !== x.c.id || r.criado_em < x.desde || r.criado_em > x.ate) continue;
        x.total += n;
        if (g) x.gastos.set(g, (x.gastos.get(g) ?? 0) + n);
      }
    }
    for (const x of janelas) {
      for (const [g, n] of x.gastos) g.parcelas.push(parcela(x, n, x.total));
    }
    const maiores = [...grupos.values()].filter(g => filtro === 'rotinas' ? g.rotina : filtro === 'pedidos' ? !g.rotina : true)
      .sort((a, b) => b.tokens - a.tokens).slice(0, 30);
    return { aviso: undefined, maiores };
  }

  /** Para a tela de gasto: por dia (na hora de quem usa), origem e modelo. */
  async porDia(dias: number, fuso = Intl.DateTimeFormat().resolvedOptions().timeZone): Promise<UsoNoDia[]> {
    const { rows } = await this.pool.query(
      `SELECT to_char(criado_em AT TIME ZONE $2, 'YYYY-MM-DD') AS dia, origem, modelo, count(*)::int AS chamadas, sum(entrada)::bigint AS entrada, sum(saida)::bigint AS saida, sum(cache)::bigint AS cache
       FROM uso_tokens WHERE criado_em > now() - make_interval(days => $1) GROUP BY 1, 2, 3 ORDER BY 1`, [dias, fuso]);
    return rows.map((r) => ({ dia: r.dia, origem: r.origem, modelo: r.modelo, chamadas: r.chamadas, entrada: Number(r.entrada), saida: Number(r.saida), cache: Number(r.cache) }));
  }
  async hoje(fuso = Intl.DateTimeFormat().resolvedOptions().timeZone): Promise<GastoDeHoje> {
    const dia = `date_trunc('day', now() AT TIME ZONE $1) AT TIME ZONE $1`;
    const novos = `GREATEST(entrada - cache, 0) + saida`;
    const { rows: [t] } = await this.pool.query(
      `SELECT COALESCE(sum(${novos}) FILTER (WHERE criado_em >= ${dia}), 0)::bigint AS hoje, COALESCE(sum(${novos}) FILTER (WHERE criado_em < ${dia}), 0)::bigint AS ontem,
              COALESCE(sum(cache) FILTER (WHERE criado_em >= ${dia}), 0)::bigint AS cache, COALESCE(sum(${novos}) FILTER (WHERE criado_em >= ${dia} AND origem IN ('juiz', 'leitor')), 0)::bigint AS juiz
       FROM uso_tokens WHERE criado_em >= (${dia}) - interval '1 day'`, [fuso]);
    // As rodadas dizem o que as medidas não dizem: qual pedido foi, e se era repetição. tokens_entrada já vem sem o cache.
    const { rows } = await this.pool.query(
      `WITH chamadas AS (
         SELECT coalesce(pedido_id,tarefa_id,id) AS pedido_id, coalesce(pedido_bot,bot) AS bot, rotina,
                coalesce(pedido_texto,left(pedido,1500)) AS texto, inicio, volta,
                coalesce(tokens_entrada,0)+coalesce(tokens_saida,0) AS n
         FROM bots_rodadas WHERE inicio >= ${dia}
         UNION ALL
         SELECT NULL,bot,rotina,NULL,criado_em,0,${novos}
         FROM uso_tokens WHERE criado_em >= ${dia} AND rotina IS NOT NULL AND rodada_id IS NULL
       )
       SELECT (array_agg(bot ORDER BY inicio))[1] AS bot, coalesce(rotina,(array_agg(texto ORDER BY inicio))[1]) AS texto,
              rotina, ${antiga('(array_agg(texto ORDER BY inicio))[1]')} AS antiga,
              count(*)::int AS vezes, min(inicio) AS em, sum(n) AS n, coalesce(sum(n) FILTER (WHERE volta>0),0) AS refeito
       FROM chamadas GROUP BY rotina, CASE WHEN rotina IS NULL THEN pedido_id ELSE bot END ORDER BY n DESC`, [fuso]);
    const hoje = Number(t.hoje);
    const refeito = rows.reduce((a, r) => a + Number(r.refeito), 0);
    const sozinho = Math.min(hoje, rows.filter((r) => r.rotina || r.antiga).reduce((a, r) => a + Number(r.n) - Number(r.refeito), 0));
    const conferencias = Math.min(hoje - sozinho, refeito + Number(t.juiz));
    return {
      hoje, ontem: Number(t.ontem), reaproveitado: Number(t.cache), sozinho, conferencias, pedido: hoje - sozinho - conferencias,
      maiores: rows.filter((r) => Number(r.n) > 0).slice(0, 5).map((r) => ({ bot: r.bot, texto: ((x: string) => { const o = /^Pedido do bot (\S+)[\s\S]*?\nObjetivo: (.+)/.exec(x); return o ? `Pedido pelo ${o[1]}: ${o[2]}` : x; })(r.texto).replace(/\s+/g, ' ').trim().slice(0, 140), tokens: Number(r.n), vezes: r.vezes, em: new Date(r.em).toISOString() })),
    };
  }
  /** Tokens novos de uma origem desde o dia 1 deste mês. */
  async doMes(origem: string): Promise<number> {
    const { rows } = await this.pool.query(`SELECT COALESCE(sum(GREATEST(entrada - cache, 0) + saida), 0)::bigint AS n FROM uso_tokens WHERE (origem = $1
       OR (origem LIKE 'Claude · %' AND 'bot:' || split_part(origem, ' · ', 3) = $1)) AND criado_em >= date_trunc('month', now())`, [origem]);
    return Number(rows[0]!.n);
  }
  async resumo(dias: number) {
    const { rows } = await this.pool.query(
      `SELECT origem, count(*)::int AS chamadas, sum(entrada)::bigint AS entrada, sum(saida)::bigint AS saida, sum(cache)::bigint AS cache
       FROM uso_tokens WHERE criado_em > now() - make_interval(days => $1) GROUP BY origem`, [dias]);
    return rows.map((r) => ({ origem: r.origem, chamadas: r.chamadas, entrada: Number(r.entrada), saida: Number(r.saida), cache: Number(r.cache) }))
      .sort((a, b) => b.entrada + b.saida - (a.entrada + a.saida));
  }
}
