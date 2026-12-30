import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Conta, Contas } from './contas.ts';
import { TokensDoClaude, somarDias } from './tokens-claude.ts';

export interface ConsumoDaConta {
  id: string;
  servico: string;
  nome: string;
  conta: string | null;
  plano: string | null;
  janelas: {
    nome: 'sessao' | 'semana' | 'outra';
    rotulo?: string;
    minutos: number | null;
    usado: number;
    volta: string | null;
  }[];
  tokens: {
    hoje: number;
    semana: number;
    mes: number;
    contando?: boolean;
    semTotais?: boolean;
    onde: 'conta' | 'computador';
  } | null;
  extra: { usado: number; limite: number | null; moeda: string } | null;
  saldo: { valor: number; moeda: string } | null;
  creditos: { usado: number; limite: number; volta: string | null } | null;
  erro: string | null;
  em: string;
}

export interface OutraConta {
  id: string;
  nome: string;
  host: string;
  chave: string;
}

export interface OpcoesConsumo {
  contas: Pick<Contas, 'listar' | 'processo' | 'pasta'>;
  dados: string;
  outras?: () => OutraConta[];
  fetch?: typeof globalThis.fetch;
  agora?: () => number;
}

type Dados = Pick<ConsumoDaConta, 'plano' | 'janelas' | 'tokens' | 'extra' | 'saldo' | 'creditos' | 'erro'>;
type Janela = ConsumoDaConta['janelas'][number];
type Objeto = Record<string, unknown>;

const CACHE = 60_000;
const DIA = 86_400_000;
const FUNDO = 92;

/** Libera 1/7 por dia da semana do provedor. A sobra de ontem continua disponível. */
export function reservar(janelas: Janela[], agora: number, modelo?: string) {
  let ate = 0, limite = 0;
  for (const j of janelas) {
    const fim = Date.parse(j.volta ?? '');
    if (!(fim > agora) || (j.minutos && fim - agora > j.minutos * 60_000 + 60_000) ||
      (j.rotulo && !modelo?.toLowerCase().includes(j.rotulo.toLowerCase()))) continue;
    if (j.usado >= 100) limite = Math.max(limite, fim);
    if (j.nome === 'sessao' && j.usado >= FUNDO) ate = Math.max(ate, fim);
    if (j.nome === 'semana') {
      const dias = Math.min(7, Math.floor(j.usado * 7 / FUNDO));
      const libera = fim - (7 - dias) * DIA;
      if (dias && libera > agora) ate = Math.max(ate, libera);
    }
  }
  return { ate: Math.max(ate, limite), limite };
}
const PRAZO = 20_000;
const FALHA = 'Não consegui consultar o consumo. Tente de novo.';
const DEMORA = 'A conta demorou a responder. Tente de novo.';
const ATUALIZE = 'Atualize o Claude Code para ver o consumo.';
const SEM_DADOS = 'O serviço não informou o consumo.';
const ENDERECOS = new Map([
  ['deepseek', 'https://api.deepseek.com/user/balance'],
  ['elevenlabs', 'https://api.elevenlabs.io/v1/user/subscription'],
  ['openrouter', 'https://openrouter.ai/api/v1/credits'],
]);

const objeto = (v: unknown): Objeto =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Objeto : {};

const numero = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

const natural = (v: unknown): number | null =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null;

const decimal = (v: unknown): number | null =>
  typeof v === 'string' && /^-?\d{1,16}(?:\.\d{1,16})?$/.test(v) ? numero(Number(v)) : numero(v);

const plano = (v: unknown): string | null =>
  typeof v === 'string' && /^[\p{L}\d _+-]{1,48}$/u.test(v) ? v.trim() || null : null;

const moeda = (v: unknown): string | null =>
  typeof v === 'string' && /^[A-Z]{3}$/.test(v) ? v : null;

const vazio = (erro: string | null = null): Dados => ({
  plano: null, janelas: [], tokens: null, extra: null, saldo: null, creditos: null, erro,
});

function data(v: unknown): string | null {
  const ms = typeof v === 'number' && Number.isSafeInteger(v)
    ? v * 1000
    : typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(v)
      ? Date.parse(v) : NaN;
  return Number.isFinite(ms) && Math.abs(ms) <= 8.64e15 ? new Date(ms).toISOString() : null;
}

