// Onde ficam os bots registrados e as rodadas (migração 014_bots.sql). A versão em memória serve aos testes e ao
// DarkLune sem banco; a do PostgreSQL é a de verdade.

import type { EsperaTurma } from '../aprendizado/ensaio.ts';
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { abrirPool } from '../memory/banco.ts';
import { DEFAULT_DATABASE_URL, migrate } from '../memory/pg-memory.ts';
import type { Conferencia } from './checagem.ts';
import type { Bot } from './registry.ts';
import type { Transcricao } from './transcricao.ts';
import { chaves, type Tentativa } from './tentativas.ts';

export type EstadoRodada = 'rodando' | 'terminou' | 'falhou';
export type Veredito = 'pronto' | 'continuar' | 'perguntar' | 'bloqueado';

export interface ContextoDaRodada {
  tentativas?: string[];
  memorias: string[];
  regras: string[];
  habilidades: string[];
  abertas?: string[];
  resumo?: string;
}

export interface Rodada {
  contexto?: ContextoDaRodada;
  rotina?: string;
  origem?: 'mini' | 'pesquisa' | 'sintese';
  /** Trabalho normal feito na ligação: ensina e conta como os outros, mas não recebe habilidades para abrir. */
  voz?: true;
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

export interface PedidoOriginal { id: string; bot: string; texto: string }

export interface NovaRodada {
  original?: PedidoOriginal;
  rotina?: string;
  origem?: Rodada['origem'];
  voz?: boolean;
  bot: Bot;
  pedido: string;
  tarefaId?: string | null;
  volta?: number;
}

export interface FimDaRodada {
  contexto?: ContextoDaRodada;
  estado: Exclude<EstadoRodada, 'rodando'>;
  transcricao: Transcricao;
  resultado: string;
  veredito: Veredito | null;
  conferencia?: Conferencia | null;
}

export const ESTADOS_TAREFA = ['todo', 'working', 'blocked', 'review', 'done'] as const;
export type EstadoTarefa = (typeof ESTADOS_TAREFA)[number];

/** Tarefa do quadro. Só o "checker" (a conferência do DarkLune) move de review para done. */
export interface TarefaBot {
  id: string;
  titulo: string;
  dono: string;
  estado: EstadoTarefa;
  pai: string | null;
  motivo: string | null;
  /** O que o título não diz: contexto, arquivos, como saber que deu certo. */
  detalhe: string;
  criadoEm: string;
  atualizadoEm: string;
}

export interface MensagemBot {
  id: string;
  tarefaId: string | null;
  de: string;
  para: string;
  corpo: Record<string, unknown>;
  resposta: { status: string | null; resultado: string; prova: string } | null;
  criadoEm: string;
}

/** Quem pode mover para onde. "done" só pelo checker, e só a partir de "review". */
export function podeMover(de: EstadoTarefa, para: EstadoTarefa, por: string): string | null {
  // O Joel pode dispensar o que ficou travado (botão do painel): sai do quadro sem passar pela conferência.
  // No quadro ele move o que quiser, menos o que está rodando e o que só o trabalho faz (trabalhando, em revisão).
  if (por === 'joel') return de === 'working' ? 'o bot está nessa tarefa agora; pare antes' : para === 'working' || para === 'review' ? 'quem põe aí é o trabalho do bot' : null;
  if (para === 'done' && por !== 'checker') return 'só a conferência (checker) marca uma tarefa como done';
  if (para === 'done' && de !== 'review') return 'a tarefa tem que estar em review antes de done';
  if (de === 'done') return 'tarefa done não volta';
  return null;
}

export interface NovaTarefa {
  titulo: string; dono: string; pai?: string | null; id?: string; estado?: EstadoTarefa; detalhe?: string;
  pedido?: Pick<MensagemBot, 'de' | 'corpo'>;
}

type EdicaoTarefa = Partial<Pick<TarefaBot, 'titulo' | 'detalhe' | 'dono' | 'estado' | 'motivo'>>;

export type UsoDeHabilidades = Pick<Rodada, 'bot' | 'botHash' | 'motor' | 'skillsLidas' | 'inicio'> & { rodadas: number };

export interface BotStore {
  esquecerUso?(bot: string): void;
  historicoDeHabilidades?(): Promise<UsoDeHabilidades[]>;
  usosDeSkills?(bot: string): Promise<Pick<Rodada, 'pedido' | 'skillsLidas'>[]>;
  vincularTurma(id: string, turma: EsperaTurma): Promise<void>;
  /** Grava (ou atualiza) o bot como está no BOT.md agora. */
  registrar(bot: Bot): Promise<void>;
  iniciarRodada(nova: NovaRodada): Promise<Rodada>;
  terminarRodada(id: string, fim: FimDaRodada): Promise<Rodada>;
  rodada(id: string): Promise<Rodada | null>;
  tentativas?(bot: string, termos: string[]): Promise<Tentativa[]>;
  guardarTentativa?(bot: string, registro: Tentativa, retirar: string[]): Promise<void>;
  /** Mais nova primeiro. */
  rodadas(filtro?: { bot?: string; limite?: number; desde?: string; tarefaId?: string }): Promise<Rodada[]>;
  /** O que o Joel corrigiu depois da entrega: é o sinal mais forte para o Dr. Lune. */
  corrigir(id: string, correcao: string): Promise<void>;

