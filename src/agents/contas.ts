import { spawn, type ChildProcessWithoutNullStreams, type SpawnOptionsWithoutStdio } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync,
  statSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { agentEnv } from './env.ts';
import { marcarConta } from './uso.ts';
import { findClaudeBin, findCodexBin } from './research.ts';
import { instalarIa } from './instalar-ia.ts';

export type Ia = 'claude' | 'codex';
export class SemConta extends Error {}
export type EstadoConta = 'pronto' | 'sem-login' | 'erro' | 'nao-instalado';

export interface Conta {
  /** O instalador oficial está rodando, ou por que ele parou. */
  instalacao?: 'andando' | { erro: string };
  id: string;
  ia: Ia;
  nome: string;
  pasta: string | null;
  estado: EstadoConta;
  plano: string | null;
  email: string | null;
  versao: string | null;
  padrao: boolean;
  ligada: boolean;
  limiteAte: string | null;
  /** O dono escolheu usar esta antes das outras da mesma IA. */
  primeira?: boolean;
}

type Cadastro = Pick<Conta, 'id' | 'ia' | 'nome' | 'pasta' | 'ligada' | 'limiteAte' | 'primeira'>;
type Situacao = Pick<Conta, 'estado' | 'plano' | 'email' | 'versao'>;

export type AbrirConta = (
  bin: string,
  args: string[],
  opcoes: SpawnOptionsWithoutStdio,
) => ChildProcessWithoutNullStreams;

export interface OpcoesContas {
  aoDesconectar?: (conta: Conta) => void;
  arquivo: string;
  raiz: string;
  abrir?: AbrirConta;
  claudeBin?: string | null;
  codexBin?: string | null;
  agora?: () => number;
}

export interface InicioLogin {
  id: string;
  url: string;
  pedeCodigo: boolean;
}

export type Andamento = 'esperando' | 'pronto' | { erro: string };

interface Login {
  conta: Cadastro;
  nova: boolean;
  processo: ChildProcessWithoutNullStreams;
  inicio: Promise<InicioLogin>;
  enviado: boolean;
  terminar: (erro?: string) => void;
}

interface Resposta {
  code: number | null;
  stdout: string;
  stderr: string;
  falta: boolean;
}

const CACHE = 60_000;
const PRAZO = 10 * 60_000;
const HORA = 3_600_000;
const PORTA = 'A porta 1455 está ocupada. Termine o outro login do ChatGPT ou da voz e tente de novo.';
const FALHA = 'Não consegui concluir o login. Tente de novo.';
const TITULO = { claude: 'Claude', codex: 'Codex' };
const VARIAVEL = { claude: 'CLAUDE_CONFIG_DIR', codex: 'CODEX_HOME' };

const vazio = (estado: EstadoConta = 'erro'): Situacao => ({
  estado, plano: null, email: null, versao: null,
});

function conferirIa(ia: Ia): void {
  if (ia !== 'claude' && ia !== 'codex') throw new Error('IA desconhecida.');
}

function nomeValido(nome: string): string {
  if (typeof nome !== 'string' || !nome.trim() || nome.trim().length > 80) {
    throw new Error('Escolha um nome de até 80 caracteres.');
  }
  return nome.trim();
}

function padrao(ia: Ia): Cadastro {
  return {
    id: `${ia}-padrao`, ia, nome: 'Padrão do computador',
    pasta: null, ligada: true, limiteAte: null,
  };
}

function pastaPadrao(ia: Ia): string {
  const env = agentEnv();
  const chave = Object.keys(env).find((k) => k.toUpperCase() === VARIAVEL[ia]);
  return resolve((chave && env[chave]) || join(homedir(), ia === 'codex' ? '.codex' : '.claude'));
}

function caminho(pasta: string): string {
  let p = resolve(pasta);
  try { p = realpathSync.native(p); } catch { /* A pasta pode ainda não existir. */ }
  return process.platform === 'win32' ? p.toLowerCase() : p;
}

/** Confira tanto o nome configurado quanto o destino de atalhos e a conta padrão herdada. */
export function pessoalDoCodex(pasta?: string | null): boolean {
  const p = pasta || pastaPadrao('codex');
  const pessoal = (s: string) => s.toLowerCase().split(/[\\/]/).includes('.codex-pessoal');
  return pessoal(p) || pessoal(caminho(p));
}

function ambienteDa(c: Cadastro): Record<string, string> {
  return c.pasta === null ? {} : { [VARIAVEL[c.ia]]: c.pasta };
}