function janela(
  minutos: number | null, percentual: unknown, reset: unknown, agora: number, rotulo?: string,
): Janela | null {
  const n = numero(percentual);
  if (n === null) return null;
  const volta = data(reset);
  const passou = volta !== null && Date.parse(volta) <= agora;
  return {
    nome: minutos === 300 ? 'sessao' : minutos === 10080 ? 'semana' : 'outra',
    ...(rotulo ? { rotulo } : {}),
    minutos, usado: passou ? 0 : Math.min(100, Math.max(0, n)),
    volta: passou ? null : volta,
  };
}

function dinheiro(v: unknown): { valor: number; moeda: string } | null {
  const d = objeto(v);
  const n = natural(d.amount_minor);
  const exp = natural(d.exponent);
  const m = moeda(d.currency);
  if (n === null || exp === null || exp > 12 || !m) return null;
  return { valor: n / 10 ** exp, moeda: m };
}

export function lerClaude(v: unknown, agora = Date.now()): Dados {
  const raiz = objeto(v);
  const r = raiz.type === 'control_response' ? objeto(raiz.response) : raiz;
  if (r.subtype === 'error') return vazio(ATUALIZE);
  const corpo = r.subtype === 'success' ? objeto(r.response) : r;
  const limites = objeto(corpo.rate_limits);
  const d = vazio();
  d.plano = plano(corpo.subscription_type);

  const lista = Array.isArray(limites.limits) ? limites.limits.map(objeto) : [];
  const principais = [
    ['five_hour', 'session', 300],
    ['seven_day', 'weekly_all', 10080],
  ] as const;

  for (const [campo, tipo, minutos] of principais) {
    const direto = objeto(limites[campo]);
    const outro = lista.find((l) => l.kind === tipo && l.scope == null);
    const usado = numero(direto.utilization_precise) ?? numero(direto.utilization) ?? numero(outro?.percent);
    const j = janela(minutos, usado, direto.resets_at ?? outro?.resets_at, agora);
    if (j) d.janelas.push(j);
  }

  for (const [campo, rotulo] of [['seven_day_opus', 'Opus'], ['seven_day_sonnet', 'Sonnet']] as const) {
    const l = objeto(limites[campo]);
    const j = janela(10080, numero(l.utilization_precise) ?? l.utilization, l.resets_at, agora, rotulo);
    if (j) d.janelas.push(j);
  }

  const extra = objeto(limites.spend);
  const usado = dinheiro(extra.used);
  const teto = dinheiro(extra.limit);
  if (extra.enabled !== false && usado) {
    d.extra = {
      usado: usado.valor, moeda: usado.moeda,
      limite: teto?.moeda === usado.moeda ? teto.valor : null,
    };
  }
  if (!d.janelas.length && !d.extra) d.erro = SEM_DADOS;
  return d;
}

function resultado(v: unknown): Objeto {
  const r = objeto(v);
  return 'result' in r ? objeto(r.result) : r;
}

export function lerCodex(limites: unknown, uso: unknown = null, agora = Date.now()): Dados {
  const r = resultado(limites);
  const l = objeto(r.rateLimits ?? objeto(r.rateLimitsByLimitId).codex);
  const d = vazio();
  d.plano = plano(l.planType);

  for (const campo of ['primary', 'secondary']) {
    const x = objeto(l[campo]);
    const minutos = natural(x.windowDurationMins);
    const j = janela(minutos || null, x.usedPercent, x.resetsAt, agora);
    if (j) d.janelas.push(j);
  }

  const buckets = resultado(uso).dailyUsageBuckets;
  if (Array.isArray(buckets)) {
    const dias: Record<string, number> = Object.create(null);
    let validos = 0;
    for (const item of buckets) {
      const b = objeto(item);
      const n = natural(b.tokens);
      if (typeof b.startDate !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(b.startDate) || n === null) continue;
      dias[b.startDate] = (dias[b.startDate] ?? 0) + n;
      validos++;
    }
    if (!buckets.length || validos) d.tokens = { ...somarDias(dias, agora), onde: 'conta' };
  }

  if (!d.janelas.length) d.erro = SEM_DADOS;
  return d;
}