  /** Cria a tarefa; com id já existente, devolve a que existe (criada=false). */
  criarTarefa(t: NovaTarefa): Promise<{ tarefa: TarefaBot; criada: boolean }>;
  /** Edição pelo painel. Se a tarefa mudou de coluna, nada é gravado. */
  mudarTarefa(id: string, m: EdicaoTarefa, estadoEsperado: EstadoTarefa): Promise<TarefaBot | null>;
  moverTarefa(id: string, estado: EstadoTarefa, por: string, motivo?: string | null): Promise<TarefaBot>;
  tarefa(id: string): Promise<TarefaBot | null>;
  /** Mais nova primeiro. */
  tarefas(filtro?: { pai?: string; dono?: string; estados?: EstadoTarefa[]; limite?: number; quadro?: boolean }): Promise<TarefaBot[]>;
  /** Com id já existente, não grava de novo (criada=false). */
  criarMensagem(m: { id: string; tarefaId: string | null; de: string; para: string; corpo: Record<string, unknown> }): Promise<{ mensagem: MensagemBot; criada: boolean }>;
  responderMensagem(id: string, resposta: NonNullable<MensagemBot['resposta']>): Promise<void>;
  /** Mais nova primeiro. bot = mensagens de ou para ele. */
  mensagens(filtro?: { tarefaId?: string; bot?: string; limite?: number; entregas?: 'todas' | 'diretas'; excluirDestinos?: string[] }): Promise<MensagemBot[]>;
  close(): Promise<void>;
}

function iniciar(nova: NovaRodada, id: string, inicio: Date): Rodada {
  return {
    id, bot: nova.bot.nome, botHash: nova.bot.hash, tarefaId: nova.tarefaId ?? null, motor: nova.bot.motor,
    rotina: nova.rotina, pedido: nova.pedido, origem: nova.origem, ...(nova.voz ? { voz: true } : {}),
    estado: 'rodando', transcricao: {}, skillsLidas: [], resultado: null, veredito: null,
    correcaoDoDono: null, volta: nova.volta ?? 0, conferencia: null, tokens: null, inicio: inicio.toISOString(), fim: null,
  };
}

export class MemoriaBotStore implements BotStore {
  async historicoDeHabilidades() {
    return this.lista.map(({ bot, botHash, motor, skillsLidas, inicio, estado, origem, voz, conferencia }) => ({
      bot, botHash, motor, skillsLidas, inicio, rodadas: Number(estado === 'terminou' && !origem && !voz && conferencia?.por !== 'interrompida'),
    }));
  }
  async usosDeSkills(bot: string) {
    return this.lista.filter(r => r.bot === bot && r.estado === 'terminou' && r.veredito === 'pronto' &&
      !r.origem && !r.correcaoDoDono && r.skillsLidas.length).slice(-200).reverse()
      .map(r => ({ pedido: r.pedido.slice(0, 500), skillsLidas: [...r.skillsLidas] }));
  }
  readonly bots = new Map<string, { nome: string; hash: string }>();
  private readonly lista: Rodada[] = [];
  private readonly historico = new Map<string, Tentativa & { bot: string }>();

