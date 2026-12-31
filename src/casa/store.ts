// O banco da casa do DarkLune (migração 024): conversas, avisos, memória, documentos, notas, aprovações, gatilhos e links.
// Só guarda e lê; as regras de quem pode o quê ficam em cada serviço de src/casa/.

import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type pg from 'pg';
import { abrirPool } from '../memory/banco.ts';
import { resultados } from './resultados.ts';
import { DEFAULT_DATABASE_URL, migrate } from '../memory/pg-memory.ts';

export interface Canal { id: string; tipo: 'direto' | 'grupo'; nome: string; topico: string; bots: string[]; lidoSeq: number; arquivado: boolean; criadoEm: string }
export type EstadoMensagem = 'feita' | 'fila' | 'trabalhando' | 'falhou' | 'parada';
export interface Anexo { nome: string; arquivo: string; tipo: string; bytes: number }
export interface MensagemCasa {
  seq: number; id: string; canal: string; fio: string | null; autor: string; texto: string; anexos: Anexo[];
  estado: EstadoMensagem; meta: Record<string, unknown>; reacoes: { emoji: string; quem: string }[]; criadoEm: string; mudouEm: string;
}
export interface Aviso { id: string; tipo: string; titulo: string; texto: string; onde: string; lidoEm: string | null; criadoEm: string }
export interface Memoria { canalId?: string; id: string; bot: string; texto: string; origem: string; criadoEm: string; mudouEm: string }
export interface Doc { id: string; titulo: string; corpo: string; versao: number; autor: string; arquivado: boolean; criadoEm: string; mudouEm: string }
export interface Nota { id: string; bot: string; arquivo: string; autor: string; texto: string; x: number | null; y: number | null; segundo: number | null; resolvida: boolean; criadoEm: string }
export type EstadoAprovacao = 'esperando' | 'sim' | 'nao' | 'venceu';
export interface Aprovacao { id: string; bot: string; ferramenta: string; resumo: string; detalhe: string; estado: EstadoAprovacao; criadoEm: string; decididoEm: string | null }
export interface Mudanca { id: string; quem: string; tipo: 'bot-novo' | 'bot' | 'cargo' | 'habilidade-nova' | 'habilidade'; alvo: string; resumo: string; motivo: string; antes: string | null; depois: string; criadoEm: string; desfeitaEm: string | null }
export interface Entrevista { id: string; bot: string; vaga: string; canal: string; respostas: number; passou: boolean | null; motivo: string; criadoEm: string; fechadaEm: string | null }
export interface Gatilho { id: string; tipo: 'endereco' | 'bot'; bot: string; nome: string; pedido: string; chave: string; ligado: boolean; ultimaVez: string | null; ultimo: string | null; criadoEm: string }
export interface Peca { bot: string; arquivo: string }
export interface LinkCliente { id: string; titulo: string; pecas: Peca[]; respostas: Record<string, { resposta: 'aprovado' | 'ajuste'; texto: string; em: string }>; venceEm: string; criadoEm: string }

type Row = Record<string, any>;
const iso = (d: Date | null): string | null => (d ? new Date(d).toISOString() : null);
const canal = (r: Row): Canal => ({ id: r.id, tipo: r.tipo, nome: r.nome, topico: r.topico, bots: r.bots, lidoSeq: Number(r.lido_seq), arquivado: r.arquivado, criadoEm: iso(r.criado_em)! });
const mensagem = (r: Row): MensagemCasa => ({
  seq: Number(r.seq), id: r.id, canal: r.canal, fio: r.fio, autor: r.autor, texto: r.texto, anexos: r.anexos, estado: r.estado,
  meta: r.meta, reacoes: r.reacoes, criadoEm: iso(r.criado_em)!, mudouEm: iso(r.mudou_em)!,
});
const aviso = (r: Row): Aviso => ({ id: r.id, tipo: r.tipo, titulo: r.titulo, texto: r.texto, onde: r.onde, lidoEm: iso(r.lido_em), criadoEm: iso(r.criado_em)! });
const memoria = (r: Row): Memoria => ({ canalId: r.canal ?? undefined, id: r.id, bot: r.bot, texto: r.texto, origem: r.origem, criadoEm: iso(r.criado_em)!, mudouEm: iso(r.mudou_em)! });
const doc = (r: Row): Doc => ({ id: r.id, titulo: r.titulo, corpo: r.corpo, versao: r.versao, autor: r.autor, arquivado: r.arquivado, criadoEm: iso(r.criado_em)!, mudouEm: iso(r.mudou_em)! });
const nota = (r: Row): Nota => ({ id: r.id, bot: r.bot, arquivo: r.arquivo, autor: r.autor, texto: r.texto, x: r.x, y: r.y, segundo: r.segundo, resolvida: r.resolvida, criadoEm: iso(r.criado_em)! });
const aprovacao = (r: Row): Aprovacao => ({ id: r.id, bot: r.bot, ferramenta: r.ferramenta, resumo: r.resumo, detalhe: r.detalhe, estado: r.estado, criadoEm: iso(r.criado_em)!, decididoEm: iso(r.decidido_em) });
const gatilho = (r: Row): Gatilho => ({ id: r.id, tipo: r.tipo, bot: r.bot, nome: r.nome, pedido: r.pedido, chave: r.chave, ligado: r.ligado, ultimaVez: iso(r.ultima_vez), ultimo: r.ultimo, criadoEm: iso(r.criado_em)! });
const link = (r: Row): LinkCliente => ({ id: r.id, titulo: r.titulo, pecas: r.pecas, respostas: r.respostas, venceEm: iso(r.vence_em)!, criadoEm: iso(r.criado_em)! });

const mudanca = (r: Row): Mudanca => ({ id: r.id, quem: r.quem, tipo: r.tipo, alvo: r.alvo, resumo: r.resumo, motivo: r.motivo, antes: r.antes, depois: r.depois, criadoEm: r.criado_em.toISOString(), desfeitaEm: r.desfeita_em?.toISOString() ?? null });
const entrevista = (r: Row): Entrevista => ({ id: r.id, bot: r.bot, vaga: r.vaga, canal: r.canal, respostas: r.respostas, passou: r.passou, motivo: r.motivo, criadoEm: r.criado_em.toISOString(), fechadaEm: r.fechada_em?.toISOString() ?? null });
export const sha = (s: string): string => createHash('sha256').update(s).digest('hex');

// A correção usa a fila normal, mas só aparece no chat quando tem algo a dizer.
const visivel = `NOT (meta @> '{"semNovidade":true}' OR
  (estado IN ('fila','trabalhando') AND (meta @> '{"refaz":true}' OR meta @> '{"correcaoAcao":true}')))`;

/** Pares com uma palavra diferente, a mais ou a menos. Só sugere comparação. */
export function paraComparar(ms: Pick<Memoria, 'id' | 'texto'>[]) {
  const palavras = new Intl.Segmenter('pt', { granularity: 'word' });
  const vistos = new Map<string, string>(), pares = new Map<string, string>();
  for (const m of ms) {
    const p = Array.from(palavras.segment(m.texto.toLowerCase())).filter(x => x.isWordLike).map(x => x.segment);
    if (p.length < 2) continue;
    const chaves = [p.join(' '), ...p.map((_, i) => p.toSpliced(i, 1).join(' '))];
    for (const chave of chaves) {
      const outro = vistos.get(chave);
      if (outro) { pares.set(m.id, outro); pares.set(outro, m.id); break; }
    }
    for (const chave of chaves) vistos.set(chave, m.id);
  }
  return pares;
}

// As chaves antigas de 16 caracteres misturavam comandos e envios.
const envioIncerto = `EXISTS (SELECT 1 FROM jsonb_each_text(p.meta->'saidas') s
  WHERE length(s.key) <> 16 AND s.value IN (m.id, 'avisada:' || m.id,
    m.meta->>'respostaOriginal', 'avisada:' || (m.meta->>'respostaOriginal')))`;

export class CasaStore {
  private constructor(private readonly pool: pg.Pool) {}