/** Só os campos do cartão. Nunca repasse a resposta da conta ao painel. */
export function lerConsumoVoz(v: unknown, agora: number) {
  const r = objeto(v), l = objeto(r.rate_limit);
  const d = vazio();
  d.plano = plano(r.plan_type);
  for (const campo of ['primary_window', 'secondary_window']) {
    const x = objeto(l[campo]);
    const segundos = natural(x.limit_window_seconds), usado = numero(x.used_percent);
    if (!segundos || ![18000, 604800].includes(segundos) || usado === null || usado < 0 || usado > 100) continue;
    const reset = natural(x.reset_at);
    if (reset !== null && reset * 1000 <= agora) continue;
    const j = janela(segundos / 60, usado, reset && reset * 1000 <= agora + segundos * 1000 + 60000 ? reset : null, agora);
    if (j) d.janelas.push(j);
  }
  if (!d.janelas.length) d.erro = SEM_DADOS;
  const cheias = d.janelas.filter(j => j.usado === 100);
  const limite = cheias.length || l.limit_reached === true || l.allowed === false ? true
    : l.allowed === true && l.limit_reached === false ? false : null;
  const volta = cheias.length && cheias.every(j => j.volta) ? cheias.map(j => j.volta!).sort().at(-1)! : null;
  return { id: 'chatgpt-voz', servico: 'chatgpt', nome: 'ChatGPT', conta: null, ...d,
    em: new Date(agora).toISOString(), limite, volta };
}

export function lerOutro(id: string, v: unknown, agora = Date.now()): Dados {
  const r = objeto(v);
  const d = vazio();

  if (id === 'deepseek') {
    for (const item of Array.isArray(r.balance_infos) ? r.balance_infos : []) {
      const b = objeto(item);
      const valor = decimal(b.total_balance);
      const m = moeda(b.currency);
      if (valor === null || !m) continue;
      if (!d.saldo || m === 'USD') d.saldo = { valor, moeda: m };
      if (m === 'USD') break;
    }
  } else if (id === 'elevenlabs') {
    d.plano = plano(r.tier);
    const usado = natural(r.character_count);
    const limite = natural(r.character_limit);
    const volta = data(r.next_character_count_reset_unix);
    const passou = volta !== null && Date.parse(volta) <= agora;
    if (usado !== null && limite !== null) {
      d.creditos = { usado: passou ? 0 : usado, limite, volta: passou ? null : volta };
    }
  } else if (id === 'openrouter') {
    const x = objeto(r.data);
    const total = decimal(x.total_credits);
    const gasto = decimal(x.total_usage);
    if (total !== null && gasto !== null && total >= 0 && gasto >= 0) {
      d.saldo = { valor: total - gasto, moeda: 'USD' };
    }
  }

  if (!d.saldo && !d.creditos) d.erro = SEM_DADOS;
  return d;
}

function conferirHost(host: string, destino: string): boolean {
  try {
    if (!host || /[\s\\]/.test(host)) return false;
    const u = new URL(host.includes('://') ? host : `https://${host}`);
    const oficial = new URL(destino);
    return u.protocol === 'https:' && u.host === oficial.host && !u.username && !u.password;
  } catch { return false; }
}

async function consultarOutra(c: OutraConta, pedir: typeof globalThis.fetch, agora: () => number): Promise<Dados> {
  const destino = ENDERECOS.get(c.id);
  if (!destino) return vazio('Ainda não dá para consultar o consumo deste serviço.');
  if (!conferirHost(c.host, destino)) return vazio('Confira o endereço do serviço em Ajustes.');
  if (!c.chave || /[\r\n]/.test(c.chave)) return vazio('Confira a chave em Ajustes.');

  const controle = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const prazo = new Promise<Dados>((ok) => {
    timer = setTimeout(() => { controle.abort(); ok(vazio(DEMORA)); }, 15_000);
  });

  const ler = async (): Promise<Dados> => {
    const headers: Record<string, string> = c.id === 'elevenlabs'
      ? { 'xi-api-key': c.chave } : { Authorization: `Bearer ${c.chave}` };
    const r = await pedir(destino, { method: 'GET', headers, redirect: 'error', signal: controle.signal });
    if (!r.ok) {
      if (r.body) void r.body.cancel().catch(() => {});
      if (r.status === 401 || r.status === 403) {
        return vazio(c.id === 'elevenlabs'
          ? 'Confira se a chave pode ler os dados da conta.'
          : 'Confira a chave em Ajustes.');
      }
      return vazio(FALHA);
    }
    return lerOutro(c.id, await r.json(), agora());
  };

  try { return await Promise.race([ler(), prazo]); }
  catch { return vazio(controle.signal.aborted ? DEMORA : FALHA); }
  finally { clearTimeout(timer); }
}