function ambienteCli(c: Cadastro): NodeJS.ProcessEnv {
  const env = agentEnv();
  if (c.pasta !== null) {
    for (const k of Object.keys(env)) {
      if (k.toUpperCase() === VARIAVEL[c.ia]) delete env[k];
    }
  }
  return { ...env, ...ambienteDa(c), BROWSER: 'none' };
}

function emailValido(v: unknown): string | null {
  return typeof v === 'string' && v.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(v) ? v : null;
}

function planoValido(v: unknown): string | null {
  return typeof v === 'string' && /^[\p{L}\d _+-]{1,48}$/u.test(v) ? v : null;
}

// Quem confirma o login é a CLI. O id serve só para comparar com a voz.
function loginCodex(pasta: string | null) {
  try {
    const arquivo = join(pasta ?? pastaPadrao('codex'), 'auth.json');
    const json = JSON.parse(readFileSync(arquivo, 'utf8'));
    const token = json?.tokens?.id_token ?? json?.id_token;
    const partes = typeof token === 'string' ? token.split('.') : [];
    let claims;
    try { if (partes.length === 3) claims = JSON.parse(Buffer.from(partes[1]!, 'base64url').toString('utf8')); } catch { /* token incompleto */ }
    const auth = claims?.['https://api.openai.com/auth'];
    return { id: json?.tokens?.account_id ?? json?.account_id ?? auth?.chatgpt_account_id,
      email: emailValido(claims?.email), plano: planoValido(auth?.chatgpt_plan_type) };
  } catch { return { id: null, email: null, plano: null }; }
}

function urlLogin(ia: Ia, saida: string): string | null {
  const inicio = ia === 'codex'
    ? 'https://auth.openai.com/oauth/authorize?'
    : 'https://claude.com/cai/oauth/authorize?';

  const pos = saida.indexOf(inicio);
  if (pos < 0) return null;
  const trecho = saida.slice(pos).split(/[\s<>"']/, 1)[0];
  if (!trecho || trecho.length <= inicio.length || trecho.length > 16_384) return null;

  try {
    const url = new URL(trecho);
    const esperado = new URL(inicio);
    if (url.origin !== esperado.origin || url.pathname !== esperado.pathname
      || url.username || url.password || url.hash) return null;
    return url.href;
  } catch {
    return null;
  }
}

// Interpreta apenas a saída das CLIs.
export function lerLimite(texto: string, agora = new Date()): Date | null {
  const s = stripVTControlCharacters(texto).slice(-16_384);

  const iso = s.match(
    /(?:resets?|retry|try again|available again|volta|reinicia)[^\n]{0,80}?(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2}))/i,
  );
  if (iso) {
    const d = new Date(iso[1]!);
    return d > agora ? d : null;
  }

  const relativo = s.match(
    /(?:try again in|retry in|resets? in|tente novamente em|volta em)\s*(?:(\d+)\s*(?:hours?|hrs?|h|horas?)\s*)?(?:(\d+)\s*(?:minutes?|mins?|m|minutos?)\s*)?(?:(\d+)\s*(?:seconds?|secs?|s|segundos?))?/i,
  );
  if (relativo) {
    const ms = Number(relativo[1] || 0) * HORA
      + Number(relativo[2] || 0) * 60_000
      + Number(relativo[3] || 0) * 1000;
    if (ms > 0 && Number.isFinite(ms) && ms <= 365 * 24 * HORA) {
      return new Date(agora.getTime() + ms);
    }
  }

  const m = s.match(
    /(?:resets?|try again|retry|available again|volta|reinicia)\s*(?:at|after|às|em|:)?\s*(?:on\s+)?(?:(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})(?:,\s*(\d{4}))?,?\s*(?:at\s*)?)?(\d{1,2})(?::(\d{2}))?(?:\s*(am|pm))?(?:\s*\(([A-Za-z_+-]+(?:\/[A-Za-z_+-]+)*)\)|\s+(UTC|GMT))?/i,
  );
  if (!m || (!m[5] && !m[6])) return null;

  let hora = Number(m[4]);
  const minuto = Number(m[5] || 0);
  const periodo = m[6]?.toLowerCase();
  if (minuto > 59 || hora > 23 || (periodo && (hora < 1 || hora > 12))) return null;
  if (periodo) hora = hora % 12 + (periodo === 'pm' ? 12 : 0);

  const fuso = m[7] || m[8];
  try {
    const formato = new Intl.DateTimeFormat('en-GB', {
      timeZone: fuso || undefined, hourCycle: 'h23',
      year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric',
    });

    const local = (data: Date) => {
      const p = Object.fromEntries(
        formato.formatToParts(data).filter((x) => x.type !== 'literal').map((x) => [x.type, Number(x.value)]),
      );
      return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
    };

    const hoje = new Date(local(agora));
    const meses = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const mes = m[1] ? meses.indexOf(m[1].slice(0, 3).toLowerCase()) : hoje.getUTCMonth();
    const dia = m[2] ? Number(m[2]) : hoje.getUTCDate();
    const ano = m[3] ? Number(m[3]) : hoje.getUTCFullYear();
    const alvo = new Date(Date.UTC(ano, mes, dia, hora, minuto));

    if (alvo.getUTCDate() !== dia || alvo.getUTCMonth() !== mes) return null;
    if (alvo <= hoje) {
      if (m[3]) return null;
      if (m[1]) alvo.setUTCFullYear(ano + 1);
      else alvo.setUTCDate(dia + 1);
    }

    let t = alvo.getTime();
    for (let i = 0; i < 3; i++) t += alvo.getTime() - local(new Date(t));
    const volta = new Date(t);
    return volta > agora && local(volta) === alvo.getTime() ? volta : null;
  } catch {
    return null;
  }
}

