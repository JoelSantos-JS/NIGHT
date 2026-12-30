// Rotinas por bot (item 1 da lista do DougBot). Cada BOT.md pode ter a seção "# Rotinas", uma linha por rotina:
//   - manha: seg-sex 07:30 | Leia os resultados de ontem e dos últimos 7 dias.
// Toda rotina nasce PAUSADA. Só roda depois que o Joel liga no painel (com o token do painel; frase, voz, tela ou bot
// não ligam). Se a linha mudar (horário, dias ou pedido), o hash muda e ela volta a ficar pausada até um novo sim.
// Rodam só na janela com a trava de execução, uma de cada vez por bot.

import { createHash } from 'node:crypto';
import type pg from 'pg';
import { SemConta, type Conta } from '../agents/contas.ts';
import { abrirPool } from '../memory/banco.ts';
import { DEFAULT_DATABASE_URL, migrate } from '../memory/pg-memory.ts';
import type { Bot } from './registry.ts';
import type { RelatorioDoPedido } from './orquestra.ts';
import type { ScriptsDeRotina } from './scripts-rotina.ts';

export interface Rotina {
  /** "<bot>/<nome>". */
  id: string;
  bot: string;
  nome: string;
  /** Dias da semana (0 = domingo ... 6 = sábado); vazio quando é por dia do mês. */
  dias: number[];
  /** Dia do mês (1 a 28); null quando é por dia da semana. */
  diaDoMes: number | null;
  hora: string;
  /** Como está escrito no BOT.md ("seg-sex", "dia-1"...), para o painel. */
  quando: string;
  pedido: string;
  /** sha256 da linha normalizada: o sim do Joel vale para esta versão. */
  hash: string;
}

export const MAX_ROTINAS_POR_BOT = 8;
export const MAX_PEDIDO_ROTINA = 600;
const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'] as const;
const NOME_RE = /^[a-z][a-z0-9-]{1,30}$/;

const semAcento = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();

/** "seg-sex", "seg,qua,sex", "todo-dia", "sab" ou "dia-1". Devolve um texto de erro quando não entende. */
export function lerQuando(quando: string): { dias: number[]; diaDoMes: number | null } | string {
  const q = semAcento(quando);
  if (q === 'todo-dia' || q === 'todos-os-dias') return { dias: [0, 1, 2, 3, 4, 5, 6], diaDoMes: null };
  const mes = /^dia-(\d{1,2})$/.exec(q);
  if (mes) {
    const d = Number(mes[1]);
    // Até 28: todo mês tem esse dia.
    if (d < 1 || d > 28) return `dia do mês ${d} fora de 1 a 28`;
    return { dias: [], diaDoMes: d };
  }
  const dias = new Set<number>();
  for (const parte of q.split(',').map((p) => p.trim()).filter(Boolean)) {
    const faixa = /^([a-z]{3})-([a-z]{3})$/.exec(parte);
    if (faixa) {
      const a = DIAS.indexOf(faixa[1] as (typeof DIAS)[number]);
      const b = DIAS.indexOf(faixa[2] as (typeof DIAS)[number]);
      if (a < 0 || b < 0) return `faixa de dias "${parte}" inválida; use dom, seg, ter, qua, qui, sex, sab`;
      for (let i = a; ; i = (i + 1) % 7) { dias.add(i); if (i === b) break; }
      continue;
    }
    const i = DIAS.indexOf(parte as (typeof DIAS)[number]);
    if (i < 0) return `dia "${parte}" inválido; use dom, seg, ter, qua, qui, sex, sab, seg-sex, todo-dia ou dia-1`;
    dias.add(i);
  }
  if (!dias.size) return 'faltam os dias';
  return { dias: [...dias].sort((x, y) => x - y), diaDoMes: null };
}

