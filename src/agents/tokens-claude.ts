import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, opendir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setImmediate as ceder } from 'node:timers/promises';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

type Dias = Record<string, number>;
type Totais = { hoje: number; semana: number; mes: number };
type Tokens = Totais & { onde: 'computador'; contando?: boolean; semTotais?: boolean };
type Mensagem = [dia: number, tokens: number, instante: number];
interface Arquivo {
  ate: number;
  tamanho: number;
  alterado: number;
  criado: number;
  inode: number;
  dias: Dias;
  mensagens: Record<string, Mensagem>;
}
interface Cache {
  versao: 2;
  contas: Record<string, Record<string, Arquivo>>;
}
interface Trabalho {
  tipo: 'tokens-claude';
  dados: string;
  pasta: string;
  agora: number;
}
interface Estado {
  pasta: string;
  contando: boolean;
  dias: Dias | null;
  falhou: boolean;
}

const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 32);
const chave = (p: string) => hash(process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p));
const dia = (d: Date) => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
const isoDia = (n: number) => `${Math.floor(n / 10000)}-${String(Math.floor(n / 100) % 100).padStart(2, '0')}-${String(n % 100).padStart(2, '0')}`;
const natural = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
const sumiu = (e: unknown) => (e as NodeJS.ErrnoException)?.code === 'ENOENT';

export function somarDias(dias: Dias, agora: number): Totais {
  const d = new Date(agora);
  d.setHours(12, 0, 0, 0);
  let hoje = 0;
  let semana = 0;
  let mes = 0;
  for (let i = 0; i < 30; i++) {
    const n = dias[isoDia(dia(d))] ?? 0;
    if (i === 0) hoje = n;
    if (i < 7) semana += n;
    mes += n;
    d.setDate(d.getDate() - 1);
  }
  return { hoje, semana, mes };
}

async function* arquivos(pasta: string): AsyncGenerator<string> {
  let dir;
  try { dir = await opendir(pasta); }
  catch (e) { if (sumiu(e)) return; throw e; }
  for await (const item of dir) {
    const caminho = join(pasta, item.name);
    if (item.isDirectory()) yield* arquivos(caminho);
    else if (item.isFile() && item.name.endsWith('.jsonl')) yield caminho;
  }
}

function contar(linha: Buffer, a: Arquivo): void {
  if (!linha.includes('"assistant"') || !linha.includes('"usage"') || !linha.includes('"requestId"')) return;
  try {
    const r = JSON.parse(linha.toString('utf8'));
    const m = r?.message;
    const u = m?.usage;
    if (r?.type !== 'assistant' || typeof r.timestamp !== 'string'
      || typeof r.requestId !== 'string' || !r.requestId
      || typeof m?.id !== 'string' || !m.id || !u || typeof u !== 'object') return;
    const instante = Date.parse(r.timestamp);
    if (!Number.isFinite(instante)) return;

    const valores = [u.input_tokens, u.cache_creation_input_tokens, u.cache_read_input_tokens, u.output_tokens];
    if (!valores.some(natural) || valores.some((n) => n != null && !natural(n))) return;
    let total = 0;
    for (const n of valores) if (natural(n)) total += n;
    if (!natural(total)) return;

    const id = hash(JSON.stringify([m.id, r.requestId]));
    const anterior = a.mensagens[id];
    if (anterior) {
      if (instante < anterior[2] || (instante === anterior[2] && total <= anterior[1])) return;
      const antes = isoDia(anterior[0]);
      a.dias[antes] = (a.dias[antes] ?? 0) - anterior[1];
      if (!a.dias[antes]) delete a.dias[antes];
    }
    const local = dia(new Date(instante));
    const hoje = isoDia(local);
    a.dias[hoje] = (a.dias[hoje] ?? 0) + total;
    a.mensagens[id] = [local, total, instante];
  } catch { /* Uma linha inválida não invalida as outras. */ }
}