export class Contas {
  private readonly arquivo: string;
  private readonly raiz: string;
  private readonly abrir: AbrirConta;
  private readonly agora: () => number;
  private readonly bins: Record<Ia, () => string | null>;
  private readonly instalacoes = new Map<Ia, NonNullable<Conta['instalacao']>>();
  private registros: Cadastro[];
  private situacoes = new Map<string, Situacao>();
  private logins = new Map<string, Login>();
  private resultados = new Map<string, Andamento>();
  private cache = new Map<string, { em: number; promessa: Promise<void> }>();
  private geracao = 0;

  constructor(private readonly o: OpcoesContas) {
    this.arquivo = resolve(o.arquivo);
    this.raiz = resolve(o.raiz);
    this.abrir = o.abrir ?? ((bin, args, opcoes) => spawn(bin, args, opcoes));
    this.agora = o.agora ?? Date.now;
    this.bins = {
      claude: () => o.claudeBin === undefined ? findClaudeBin() : o.claudeBin,
      codex: () => o.codexBin === undefined ? findCodexBin() : o.codexBin,
    };
    this.registros = this.carregar();
  }

  private carregar(): Cadastro[] {
    if (!existsSync(this.arquivo)) return [padrao('claude'), padrao('codex')];
    try {
      const dados: unknown = JSON.parse(readFileSync(this.arquivo, 'utf8'));
      if (!Array.isArray(dados)) throw new Error();

      const lista: Cadastro[] = [];
      const ids = new Set<string>();
      const pastas = new Set<string>();

      for (const r of dados) {
        conferirIa(r.ia);
        if (typeof r.id !== 'string' || !/^[a-z0-9-]{1,100}$/.test(r.id)
          || !r.id.startsWith(`${r.ia}-`) || ids.has(r.id)
          || typeof r.ligada !== 'boolean') throw new Error();

        const base = r.id === padrao(r.ia).id;
        if (base ? r.pasta !== null : typeof r.pasta !== 'string' || !isAbsolute(r.pasta)) {
          throw new Error();
        }

        const pasta = base ? null : resolve(r.pasta);
        const chave = caminho(pasta ?? pastaPadrao(r.ia));
        if (pastas.has(chave)) throw new Error();
        pastas.add(chave);
        ids.add(r.id);

        lista.push({
          id: r.id, ia: r.ia, pasta, nome: nomeValido(r.nome), ligada: r.ligada,
          limiteAte: typeof r.limiteAte === 'string' && Number.isFinite(Date.parse(r.limiteAte))
            ? new Date(r.limiteAte).toISOString() : null,
          ...(r.primeira === true ? { primeira: true } : {}),
        });
      }

      for (const ia of ['claude', 'codex'] as const) {
        const c = padrao(ia);
        if (!ids.has(c.id)) {
          if (pastas.has(caminho(pastaPadrao(ia)))) throw new Error();
          lista.push(c);
        }
      }
      return lista;
    } catch {
      throw new Error('Não consegui ler a lista de contas. Confira o arquivo antes de continuar.');
    }
  }

  private invalidar(): void {
    this.geracao++;
    this.cache.clear();
  }