  async guardarTentativa(bot: string, r: Tentativa, retirar: string[]) {
    for (const id of retirar) if (this.historico.get(id)?.bot === bot) this.historico.delete(id);
    this.historico.set(r.rodada, { ...r, bot });
  }

  async tentativas(bot: string, termos: string[]) {
    return [...this.historico.values()].reverse().filter(r => r.bot === bot && chaves(r.pedido).some(k => termos.includes(k)));
  }

  async registrar(bot: Bot): Promise<void> {
    this.bots.set(bot.nome, { nome: bot.nome, hash: bot.hash });
  }

  async iniciarRodada(nova: NovaRodada): Promise<Rodada> {
    if (!this.bots.has(nova.bot.nome)) throw new Error(`bot "${nova.bot.nome}" não registrado`);
    const r = iniciar(nova, randomUUID(), new Date());
    this.lista.push(r);
    return { ...r };
  }

  async terminarRodada(id: string, fim: FimDaRodada): Promise<Rodada> {
    const r = this.lista.find((x) => x.id === id);
    if (!r) throw new Error(`rodada ${id} não existe`);
    if (r.estado !== 'rodando') throw new Error(`rodada ${id} já terminou`);
    Object.assign(r, {
      contexto: fim.contexto, estado: fim.estado, transcricao: fim.transcricao, skillsLidas: fim.transcricao.skillsLidas, resultado: fim.resultado,
      veredito: fim.veredito, conferencia: fim.conferencia ?? null, tokens: fim.transcricao.tokens, fim: new Date().toISOString(),
    });
    return { ...r };
  }

  async rodada(id: string): Promise<Rodada | null> {
    const r = this.lista.find((x) => x.id === id);
    return r ? { ...r } : null;
  }

  async rodadas(filtro: { bot?: string; limite?: number; desde?: string; tarefaId?: string } = {}): Promise<Rodada[]> {
    return this.lista.filter((r) => (!filtro.tarefaId || r.tarefaId === filtro.tarefaId) && (!filtro.bot || r.bot === filtro.bot) && (!filtro.desde || r.inicio > filtro.desde)).reverse().slice(0, filtro.limite ?? 50).map((r) => ({ ...r }));
  }

  async corrigir(id: string, correcao: string): Promise<void> {
    const r = this.lista.find((x) => x.id === id);
    if (!r) throw new Error(`rodada ${id} não existe`);
    r.correcaoDoDono = correcao;
    this.historico.delete(id);
  }

  private readonly quadro: TarefaBot[] = [];
  private readonly caixa: MensagemBot[] = [];

  async mudarTarefa(id: string, m: EdicaoTarefa, estadoEsperado: EstadoTarefa): Promise<TarefaBot | null> {
    const t = this.quadro.find((x) => x.id === id);
    if (!t || t.estado !== estadoEsperado) return null;
    Object.assign(t, Object.fromEntries(Object.entries(m).filter(([, v]) => v !== undefined)), { atualizadoEm: new Date().toISOString() });
    return { ...t };
  }

  async criarTarefa(t: NovaTarefa) {
    const existe = t.id ? this.quadro.find((x) => x.id === t.id) : undefined;
    if (existe) return { tarefa: { ...existe }, criada: false };
    if (!this.bots.has(t.dono)) throw new Error(`bot "${t.dono}" não registrado`);
    const agora = new Date().toISOString();
    const tarefa: TarefaBot = { id: t.id ?? randomUUID(), titulo: t.titulo, dono: t.dono, estado: t.estado ?? 'todo', pai: t.pai ?? null, motivo: null, detalhe: t.detalhe ?? '', criadoEm: agora, atualizadoEm: agora };
    if (t.pedido) {
      if (this.caixa.some(m => m.id === tarefa.id)) throw new Error(`mensagem ${tarefa.id} já existe`);
      this.caixa.push({ ...t.pedido, id: tarefa.id, tarefaId: tarefa.id, para: t.dono, resposta: null, criadoEm: agora });
    }
    this.quadro.push(tarefa);
    return { tarefa: { ...tarefa }, criada: true };
  }