function conversar(
  filho: ChildProcessWithoutNullStreams, ia: Conta['ia'], agora: () => number, prazo: number,
): Promise<Dados> {
  return new Promise((ok) => {
    let fim = false;
    let resto = '';
    let iniciou = false;
    let recebeuLimites = false;
    let recebeuUso = false;
    let limites: unknown;
    let uso: unknown;

    const parcial = (erro: string): Dados => {
      if (ia === 'codex' && (recebeuLimites || recebeuUso)) {
        const d = lerCodex(limites, uso, agora());
        if (d.janelas.length || d.tokens) return d;
      }
      return vazio(erro);
    };

    const terminar = (dados: Dados) => {
      if (fim) return;
      fim = true;
      clearTimeout(timer);
      resto = '';
      ok(dados);
    };

    const falhar = () => { if (!fim) terminar(parcial(FALHA)); };
    const timer = setTimeout(() => terminar(parcial(DEMORA)), Math.max(1, prazo));

    const enviar = (pedido: unknown) => {
      if (fim) return;
      try { filho.stdin.write(`${JSON.stringify(pedido)}\n`); }
      catch { falhar(); }
    };

    const linha = (texto: string) => {
      if (fim || !texto.trim()) return;
      let r: Objeto;
      try { r = objeto(JSON.parse(texto)); } catch { return; }

      if (ia === 'claude') {
        const resposta = objeto(r.response);
        if (r.type !== 'control_response' || resposta.request_id !== '2') return;
        if (resposta.subtype === 'success' || resposta.subtype === 'error') {
          terminar(lerClaude(r, agora()));
        }
        return;
      }

      if (r.id === 1 && !iniciou) {
        if (r.error != null || !('result' in r)) { falhar(); return; }
        iniciou = true;
        enviar({ method: 'initialized' });
        enviar({ id: 2, method: 'account/rateLimits/read' });
        enviar({ id: 3, method: 'account/usage/read' });
        return;
      }

      if (!iniciou || (!('result' in r) && !('error' in r))) return;
      if (r.id === 2) { recebeuLimites = true; limites = r.result; }
      if (r.id === 3) { recebeuUso = true; uso = r.result; }
      if (recebeuLimites && recebeuUso) terminar(lerCodex(limites, uso, agora()));
    };

    filho.on('error', falhar);
    filho.stdin.on('error', falhar);
    filho.stdout.on('error', falhar);
    filho.stderr.on('error', falhar);
    filho.stderr.resume();
    filho.stdout.setEncoding('utf8');

    filho.stdout.on('data', (parte: string) => {
      if (fim) return;
      resto += parte;
      let i: number;
      while (!fim && (i = resto.indexOf('\n')) !== -1) {
        const trecho = resto.slice(0, i);
        resto = resto.slice(i + 1);
        if (trecho.length > 16_777_216) { falhar(); return; }
        linha(trecho);
      }
      if (resto.length > 16_777_216) falhar();
    });

    filho.once('close', () => {
      if (fim) return;
      if (resto) linha(resto);
      falhar();
    });

    if (ia === 'claude') {
      enviar({ type: 'control_request', request_id: '2', request: { subtype: 'get_usage' } });
    } else {
      enviar({ id: 1, method: 'initialize', params: { clientInfo: { name: 'darklune', version: '0.1.0' } } });
    }
  });
}

async function emParalelo<T>(tarefas: (() => Promise<T>)[]): Promise<T[]> {
  const saida: T[] = new Array(tarefas.length);
  let proxima = 0;
  const trabalhar = async () => {
    while (proxima < tarefas.length) {
      const i = proxima++;
      saida[i] = await tarefas[i]!();
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, tarefas.length) }, trabalhar));
  return saida;
}