  private salvar(lista: Cadastro[], mudouLogin = true): void {
    const temporario = `${this.arquivo}.${randomUUID()}.tmp`;
    try {
      mkdirSync(dirname(this.arquivo), { recursive: true, mode: 0o700 });
      const dados = lista.map(({ id, ia, nome, pasta, ligada, limiteAte, primeira }) => ({
        id, ia, nome, pasta, ligada, limiteAte, ...(primeira ? { primeira } : {}),
      }));
      writeFileSync(temporario, JSON.stringify(dados, null, 2), {
        encoding: 'utf8', flag: 'wx', mode: 0o600, flush: true,
      });
      renameSync(temporario, this.arquivo);
    } catch {
      try { unlinkSync(temporario); } catch { /* Só o temporário desta gravação. */ }
      throw new Error('Não consegui salvar a lista de contas.');
    }
    this.registros = lista;
    if (mudouLogin) this.invalidar();
  }

  private registro(id: string): Cadastro {
    const c = this.registros.find((x) => x.id === id);
    if (!c) throw new Error('Conta não encontrada.');
    return c;
  }

  private conta(c: Cadastro): Conta {
    return {
      ...c,
      ...this.situacoes.get(c.id) ?? vazio(),
      padrao: c.pasta === null,
      ...(this.instalacoes.has(c.ia) ? { instalacao: this.instalacoes.get(c.ia) } : {}),
      limiteAte: c.limiteAte && Date.parse(c.limiteAte) > this.agora() ? c.limiteAte : null,
    };
  }

  private perguntar(c: Cadastro, args: string[]): Promise<Resposta> {
    const bin = this.bins[c.ia]();
    const falha = (falta = false): Resposta => ({ code: null, stdout: '', stderr: '', falta });
    if (!bin) return Promise.resolve(falha(true));

    return new Promise((ok) => {
      let filho: ChildProcessWithoutNullStreams;
      try {
        filho = this.abrir(bin, args, { env: ambienteCli(c), windowsHide: true });
      } catch (e) {
        ok(falha((e as NodeJS.ErrnoException).code === 'ENOENT'));
        return;
      }

      let stdout = '';
      let stderr = '';
      let acabou = false;

      const fim = (r: Resposta) => {
        if (acabou) return;
        acabou = true;
        clearTimeout(timer);
        ok(r);
      };

      const timer = setTimeout(() => {
        fim(falha());
        try { filho.kill(); } catch { /* Já saiu. */ }
      }, 15_000);
      timer.unref();

      filho.stdout.setEncoding('utf8');
      filho.stderr.setEncoding('utf8');
      filho.stdout.on('data', (d) => { stdout = (stdout + d).slice(-32_768); });
      filho.stderr.on('data', (d) => { stderr = (stderr + d).slice(-32_768); });
      filho.stdin.on('error', () => {});
      filho.stdin.end();
      filho.once('error', (e: NodeJS.ErrnoException) => fim(falha(e.code === 'ENOENT')));
      filho.once('close', (code) => fim({
        code, stdout: stripVTControlCharacters(stdout),
        stderr: stripVTControlCharacters(stderr), falta: false,
      }));
    });
  }

  /** Volta na hora: baixar pode levar minutos. A lista mostra o andamento, e dois cliques não abrem dois instaladores. */
  instalar(ia: Ia): void {
    if (this.instalacoes.get(ia) === 'andando') return;
    this.instalacoes.set(ia, 'andando');
    void instalarIa(ia, this.abrir).then(() => { this.instalacoes.delete(ia); },
      (e: Error) => { this.instalacoes.set(ia, { erro: e.message }); }).finally(() => this.invalidar());
  }

  private async consultar(c: Cadastro, versao?: Promise<Resposta>): Promise<Situacao> {
    const v = await (versao ?? this.perguntar(c, ['--version']));
    if (v.falta) return vazio('nao-instalado');

    const info = vazio();
    info.versao = `${v.stdout}\n${v.stderr}`.match(/\b\d+\.\d+\.\d+\b/)?.[0] ?? null;

    if (c.pasta !== null) {
      try {
        if (!statSync(c.pasta).isDirectory()) return info;
      } catch { return info; }
    }

    const r = await this.perguntar(c, c.ia === 'claude' ? ['auth', 'status'] : ['login', 'status']);
    if (r.falta) return vazio('nao-instalado');

    if (c.ia === 'claude') {
      for (const saida of [r.stdout, r.stderr]) {
        try {
          const json = JSON.parse(saida.trim());
          if (typeof json?.loggedIn !== 'boolean') continue;
          if (!json.loggedIn) return { ...info, estado: 'sem-login' };
          if (r.code !== 0) return info;
          return {
            ...info, estado: 'pronto',
            email: emailValido(json.email), plano: planoValido(json.subscriptionType),
          };
        } catch { /* A outra saída pode conter o JSON. */ }
      }
      return info;
    }

    const saida = `${r.stdout}\n${r.stderr}`;
    if (/\bnot logged in\b/i.test(saida)) return { ...info, estado: 'sem-login' };
    if (r.code === 0 && /\blogged in using chatgpt\b/i.test(saida)) {
      const { email, plano } = loginCodex(c.pasta);
      return { ...info, estado: 'pronto', email, plano };
    }
    return info;
  }