async function acrescentar(caminho: string, a: Arquivo): Promise<void> {
  if (a.ate >= a.tamanho) return;
  const entrada = createReadStream(caminho, {
    start: a.ate, end: a.tamanho - 1, highWaterMark: 128 * 1024,
  });

  // O cursor só avança depois do LF. Uma linha cortada volta inteira na próxima leitura.
  const limite = 8 * 1024 * 1024;
  let partes: Buffer[] = [];
  let bytes = 0;
  let descartando = false;
  let posicao = a.ate;
  let blocos = 0;
  for await (const dado of entrada) {
    const bloco = dado as Buffer;
    let inicio = 0;
    let fim: number;
    while ((fim = bloco.indexOf(10, inicio)) !== -1) {
      const trecho = bloco.subarray(inicio, fim);
      if (!descartando && bytes + trecho.length <= limite) {
        if (partes.length) {
          partes.push(trecho);
          contar(Buffer.concat(partes, bytes + trecho.length), a);
        } else contar(trecho, a);
      }
      partes = [];
      bytes = 0;
      descartando = false;
      a.ate = posicao + fim + 1;
      inicio = fim + 1;
    }
    if (!descartando && inicio < bloco.length) {
      const sobra = bloco.subarray(inicio);
      bytes += sobra.length;
      if (bytes > limite) {
        partes = [];
        descartando = true;
      } else partes.push(sobra);
    }
    posicao += bloco.length;
    if (++blocos % 16 === 0) await ceder();
  }
}

function valido(a: Arquivo | undefined): a is Arquivo {
  if (!a || !natural(a.ate) || !natural(a.tamanho) || a.ate > a.tamanho
    || !Number.isFinite(a.alterado) || !Number.isFinite(a.criado) || !Number.isFinite(a.inode)
    || !a.dias || typeof a.dias !== 'object' || !a.mensagens || typeof a.mensagens !== 'object') return false;
  return Object.entries(a.mensagens).every(([id, m]) =>
    /^[a-f0-9]{32}$/.test(id) && Array.isArray(m) && m.length === 3
    && natural(m[0]) && natural(m[1]) && Number.isFinite(m[2]));
}

async function carregar(arquivo: string): Promise<Cache> {
  try {
    const c = JSON.parse(await readFile(arquivo, 'utf8')) as Cache;
    if (c?.versao === 2 && c.contas && typeof c.contas === 'object' && !Array.isArray(c.contas)) return c;
  } catch (e) {
    if (!sumiu(e) && !(e instanceof SyntaxError)) throw e;
  }
  return { versao: 2, contas: {} };
}