export class Consumo {
  private readonly o: OpcoesConsumo;
  private readonly agora: () => number;
  private readonly pedir: typeof globalThis.fetch;
  private readonly tokens: TokensDoClaude;
  private cache: { em: number; lista: ConsumoDaConta[] } | null = null;
  private lendo: Promise<ConsumoDaConta[]> | null = null;
  private recentes = new Map<string, ConsumoDaConta>();
  private validas = new Map<string, ConsumoDaConta>();
  private consultas = new Map<string, Promise<ConsumoDaConta>>();

  constructor(o: OpcoesConsumo) {
    this.o = o;
    this.agora = o.agora ?? Date.now;
    this.pedir = o.fetch ?? globalThis.fetch;
    this.tokens = new TokensDoClaude(o.dados, this.agora);
  }

  private janelas(id: string, modelo?: string) {
    return this.cache?.lista.find(c => c.id === id)?.janelas.filter(j =>
      (!modelo || !j.rotulo || modelo.toLowerCase().includes(j.rotulo.toLowerCase())));
  }

  // Não abre a CLI. Se várias janelas estão esgotadas, vale a última a renovar.
  volta(id: string, modelo?: string): number | null {
    const fins = this.janelas(id, modelo)?.filter(j => j.usado >= 100)
      .map(j => j.volta ? Date.parse(j.volta) : Infinity);
    const fim = Math.max(...(fins ?? []));
    return fim > this.agora() ? fim : null;
  }

  usado(id: string, modelo?: string): number | undefined {
    const janelas = this.janelas(id, modelo);
    if (janelas?.length) return Math.max(...janelas.map((j) => j.volta && Date.parse(j.volta) <= this.agora() ? 0 : j.usado));
  }

  /** Só a conta escolhida, mesmo com Gasto fechado. Compartilha leituras simultâneas. */
  async reserva(c: Conta, modelo?: string) {
    const agora = this.agora();
    const gasto = this.cache?.lista.find(x => x.id === c.id);
    let d = this.recentes.get(c.id);
    if (gasto && (!d || gasto.em > d.em)) d = gasto;
    if (!d || agora < Date.parse(d.em) || agora - Date.parse(d.em) >= CACHE ||
        d.janelas.some(j => j.volta && Date.parse(j.volta) <= agora)) {
      let lendo = this.consultas.get(c.id);
      if (!lendo) {
        lendo = this.cli(c).finally(() => this.consultas.delete(c.id));
        this.consultas.set(c.id, lendo);
      }
      d = await lendo;
      this.recentes.set(c.id, d);
      this.guardarLeitura(d);
    }
    return reservar(d.janelas, this.agora(), modelo);
  }

  /** Compartilha a leitura da reserva. A prévia não bloqueia o envio. */
  async previa(c: Conta) {
    await this.reserva(c);
    return this.leituras().filter(x => x.id === c.id);
  }

  // O prazo para consultar de novo não apaga a última estimativa do ranking.
  private guardarLeitura(c: ConsumoDaConta) {
    if (c.janelas.length && (this.validas.get(c.id)?.em ?? '') <= c.em) this.validas.set(c.id, c);
  }
  leituras() { return [...this.validas.values()]; }

  /** Mesmas janelas de Gasto, sem abrir as outras contas e serviços ao iniciar uma obra. */
  async usoDaObra(contas: Conta[]) {
    const agora = this.agora();
    const pares = await emParalelo(contas.map(c => async () => {
      const recente = this.cache && agora - this.cache.em < CACHE ? this.cache.lista.find(x => x.id === c.id) : null;
      const dados = recente?.janelas.length ? recente : await this.cli(c);
      const ativas = dados.janelas.filter(j => !j.volta || Date.parse(j.volta) > agora);
      const usado = ativas.length ? Math.max(...ativas.map(j => j.usado)) : this.usado(c.id);
      const fim = Math.max(0, ...ativas.filter(j => j.usado >= 100 && j.volta).map(j => Date.parse(j.volta!)));
      return [c.id, { usado, limiteAte: fim ? new Date(fim).toISOString() : c.limiteAte }] as const;
    }));
    return new Map(pares);
  }