  voz?: { readonly entrou: boolean; mesmaConta(id: string): boolean };

  private daVoz(c: Cadastro): boolean {
    if (c.ia !== 'codex' || !this.voz?.entrou) return false;
    const { id } = loginCodex(c.pasta);
    return typeof id === 'string' && this.voz.mesmaConta(id);
  }

  compartilhaVoz(): boolean { return this.registros.some(c => c.ligada && this.daVoz(c)); }

  async paraObra(ia: Ia): Promise<(Conta & { daVoz?: boolean })[]> {
    const candidatas = this.registros.filter(c => c.ia === ia && c.ligada && !this.logins.has(c.id)
      && (ia !== 'codex' || !pessoalDoCodex(c.pasta)));
    if (!candidatas.length) return [];
    const geracao = this.geracao;
    const recentes = candidatas.map(c => this.recente(c.id));
    if (recentes.every(Boolean)) await Promise.all(recentes);
    else {
      // Nem a consulta de login da obra deve abrir a conta pessoal.
      const versao = this.perguntar(candidatas[0]!, ['--version']);
      const situacoes = await Promise.all(candidatas.map(c => this.consultar(c, versao)));
      if (geracao === this.geracao) candidatas.forEach((c, i) => this.situacoes.set(c.id, situacoes[i]!));
    }
    if (geracao !== this.geracao) return this.paraObra(ia);
    return candidatas.map(c => ({ ...this.conta(this.registro(c.id)), daVoz: this.daVoz(c) })).filter(c => c.estado === 'pronto');
  }

  private recente(id: string) {
    const x = this.cache.get(id);
    const agora = this.agora();
    if (x && agora >= x.em && agora - x.em < CACHE) return x.promessa;
  }

  async listar(modo?: 'consumo' | 'atualizar', id?: string): Promise<Conta[]> {
    if (modo === 'atualizar') this.invalidar();
    // O consumo consulta a própria CLI. Evita abrir outra rodada de processos de login e versão.
    if (modo === 'consumo') {
      return this.registros.filter((c) => !this.logins.has(c.id)).map((c) => this.conta(c));
    }
    const geracao = this.geracao;
    const versoes = new Map<Ia, Promise<Resposta>>();
    const registros = () => this.registros.filter(c => !id || c.id === id);
    await Promise.all(registros().map(c => {
      const recente = this.recente(c.id);
      if (recente) return recente;
      const v = versoes.get(c.ia) ?? this.perguntar(padrao(c.ia), ['--version']);
      versoes.set(c.ia, v);
      const promessa = this.consultar(c, v).then(situacao => {
        if (geracao !== this.geracao) return;
        const antes = this.situacoes.get(c.id);
        this.situacoes.set(c.id, situacao);
        if (c.ligada && antes?.estado === 'pronto' && situacao.estado === 'sem-login')
          this.o.aoDesconectar?.(this.conta(c));
      });
      this.cache.set(c.id, { em: this.agora(), promessa });
      return promessa;
    }));
    if (geracao !== this.geracao) return this.listar(undefined, id);
    return registros().map(c => this.conta(c));
  }

  unica(ia: Ia): boolean {
    return this.registros.filter(c => c.ia === ia && c.ligada && !this.logins.has(c.id)
      && this.situacoes.get(c.id)?.estado === 'pronto').length === 1;
  }

  volta(ia?: Ia, janela?: (id: string) => number | null): number | null {
    const contas = this.registros.filter((c) => (!ia || c.ia === ia) && c.ligada && !this.logins.has(c.id)
      && (janela ? this.situacoes.get(c.id)?.estado === 'pronto' : !['sem-login', 'nao-instalado'].includes(this.situacoes.get(c.id)?.estado ?? '')));
    const ate = Math.min(...contas.map(c => Math.max(c.limiteAte ? Date.parse(c.limiteAte) : 0, janela?.(c.id) ?? 0)));
    return contas.length && ate > this.agora() ? ate : null;
  }