  async moverTarefa(id: string, estado: EstadoTarefa, por: string, motivo: string | null = null): Promise<TarefaBot> {
    const t = this.quadro.find((x) => x.id === id);
    if (!t) throw new Error(`tarefa ${id} não existe`);
    const erro = podeMover(t.estado, estado, por);
    if (erro) throw new Error(erro);
    Object.assign(t, { estado, motivo, atualizadoEm: new Date().toISOString() });
    return { ...t };
  }

  async tarefa(id: string): Promise<TarefaBot | null> {
    const t = this.quadro.find((x) => x.id === id);
    return t ? { ...t } : null;
  }

  async tarefas(f: { pai?: string; dono?: string; estados?: EstadoTarefa[]; limite?: number; quadro?: boolean } = {}): Promise<TarefaBot[]> {
    return this.quadro.filter((t) => (f.pai === undefined || t.pai === f.pai) && (!f.dono || t.dono === f.dono) && (!f.estados || f.estados.includes(t.estado)) && (!f.quadro || (!t.pai && !t.id.startsWith('conversa-'))))
      .reverse().slice(0, f.limite ?? 50).map((t) => ({ ...t }));
  }

  async criarMensagem(m: { id: string; tarefaId: string | null; de: string; para: string; corpo: Record<string, unknown> }) {
    const existe = this.caixa.find((x) => x.id === m.id);
    if (existe) return { mensagem: { ...existe }, criada: false };
    const mensagem: MensagemBot = { ...m, resposta: null, criadoEm: new Date().toISOString() };
    this.caixa.push(mensagem);
    return { mensagem: { ...mensagem }, criada: true };
  }

  async vincularTurma(id: string, turma: EsperaTurma) {
    const m = this.caixa.find(x => x.id === id && !x.resposta);
    if (!m) throw new Error('Entrega ausente ou já respondida.');
    m.corpo = { ...m.corpo, turma };
  }

  async responderMensagem(id: string, resposta: NonNullable<MensagemBot['resposta']>): Promise<void> {
    const m = this.caixa.find((x) => x.id === id);
    if (!m) throw new Error(`mensagem ${id} não existe`);
    m.resposta = resposta;
  }

  async mensagens(f: Parameters<BotStore['mensagens']>[0] = {}): Promise<MensagemBot[]> {
    if (f.entregas) return this.caixa.filter(m => m.id.startsWith('olheiro-') && !m.resposta && !f.excluirDestinos?.includes(m.para) &&
      (f.entregas === 'todas' || m.corpo.doDono === true))
      .sort((a, b) => Number(b.id.startsWith('olheiro-fim-')) - Number(a.id.startsWith('olheiro-fim-')))
      .slice(0, f.limite ?? 50).map(m => ({ ...m }));
    return this.caixa.filter((m) => (!f.tarefaId || m.tarefaId === f.tarefaId) && (!f.bot || m.de === f.bot || m.para === f.bot))
      .reverse().slice(0, f.limite ?? 50).map((m) => ({ ...m }));
  }