  static async open(connectionString = process.env.NIGHT_DATABASE_URL ?? DEFAULT_DATABASE_URL): Promise<CasaStore> {
    const pool = abrirPool(connectionString, 3);
    await migrate(pool);
    return new CasaStore(pool);
  }
  async close(): Promise<void> { await this.pool.end(); }
  resultados(dias: number) { return resultados(this.pool, dias); }
  private async q(sql: string, v: unknown[] = []): Promise<Row[]> { return (await this.pool.query(sql, v)).rows as Row[]; }

  /** Uma consulta real, só contagens. Nenhum pedido ou nome vai para o diagnóstico. */
  async filas(): Promise<{ conversas: number; codigo: number; ativas: number }> {
    const { rows } = await this.pool.query(`SELECT
      (SELECT count(*) FROM casa_mensagens WHERE estado='fila')::int AS conversas,
      (SELECT count(*) FROM tasks WHERE status='queued')::int AS codigo,
      ((SELECT count(*) FROM casa_mensagens WHERE estado='trabalhando') +
       (SELECT count(*) FROM tasks WHERE status IN ('planning','running','testing')) +
       (SELECT count(*) FROM jobs WHERE status='running'))::int AS ativas`);
    return rows[0];
  }

  // ---------- Canais ----------

  /** Cria se não existe; o nome e os bots de quem já existe não mudam. */
  async garantirCanal(c: { id: string; tipo: 'direto' | 'grupo'; nome: string; bots: string[]; topico?: string }): Promise<Canal> {
    await this.q('INSERT INTO casa_canais (id, tipo, nome, bots, topico) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING', [c.id, c.tipo, c.nome, JSON.stringify(c.bots), c.topico ?? '']);
    return (await this.canal(c.id))!;
  }
  async canal(id: string): Promise<Canal | null> { const r = await this.q('SELECT * FROM casa_canais WHERE id=$1', [id]); return r[0] ? canal(r[0]) : null; }
  async canais(): Promise<(Canal & { ultima: Pick<MensagemCasa, 'id' | 'texto' | 'autor' | 'estado' | 'criadoEm'> | null; novas: number })[]> {
    // O índice (canal, seq DESC) leva à primeira mensagem visível. Fios contam como
    // não lidos, mas não viram prévia. Preserve blocos para graficosEmTexto antes do corte.
    const linhas = await this.q(`SELECT c.id, c.tipo, c.nome, c.topico, c.bots, c.lido_seq, c.arquivado, c.criado_em,
      u.id AS ultima_id, u.autor, u.estado, u.criado_em AS ultima_em,
      CASE WHEN strpos(left(u.texto,122), '\`\`\`') > 0 OR strpos(left(u.texto,122), '~~~') > 0
        THEN u.texto ELSE left(u.texto,120) END AS texto,
      (SELECT count(*)::int FROM casa_mensagens m WHERE m.canal=c.id AND m.seq > c.lido_seq
        AND m.autor <> 'voce' AND m.estado IN ('feita','falhou')) AS novas
      FROM casa_canais c LEFT JOIN LATERAL (
        SELECT id, autor, estado, criado_em, texto FROM casa_mensagens
        WHERE canal=c.id AND fio IS NULL AND ${visivel} ORDER BY seq DESC LIMIT 1
      ) u ON true ORDER BY c.criado_em`);
    return linhas.map(r => ({ ...canal(r), novas: r.novas, ultima: r.ultima_id == null ? null : {
      id: r.ultima_id, texto: r.texto, autor: r.autor, estado: r.estado, criadoEm: iso(r.ultima_em)!,
    } }));
  }
  async mudarCanal(id: string, m: { nome?: string; topico?: string; bots?: string[]; arquivado?: boolean }): Promise<void> {
    await this.q('UPDATE casa_canais SET nome=COALESCE($2,nome), topico=COALESCE($3,topico), bots=COALESCE($4,bots), arquivado=COALESCE($5,arquivado) WHERE id=$1',
      [id, m.nome ?? null, m.topico ?? null, m.bots ? JSON.stringify(m.bots) : null, m.arquivado ?? null]);
  }
  async tirarDosGrupos(bot: string): Promise<void> {
    await this.q("UPDATE casa_canais SET bots=bots-$1::text WHERE tipo='grupo' AND bots ? $1", [bot]);
  }

  /** O fio de outra pessoa continua legível mesmo se quem o abriu foi apagado. */
  async apagarHistorico(bot: string, data: string, excluir: boolean): Promise<void> {
    const db = await this.pool.connect();
    try {
      await db.query('BEGIN');
      const rodar = (sql: string) => db.query(sql, [bot]);
      // Uma ligação pode ter começado no privado e recebido convidados depois.
      const preservar = `canal='bot:' || $1 AND autor<>$1 AND (meta @> '{"voz":true}' OR meta ? 'fala')`;
      await rodar(`INSERT INTO casa_canais (id,tipo,nome,bots,topico)
        SELECT 'grupo:voz:ligacoes','grupo','Ligações','[]','ligação de voz'
        WHERE EXISTS (SELECT 1 FROM casa_mensagens WHERE ${preservar}) ON CONFLICT (id) DO NOTHING`);
      await rodar(`UPDATE casa_mensagens SET canal='grupo:voz:ligacoes', fio=NULL WHERE ${preservar}`);
      await rodar("UPDATE casa_mensagens SET fio=NULL WHERE fio IN (SELECT id FROM casa_mensagens WHERE autor=$1 OR canal='bot:' || $1)");
      await rodar("DELETE FROM casa_mensagens WHERE autor=$1 OR canal='bot:' || $1");
      // Uma resposta de outro bot pode conter contribuições separadas de vários ajudantes.
      for (const campo of ['filhos', 'ajuda', 'mostras']) {
        await rodar(`UPDATE casa_mensagens SET meta=jsonb_set(meta, '{${campo}}',
          (SELECT coalesce(jsonb_agg(x), '[]') FROM jsonb_array_elements(meta->'${campo}') x
           WHERE x->>'bot' IS DISTINCT FROM $1::text))
          WHERE meta->'${campo}' @> jsonb_build_array(jsonb_build_object('bot',$1::text))`);
      }
      await rodar("DELETE FROM casa_avisos WHERE onde='bot:' || $1");
      await rodar('DELETE FROM casa_entrevistas WHERE bot=$1');
      await rodar('DELETE FROM casa_aprovacoes WHERE bot=$1');
      await rodar('DELETE FROM bots_rodadas WHERE bot=$1');
      const tarefas = "SELECT id FROM bots_tarefas WHERE dono=$1" + (excluir ? '' : " AND id LIKE 'conversa-%'");
      await rodar(`DELETE FROM bots_mensagens WHERE de=$1 OR para=$1 OR tarefa_id IN (${tarefas})`);
      await rodar(`UPDATE bots_tarefas SET pai=NULL WHERE pai IN (${tarefas})`);
      await rodar(`DELETE FROM bots_tarefas WHERE id IN (${tarefas})`);
      if (excluir) {
        await rodar("DELETE FROM casa_canais WHERE id='bot:' || $1");
        await rodar("UPDATE casa_canais SET bots=bots-$1::text WHERE tipo='grupo' AND bots ? $1");
        await rodar("DELETE FROM casa_gatilhos WHERE bot=$1 OR (tipo='bot' AND chave=$1)");
        await rodar('DELETE FROM casa_memorias WHERE bot=$1');
        await rodar('DELETE FROM casa_notas WHERE bot=$1 OR autor=$1');
        await rodar("DELETE FROM casa_mudancas WHERE quem=$1 OR (alvo=$1 AND tipo IN ('bot-novo','bot','cargo'))");
        await rodar("DELETE FROM bots_rotinas WHERE split_part(id,'/',1)=$1");
        await rodar('DELETE FROM bots WHERE nome=$1');
        await rodar(`UPDATE casa_links SET pecas=(SELECT coalesce(jsonb_agg(x),'[]') FROM jsonb_array_elements(pecas) x
          WHERE x->>'bot' IS DISTINCT FROM $1::text) WHERE pecas @> jsonb_build_array(jsonb_build_object('bot',$1::text))`);
      }
      this.limparCopiasDeGrupos(data, bot, excluir);
      await db.query('COMMIT');
    } catch (e) { await db.query('ROLLBACK'); throw e; }
    finally { db.release(); }
  }