/** Lê o texto da seção "# Rotinas". Erro devolve a linha e o motivo (o registro recusa o bot inteiro). */
export function lerRotinas(bot: string, texto: string | undefined): Rotina[] | string {
  if (!texto?.trim()) return [];
  const out: Rotina[] = [];
  for (const bruta of texto.split(/\r?\n/)) {
    const linha = bruta.trim();
    if (!linha) continue;
    const m = /^-\s*([a-z][a-z0-9-]{1,30}):\s*(\S+)\s+(\d{2}:\d{2})\s*\|\s*(.+)$/.exec(linha);
    if (!m) return `rotina "${linha}" fora do formato "- nome: seg-sex 07:30 | pedido"`;
    const [, nome, quando, hora, pedido] = m as unknown as [string, string, string, string, string];
    if (!NOME_RE.test(nome)) return `nome de rotina "${nome}" inválido`;
    const [h, mi] = hora.split(':').map(Number) as [number, number];
    if (h > 23 || mi > 59) return `hora "${hora}" inválida na rotina ${nome}`;
    const q = lerQuando(quando);
    if (typeof q === 'string') return `rotina ${nome}: ${q}`;
    const p = pedido.trim();
    if (p.length > MAX_PEDIDO_ROTINA) return `o pedido da rotina ${nome} passa de ${MAX_PEDIDO_ROTINA} caracteres`;
    if (out.some((r) => r.nome === nome)) return `a rotina ${nome} aparece duas vezes`;
    const hash = createHash('sha256').update(JSON.stringify([bot, nome, q.dias, q.diaDoMes, hora, p])).digest('hex');
    out.push({ id: `${bot}/${nome}`, bot, nome, dias: q.dias, diaDoMes: q.diaDoMes, hora, quando, pedido: p, hash });
  }
  if (out.length > MAX_ROTINAS_POR_BOT) return `mais de ${MAX_ROTINAS_POR_BOT} rotinas num bot só`;
  return out;
}

/** O último horário marcado da rotina até `agora`, na hora local; null se não houve nos últimos 31 dias. */
export function ultimoHorarioDaRotina(r: Pick<Rotina, 'dias' | 'diaDoMes' | 'hora'>, agora: Date): Date | null {
  const [h, m] = r.hora.split(':').map(Number) as [number, number];
  for (let volta = 0; volta < 32; volta++) {
    const d = new Date(agora);
    d.setDate(d.getDate() - volta);
    d.setHours(h, m, 0, 0);
    if (d > agora) continue;
    if (r.diaDoMes !== null ? d.getDate() === r.diaDoMes : r.dias.includes(d.getDay())) return d;
  }
  return null;
}

// ---------- O que o Joel decidiu ----------

export type EstadoGuardado = 'ligada' | 'pausada';

export interface RegistroDaRotina {
  id: string;
  hash: string;
  estado: EstadoGuardado;
  decididoEm: string;
  ultimaExecucao: string | null;
  ultimoResultado: string | null;
}

export interface RotinaStore {
  todos(): Promise<RegistroDaRotina[]>;
  decidir(id: string, hash: string, estado: EstadoGuardado): Promise<void>;
  marcarExecucao(id: string, quando: string): Promise<void>;
  guardarResultado(id: string, resultado: string): Promise<void>;
}

export class MemoriaRotinaStore implements RotinaStore {
  readonly linhas = new Map<string, RegistroDaRotina>();
  constructor(private readonly agora: () => Date = () => new Date()) {}
  async todos() { return [...this.linhas.values()].map((l) => ({ ...l })); }
  async decidir(id: string, hash: string, estado: EstadoGuardado) {
    const antes = this.linhas.get(id);
    this.linhas.set(id, { id, hash, estado, decididoEm: this.agora().toISOString(), ultimaExecucao: antes?.ultimaExecucao ?? null, ultimoResultado: antes?.ultimoResultado ?? null });
  }
  async marcarExecucao(id: string, quando: string) { const l = this.linhas.get(id); if (l) l.ultimaExecucao = quando; }
  async guardarResultado(id: string, resultado: string) { const l = this.linhas.get(id); if (l) l.ultimoResultado = resultado; }
}