  async close(): Promise<void> {}
}

type Row = Record<string, any>;
const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

const paraRodada = (r: Row): Rodada => ({
  id: r.id, bot: r.bot, botHash: r.bot_hash, tarefaId: r.tarefa_id, motor: r.motor, contexto: r.contexto ?? undefined, rotina: r.rotina ?? undefined, pedido: r.pedido, origem: r.origem === 'voz' ? undefined : r.origem ?? undefined, ...(r.origem === 'voz' ? { voz: true as const } : {}), estado: r.estado,
  transcricao: r.transcricao ?? {}, skillsLidas: r.skills_lidas ?? [], resultado: r.resultado, veredito: r.veredito,
  correcaoDoDono: r.correcao_do_dono, volta: r.volta ?? 0, conferencia: r.conferencia ?? null,
  tokens: r.tokens_entrada === null ? null : { entrada: r.tokens_entrada, saida: r.tokens_saida ?? 0, cache: r.tokens_cache ?? 0 },
  inicio: iso(r.inicio)!, fim: iso(r.fim),
});
const paraTarefa = (r: Row): TarefaBot => ({
  id: r.id, titulo: r.titulo, dono: r.dono, estado: r.estado, pai: r.pai, motivo: r.motivo, detalhe: r.detalhe ?? '', criadoEm: iso(r.criado_em)!, atualizadoEm: iso(r.atualizado_em)!,
});
const paraMensagem = (r: Row): MensagemBot => ({
  id: r.id, tarefaId: r.tarefa_id, de: r.de, para: r.para, corpo: r.corpo, resposta: r.resposta, criadoEm: iso(r.criado_em)!,
});

export class PgBotStore implements BotStore {
  private constructor(private readonly pool: pg.Pool) {}

  static async open(connectionString = process.env.NIGHT_DATABASE_URL ?? DEFAULT_DATABASE_URL): Promise<PgBotStore> {
    const pool = abrirPool(connectionString, 2);
    await migrate(pool);
    // O programa fechou no meio: sem isto a rodada fica "rodando" para sempre. Dois dias passam de qualquer rodada, até a que espera uma aprovação de 12 h com outra janela aberta.
    await pool.query(`UPDATE bots_rodadas SET estado = 'falhou', fim = now(), resultado = coalesce(resultado, 'O programa fechou no meio do trabalho.')
      WHERE estado = 'rodando' AND inicio < now() - interval '48 hours'`);
    const store = new PgBotStore(pool);
    await store.carregarHistorico();
    return store;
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
    const id = randomUUID();
    const { rows } = await this.pool.query(
      `INSERT INTO bots_rodadas (id, bot, bot_hash, tarefa_id, motor, pedido, volta, origem, rotina, pedido_id, pedido_bot, pedido_texto)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING inicio`,
      [id, nova.bot.nome, nova.bot.hash, nova.tarefaId ?? null, nova.bot.motor, nova.pedido, nova.volta ?? 0, nova.origem ?? (nova.voz ? 'voz' : null), nova.rotina ?? null,
        nova.original?.id ?? nova.tarefaId ?? id, nova.original?.bot ?? nova.bot.nome, nova.original?.texto.slice(0, 140) ?? null],
    );
    return iniciar(nova, id, rows[0]!.inicio);
  }

  async terminarRodada(id: string, fim: FimDaRodada): Promise<Rodada> {
    const t = fim.transcricao;
    const { rows } = await this.pool.query(
      `WITH rodada AS (UPDATE bots_rodadas SET estado = $2, transcricao = $3, skills_lidas = $4, resultado = $5, veredito = $6,
         tokens_entrada = $7, tokens_saida = $8, tokens_cache = $9, conferencia = $10, skill_ignorada = $11, contexto = $12, fim = now()
       WHERE id = $1 AND estado = 'rodando' RETURNING *),
       memorias AS (
         UPDATE casa_memorias m SET usada_em=greatest(m.usada_em,r.inicio) FROM rodada r
         WHERE r.estado='terminou' AND m.id=ANY($13::text[])
       ), resumo AS (
         UPDATE casa_resumos m SET usada_em=greatest(m.usada_em,r.inicio) FROM rodada r
         WHERE r.estado='terminou' AND m.id=$14
       ) SELECT * FROM rodada`,
      [id, fim.estado, JSON.stringify(t), t.skillsLidas, fim.resultado, fim.veredito,
        t.tokens?.entrada ?? null, t.tokens?.saida ?? null, t.tokens?.cache ?? null,
        fim.conferencia ? JSON.stringify(fim.conferencia) : null, fim.conferencia?.skillIgnorada ?? null, fim.contexto ?? null,
        fim.contexto?.memorias ?? [], fim.contexto?.resumo ?? null],
    );
    if (!rows[0]) throw new Error(`rodada ${id} não existe ou já terminou`);
    const rodada = paraRodada(rows[0]);
    const { bot, botHash, motor, skillsLidas, inicio, estado, origem, voz, conferencia } = rodada;
    this.contar({ bot, botHash, motor, skillsLidas, inicio,
      rodadas: Number(estado === 'terminou' && !origem && !voz && conferencia?.por !== 'interrompida') });
    return rodada;
  }