  escolher(ia: Ia, preferida?: string | null, uso?: (id: string) => number | undefined, obra = false, frente = 0): Conta | null {
    conferirIa(ia);
    // Ao abrir, a consulta ainda não respondeu. Ligada e sem resposta serve; quem respondeu vem antes.
    const estado = (c: Cadastro) => this.situacoes.get(c.id)?.estado;
    const serve = (c: Cadastro) => c.ia === ia && c.ligada
      && (!obra || ((!preferida || preferida === c.id) && (ia !== 'codex' || !pessoalDoCodex(c.pasta))))
      && (obra ? estado(c) === 'pronto' : !['sem-login', 'nao-instalado'].includes(estado(c) ?? ''))
      && !this.logins.has(c.id)
      && (!c.limiteAte || Date.parse(c.limiteAte) <= this.agora());

    const peso = (x: Cadastro) => {
      const usado = uso?.(x.id) ?? 50;
      if (usado >= 97) return usado;
      return x.primeira ? -2 : x.id === preferida ? -1 : usado;
    };
    const prontas = this.registros.filter(serve).sort((a, b) => Number(estado(b) === 'pronto') - Number(estado(a) === 'pronto') || peso(a) - peso(b));
    // A preferência da conversa é automática. Só "primeira" foi marcada pelo dono.
    const outras = ia === 'codex' && prontas.length > 1 && this.voz?.entrou
      ? prontas.filter(c => (estado(c) === 'pronto' || estado(prontas[0]!) !== 'pronto') &&
          peso(c) < 100 && (c.primeira || !this.daVoz(c))) : [];
    const fila = outras.length ? outras : prontas;
    const livres = ia === 'codex' && frente ? fila.filter(c => peso(c) < 97) : [];
    const c = livres.length ? livres[frente % livres.length] : fila[0];
    return c ? this.conta(c) : null;
  }

  ambiente(id: string): Record<string, string> {
    return marcarConta(ambienteDa(this.registro(id)), id);
  }

  pasta(id: string): string {
    const c = this.registro(id);
    return c.pasta ?? pastaPadrao(c.ia);
  }

  processo(id: string, args: string[], cwd: string): ChildProcessWithoutNullStreams {
    const c = this.registro(id);
    const bin = this.bins[c.ia]();
    if (!bin || !c.ligada || this.logins.has(c.id)) throw new Error('Conta indisponível.');
    return this.abrir(bin, args, { cwd, env: ambienteCli(c), windowsHide: true });
  }

  limite(id: string, ate?: Date): void {
    this.registro(id);
    const t = ate === undefined ? this.agora() + 15 * 60_000 : ate.getTime();
    if (!Number.isFinite(t)) throw new Error('Horário de limite inválido.');
    const limiteAte = t > this.agora() ? new Date(t).toISOString() : null;
    this.salvar(this.registros.map((c) => c.id === id ? { ...c, limiteAte } : c), false);
  }

  lerLimite(texto: string): Date | null {
    return lerLimite(texto, new Date(this.agora()));
  }

  mudar(id: string, opcoes: { nome?: string; ligada?: boolean; antes?: string; primeira?: boolean }): void {
    const c = this.registro(id);
    if (opcoes.ligada !== undefined && typeof opcoes.ligada !== 'boolean') {
      throw new Error('Escolha se a conta pode ser usada.');
    }

    const nova = {
      ...c,
      nome: opcoes.nome === undefined ? c.nome : nomeValido(opcoes.nome),
      ligada: opcoes.ligada ?? c.ligada,
    };
    if (opcoes.primeira !== undefined) { delete nova.primeira; if (opcoes.primeira) Object.assign(nova, { primeira: true, ligada: true }); }
    const lista = this.registros.map((x) => {
      if (x.id === id) return nova;
      if (!opcoes.primeira || x.ia !== c.ia || !x.primeira) return x;
      const { primeira: _, ...resto } = x;
      return resto;
    });

    if (opcoes.antes !== undefined && opcoes.antes !== id) {
      const outra = this.registro(opcoes.antes);
      if (outra.ia !== c.ia) throw new Error('Escolha outra conta da mesma IA.');
      lista.splice(lista.indexOf(nova), 1);
      lista.splice(lista.findIndex((x) => x.id === outra.id), 0, nova);
    }

    this.salvar(lista);
  }

  tirar(id: string): void {
    const c = this.registro(id);
    if (c.pasta === null) throw new Error('A conta padrão fica sempre na lista.');
    this.cancelar(id);
    this.salvar(this.registros.filter((x) => x.id !== id));
    this.situacoes.delete(id);
    this.resultados.delete(id);
  }