export class PgRotinaStore implements RotinaStore {
  private constructor(private readonly pool: pg.Pool) {}
  static async open(connectionString = process.env.NIGHT_DATABASE_URL ?? DEFAULT_DATABASE_URL): Promise<PgRotinaStore> {
    const pool = abrirPool(connectionString, 2);
    await migrate(pool);
    return new PgRotinaStore(pool);
  }
  async close() { await this.pool.end(); }
  async todos(): Promise<RegistroDaRotina[]> {
    const { rows } = await this.pool.query('SELECT * FROM bots_rotinas ORDER BY id');
    return rows.map((r: Record<string, unknown>) => ({
      id: r.id as string, hash: r.hash as string, estado: r.estado as EstadoGuardado,
      decididoEm: (r.decidido_em as Date).toISOString(),
      ultimaExecucao: r.ultima_execucao ? (r.ultima_execucao as Date).toISOString() : null,
      ultimoResultado: (r.ultimo_resultado as string | null) ?? null,
    }));
  }
  async decidir(id: string, hash: string, estado: EstadoGuardado) {
    await this.pool.query(
      `INSERT INTO bots_rotinas (id, hash, estado, decidido_em) VALUES ($1, $2, $3, now())
       ON CONFLICT (id) DO UPDATE SET hash = EXCLUDED.hash, estado = EXCLUDED.estado, decidido_em = now()`,
      [id, hash, estado],
    );
  }
  async marcarExecucao(id: string, quando: string) { await this.pool.query('UPDATE bots_rotinas SET ultima_execucao = $2 WHERE id = $1', [id, quando]); }
  async guardarResultado(id: string, resultado: string) { await this.pool.query('UPDATE bots_rotinas SET ultimo_resultado = $2 WHERE id = $1', [id, resultado.slice(0, 2000)]); }
}

// ---------- A agenda das rotinas dos bots ----------

export type SituacaoDaRotina = 'ligada' | 'pausada' | 'nova' | 'mudou';

export interface RotinaNoPainel extends Rotina {
  script?: ReturnType<ScriptsDeRotina['resumo']>;
  situacao: SituacaoDaRotina;
  ultimaExecucao: string | null;
  ultimoResultado: string | null;
  /** A última vez não deu certo: o motivo (item 11). Some sozinho quando a rotina volta a rodar bem. */
  problema: string | null;
}

export interface Agendada {
  vence: number;
  ocupada?(): boolean;
  iniciar(): Promise<void>;
}

/** O que a agenda usa para rodar: a orquestra implementa. */
export type Normal = (a?: Agendada, observar?: (r: RelatorioDoPedido) => void) => Promise<string>;
export type ComColeta = (normal: Normal, dados: string | null) => Promise<string>;
export interface QuemRodaRotina {
  bots(): Bot[];
  rodando(): string[];
  /** Roda o pedido e devolve a mensagem do fim (com o que os outros bots fizeram). */
  rodarRotina(bot: string, pedido: string, rotina?: string, agendada?: Agendada, coletar?: ComColeta): Promise<string>;
}

/** O resultado gravado conta um problema? Devolve o texto dele; senão null. */
export function problemaDaRotina(resultado: string | null): string | null {
  if (!resultado) return null;
  return /^não rodou: |^A rotina \S+ do bot \S+ falhou: |^O bot \S+ (não terminou|ficou bloqueado|não conseguiu)/.test(resultado) ? resultado : null;
}

/** Mesmo problema = mesmo texto sem os números (hora, tokens, linha). */
const chaveDoProblema = (p: string | null) => p && p.replace(/\d+/g, '#').slice(0, 200);