  async rodada(id: string): Promise<Rodada | null> {
    const { rows } = await this.pool.query('SELECT * FROM bots_rodadas WHERE id = $1', [id]);
    return rows[0] ? paraRodada(rows[0]) : null;
  }

  async guardarTentativa(bot: string, r: Tentativa, retirar: string[]) {
    await this.pool.query(`WITH antigas AS (
      UPDATE bots_tentativas SET ativa=false WHERE bot=$1 AND rodada=ANY($7::text[])
    ), nova AS (
      INSERT INTO bots_tentativas(bot,rodada,pedido,falha,desfecho,regra)
      VALUES ($1,$2,$3,$4,$5,$6) RETURNING rodada,bot,em
    ) INSERT INTO bots_tentativas_termos(rodada,bot,em,termo)
      SELECT rodada,bot,em,unnest($8::text[]) FROM nova`,
    [bot, r.rodada, r.pedido, r.falha, r.desfecho, r.regra ?? null, retirar, chaves(r.pedido)]);
  }

  async tentativas(bot: string, termos: string[]) {
    // Limite por termo antes de juntar as linhas. Uma palavra comum não varre o histórico.
    const { rows } = await this.pool.query<Tentativa>(`WITH ids AS (
      SELECT DISTINCT t.rodada FROM unnest($2::text[]) AS q(palavra)
      CROSS JOIN LATERAL (SELECT rodada FROM bots_tentativas_termos
        WHERE bot=$1 AND termo=q.palavra ORDER BY em DESC LIMIT 12) t
    ) SELECT r.rodada,r.pedido,r.falha,r.desfecho,r.regra FROM ids
      JOIN bots_tentativas r USING(rodada)
      JOIN bots_rodadas b ON b.id=r.rodada
      WHERE r.bot=$1 AND r.ativa AND b.correcao_do_dono IS NULL ORDER BY r.em DESC`, [bot, termos]);
    return rows;
  }

  // Agrupa uma vez na abertura. Cada conclusão atualiza só a combinação que acabou de rodar.
  private usos = new Map<string, UsoDeHabilidades>();
  private contar(r: UsoDeHabilidades) {
    if (!r.rodadas && !r.skillsLidas.length) return;
    const chave = JSON.stringify([r.bot, r.botHash, r.motor, !!r.rodadas]);
    const anterior = this.usos.get(chave);
    if (!anterior) this.usos.set(chave, { ...r, skillsLidas: [...r.skillsLidas] });
    else {
      anterior.rodadas += r.rodadas;
      for (const nome of r.skillsLidas) if (!anterior.skillsLidas.includes(nome)) anterior.skillsLidas.push(nome);
      if (r.inicio < anterior.inicio) anterior.inicio = r.inicio;
    }
  }

  esquecerUso(bot: string) {
    for (const [k, r] of this.usos) if (r.bot === bot) this.usos.delete(k);
  }

  async historicoDeHabilidades() { return [...this.usos.values()]; }

  private async carregarHistorico() {
    const { rows } = await this.pool.query(
      `SELECT bot, bot_hash AS "botHash", motor, skills_lidas AS "skillsLidas",
              min(inicio) AS inicio, CASE WHEN concluida THEN count(*)::int ELSE 0 END AS rodadas
         FROM (SELECT bot, bot_hash, motor, skills_lidas, inicio,
                      estado = 'terminou' AND origem IS NULL AND conferencia->>'por' IS DISTINCT FROM 'interrompida' AS concluida
                 FROM bots_rodadas) r
         GROUP BY bot, bot_hash, motor, skills_lidas, concluida`);
    for (const r of rows) this.contar({ ...r, inicio: iso(r.inicio)! });
  }