  ver(forcar = false): Promise<ConsumoDaConta[]> {
    if (this.lendo) return this.lendo;
    const agora = this.agora();
    if (!forcar && this.cache && agora >= this.cache.em && agora - this.cache.em < CACHE) {
      const renovou = this.cache.lista.some((c) =>
        c.janelas.some((j) => j.volta && Date.parse(j.volta) <= agora)
        || (c.creditos?.volta && Date.parse(c.creditos.volta) <= agora));
      if (!renovou) return Promise.resolve(this.atual(this.cache.lista));
      this.cache = null;
    }

    this.lendo = this.ler().then((lista) => {
      for (const id of this.validas.keys()) if (!lista.some(c => c.id === id)) this.validas.delete(id);
      lista.forEach(c => this.guardarLeitura(c));
      this.cache = { em: this.agora(), lista };
      return this.atual(lista);
    }).finally(() => { this.lendo = null; });
    return this.lendo;
  }

  private atual(lista: ConsumoDaConta[]): ConsumoDaConta[] {
    return lista.map((item) => {
      const c = structuredClone(item);
      if (c.servico === 'claude' && c.tokens?.onde === 'computador') {
        c.tokens = this.tokens.ver(c.id);
        if (!c.tokens && !c.erro) c.erro = 'Não consegui contar os tokens deste computador.';
      }
      return c;
    });
  }

  private async ler(): Promise<ConsumoDaConta[]> {
    const tarefas: (() => Promise<ConsumoDaConta>)[] = [];
    const contas = await this.o.contas.listar('consumo').catch(() => []);
    for (const c of contas) {
      if (!c.ligada || c.estado === 'sem-login' || c.estado === 'nao-instalado') continue;
      tarefas.push(() => this.cli(c));
    }

    let outras: OutraConta[] = [];
    try { outras = this.o.outras?.() ?? []; } catch { /* O cofre pode estar fechado. */ }
    for (const c of outras) {
      if (!c.chave) continue;
      tarefas.push(async () => {
        const d = await consultarOutra(c, this.pedir, this.agora).catch(() => vazio(FALHA));
        return {
          id: c.id, servico: c.id, nome: c.nome, conta: null,
          ...d, em: new Date(this.agora()).toISOString(),
        };
      });
    }
    return emParalelo(tarefas);
  }

  private async cli(c: Conta): Promise<ConsumoDaConta> {
    const inicio = performance.now();
    let pasta: string | undefined;
    let d = vazio(FALHA);
    try {
      pasta = await mkdtemp(join(tmpdir(), 'darklune-consumo-'));
      const args = c.ia === 'claude'
        ? ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
          '--no-session-persistence', '--strict-mcp-config', '--setting-sources', '']
        : ['app-server'];
      const restante = PRAZO - (performance.now() - inicio);
      if (restante <= 0) d = vazio(DEMORA);
      else {
        const filho = this.o.contas.processo(c.id, args, pasta);
        let fechou = false;
        const fechamento = new Promise<void>((ok) => {
          filho.once('close', () => { fechou = true; ok(); });
        });
        try { d = await conversar(filho, c.ia, this.agora, restante); }
        finally {
          // kill pode emitir close imediatamente ou só depois de fechar os pipes.
          if (!fechou) {
            try { filho.kill('SIGKILL'); } catch { /* Já saiu. */ }
          }
          filho.stdin.destroy();
          filho.stdout.destroy();
          filho.stderr.destroy();
          if (!fechou) {
            let timer: NodeJS.Timeout | undefined;
            const prazo = new Promise<void>((ok) => { timer = setTimeout(ok, 3000); });
            try { await Promise.race([fechamento, prazo]); }
            finally { clearTimeout(timer); }
          }
        }
      }
    } catch { d = vazio(FALHA); }
    finally {
      if (pasta) void rm(pasta, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    }

    if (c.ia === 'claude' && (d.janelas.length || d.extra || c.estado === 'pronto')) {
      try {
        this.tokens.atualizar(c.id, this.o.contas.pasta(c.id));
        d.tokens = this.tokens.ver(c.id);
      } catch {
        if (!d.erro) d.erro = 'Não consegui contar os tokens deste computador.';
      }
    }

    return {
      id: c.id, servico: c.ia, nome: c.ia === 'claude' ? 'Claude' : 'Codex',
      conta: c.padrao ? c.email ?? c.nome : c.nome,
      ...d, plano: d.plano ?? c.plano, em: new Date(this.agora()).toISOString(),
    };
  }
}