  private conferirPasta(pasta: string): void {
    const p = caminho(pasta);
    const usada = this.registros.some((c) => caminho(c.pasta ?? pastaPadrao(c.ia)) === p)
      || [...this.logins.values()].some((l) => l.conta.pasta && caminho(l.conta.pasta) === p);
    if (usada) throw new Error('Essa pasta já está em uso.');
  }

  async cadastrar(ia: Ia, nome: string, pasta: string): Promise<Conta> {
    conferirIa(ia);
    const rotulo = nomeValido(nome);
    let p: string;
    try {
      if (typeof pasta !== 'string' || !pasta.trim() || !statSync(pasta).isDirectory()) {
        throw new Error();
      }
      p = realpathSync.native(pasta);
    } catch {
      throw new Error('A pasta da conta não existe.');
    }

    this.conferirPasta(p);
    const c: Cadastro = {
      ia, nome: rotulo, id: `${ia}-${randomUUID()}`,
      pasta: p, ligada: true, limiteAte: null,
    };

    const situacao = await this.consultar(c);
    if (situacao.estado !== 'pronto') {
      throw new Error('Não encontrei um login ativo da assinatura nessa pasta.');
    }

    this.conferirPasta(p);
    this.salvar([...this.registros, c]);
    this.situacoes.set(c.id, situacao);
    return this.conta(c);
  }