  private limparCopiasDeGrupos(data: string, bot: string, excluir: boolean): void {
    const dir = join(data, 'grupos-apagados');
    if (!existsSync(dir)) return;
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      if (!item.isFile() || !item.name.endsWith('.json')) continue;
      const arquivo = join(dir, item.name);
      const copia = JSON.parse(readFileSync(arquivo, 'utf8')) as { grupo: Canal; mensagens: MensagemCasa[] };
      const antes = JSON.stringify(copia);
      if (excluir) copia.grupo.bots = copia.grupo.bots.filter(n => n !== bot);
      const removidas = new Set(copia.mensagens.filter(m => m.autor === bot).map(m => m.id));
      copia.mensagens = copia.mensagens.filter(m => !removidas.has(m.id));
      for (const m of copia.mensagens) {
        if (m.fio && removidas.has(m.fio)) m.fio = null;
        for (const k of ['filhos', 'ajuda', 'mostras']) {
          const partes = m.meta[k];
          if (Array.isArray(partes)) m.meta[k] = partes.filter(x => x?.bot !== bot);
        }
      }
      const depois = JSON.stringify(copia);
      if (depois !== antes) {
        writeFileSync(arquivo + '.tmp', depois, { flush: true });
        renameSync(arquivo + '.tmp', arquivo);
      }
    }
  }

  async apagarGrupos(ids: string[], parar: (id: string) => Promise<void>, data: string): Promise<void> {
    const dados = [JSON.stringify(ids)];
    const pasta = join(data, 'grupos-apagados');
    const validos = `SELECT * FROM casa_canais c WHERE tipo='grupo' AND id LIKE 'grupo:%'
      AND id IN (SELECT jsonb_array_elements_text($1::jsonb))
      AND NOT EXISTS (SELECT 1 FROM casa_mensagens WHERE canal=c.id AND meta ? 'reuniao')
      AND NOT EXISTS (SELECT 1 FROM casa_entrevistas WHERE canal=c.id)`;
    const antes = await this.q(validos, dados);
    if (!ids.length || antes.length !== ids.length) throw new Error('só dá para apagar grupos da pessoa ou de ligação');
    for (const id of ids) await parar(id);
    // A parada usa o banco também. Só depois dela podemos segurar a conexão do PGlite.
    const db = await this.pool.connect();
    try {
      await db.query('BEGIN');
      const { rows } = await db.query(validos + ' FOR UPDATE', dados);
      if (!antes.every((c) => rows.some((r) => r.id === c.id && +r.criado_em === +c.criado_em))) throw new Error('o grupo mudou');
      mkdirSync(pasta, { recursive: true });
      for (const grupo of rows.map(canal)) {
        const mensagens = (await db.query('SELECT * FROM casa_mensagens WHERE canal=$1 ORDER BY seq FOR UPDATE', [grupo.id])).rows.map(mensagem);
        const arquivo = join(pasta, Date.now() + '-' + randomUUID() + '.json');
        writeFileSync(arquivo + '.tmp', JSON.stringify({ grupo, mensagens }), { flush: true });
        renameSync(arquivo + '.tmp', arquivo);
      }
      await db.query('DELETE FROM casa_avisos WHERE onde IN (SELECT jsonb_array_elements_text($1::jsonb))', dados);
      await db.query('DELETE FROM casa_canais WHERE id IN (SELECT jsonb_array_elements_text($1::jsonb))', dados);
      await db.query('COMMIT');
    } catch (e) { await db.query('ROLLBACK'); throw e; }
    finally { db.release(); }
    try {
      const arquivos = readdirSync(pasta).filter((n) => n.endsWith('.json')).sort();
      for (const nome of arquivos.slice(0, -50)) unlinkSync(join(pasta, nome));
    } catch (e) { console.error('Falha ao limpar cópias antigas dos grupos', e); }
  }
  async lerCanal(id: string): Promise<void> {
    await this.q('UPDATE casa_canais SET lido_seq=GREATEST(lido_seq, COALESCE((SELECT max(seq) FROM casa_mensagens WHERE canal=$1),0)) WHERE id=$1', [id]);
  }

  // ---------- Mensagens ----------

  async perguntasRespondidas() {
    return (await this.q(`SELECT * FROM casa_mensagens WHERE meta ? 'perguntas' AND meta ? 'respondida'
      ORDER BY seq DESC LIMIT 200`)).map(mensagem);
  }

  async anexoEstaEm(arquivo: string, canais: string[]): Promise<boolean> { return (await this.q('SELECT 1 FROM casa_mensagens WHERE canal IN (SELECT jsonb_array_elements_text($1::jsonb)) AND anexos @> $2::jsonb LIMIT 1', [JSON.stringify(canais), JSON.stringify([{ arquivo }])])).length > 0; }

  async criarMensagem(m: { canal: string; autor: string; texto: string; fio?: string | null; anexos?: Anexo[]; estado?: EstadoMensagem; meta?: Record<string, unknown> }, id?: string): Promise<MensagemCasa & { repetida?: boolean }> {
    const r = await this.q('INSERT INTO casa_mensagens (id, canal, fio, autor, texto, anexos, estado, meta) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (id) DO NOTHING RETURNING *',
      [id ?? randomUUID(), m.canal, m.fio ?? null, m.autor, m.texto, JSON.stringify(m.anexos ?? []), m.estado ?? 'feita', JSON.stringify(m.meta ?? {})]);
    if (r[0]) return mensagem(r[0]);
    const anterior = id && await this.mensagem(id, m.canal);
    if (!anterior || anterior.autor !== m.autor || anterior.fio !== (m.fio ?? null) || anterior.meta.pessoaId !== m.meta?.pessoaId ||
        anterior.texto !== m.texto || anterior.anexos.length !== m.anexos?.length || anterior.anexos.some((a, i) => a.arquivo !== m.anexos![i]!.arquivo)) throw Error('pedido inválido');
    return { ...anterior, repetida: true };
  }
  async mensagem(id: string, canalVisivel?: string): Promise<MensagemCasa | null> {
    const r = canalVisivel === undefined ? await this.q('SELECT * FROM casa_mensagens WHERE id=$1', [id])
      : await this.q('SELECT * FROM casa_mensagens WHERE id=$1 AND canal=$2 AND ' + visivel, [id, canalVisivel]);
    return r[0] ? mensagem(r[0]) : null;
  }
  /** Da mais velha para a mais nova. fio undefined = só a conversa principal; fio = aquele fio, com a mensagem de cima. */
  async mensagens(c: string, o: { fio?: string; antes?: number; limite?: number } = {}): Promise<MensagemCasa[]> {
    const r = await this.q(`SELECT * FROM casa_mensagens WHERE canal=$1 AND ${visivel} AND (CASE WHEN $2::text IS NULL THEN fio IS NULL ELSE (fio=$2 OR id=$2) END) AND ($3::bigint IS NULL OR seq < $3) ORDER BY seq DESC LIMIT $4`,
      [c, o.fio ?? null, o.antes ?? null, o.limite ?? 60]);
    return r.map(mensagem).reverse();
  }
  async entregaDaTarefa(canal: string, tarefa: string, autor: string): Promise<MensagemCasa[]> {
    const r = await this.q(`SELECT * FROM casa_mensagens WHERE canal=$1 AND meta->>'tarefa'=$2 AND autor=$3
      AND ${visivel} ORDER BY seq DESC LIMIT 1`, [canal, tarefa, autor]);
    return r.map(mensagem);
  }
  async ultimaFicha(canal: string, fio: string | null, autor: string, antes: number) {
    const [r] = await this.q(`SELECT * FROM casa_mensagens WHERE canal=$1 AND fio IS NOT DISTINCT FROM $2
      AND autor=$3 AND seq < $4 AND estado='feita' AND meta ? 'fichaPendente' ORDER BY seq DESC LIMIT 1`,
      [canal, fio, autor, antes]);
    return r && mensagem(r);
  }
  async respostasPorFio(c: string): Promise<Record<string, number>> {
    return Object.fromEntries((await this.q(`SELECT fio, count(*)::int AS n FROM casa_mensagens WHERE canal=$1 AND fio IS NOT NULL AND ${visivel} GROUP BY fio`, [c])).map((r) => [r.fio, r.n]));
  }
  async mudarMensagem(id: string, m: { texto?: string; estado?: EstadoMensagem; meta?: Record<string, unknown>; reacoes?: MensagemCasa['reacoes']; anexos?: Anexo[] }): Promise<MensagemCasa | null> {
    const r = await this.q(`UPDATE casa_mensagens SET texto=COALESCE($2,texto), estado=COALESCE($3,estado), meta=meta || COALESCE($4,'{}'::jsonb), reacoes=COALESCE($5,reacoes), anexos=COALESCE($6,anexos), mudou_em=now() WHERE id=$1 RETURNING *`,
      [id, m.texto ?? null, m.estado ?? null, m.meta ? JSON.stringify(m.meta) : null, m.reacoes ? JSON.stringify(m.reacoes) : null, m.anexos ? JSON.stringify(m.anexos) : null]);
    return r[0] ? mensagem(r[0]) : null;
  }
  /** Passa de um estado para outro só se ainda estiver nele: duas voltas da fila não pegam a mesma mensagem. */
  async pegarDaFila(id: string): Promise<boolean> { return (await this.q(`UPDATE casa_mensagens SET estado='trabalhando', mudou_em=now() WHERE id=$1 AND estado='fila' RETURNING id`, [id])).length === 1; }
  /** Mais uma mensagem para a mesma resposta, só enquanto ela ainda espera na fila. */
  async juntarNaFila(id: string, mensagem: string): Promise<boolean> { return (await this.q(`UPDATE casa_mensagens SET meta=jsonb_set(meta, '{juntos}', COALESCE(meta->'juntos','[]'::jsonb) || to_jsonb($2::text)), mudou_em=now() WHERE id=$1 AND estado='fila' RETURNING id`, [id, mensagem])).length === 1; }
  /** Respostas com trabalho passado a outros bots que ainda não voltou. */
  async esperas(): Promise<MensagemCasa[]> {
    return (await this.q(`SELECT m.* FROM casa_mensagens m JOIN casa_mensagens p ON p.id=m.meta->>'pedido'
      WHERE m.estado='falhou' AND m.meta ? 'esperaAte' AND NOT (m.meta ? 'seguiu') ORDER BY p.seq, m.seq`)).map(mensagem);
  }

  async interrompidas(): Promise<MensagemCasa[]> {
    return (await this.q(`SELECT m.* FROM casa_mensagens m JOIN casa_mensagens p ON p.id=m.meta->>'pedido'
      WHERE m.meta @> '{"retomar":true}' AND NOT (m.meta ? 'seguiu')
      AND m.criado_em > now() - interval '12 hours' AND NOT ${envioIncerto} ORDER BY m.seq`)).map(mensagem);
  }

  /** Só respostas que o botão Continuar ainda pode assumir. Nunca devolva argumentos ou destinatários. */
  async pendencias() {
    // LIMIT 1 em cada busca evita varrer o histórico inteiro para juntar pedidos e comparar fios.
    const linhas = await this.q(`SELECT m.id, m.autor AS bot, m.canal, m.criado_em,
      m.meta->>'motivo' AS motivo, m.meta->'falta'->>0 AS falta, m.texto,
      e.incerta, left(p.texto, 100) AS pedido
      FROM casa_mensagens m
      JOIN LATERAL (SELECT meta, texto FROM casa_mensagens WHERE id=m.meta->>'pedido' LIMIT 1) p ON true
      CROSS JOIN LATERAL (SELECT ${envioIncerto} AS incerta) e
      WHERE (e.incerta AND NOT EXISTS (
          SELECT 1 FROM casa_mensagens f WHERE f.canal=m.canal AND f.autor=m.autor AND f.seq>m.seq
          AND f.meta->>'pedido'=m.meta->>'pedido' AND (
            (f.estado='feita' AND COALESCE(f.meta->>'status','pronto')='pronto' AND NOT f.meta @> '{"ajudaPendente":true}')
            OR (f.meta->>'respostaOriginal'=COALESCE(m.meta->>'respostaOriginal',m.id)
              AND (f.estado='falhou' OR (f.estado='parada' AND f.meta ? 'motivo')
                OR (f.estado='feita' AND f.meta->>'status' IN ('continuar','bloqueado'))))))
        OR NOT e.incerta AND NOT m.meta ? 'seguiu' AND m.criado_em >= now() - interval '3 days' AND CASE WHEN m.fio IS NULL THEN
          (SELECT 1 FROM casa_mensagens WHERE canal=m.canal AND fio IS NULL AND seq>m.seq ORDER BY seq DESC LIMIT 1)
        ELSE
          (SELECT 1 FROM casa_mensagens WHERE canal=m.canal AND fio=m.fio AND seq>m.seq ORDER BY seq DESC LIMIT 1)
        END IS NULL)
        AND NOT (m.meta ? 'dispensada' OR m.meta ? 'semNovidade' OR m.meta ? 'instrucao' OR p.meta ? 'pessoaId')
        AND (m.estado='falhou' OR (m.estado='parada' AND m.meta ? 'motivo')
          OR (m.estado='feita' AND m.meta->>'status' IN ('continuar','bloqueado')))
      ORDER BY m.seq DESC LIMIT 50`);
    return linhas.map(m => {
      const incerta = m.incerta;
      return {
        id: m.id, bot: m.bot, canal: m.canal, em: iso(m.criado_em), incerta,
        pedido: incerta ? '' : m.pedido,
        motivo: incerta ? 'A ação pode já ter saído. Confira no destino antes de fazer outro pedido.' :
          m.motivo || m.falta || m.texto.slice(0, 240) || 'O pedido ficou sem resultado.',
      };
    });
  }

  /** Reinício e botão disputam a mesma linha. Se o INSERT falhar, o UPDATE também volta. */
  async continuarResposta(id: string, meta: MensagemCasa['meta'], estado: 'fila' | 'trabalhando' = 'fila'): Promise<MensagemCasa | null> {
    const r = await this.q(`WITH anterior AS (
      UPDATE casa_mensagens SET meta=(meta - 'retomar') || '{"seguiu":true}', mudou_em=now()
      WHERE id=$1 AND NOT (meta ? 'seguiu') AND (estado IN ('parada','falhou')
        OR (estado='feita' AND meta->>'status' IN ('continuar','bloqueado'))) RETURNING *
    ) INSERT INTO casa_mensagens (id, canal, fio, autor, texto, estado, meta)
      SELECT $2, canal, fio, autor, '', $4, $3::jsonb FROM anterior RETURNING *`, [id, randomUUID(), JSON.stringify(meta), estado]);
    return r[0] ? mensagem(r[0]) : null;
  }

  // Ações repetíveis ficam separadas dos envios, inclusive quando o mesmo bot faz as duas.
  async marcarAcao(pedido: string, chave: string, tentativa: string): Promise<string | null> {
    const r = await this.q(`WITH antes AS (SELECT COALESCE(meta->'acoes'->>$2,meta->'saidas'->>$2) AS de FROM casa_mensagens WHERE id=$1 FOR UPDATE),
      marca AS (UPDATE casa_mensagens SET meta=jsonb_set(meta,'{acoes}',
        COALESCE(meta->'acoes','{}'::jsonb) || jsonb_build_object($2::text,$3::text)) FROM antes WHERE id=$1)
      SELECT de FROM antes`, [pedido, chave.slice(0, 16), tentativa]);
    return r[0]?.de ?? null;
  }

  // Antes da chamada fica o id da resposta. Uma repetição incerta consome só o aviso desta operação.
  async marcarEnvio(pedido: string, chave: string, tentativa: string, repetir = false) {
    const r = await this.q(`WITH antes AS (
      SELECT meta->'saidas'->>$2 AS marca FROM casa_mensagens WHERE id=$1 FOR UPDATE
    ) UPDATE casa_mensagens SET meta=jsonb_set(meta,'{saidas}',
      COALESCE(meta->'saidas','{}'::jsonb) || jsonb_build_object($2::text, CASE
        WHEN marca IS NULL OR marca LIKE 'avisada:%' OR ($4 AND marca='ok') THEN $3::text
        WHEN marca='ok' THEN marca ELSE 'avisada:' || marca END))
      FROM antes WHERE id=$1 RETURNING marca`, [pedido, chave, tentativa, repetir]);
    if (!r.length) throw Error('Não consegui guardar a ação.');
    const marca = r[0]!.marca;
    if (!marca || (repetir && marca === 'ok')) return 'enviar';
    if (marca === 'ok') return 'confirmada';
    return marca.startsWith('avisada:') ? 'repetir' : 'conferir';
  }

  async confirmarEnvio(pedido: string, chave: string, tentativa: string): Promise<void> {
    await this.q(`UPDATE casa_mensagens SET meta=jsonb_set(meta,ARRAY['saidas',$2::text], '"ok"')
      WHERE id=$1 AND meta->'saidas'->>$2=$3`, [pedido, chave, tentativa]);
  }

  /** A opção do Joel disputa a mesma resposta com o relógio e o botão Continuar. */
  async aceitarClaude(id: string): Promise<boolean> {
    return (await this.q(`UPDATE casa_mensagens SET meta=meta || '{"seguiu":true}', mudou_em=now()
      WHERE id=$1 AND meta->>'ofertaClaudeAte' IS NOT NULL AND NOT (meta ? 'seguiu') RETURNING id`, [id])).length === 1;
  }

  // O botão e o relógio disputam a mesma linha. Marcar e enfileirar juntos também evita perder o pedido ao fechar.
  async continuarEspera(id: string, juntar?: string, manual = false): Promise<MensagemCasa | null> {
    const r = await this.q(`WITH anterior AS (
      UPDATE casa_mensagens SET meta=meta || '{"seguiu":true}', mudou_em=now()
      WHERE id=$1 AND estado='falhou' AND meta ? 'esperaAte' AND NOT (meta ? 'seguiu') RETURNING *
    ) INSERT INTO casa_mensagens (id, canal, fio, autor, texto, estado, meta)
      SELECT $2, canal, fio, autor, '', 'fila', jsonb_strip_nulls(jsonb_build_object(
        'pedido',meta->'pedido','juntos',COALESCE(meta->'juntos','[]'::jsonb) ||
          CASE WHEN $3::text IS NULL THEN '[]'::jsonb ELSE jsonb_build_array($3::text) END,'fecho',meta->'fecho','elo',meta->'elo',
        'pesquisa',meta->'pesquisa','rodadas',meta->'rodadas','origemAjuda',meta->'origemAjuda',
        'itens',meta->'itens','tarefaItens',meta->'tarefaItens',
        'respostaOriginal',COALESCE(meta->>'respostaOriginal',id::text),'manual',$4::boolean,
        'rotasWhatsApp',meta->'rotasWhatsApp','destinoWhatsApp',meta->'destinoWhatsApp',
        'refaz',meta->'refaz','correcaoAcao',meta->'correcaoAcao','continuar',true,'aposLimite',true,'anteriores',meta->'passos'))
      FROM anterior RETURNING *`, [id, randomUUID(), juntar ?? null, manual]);
    return r[0] ? mensagem(r[0]) : null;
  }

  /** Só uma volta pode consumir a pendência. Se o INSERT falhar, ela continua aberta. */
  async fecharAjuda(id: string, meta: MensagemCasa['meta'], sintese?: MensagemCasa['meta']) {
    const r = await this.q(`WITH origem AS (
      UPDATE casa_mensagens SET meta=(meta - 'ajudaPendente') || $2::jsonb, mudou_em=now()
      WHERE id=$1 AND meta @> '{"ajudaPendente":true}' RETURNING *
    ) INSERT INTO casa_mensagens (id, canal, fio, autor, texto, estado, meta)
      SELECT $3, canal, fio, autor, '', 'fila', $4::jsonb FROM origem WHERE $4::jsonb IS NOT NULL RETURNING *`,
    [id, JSON.stringify(meta), randomUUID(), sintese ? JSON.stringify({ ...sintese, origemAjuda: id }) : null]);
    return r[0] ? mensagem(r[0]) : null;
  }

  async comAjudaAberta(): Promise<MensagemCasa[]> { return (await this.q(`SELECT * FROM casa_mensagens WHERE meta @> '{"ajudaPendente":true}' OR meta->'ajuda' @> '[{"estado":"trabalhando"}]' ORDER BY seq`)).map(mensagem); }
  async emEstado(estado: EstadoMensagem, autor?: string): Promise<MensagemCasa[]> { return (await this.q('SELECT * FROM casa_mensagens WHERE estado=$1 AND ($2::text IS NULL OR autor=$2) ORDER BY seq', [estado, autor ?? null])).map(mensagem); }

  // ---------- Avisos ----------

  /** Mesmo id = o mesmo assunto: atualiza e volta a ficar como não lido, sem repetir na lista. */
  async avisar(a: { id?: string; tipo: string; titulo: string; texto?: string; onde?: string }): Promise<Aviso> {
    const r = await this.q(`INSERT INTO casa_avisos (id, tipo, titulo, texto, onde) VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT (id) DO UPDATE SET tipo=EXCLUDED.tipo, titulo=EXCLUDED.titulo, texto=EXCLUDED.texto, onde=EXCLUDED.onde, lido_em=NULL, criado_em=now() RETURNING *`,
    [a.id ?? randomUUID(), a.tipo, a.titulo.slice(0, 300), (a.texto ?? '').slice(0, 2000), a.onde ?? '']);
    return aviso(r[0]!);
  }
  async avisos(limite = 60): Promise<Aviso[]> { return (await this.q('SELECT * FROM casa_avisos ORDER BY (lido_em IS NOT NULL), criado_em DESC LIMIT $1', [limite])).map(aviso); }
  async avisosNovos(): Promise<number> { return (await this.q('SELECT count(*)::int AS n FROM casa_avisos WHERE lido_em IS NULL'))[0]!.n as number; }
  /** Sem id e sem lugar = todos. */
  async lerAvisos(f: { id?: string; onde?: string } = {}): Promise<void> { await this.q('UPDATE casa_avisos SET lido_em=now() WHERE lido_em IS NULL AND ($1::text IS NULL OR id=$1) AND ($2::text IS NULL OR onde=$2)', [f.id ?? null, f.onde ?? null]); }

  // ---------- Memória ----------

  async lembrar(m: { canal?: string; bot: string; texto: string; origem: string }): Promise<{ memoria: Memoria; nova: boolean }> {
    const igual = await this.q('SELECT * FROM casa_memorias WHERE bot=$1 AND lower(texto)=lower($2)', [m.bot, m.texto]);
    if (igual[0]) return { memoria: memoria(igual[0]), nova: false };
    const r = await this.q('INSERT INTO casa_memorias (id, bot, texto, origem, canal) VALUES ($1,$2,$3,$4,$5) RETURNING *', [randomUUID(), m.bot, m.texto, m.origem, m.canal || null]);
    return { memoria: memoria(r[0]!), nova: true };
  }
  /** As do bot e as de todos; sem bot = todas. */
  async resumoDoFio(canal: string, fio: string | null) {
    const [r] = await this.q("SELECT id,texto FROM casa_resumos WHERE canal=$1 AND fio=$2 AND texto<>''", [canal, fio ?? '']);
    return r as { id: string; texto: string } | undefined;
  }

  async paraResumir(canal: string, fio: string | null, antes: number) {
    const chave = [canal, fio ?? ''];
    await this.q('INSERT INTO casa_resumos (canal,fio) VALUES ($1,$2) ON CONFLICT DO NOTHING', chave);
    const [r] = await this.q('SELECT id,ate,texto FROM casa_resumos WHERE canal=$1 AND fio=$2', chave);
    if (!r) return;
    const ms = await this.q(`SELECT seq,autor,texto,anexos FROM casa_mensagens m
      WHERE canal=$1 AND (coalesce(fio,'')=$2 OR id=$2) AND seq>$3 AND seq<$4 AND estado='feita' AND ${visivel}
      AND NOT (meta ?| array['pessoa','pessoaId','fonteExterna','dadosExternos','externaAte','leituraExterna','grupoWhatsApp','trabalhoDe'])
      AND (autor<>'voce' OR meta @> '{"digitou":true}' OR meta @> '{"voz":true}')
      AND NOT EXISTS (SELECT 1 FROM casa_mensagens p WHERE p.id=m.meta->>'pedido' AND p.meta ?| array['pessoa','pessoaId','grupoWhatsApp'])
      ORDER BY seq LIMIT 80`, [...chave, r.ate, antes]);
    return { id: String(r.id), ate: Number(r.ate), texto: String(r.texto),
      novas: ms.map(m => ({ seq: Number(m.seq), autor: String(m.autor), texto: String(m.texto), anexos: m.anexos as Anexo[] })) };
  }

  async guardarResumo(id: string, de: number, ate: number, texto: string) {
    return (await this.q('UPDATE casa_resumos SET texto=$4, ate=$3, mudou_em=now() WHERE id=$1 AND ate=$2 RETURNING id', [id, de, ate, texto])).length === 1;
  }

  async mudarResumo(id: string, texto: string) {
    return (await this.q("UPDATE casa_resumos SET id='resumo:' || gen_random_uuid(), usada_em=NULL, texto=$2, mudou_em=now() WHERE id=$1 RETURNING id", [id, texto])).length === 1;
  }

  // O prompt só precisa destes dois campos. O histórico é lido apenas ao abrir o painel.
  async paraContexto(bot: string) {
    return await this.q(`SELECT id,texto FROM casa_memorias WHERE bot=$1 OR bot='' ORDER BY (origem='joel') DESC, mudou_em DESC LIMIT 40`, [bot]) as { id: string; texto: string }[];
  }

  async memoriasDoPainel(bot?: string, ids?: string[]) {
    const itens = await this.q(`SELECT m.*,c.nome,'' AS fio FROM casa_memorias m LEFT JOIN casa_canais c ON c.id=m.canal
      WHERE ($1::text IS NULL OR m.bot=$1 OR m.bot='') AND ($2::text[] IS NULL OR m.id=ANY($2))
      ORDER BY m.mudou_em DESC`, [bot ?? null, ids ?? null]);
    const resumos = await this.q(`SELECT r.id,r.texto,r.canal,c.nome,r.fio,r.usada_em,r.mudou_em,r.mudou_em AS criado_em,'resumo' AS origem,
      CASE WHEN c.tipo='direto' THEN substr(c.id,5) ELSE '' END AS bot
      FROM casa_resumos r JOIN casa_canais c ON c.id=r.canal WHERE r.texto<>''
      AND ($1::text IS NULL OR c.id='bot:' || $1 OR ($1='' AND c.tipo='grupo'))
      AND ($2::text[] IS NULL OR r.id=ANY($2)) ORDER BY r.mudou_em DESC`, [bot ?? null, ids ?? null]);
    const pares = ids ? null : paraComparar(itens.filter(m => bot || !m.bot).map(memoria));
    return [...resumos, ...itens].map(r => ({ ...memoria(r), comparar: pares?.get(r.id), editadaEm: iso(r.editada_em), canal: r.nome, fio: r.fio, usadaEm: iso(r.usada_em) }));
  }

  // Só durante o prazo do botão. O navegador não pode escolher o texto, a origem nem o id restaurado.
  private excluidas = new Map<string, () => Promise<Row[]>>();
  async apagarMemoria(id: string, original?: string) {
    const resumo = id.startsWith('resumo:');
    const chave = randomUUID();
    const [m] = resumo
      ? await this.q(`WITH antigo AS (SELECT * FROM casa_resumos WHERE id=$1 FOR UPDATE)
          UPDATE casa_resumos r SET id='resumo:' || $2, usada_em=NULL, texto='', mudou_em=now()
          FROM antigo a WHERE r.id=a.id RETURNING a.*`, [id, chave])
      : await this.q('DELETE FROM casa_memorias WHERE id=$1 AND ($2::text IS NULL OR (texto=$2 AND editada_em IS NULL)) RETURNING *', [id, original ?? null]);
    if (!m) return;
    this.excluidas.set(chave, () => resumo
      ? this.q(`UPDATE casa_resumos SET id=$1,texto=$2,mudou_em=$3,usada_em=$5 WHERE id=$4 AND texto='' RETURNING id`,
          [id, m.texto, m.mudou_em, 'resumo:' + chave, m.usada_em])
      : this.q(`INSERT INTO casa_memorias (id,bot,texto,origem,canal,criado_em,mudou_em,editada_em,usada_em)
          SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9 WHERE NOT EXISTS (SELECT FROM casa_memorias WHERE bot=$2 AND lower(texto)=lower($3)) RETURNING id`,
          [id, m.bot, m.texto, m.origem, m.canal, m.criado_em, m.mudou_em, m.editada_em, m.usada_em]));
    setTimeout(() => this.excluidas.delete(chave), 30_000).unref();
    return chave;
  }

  async devolverMemoria(chave: string) {
    const devolver = this.excluidas.get(chave);
    this.excluidas.delete(chave);
    return !!devolver && (await devolver()).length === 1;
  }

  async memorias(bot?: string, limite = 200): Promise<Memoria[]> { return (await this.q(`SELECT * FROM casa_memorias WHERE $1::text IS NULL OR bot=$1 OR bot='' ORDER BY mudou_em DESC LIMIT $2`, [bot ?? null, limite])).map(memoria); }
  /** O que entra na cabeça do bot: o que o Joel escreveu sempre, depois o mais novo. O resto continua guardado e volta quando ele procura. */
  async memoriasEmUso(bot: string, limite: number): Promise<Memoria[]> { return (await this.q(`SELECT * FROM casa_memorias WHERE bot=$1 OR bot='' ORDER BY (origem='joel') DESC, mudou_em DESC LIMIT $2`, [bot, limite])).map(memoria); }
  async usouMemorias(ids: string[]): Promise<void> { if (ids.length) await this.q('UPDATE casa_memorias SET mudou_em=now() WHERE id=ANY($1)', [ids]); }
  async memoria(id: string): Promise<Memoria | null> { const r = await this.q('SELECT * FROM casa_memorias WHERE id=$1', [id]); return r[0] ? memoria(r[0]) : null; }
  async mudarMemoria(id: string, texto: string): Promise<boolean> { return (await this.q('UPDATE casa_memorias SET texto=$2, editada_em=now(), mudou_em=now() WHERE id=$1 RETURNING id', [id, texto])).length === 1; }
  /** Com o texto, só apaga se ninguém editou desde a leitura. */
  async esquecer(id: string, texto?: string): Promise<boolean> { return (await this.q('DELETE FROM casa_memorias WHERE id=$1 AND ($2::text IS NULL OR texto=$2) RETURNING id', [id, texto ?? null])).length === 1; }
  /** Uma edição posterior da pessoa já não é a lição que o bot pode retirar. */
  async retirarLicao(id: string, bot: string, texto: string): Promise<boolean> {
    return (await this.q("DELETE FROM casa_memorias WHERE id=$1 AND bot=$2 AND texto=$3 AND origem='bot' RETURNING id", [id, bot, texto])).length === 1;
  }

  // ---------- Documentos ----------

  async criarDoc(d: { titulo: string; corpo: string; autor: string }): Promise<Doc> {
    const r = await this.q('INSERT INTO casa_docs (id, titulo, corpo, autor) VALUES ($1,$2,$3,$4) RETURNING *', [randomUUID(), d.titulo, d.corpo, d.autor]);
    return doc(r[0]!);
  }
  async doc(id: string): Promise<Doc | null> { const r = await this.q('SELECT * FROM casa_docs WHERE id=$1', [id]); return r[0] ? doc(r[0]) : null; }
  /** A prova e a saída precisam ser da mesma leitura do banco. */
  async documentosDoEnsaio(prova: string, saida?: string): Promise<[Doc | null, Doc | null]> {
    const linhas = await this.q('SELECT * FROM casa_docs WHERE id IN ($1, $2)', [prova, saida ?? null]);
    const docs = linhas.map(doc);
    return [docs.find(d => d.id === prova) ?? null, docs.find(d => d.id === saida) ?? null];
  }
  async docPorTitulo(t: string): Promise<Doc | null> { const r = await this.q('SELECT * FROM casa_docs WHERE lower(titulo)=lower($1) AND NOT arquivado ORDER BY mudou_em DESC LIMIT 1', [t]); return r[0] ? doc(r[0]) : null; }
  async docs(arquivados = false): Promise<Doc[]> { return (await this.q('SELECT * FROM casa_docs WHERE arquivado=$1 ORDER BY mudou_em DESC', [arquivados])).map(doc); }
  /** Guarda a versão de antes. null = alguém mudou depois da versão que quem chamou leu. */
  async salvarDoc(id: string, m: { titulo: string; corpo: string; autor: string; versao: number }): Promise<Doc | null> {
    const r = await this.q(`WITH antes AS (SELECT * FROM casa_docs WHERE id=$1 AND versao=$5 FOR UPDATE),
        guarda AS (INSERT INTO casa_docs_versoes (doc, versao, titulo, corpo, autor, criado_em) SELECT id, versao, titulo, corpo, autor, mudou_em FROM antes RETURNING doc)
      UPDATE casa_docs SET titulo=$2, corpo=$3, autor=$4, versao=versao+1, mudou_em=now() WHERE id IN (SELECT doc FROM guarda) RETURNING *`, [id, m.titulo, m.corpo, m.autor, m.versao]);
    return r[0] ? doc(r[0]) : null;
  }
  async versoesDoDoc(id: string): Promise<{ versao: number; titulo: string; corpo: string; autor: string; criadoEm: string }[]> {
    return (await this.q('SELECT * FROM casa_docs_versoes WHERE doc=$1 ORDER BY versao DESC', [id])).map((r) => ({ versao: r.versao, titulo: r.titulo, corpo: r.corpo, autor: r.autor, criadoEm: iso(r.criado_em)! }));
  }
  async arquivarDoc(id: string, arquivado: boolean): Promise<void> { await this.q('UPDATE casa_docs SET arquivado=$2 WHERE id=$1', [id, arquivado]); }

  // ---------- Notas nas peças ----------

  async anotar(n: { bot: string; arquivo: string; autor: string; texto: string; x?: number | null; y?: number | null; segundo?: number | null }): Promise<Nota> {
    const r = await this.q('INSERT INTO casa_notas (id, bot, arquivo, autor, texto, x, y, segundo) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *', [randomUUID(), n.bot, n.arquivo, n.autor, n.texto, n.x ?? null, n.y ?? null, n.segundo ?? null]);
    return nota(r[0]!);
  }
  async notas(bot: string, arquivo: string): Promise<Nota[]> { return (await this.q('SELECT * FROM casa_notas WHERE bot=$1 AND arquivo=$2 ORDER BY criado_em', [bot, arquivo])).map(nota); }
  async notasAbertas(): Promise<Record<string, number>> { return Object.fromEntries((await this.q('SELECT bot, arquivo, count(*)::int AS n FROM casa_notas WHERE NOT resolvida GROUP BY bot, arquivo')).map((r) => [`${r.bot}/${r.arquivo}`, r.n])); }
  async resolverNota(id: string, sim: boolean): Promise<void> { await this.q('UPDATE casa_notas SET resolvida=$2 WHERE id=$1', [id, sim]); }

  // ---------- Aprovações de ferramenta ----------

  async pedirAprovacao(a: { bot: string; ferramenta: string; resumo: string; detalhe: string; tarefaId?: string }): Promise<Aprovacao> {
    // Fora de uma tarefa, grave vazio para não atribuir o pedido por horário a outra rodada.
    const r = await this.q('INSERT INTO casa_aprovacoes (id, bot, ferramenta, resumo, detalhe, tarefa_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *', [randomUUID(), a.bot, a.ferramenta, a.resumo, a.detalhe, a.tarefaId ?? '']);
    return aprovacao(r[0]!);
  }
  async aprovacoes(estado?: EstadoAprovacao, limite = 50): Promise<Aprovacao[]> { return (await this.q('SELECT * FROM casa_aprovacoes WHERE $1::text IS NULL OR estado=$1 ORDER BY criado_em DESC LIMIT $2', [estado ?? null, limite])).map(aprovacao); }
  /** Só decide o que ainda espera. */
  async decidirAprovacao(id: string, estado: 'sim' | 'nao' | 'venceu'): Promise<Aprovacao | null> {
    const r = await this.q(`UPDATE casa_aprovacoes SET estado=$2, decidido_em=now() WHERE id=$1 AND estado='esperando' RETURNING *`, [id, estado]);
    return r[0] ? aprovacao(r[0]) : null;
  }

  // ---------- Gatilhos ----------

  // ---------- O bot principal ----------

  async fontesDasHabilidades(nomes: string[], ate: string) {
    if (!nomes.length) return new Map();
    const rs = await this.q(`WITH ultimas AS MATERIALIZED (
      SELECT DISTINCT ON (alvo) alvo,id,criado_em FROM casa_mudancas
      WHERE tipo IN ('habilidade','habilidade-nova') AND alvo=ANY($1) AND criado_em <= $2
        AND (desfeita_em IS NULL OR desfeita_em > $2) ORDER BY alvo,criado_em DESC
    ) SELECT d.alvo,d.criado_em,m.canal FROM ultimas d LEFT JOIN LATERAL (
      SELECT canal FROM casa_mensagens WHERE meta->'mudancas' @> jsonb_build_array(jsonb_build_object('id',d.id)) LIMIT 1
    ) m ON true`, [nomes, ate]);
    return new Map(rs.map(r => [r.alvo, { canal: r.canal, em: iso(r.criado_em) }]));
  }

  async criarMudanca(m: Omit<Mudanca, 'id' | 'criadoEm' | 'desfeitaEm'>): Promise<Mudanca> { return mudanca((await this.q('INSERT INTO casa_mudancas (id,quem,tipo,alvo,resumo,motivo,antes,depois) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *', [randomUUID(), m.quem, m.tipo, m.alvo, m.resumo, m.motivo, m.antes, m.depois]))[0]!); }
  async mudancas(limite = 50): Promise<Mudanca[]> { return (await this.q('SELECT * FROM casa_mudancas ORDER BY criado_em DESC LIMIT $1', [limite])).map(mudanca); }
  async mudanca(id: string): Promise<Mudanca | null> { const r = await this.q('SELECT * FROM casa_mudancas WHERE id=$1', [id]); return r[0] ? mudanca(r[0]) : null; }
  async desfazerMudanca(id: string): Promise<void> { await this.q('UPDATE casa_mudancas SET desfeita_em=now() WHERE id=$1', [id]); }
  async criarEntrevista(e: { bot: string; vaga: string; canal: string }): Promise<Entrevista> { return entrevista((await this.q('INSERT INTO casa_entrevistas (id,bot,vaga,canal) VALUES ($1,$2,$3,$4) RETURNING *', [randomUUID(), e.bot, e.vaga, e.canal]))[0]!); }
  /** A entrevista em andamento deste bot (a de mais de 3 dias não conta). */
  async entrevistaAberta(bot: string): Promise<Entrevista | null> { const r = await this.q("SELECT * FROM casa_entrevistas WHERE bot=$1 AND fechada_em IS NULL AND criado_em > now() - interval '3 days' ORDER BY criado_em DESC LIMIT 1", [bot]); return r[0] ? entrevista(r[0]) : null; }
  async respondeuEntrevista(id: string): Promise<void> { await this.q('UPDATE casa_entrevistas SET respostas=respostas+1 WHERE id=$1', [id]); }
  async fecharEntrevista(id: string, passou: boolean, motivo: string): Promise<Entrevista | null> { const r = await this.q('UPDATE casa_entrevistas SET passou=$2, motivo=$3, fechada_em=now() WHERE id=$1 RETURNING *', [id, passou, motivo]); return r[0] ? entrevista(r[0]) : null; }
  async entrevistas(bot: string): Promise<Entrevista[]> { return (await this.q('SELECT * FROM casa_entrevistas WHERE bot=$1 ORDER BY criado_em DESC LIMIT 10', [bot])).map(entrevista); }

  async criarGatilho(g: { tipo: 'endereco' | 'bot'; bot: string; nome: string; pedido: string; chave: string }): Promise<Gatilho> {
    const r = await this.q('INSERT INTO casa_gatilhos (id, tipo, bot, nome, pedido, chave) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *', [randomUUID(), g.tipo, g.bot, g.nome, g.pedido, g.chave]);
    return gatilho(r[0]!);
  }
  async gatilhos(): Promise<Gatilho[]> { return (await this.q('SELECT * FROM casa_gatilhos ORDER BY criado_em')).map(gatilho); }
  async ligarGatilho(id: string, ligado: boolean): Promise<void> { await this.q('UPDATE casa_gatilhos SET ligado=$2 WHERE id=$1', [id, ligado]); }
  async apagarGatilho(id: string): Promise<void> { await this.q('DELETE FROM casa_gatilhos WHERE id=$1', [id]); }
  async marcarGatilho(id: string, ultimo: string | null): Promise<void> { await this.q('UPDATE casa_gatilhos SET ultima_vez=now(), ultimo=$2 WHERE id=$1', [id, ultimo]); }

  // ---------- Link do cliente e aparelhos ----------

  async criarLink(l: { titulo: string; pecas: Peca[]; segredo: string; dias: number }): Promise<LinkCliente> {
    const r = await this.q(`INSERT INTO casa_links (id, hash, titulo, pecas, vence_em) VALUES ($1,$2,$3,$4, now() + make_interval(days => $5)) RETURNING *`, [randomUUID(), sha(l.segredo), l.titulo, JSON.stringify(l.pecas), l.dias]);
    return link(r[0]!);
  }
  async linkPorSegredo(segredo: string): Promise<LinkCliente | null> { const r = await this.q('SELECT * FROM casa_links WHERE hash=$1 AND vence_em > now()', [sha(segredo)]); return r[0] ? link(r[0]) : null; }
  async links(): Promise<LinkCliente[]> { return (await this.q('SELECT * FROM casa_links WHERE vence_em > now() ORDER BY criado_em DESC')).map(link); }
  async responderLink(id: string, peca: string, r: { resposta: 'aprovado' | 'ajuste'; texto: string }): Promise<void> {
    await this.q('UPDATE casa_links SET respostas = respostas || $2::jsonb WHERE id=$1', [id, JSON.stringify({ [peca]: { ...r, em: new Date().toISOString() } })]);
  }
  async fecharLink(id: string): Promise<void> { await this.q('DELETE FROM casa_links WHERE id=$1', [id]); }
  async guardarAparelho(inscricao: { endpoint: string }): Promise<void> { await this.q('INSERT INTO casa_aparelhos (id, inscricao) VALUES ($1,$2) ON CONFLICT (id) DO UPDATE SET inscricao=EXCLUDED.inscricao', [sha(inscricao.endpoint), JSON.stringify(inscricao)]); }
  async aparelhos(): Promise<{ id: string; inscricao: any }[]> { return (await this.q('SELECT id, inscricao FROM casa_aparelhos')).map((r) => ({ id: r.id, inscricao: r.inscricao })); }
  async tirarAparelho(id: string): Promise<void> { await this.q('DELETE FROM casa_aparelhos WHERE id=$1', [id]); }

  // ---------- Procurar ----------

  /** As falas que valem a pena achar depois: as dele e as respostas prontas, da mais nova para a mais velha. */
  async falasParaBusca(limite: number): Promise<{ id: string; canalNome: string; autor: string; texto: string; criadoEm: string }[]> {
    return (await this.q(`SELECT m.id, m.autor, m.texto, m.criado_em, c.nome AS canal_nome FROM casa_mensagens m JOIN casa_canais c ON c.id=m.canal WHERE m.estado='feita' AND length(m.texto) > 25 ORDER BY m.seq DESC LIMIT $1`, [limite]))
      .map((r) => ({ id: r.id as string, canalNome: r.canal_nome as string, autor: r.autor as string, texto: r.texto as string, criadoEm: iso(r.criado_em)! }));
  }
  /** Respostas que falharam nos últimos dias e ninguém pediu de novo. */
  async falharam(dias: number): Promise<{ id: string; autor: string; texto: string; pedido: string }[]> {
    return (await this.q(`SELECT m.id, m.autor, m.texto, p.texto AS pedido FROM casa_mensagens m JOIN casa_mensagens p ON p.id = m.meta->>'pedido' WHERE m.estado='falhou' AND m.meta->>'seguiu' IS NULL AND NOT (m.meta ? 'esperaAte') AND m.criado_em > now() - make_interval(days => $1) AND NOT EXISTS (SELECT 1 FROM casa_mensagens d WHERE d.canal=m.canal AND d.autor=m.autor AND d.seq > m.seq AND d.estado='feita') ORDER BY m.seq DESC LIMIT 10`, [dias])) as { id: string; autor: string; texto: string; pedido: string }[];
  }
  /** Entregas em conversas diretas do dono, sem saudações, avisos ou outras rotinas. */
  async entregasDaManha(desde: Date, ate: Date) {
    const linhas = await this.q(`SELECT autor, left(texto, 140) AS trecho FROM casa_mensagens
      WHERE canal LIKE 'bot:%' AND autor <> 'voce' AND estado='feita' AND meta->>'status'='pronto'
        AND meta ? 'pedido' AND mudou_em >= $1 AND mudou_em < $2 AND texto <> ''
      ORDER BY seq DESC LIMIT 6`, [desde.toISOString(), ate.toISOString()]);
    return linhas.map(m => [m.autor, m.trecho]);
  }
  /** O que o dono pediu direto a um bot desde uma data. */
  async pedidosDoDono(desde: string): Promise<{ id: string; texto: string; quando: string; canal: string }[]> {
    return (await this.q(`SELECT id, texto, criado_em, canal FROM casa_mensagens WHERE autor='voce' AND canal LIKE 'bot:%' AND NOT (meta ? 'pessoa') AND criado_em >= $1 ORDER BY seq LIMIT 3000`, [desde])).map((r) => ({ id: r.id as string, texto: r.texto as string, quando: iso(r.criado_em)!, canal: r.canal as string }));
  }

  async procurar(texto: string, limite = 12): Promise<{ mensagens: (MensagemCasa & { canalNome: string })[]; docs: Doc[]; memorias: Memoria[]; tarefas: { id: string; titulo: string; dono: string; estado: string }[] }> {
    const p = `%${texto.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const [m, d, me, t] = await Promise.all([
      this.q('SELECT m.*, c.nome AS canal_nome FROM casa_mensagens m JOIN casa_canais c ON c.id=m.canal WHERE m.texto ILIKE $1 ORDER BY m.seq DESC LIMIT $2', [p, limite]),
      this.q('SELECT * FROM casa_docs WHERE NOT arquivado AND (titulo ILIKE $1 OR corpo ILIKE $1) ORDER BY mudou_em DESC LIMIT $2', [p, limite]),
      this.q('SELECT * FROM casa_memorias WHERE texto ILIKE $1 ORDER BY mudou_em DESC LIMIT $2', [p, limite]),
      this.q(`SELECT id, titulo, dono, estado FROM bots_tarefas WHERE titulo ILIKE $1 AND id NOT LIKE 'conversa-%' ORDER BY atualizado_em DESC LIMIT $2`, [p, limite]),
    ]);
    return { mensagens: m.map((r) => ({ ...mensagem(r), canalNome: r.canal_nome as string })), docs: d.map(doc), memorias: me.map(memoria), tarefas: t as { id: string; titulo: string; dono: string; estado: string }[] };
  }
}