const corta = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 3)}...` : s);

/** O texto que o bot recebe: a rotina roda sem o Joel olhando, então nada que gaste, publique ou saia. */
export function pedidoDaRotina(r: Rotina): string {
  return [
    `Rotina "${r.nome}" (${r.quando} ${r.hora}), rodando sozinha, sem o Joel olhando.`,
    'Nesta rodada: não gaste dinheiro, não publique, não mande nada para fora do DarkLune e não mude nada em conta externa. O que precisar do Joel vira pergunta no fim (Status: perguntar).',
    'Nunca invente número: o que não deu para ler, diga que não leu e por quê.',
    `Pedido da rotina:\n${r.pedido}`,
  ].join('\n');
}

const PAUSA_GERAL = '_pausa';
const SEM_CONTA = 'não rodou: Conta de IA indisponível. Vou tentar de novo no próximo minuto.';
const SEM_LEITURA = new Error('não rodou: Não consegui conferir o teto diário. Vou tentar de novo no próximo minuto.');
class TetoAtingido extends Error {}

async function conferirTeto(teto: () => Promise<string | null>) {
  const motivo = await teto().catch(() => { throw SEM_LEITURA; });
  if (motivo) throw new TetoAtingido(motivo);
}

export class AgendaDosBots {
  private timer: NodeJS.Timeout | null = null;
  private examinando = false;
  private pendentes = new Set<string>();
  private usandoTeto?: Promise<void>;

  constructor(
    private readonly quem: QuemRodaRotina,
    private readonly store: RotinaStore,
    private readonly o: {
      agora?: () => Date;
      contas?: () => Promise<Pick<Conta, 'ia' | 'ligada' | 'estado'>[]>;
      unica?: () => boolean;
      scripts?: ScriptsDeRotina;
      aoTerminar?: (r: Rotina, texto: string) => void;
      /** Teto de gasto (lista do DougBot, item 9): devolve o motivo para não rodar agora, ou null. Só para rotina. */
      teto?: () => Promise<string | null>;
    } = {},
  ) {}

  /** Pausa geral de todas as rotinas (botão do painel), guardada no banco como a linha "_pausa". */
  async pausadaTudo(): Promise<boolean> {
    return (await this.store.todos()).some((g) => g.id === PAUSA_GERAL && g.estado === 'pausada');
  }

  async pausarTudo(pausar: boolean): Promise<string> {
    await this.store.decidir(PAUSA_GERAL, '-', pausar ? 'pausada' : 'ligada');
    return pausar ? 'Pausei todas as rotinas dos bots. Nenhuma roda até você voltar no painel.' : 'As rotinas ligadas voltam a rodar no próximo horário de cada uma.';
  }

  private agora() { return this.o.agora?.() ?? new Date(); }

  rotinas(): Rotina[] {
    const out: Rotina[] = [];
    for (const b of this.quem.bots()) {
      const r = lerRotinas(b.nome, b.secoes.Rotinas);
      if (Array.isArray(r)) out.push(...r);
    }
    return out;
  }

  /** Para o painel: cada rotina com a situação (ligada só se o sim foi para esta versão da linha). */
  async listar(): Promise<RotinaNoPainel[]> {
    const guardadas = new Map((await this.store.todos()).map((g) => [g.id, g]));
    return this.rotinas().map((r) => {
      const g = guardadas.get(r.id);
      const situacao: SituacaoDaRotina = !g ? 'nova' : g.hash !== r.hash ? 'mudou' : g.estado;
      const script = this.o.scripts?.resumo(r, this.quem.bots().find(b => b.nome === r.bot)!);
      return { ...r, situacao, ...(script ? { script } : {}), ultimaExecucao: g?.ultimaExecucao ?? null, ultimoResultado: g?.ultimoResultado ?? null, problema: problemaDaRotina(g?.ultimoResultado ?? null) };
    });
  }

  /** Só pelo painel (token): liga ou pausa a versão atual da rotina. */
  async decidir(id: string, acao: 'ligar' | 'pausar'): Promise<string> {
    const r = this.rotinas().find((x) => x.id === id);
    if (!r) return `Não achei a rotina ${id}.`;
    await this.store.decidir(r.id, r.hash, acao === 'ligar' ? 'ligada' : 'pausada');
    return acao === 'ligar'
      ? `Rotina ${r.nome} do bot ${r.bot} ligada: roda ${r.quando} às ${r.hora}, a partir do próximo horário.`
      : `Rotina ${r.nome} do bot ${r.bot} pausada.`;
  }

  /** As ligadas cujo horário passou depois da última vez (ou do sim, para não rodar um horário de antes do sim). */
  async devidas(agora = this.agora()): Promise<Rotina[]> {
    const out: Rotina[] = [];
    for (const r of await this.listar()) {
      if (r.situacao !== 'ligada') continue;
      const marcado = ultimoHorarioDaRotina(r, agora);
      if (!marcado) continue;
      const g = (await this.store.todos()).find((x) => x.id === r.id)!;
      const base = Math.max(Date.parse(g.decididoEm), g.ultimaExecucao ? Date.parse(g.ultimaExecucao) : 0);
      if (marcado.getTime() > base) out.push(r);
    }
    return out;
  }

  async voltarAoNormal(id: string) {
    const r = this.rotinas().find(x => x.id === id);
    if (!r || !this.o.scripts) return 'Rotina indisponível.';
    await this.o.scripts.desligar(r, this.quem.bots().find(b => b.nome === r.bot)!);
    return 'A rotina voltou ao jeito normal.';
  }

  private rodar(r: Rotina, a?: Agendada) {
    const { scripts } = this.o;
    const pedido = pedidoDaRotina(r);
    if (!scripts) return this.quem.rodarRotina(r.bot, pedido, r.nome, a);
    const b = this.quem.bots().find(x => x.nome === r.bot)!;
    const conferir = async () => {
      if (this.o.teto) await conferirTeto(this.o.teto);
      if (await this.pausadaTudo() || (a && !(await this.listar()).some(x => x.id === r.id && x.hash === r.hash && x.situacao === 'ligada'))) throw Error();
    };
    const avisar = () => {
      try { this.o.aoTerminar?.(r, 'Script ligado na rotina ' + r.id + '.'); } catch { /* aviso */ }
    };
    return this.quem.rodarRotina(r.bot, pedido, r.nome, a, (normal, dados) => scripts.rodar(r, b, normal, a, conferir, avisar, dados));
  }

  /** O Joel mandou rodar agora, pelo painel: vale mesmo pausada, e não conta como o horário dela. */
  async rodarJa(id: string): Promise<{ texto: string; depois?: Promise<void> }> {
    const r = this.rotinas().find((x) => x.id === id);
    if (!r) return { texto: `Não achei a rotina ${id}.` };
    if (this.pendentes.has(r.bot) || this.quem.rodando().includes(r.bot)) return { texto: `O bot ${r.bot} está em outro pedido. Tente quando ele terminar.` };
    this.pendentes.add(r.bot);
    const depois = this.rodar(r).catch((err: Error) => `A rotina ${r.nome} do bot ${r.bot} falhou: ${err.message}`)
      .then((texto) => this.terminar(r, corta(texto, 2000), `Rotina ${r.nome} (${r.bot}): ${texto}`, true))
      .finally(() => { this.pendentes.delete(r.bot); });
    return { texto: `O bot ${r.bot} começou a rotina ${r.nome}.`, depois };
  }

  /** A trava cobre só a leitura e o despacho. O relógio pode chamar outra volta enquanto falta saldo. */
  async tick(): Promise<string[]> {
    if (this.examinando) return [];
    this.examinando = true;
    try {
      if (await this.pausadaTudo()) return [];
      const agora = this.agora();
      // Mesmo que uma rotina termine durante a leitura, não despache de novo o horário já em curso.
      const ocupados = new Set(this.pendentes);
      const devidas = (await this.devidas(agora)).filter(r => !ocupados.has(r.bot));
      const grupos = new Set(devidas.map(r => r.bot));
      return Promise.all([...grupos].map(bot => this.rodarDevidas(bot, devidas.filter(r => r.bot === bot), agora)))
        .then(grupos => grupos.flat());
    } finally { this.examinando = false; }
  }

  private async contasProntas(bot: string) {
    if (!this.o.contas) return true;
    const ficha = this.quem.bots().find(b => b.nome === bot);
    if (ficha?.provedor) return true;
    const contas = await this.o.contas().catch(() => null);
    const ligadas = contas?.filter(c => c.ligada);
    const motor = ficha?.auto || ficha?.comanda ? 'codex' : ficha?.motor;
    return ligadas?.some(c => c.estado === 'pronto') && !ligadas.some(c => c.ia === motor && c.estado === 'erro');
  }

  private async rodarDevidas(bot: string, rotinas: Rotina[], agora: Date) {
    this.pendentes.add(bot);
    const feitas: string[] = [];
    const resultados = new Map<string, string>();
    try {
      for (const r of rotinas) {
        if (this.quem.rodando().includes(r.bot)) continue;
        const avisar = (aviso: string) => this.terminar(r, aviso, `Rotina ${r.nome} (${bot}) ${aviso}`);
        const semIA = this.o.scripts?.resumo(r, this.quem.bots().find(b => b.nome === bot)!)?.semIA;
        if (!semIA && !await this.contasProntas(bot)) {
          await avisar(SEM_CONTA);
          continue;
        }
        const unica = this.o.unica?.();
        const horario = ultimoHorarioDaRotina(r, agora)!;
        // A vigia do Tráfego usa outra fonte (leitura-trafego.ts).
        const chave = JSON.stringify([r.bot, r.pedido, horario, r.bot === 'trafego' && r.nome === 'vigia']);
        const igual = unica ? resultados.get(chave) : undefined;
        if (igual !== undefined) {
          await this.store.marcarExecucao(r.id, agora.toISOString());
          await this.store.guardarResultado(r.id, igual);
          feitas.push(r.id);
          continue;
        }
        // O pedido perde a vez quando chega o próximo horário, inclusive depois de um fim de semana.
        if (r.diaDoMes) horario.setMonth(horario.getMonth() + 1);
        else do { horario.setDate(horario.getDate() + 1); } while (!r.dias.includes(horario.getDay()));
        const vence = horario.getTime();
        if (vence <= this.agora().getTime()) {
          await this.store.marcarExecucao(r.id, agora.toISOString());
          await this.terminar(r, 'não rodou: O prazo da rotina passou.', 'O prazo da rotina passou.');
          feitas.push(r.id);
          continue;
        }
        // Se o programa fechar na fila, o horário ainda está devido no banco.
        let marcou = false;
        const marcar = async () => {
          if (!marcou) await this.store.marcarExecucao(r.id, agora.toISOString());
          marcou = true;
        };
        let liberar: (() => void) | undefined;
        let texto: string;
        try {
          const antes = this.o.teto;
          if (antes) await conferirTeto(antes);
          if (this.quem.rodando().includes(bot)) continue;
          const ocupada = () => !!this.usandoTeto && !liberar;
          const iniciar = async () => {
            if (marcou) return;
            // Só disputa o teto depois de obter saldo. A próxima lê o gasto desta rotina inteira.
            const teto = this.o.teto;
            if (teto) {
              while (this.usandoTeto) await this.usandoTeto;
              this.usandoTeto = new Promise<void>(fim => { liberar = fim; });
              await conferirTeto(teto);
            }
            if (await this.pausadaTudo() || !(await this.devidas()).some(x => x.id === r.id && x.hash === r.hash))
              throw new Error('A rotina mudou ou foi pausada.');
            await marcar();
          };
          texto = await this.rodar(r, { vence, iniciar, ocupada });
        } catch (err) {
          if (!marcou && (err instanceof SemConta || err === SEM_LEITURA)) {
            await avisar(err === SEM_LEITURA ? SEM_LEITURA.message : SEM_CONTA);
            continue;
          }
          if (err instanceof TetoAtingido) {
            await marcar();
            await avisar(`não rodou: ${err.message}`);
            feitas.push(r.id);
            continue;
          }
          texto = `A rotina ${r.nome} do bot ${r.bot} falhou: ${(err as Error).message}`;
        } finally {
          if (liberar) { this.usandoTeto = undefined; liberar(); }
        }
        await marcar();
        resultados.set(chave, corta(texto, 2000));
        await this.terminar(r, corta(texto, 2000), `Rotina ${r.nome} (${r.bot}): ${texto}`);
        feitas.push(r.id);
      }
    } finally {
      this.pendentes.delete(bot);
    }
    return feitas;
  }

  /** Guarda o resultado e avisa. O mesmo problema de novo não avisa outra vez: fica no painel até passar. */
  private async terminar(r: Rotina, resultado: string, aviso: string, sempre = false): Promise<void> {
    const antes = problemaDaRotina((await this.store.todos().catch(() => [])).find((g) => g.id === r.id)?.ultimoResultado ?? null);
    const agora = problemaDaRotina(resultado);
    await this.store.guardarResultado(r.id, resultado).catch(() => undefined);
    if (!sempre && agora && chaveDoProblema(agora) === chaveDoProblema(antes)) return;
    try { this.o.aoTerminar?.(r, antes && !agora ? `${aviso} (o problema da vez anterior passou)` : aviso); } catch { /* quem ouve não derruba a agenda */ }
  }

  iniciar(intervaloMs = 60_000): void {
    if (this.timer) return;
    this.timer = setInterval(() => { void this.tick(); }, intervaloMs);
    this.timer.unref();
    void this.tick();
  }

  parar(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