  async usosDeSkills(bot: string) {
    const { rows } = await this.pool.query(
      `SELECT left(pedido, 500) AS pedido, skills_lidas AS "skillsLidas" FROM bots_rodadas
       WHERE bot = $1 AND estado = 'terminou' AND veredito = 'pronto' AND (origem IS NULL OR origem = 'voz')
         AND correcao_do_dono IS NULL AND cardinality(skills_lidas) > 0 ORDER BY inicio DESC LIMIT 200`, [bot]);
    return rows;
  }

  async rodadas(filtro: { bot?: string; limite?: number; desde?: string; tarefaId?: string } = {}): Promise<Rodada[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM bots_rodadas WHERE ($1::text IS NULL OR bot = $1) AND ($3::timestamptz IS NULL OR inicio > $3)
         AND ($4::text IS NULL OR tarefa_id = $4)
       ORDER BY inicio DESC, id LIMIT $2`,
      [filtro.bot ?? null, filtro.limite ?? 50, filtro.desde ?? null, filtro.tarefaId ?? null],
    );
    return rows.map(paraRodada);
  }

  async corrigir(id: string, correcao: string): Promise<void> {
    const r = await this.pool.query(`WITH antiga AS (UPDATE bots_tentativas SET ativa=false WHERE rodada=$1)
      UPDATE bots_rodadas SET correcao_do_dono = $2 WHERE id = $1`, [id, correcao]);
    if (r.rowCount === 0) throw new Error(`rodada ${id} não existe`);
  }

  async mudarTarefa(id: string, m: EdicaoTarefa, estadoEsperado: EstadoTarefa): Promise<TarefaBot | null> {
    const { rows } = await this.pool.query(
      `UPDATE bots_tarefas SET titulo = COALESCE($2, titulo), detalhe = COALESCE($3, detalhe), dono = COALESCE($4, dono),
         estado = COALESCE($5, estado), motivo = CASE WHEN $5::text IS NULL THEN motivo ELSE $6 END, atualizado_em = now()
       WHERE id = $1 AND estado = $7 RETURNING *`,
      [id, m.titulo ?? null, m.detalhe ?? null, m.dono ?? null, m.estado ?? null, m.motivo ?? null, estadoEsperado],
    );
    return rows[0] ? paraTarefa(rows[0]) : null;
  }

  async criarTarefa(t: NovaTarefa) {
    // Uma só instrução: se a mensagem falhar, a tarefa também não aparece no quadro.
    const inserir = `INSERT INTO bots_tarefas (id, titulo, dono, estado, pai, detalhe) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (id) DO NOTHING RETURNING *`;
    const { rows } = await this.pool.query(
      t.pedido ? `WITH nova AS (${inserir}), mensagem AS (
        INSERT INTO bots_mensagens (id, tarefa_id, de, para, corpo) SELECT id, id, $7, dono, $8 FROM nova
      ) SELECT * FROM nova` : inserir,
      [t.id ?? randomUUID(), t.titulo.slice(0, 500), t.dono, t.estado ?? 'todo', t.pai ?? null, t.detalhe ?? '',
        ...(t.pedido ? [t.pedido.de, JSON.stringify(t.pedido.corpo)] : [])],
    );
    if (rows[0]) return { tarefa: paraTarefa(rows[0]), criada: true };
    return { tarefa: (await this.tarefa(t.id!))!, criada: false };
  }

  async moverTarefa(id: string, estado: EstadoTarefa, por: string, motivo: string | null = null): Promise<TarefaBot> {
    // A subconsulta fixa o estado anterior mesmo se o UPDATE esperar outro escritor.
    // Só precisamos ler a tarefa à parte para explicar uma recusa.
    const permitidos = ESTADOS_TAREFA.filter(de => !podeMover(de, estado, por));
    const { rows } = await this.pool.query(
      `UPDATE bots_tarefas SET estado = $2, motivo = $3, atualizado_em = now()
       WHERE id = $1 AND estado = (SELECT estado FROM bots_tarefas WHERE id = $1 AND estado = ANY($4::text[])) RETURNING *`,
      [id, estado, motivo, permitidos],
    );
    if (rows[0]) return paraTarefa(rows[0]);
    const atual = await this.tarefa(id);
    if (!atual) throw new Error(`tarefa ${id} não existe`);
    throw new Error(podeMover(atual.estado, estado, por) ?? `tarefa ${id} mudou enquanto eu movia; leia de novo`);
  }

  async tarefa(id: string): Promise<TarefaBot | null> {
    const { rows } = await this.pool.query('SELECT * FROM bots_tarefas WHERE id = $1', [id]);
    return rows[0] ? paraTarefa(rows[0]) : null;
  }

  async tarefas(f: { pai?: string; dono?: string; estados?: EstadoTarefa[]; limite?: number; quadro?: boolean } = {}): Promise<TarefaBot[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM bots_tarefas WHERE ($1::text IS NULL OR pai = $1) AND ($2::text IS NULL OR dono = $2)
         AND ($3::text[] IS NULL OR estado = ANY($3)) AND (NOT $5 OR (pai IS NULL AND id NOT LIKE 'conversa-%')) ORDER BY criado_em DESC, id LIMIT $4`,
      [f.pai ?? null, f.dono ?? null, f.estados ?? null, f.limite ?? 50, !!f.quadro],
    );
    return rows.map(paraTarefa);
  }