async function guardar(arquivo: string, cache: Cache): Promise<void> {
  const tmp = `${arquivo}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(cache), { mode: 0o600, flag: 'wx', flush: true });
    await rename(tmp, arquivo);
  } finally { await unlink(tmp).catch(() => {}); }
}

async function calcular(t: Trabalho): Promise<Dias> {
  await mkdir(t.dados, { recursive: true, mode: 0o700 });
  const arquivo = join(t.dados, 'consumo-claude.json');
  const cache = await carregar(arquivo);
  const conta = chave(t.pasta);
  const antigos = cache.contas[conta] ?? {};
  const atuais: Record<string, Arquivo> = {};
  const corte = new Date(t.agora);
  corte.setHours(0, 0, 0, 0);
  corte.setDate(corte.getDate() - 29);
  const desde = corte.getTime();

  let mudou = false;
  for await (const caminho of arquivos(join(t.pasta, 'projects'))) {
    const id = chave(caminho);
    try {
      const s = await stat(caminho);
      if (!s.isFile() || s.mtimeMs < desde) continue;
      let a = antigos[id];

      if (!valido(a) || a.tamanho > s.size || a.ate > s.size || a.inode !== s.ino
        || a.criado !== s.birthtimeMs || (a.tamanho === s.size && a.alterado !== s.mtimeMs)) {
        a = {
          ate: 0, tamanho: 0, alterado: 0, criado: s.birthtimeMs, inode: s.ino,
          dias: {}, mensagens: {},
        };
        mudou = true;
      }

      if (a.tamanho !== s.size || a.alterado !== s.mtimeMs) {
        a.tamanho = s.size;
        a.alterado = s.mtimeMs;
        await acrescentar(caminho, a);
        mudou = true;
      }
      atuais[id] = a;
    } catch (e) {
      if (!sumiu(e)) throw e;
      mudou = true;
    }
  }

  if (Object.keys(antigos).length !== Object.keys(atuais).length) mudou = true;
  cache.contas[conta] = atuais;

  // Uma sessão copiada ou retomada em outro arquivo pode repetir a mesma resposta.
  const unicas = new Map<string, Mensagem>();
  const ordenados = Object.values(atuais).sort((a, b) => a.alterado - b.alterado);
  for (const a of ordenados) {
    for (const [id, m] of Object.entries(a.mensagens)) {
      const antes = unicas.get(id);
      if (!antes || m[2] > antes[2] || (m[2] === antes[2] && m[1] > antes[1])) unicas.set(id, m);
    }
  }

  const dias: Dias = {};
  for (const [local, n] of unicas.values()) {
    const k = isoDia(local);
    dias[k] = (dias[k] ?? 0) + n;
  }

  if (mudou) await guardar(arquivo, cache);
  return dias;
}

if (!isMainThread && workerData?.tipo === 'tokens-claude') {
  void calcular(workerData as Trabalho).then(
    (dias) => parentPort?.postMessage({ dias }),
    () => parentPort?.postMessage({ falhou: true }),
  );
}

function executar(t: Trabalho): Promise<Dias> {
  return new Promise((ok, falha) => {
    const url = import.meta.url;
    // O worker carrega este mesmo arquivo. Em TypeScript, quem lê é o próprio Node: o tsx não abre dentro de um worker.
    const worker = new Worker(`import(${JSON.stringify(url)}).catch(() => process.exit(1))`, {
      eval: true, workerData: t, execArgv: url.endsWith('.ts') ? ['--experimental-strip-types', '--disable-warning=ExperimentalWarning'] : [],
    });
    let terminou = false;
    const terminar = (dias?: Dias) => {
      if (terminou) return;
      terminou = true;
      clearTimeout(timer);
      if (dias) ok(dias);
      else falha(new Error('Falha na contagem.'));
    };
    const timer = setTimeout(() => {
      terminar();
      void worker.terminate().catch(() => {});
    }, 90_000);
    worker.once('message', (r: { dias?: Dias }) => terminar(r.dias));
    worker.once('error', () => terminar());
    worker.once('exit', () => terminar());
  });
}

export class TokensDoClaude {
  private readonly dados: string;
  private readonly agora: () => number;
  private readonly estados = new Map<string, Estado>();
  private fila: Promise<void> = Promise.resolve();

  constructor(dados: string, agora: () => number = Date.now) {
    this.dados = resolve(dados);
    this.agora = agora;
  }

  atualizar(id: string, pasta: string): void {
    const caminho = resolve(pasta);
    const anterior = this.estados.get(id);
    if (anterior?.pasta === caminho && anterior.contando) return;

    const estado: Estado = {
      pasta: caminho, contando: true, falhou: false,
      dias: anterior?.pasta === caminho ? anterior.dias : null,
    };
    this.estados.set(id, estado);

    // Uma fila para todas as contas evita duas gravações simultâneas do mesmo cache.
    this.fila = this.fila.then(async () => {
      if (this.estados.get(id) !== estado) return;
      try {
        estado.dias = await executar({
          tipo: 'tokens-claude', dados: this.dados, pasta: caminho, agora: this.agora(),
        });
      } catch { estado.falhou = true; }
      finally { estado.contando = false; }
    });
  }

  ver(id: string): Tokens | null {
    const e = this.estados.get(id);
    if (!e || (e.falhou && !e.dias)) return null;
    return {
      ...somarDias(e.dias ?? {}, this.agora()), onde: 'computador',
      ...(e.contando ? { contando: true } : {}),
      // Uma contagem concluída com zero também é um resultado.
      ...(!e.dias ? { semTotais: true } : {}),
    };
  }

  async pronto(): Promise<void> {
    await this.fila;
  }
}