  private criar(ia: Ia): Cadastro {
    try {
      mkdirSync(this.raiz, { recursive: true, mode: 0o700 });
      for (let n = 1; n <= 100_000; n++) {
        const id = `${ia}-${n}`;
        if (this.registros.some((c) => c.id === id) || this.logins.has(id)) continue;
        const pasta = join(this.raiz, id);
        // Sobrou vazia de um login que não terminou: serve de novo. Com qualquer coisa dentro, não se mexe.
        const vazia = existsSync(pasta) && !readdirSync(pasta).length;
        if (existsSync(pasta) && !vazia) continue;
        this.conferirPasta(pasta);
        if (vazia) return { id, ia, nome: `${TITULO[ia]} ${n}`, pasta, ligada: true, limiteAte: null };
        try {
          mkdirSync(pasta, { mode: 0o700 });
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code === 'EEXIST') continue;
          throw e;
        }
        return { id, ia, nome: `${TITULO[ia]} ${n}`, pasta, ligada: true, limiteAte: null };
      }
    } catch {
      throw new Error('Não consegui criar a pasta da conta.');
    }
    throw new Error('Não encontrei uma pasta livre para a conta.');
  }

  async entrar(ia: Ia, id?: string): Promise<InicioLogin> {
    conferirIa(ia);
    const bin = this.bins[ia]();
    if (!bin) throw new Error(`${TITULO[ia]} não está instalado neste computador.`);

    const atual = [...this.logins.values()].find((l) =>
      l.conta.ia === ia && (id === undefined ? l.nova : l.conta.id === id));
    if (atual) return atual.inicio;

    if (ia === 'codex' && [...this.logins.values()].some((l) => l.conta.ia === ia)) {
      throw new Error(PORTA);
    }

    const c = id === undefined ? this.criar(ia) : this.registro(id);
    if (c.ia !== ia) throw new Error('Essa conta pertence a outra IA.');

    if (c.pasta !== null) {
      try {
        if (!statSync(c.pasta).isDirectory()) throw new Error();
      } catch {
        throw new Error('A pasta da conta não existe.');
      }
    }

    let filho: ChildProcessWithoutNullStreams;
    try {
      filho = this.abrir(bin, ia === 'claude' ? ['auth', 'login', '--claudeai'] : ['login'], {
        env: ambienteCli(c), windowsHide: true,
      });
    } catch {
      throw new Error(`Não consegui abrir o ${TITULO[ia]}.`);
    }

    let resolver!: (r: InicioLogin) => void;
    let rejeitar!: (e: Error) => void;
    const inicio = new Promise<InicioLogin>((ok, erro) => {
      resolver = ok;
      rejeitar = erro;
    });

    let terminou = false;
    let recebeuUrl = false;
    let ocupada = false;
    let stdout = '';
    let stderr = '';
    let pausa: NodeJS.Timeout | undefined;

    const terminar = (erro?: string) => {
      if (terminou) return;
      terminou = true;
      clearTimeout(timer);
      clearTimeout(pausa);
      this.logins.delete(c.id);
      stdout = '';
      stderr = '';

      if (!erro && !recebeuUrl) erro = FALHA;
      if (!erro) {
        try {
          if (id === undefined) this.salvar([...this.registros, c]);
          else this.invalidar();
          this.situacoes.set(c.id, vazio('pronto'));
        } catch {
          erro = 'O login terminou, mas não consegui salvar a conta.';
        }
      }

      if (erro) {
        if (!recebeuUrl) rejeitar(new Error(erro));
        this.resultados.set(c.id, { erro });
        if (id !== undefined) this.situacoes.delete(c.id);
        this.invalidar();
        try { filho.kill(); } catch { /* Já saiu. */ }
      } else {
        this.resultados.set(c.id, 'pronto');
      }

      while (this.resultados.size > 100) {
        const antiga = this.resultados.keys().next().value;
        if (antiga === undefined) break;
        this.resultados.delete(antiga);
      }
    };

    const timer = setTimeout(() => terminar('O login venceu. Abra o login de novo.'), PRAZO);
    timer.unref();

    this.resultados.delete(c.id);
    this.logins.set(c.id, {
      conta: c, nova: id === undefined, processo: filho, inicio, enviado: false, terminar,
    });
    this.invalidar();

    const publicarUrl = () => {
      if (terminou || recebeuUrl || ocupada) return;
      const url = urlLogin(ia, stdout) ?? urlLogin(ia, stderr);
      if (!url) return;
      recebeuUrl = true;
      resolver({ id: c.id, url, pedeCodigo: ia === 'claude' });
      stdout = '';
      stderr = '';
    };

    const ler = (canal: 'stdout' | 'stderr', dado: string) => {
      if (terminou) return;
      if (canal === 'stdout') stdout = (stdout + dado).slice(-32_768);
      else stderr = (stderr + dado).slice(-32_768);

      const saida = stripVTControlCharacters(canal === 'stdout' ? stdout : stderr);
      if (canal === 'stdout') stdout = saida;
      else stderr = saida;

      if (ia === 'codex' && /EADDRINUSE|address already in use|port 1455 (?:is )?(?:already )?in use|os error (?:98|10048)\b/i.test(saida)) {
        ocupada = true;
        terminar(PORTA);
        return;
      }

      if (recebeuUrl) return;
      const url = urlLogin(ia, saida);
      if (!url) return;

      clearTimeout(pausa);
      const pos = saida.indexOf('https://');
      if (pos >= 0 && /\s/.test(saida.slice(pos))) publicarUrl();
      else {
        // Algumas versões escrevem a URL sem quebra de linha.
        pausa = setTimeout(publicarUrl, 600);
        pausa.unref();
      }
    };

    filho.stdout.setEncoding('utf8');
    filho.stderr.setEncoding('utf8');
    filho.stdout.on('data', (d: string) => ler('stdout', d));
    filho.stderr.on('data', (d: string) => ler('stderr', d));
    filho.stdin.on('error', () => terminar('Não consegui entregar o código. Abra o login de novo.'));
    filho.once('error', (e: NodeJS.ErrnoException) => {
      terminar(e.code === 'ENOENT' ? `${TITULO[ia]} não está instalado neste computador.` : FALHA);
    });
    filho.once('close', (code) => {
      if (terminou) return;
      if (code === 0) publicarUrl();
      terminar(ocupada ? PORTA : code === 0 ? undefined : FALHA);
    });

    return inicio;
  }

  async codigo(id: string, texto: string): Promise<void> {
    const login = this.logins.get(id);
    if (!login || login.conta.ia !== 'claude') {
      throw new Error('Não há um login do Claude esperando código.');
    }
    if (login.enviado) throw new Error('O código já foi enviado.');
    if (typeof texto !== 'string' || !texto.trim() || texto.length > 8192 || /[\r\n\0]/.test(texto)) {
      throw new Error('Cole o código em uma única linha.');
    }

    login.enviado = true;
    await new Promise<void>((ok, falha) => {
      const erro = () => {
        login.terminar('Não consegui entregar o código. Abra o login de novo.');
        falha(new Error('Não consegui entregar o código. Abra o login de novo.'));
      };
      try {
        login.processo.stdin.write(`${texto.trim()}\n`, (e) => e ? erro() : ok());
      } catch {
        erro();
      }
    });
  }

  andamento(id: string): Andamento {
    if (this.logins.has(id)) return 'esperando';
    const r = this.resultados.get(id);
    if (typeof r === 'object') return { ...r };
    return r ?? { erro: 'Login não encontrado. Abra o login de novo.' };
  }

  cancelar(id: string): void {
    this.logins.get(id)?.terminar('Login cancelado.');
  }
}