  async criarMensagem(m: { id: string; tarefaId: string | null; de: string; para: string; corpo: Record<string, unknown> }) {
    const { rows } = await this.pool.query(
      `INSERT INTO bots_mensagens (id, tarefa_id, de, para, corpo) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO NOTHING RETURNING *`,
      [m.id, m.tarefaId, m.de, m.para, JSON.stringify(m.corpo)],
    );
    if (rows[0]) return { mensagem: paraMensagem(rows[0]), criada: true };
    const existente = await this.pool.query('SELECT * FROM bots_mensagens WHERE id = $1', [m.id]);
    return { mensagem: paraMensagem(existente.rows[0]), criada: false };
  }

  async vincularTurma(id: string, turma: EsperaTurma) {
    const r = await this.pool.query(`UPDATE bots_mensagens SET corpo = corpo || $2::jsonb WHERE id=$1 AND resposta IS NULL`,
      [id, JSON.stringify({ turma })]);
    if (!r.rowCount) throw new Error('Entrega ausente ou já respondida.');
  }

  async responderMensagem(id: string, resposta: NonNullable<MensagemBot['resposta']>): Promise<void> {
    const r = await this.pool.query('UPDATE bots_mensagens SET resposta = $2, respondido_em = now() WHERE id = $1', [id, JSON.stringify(resposta)]);
    if (r.rowCount === 0) throw new Error(`mensagem ${id} não existe`);
  }

  async mensagens(f: Parameters<BotStore['mensagens']>[0] = {}): Promise<MensagemBot[]> {
    if (f.entregas) {
      const { rows } = await this.pool.query(
        `SELECT * FROM bots_mensagens WHERE id LIKE 'olheiro-%' AND resposta IS NULL
         AND ($1 OR corpo->>'doDono' = 'true') AND para <> ALL($3::text[]) ORDER BY (id LIKE 'olheiro-fim-%') DESC, criado_em, id LIMIT $2`,
        [f.entregas === 'todas', f.limite ?? 50, f.excluirDestinos ?? []]);
      return rows.map(paraMensagem);
    }
    const { rows } = await this.pool.query(
      `SELECT * FROM bots_mensagens WHERE ($1::text IS NULL OR tarefa_id = $1) AND ($2::text IS NULL OR de = $2 OR para = $2)
       ORDER BY criado_em DESC, id LIMIT $3`,
      [f.tarefaId ?? null, f.bot ?? null, f.limite ?? 50],
    );
    return rows.map(paraMensagem);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
