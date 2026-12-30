// Um lugar só para abrir o banco (instalador, passo 1). Dois modos, escolhidos pelo endereço:
//
// - `postgres://...`: o PostgreSQL de sempre (o PC do Joel hoje e o modo servidor).
// - `pglite:<pasta>`: PostgreSQL embutido (PGlite, Apache-2.0), um banco dentro de uma pasta, sem instalar nada. É o
//   do app de computador.
//
// O PGlite tem UMA conexão. Aqui ela é dividida entre os "clientes" que o código já usa (pg.Pool): fora de transação,
// uma consulta por vez; dentro de BEGIN...COMMIT, só quem abriu a transação consulta. O resto do DarkLune não muda.

import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { emFundo, INTERROMPIDO } from '../core/em-fundo.ts';

const PREFIXO = 'pglite:';

export const ehEmbutido = (url: string): boolean => url.startsWith(PREFIXO);

/** Abre o banco pelo endereço. No embutido, todos os pools da mesma pasta usam o mesmo banco aberto. */
export function abrirPool(url: string, max: number): pg.Pool {
  if (!ehEmbutido(url)) return new pg.Pool({ connectionString: url, max });
  return new PoolEmbutido(path.resolve(url.slice(PREFIXO.length))) as unknown as pg.Pool;
}

interface Resultado { rows: Record<string, unknown>[]; rowCount: number }
interface Consulta { query(texto: string, valores?: unknown[]): Promise<Resultado> }
type PGlite = import('@electric-sql/pglite').PGlite;

/** Uma pasta aberta: o PGlite, a fila de quem consulta e as travas de sessão. */
class BancoAberto {
  db!: Promise<void>;
  usos = 0;
  private fila: Promise<void> = Promise.resolve();
  /** Travas pg_*advisory_lock por cliente: com uma sessão só, o PostgreSQL deixaria todo mundo passar. */
  readonly travas = new Map<string, object>();

  /** Cada abertura tem o seu número: consulta atrasada de um banco fechado não pode cair no que abriu depois. */
  private readonly id = ++aberturas;

  constructor(readonly pasta: string) {
    this.abrir();
    this.db.catch(() => { if (abertos.get(pasta) === this) abertos.delete(pasta); });
  }

  private abrir() { this.db = fundo('abrir', this.id, this.pasta); this.db.catch(() => {}); }

  /** Pega a vez; devolve quem solta. */
  async vez(): Promise<() => void> {
    let soltar!: () => void;
    const antes = this.fila;
    this.fila = new Promise((ok) => { soltar = ok; });
    await antes;
    return soltar;
  }

  async rodar(texto: string, valores?: unknown[]): Promise<Resultado> {
    await this.db;
    try { return await fundo('rodar', this.id, texto, valores); }
    catch (e) {
      // O worker morreu e levou o banco. Este pedido falha (não se repete uma escrita incerta), o próximo já encontra aberto.
      if ([INTERROMPIDO, FECHADO].includes((e as Error).message) && abertos.get(this.pasta) === this) this.abrir();
      throw e;
    }
  }

  async fechar(): Promise<void> {
    // O que já foi aceito termina antes. Transação esquecida aberta não segura o desligamento.
    const vez = this.vez();
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([vez, new Promise<undefined>(ok => { timer = setTimeout(() => ok(undefined), 5000); })]);
    clearTimeout(timer);
    try {
      // Outro pool abriu a mesma pasta enquanto isso: continua aberto.
      if (this.usos || abertos.get(this.pasta) !== this) return;
      abertos.delete(this.pasta);
      await fundo('fechar', this.id, this.pasta);
    } finally { void vez.then(soltar => soltar()); }
  }
}

/** undefined vira NULL, como no pg. */
const comoTexto = (v: unknown): unknown => (v === undefined ? null : v);

const FECHADO = 'O banco embutido não está aberto.';
let aberturas = 0;
const abertos = new Map<string, BancoAberto>();

class ClienteEmbutido implements Consulta {
  private soltar: (() => void) | null = null;
  constructor(private readonly banco: BancoAberto) {}

  async query(texto: string, valores?: unknown[]): Promise<Resultado> {
    const trava = /^\s*SELECT\s+pg_(try_)?advisory_(un)?lock\(\$1\)/i.exec(texto);
    if (trava) return this.trava(String(valores?.[0]), Boolean(trava[1]), Boolean(trava[2]));
    if (this.soltar) {
      try {
        return await this.banco.rodar(texto, valores);
      } finally {
        if (/^\s*(COMMIT|ROLLBACK)\b/i.test(texto) && !/^\s*ROLLBACK\s+TO\b/i.test(texto)) { this.soltar(); this.soltar = null; }
      }
    }
    const soltar = await this.banco.vez();
    if (/^\s*BEGIN\b/i.test(texto)) {
      try { const r = await this.banco.rodar(texto); this.soltar = soltar; return r; } catch (err) { soltar(); throw err; }
    }
    // ROLLBACK depois de um BEGIN que nem abriu: nada a fazer.
    if (/^\s*ROLLBACK\b/i.test(texto)) { soltar(); return { rows: [], rowCount: 0 }; }
    try { return await this.banco.rodar(texto, valores); } finally { soltar(); }
  }

  private async trava(chave: string, tentar: boolean, soltar: boolean): Promise<Resultado> {
    const { travas } = this.banco;
    if (soltar) { if (travas.get(chave) === this) travas.delete(chave); return { rows: [], rowCount: 1 }; }
    if (tentar) {
      const dono = travas.get(chave);
      if (!dono) travas.set(chave, this);
      return { rows: [{ ok: !dono || dono === this }], rowCount: 1 };
    }
    while (travas.has(chave) && travas.get(chave) !== this) await new Promise((r) => setTimeout(r, 15));
    travas.set(chave, this);
    return { rows: [], rowCount: 1 };
  }

  /** Devolver o cliente solta o que ele segurava (o pg deixaria a transação aberta; aqui travaria todo mundo). */
  release(): void {
    for (const [k, dono] of this.banco.travas) if (dono === this) this.banco.travas.delete(k);
    if (!this.soltar) return;
    const soltar = this.soltar;
    this.soltar = null;
    void this.banco.rodar('ROLLBACK').catch(() => undefined).finally(soltar);
  }
}

class PoolEmbutido implements Consulta {
  private readonly banco: BancoAberto;
  private fechado = false;
  constructor(pasta: string) {
    this.banco = abertos.get(pasta) ?? new BancoAberto(pasta);
    abertos.set(pasta, this.banco);
    this.banco.usos++;
  }
  query(texto: string, valores?: unknown[]): Promise<Resultado> {
    return new ClienteEmbutido(this.banco).query(texto, valores);
  }
  async connect(): Promise<ClienteEmbutido> {
    await this.banco.db;
    return new ClienteEmbutido(this.banco);
  }
  async end(): Promise<void> {
    if (this.fechado) return;
    this.fechado = true;
    if (--this.banco.usos === 0) await this.banco.fechar();
  }
}

// ---------- Uma pasta, um processo ----------
// Dois processos no mesmo PGlite estragam o banco. O arquivo de trava guarda o pid; de processo morto, é ignorado.

const arquivoDaTrava = (pasta: string) => `${pasta}.trava`;

function vivo(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }
}

function travarPasta(pasta: string): void {
  for (let i = 0; i < 2; i++) {
    try {
      const fd = openSync(arquivoDaTrava(pasta), 'wx');
      writeSync(fd, String(process.pid));
      closeSync(fd);
      return;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      const pid = Number(readFileSync(arquivoDaTrava(pasta), 'utf8'));
      if (pid !== process.pid && pid > 0 && vivo(pid)) throw new Error('O DarkLune já está aberto neste computador (o banco dele está em uso).');
      rmSync(arquivoDaTrava(pasta), { force: true });
    }
  }
  throw new Error('Não consegui abrir o banco do DarkLune: outro processo abriu na mesma hora.');
}

function soltarPasta(pasta: string): void {
  rmSync(arquivoDaTrava(pasta), { force: true });
}

// O PGlite faz E/S síncrona mesmo em query(). Mantenha a conexão no worker até o último pool fechar.
const bancos = new Map<number, PGlite>();
const fundo = emFundo(import.meta.url, {
  async abrir(id: number, pasta: string) {
    if (bancos.has(id)) return;
    mkdirSync(path.dirname(pasta), { recursive: true });
    travarPasta(pasta);
    try {
      const { PGlite } = await import('@electric-sql/pglite');
      // Mesmos tipos do pg: bigint como texto; o resto (json, datas, booleano) já volta igual.
      bancos.set(id, await PGlite.create({ dataDir: pasta, parsers: { 20: (v) => v } }));
    } catch (err) {
      soltarPasta(pasta);
      throw err;
    }
  },
  async rodar(id: number, texto: string, valores?: unknown[]): Promise<Resultado> {
    const db = bancos.get(id);
    if (!db) throw Error(FECHADO);
    if (!valores?.length && /;\s*\S/.test(texto)) {
      // Vários comandos juntos (arquivo de migração): o protocolo com parâmetros só aceita um.
      const r = (await db.exec(texto)).at(-1);
      return { rows: r?.rows ?? [], rowCount: r?.affectedRows || (r?.rows.length ?? 0) };
    }
    const r = await db.query<Record<string, unknown>>(texto, valores?.map(comoTexto));
    return { rows: r.rows, rowCount: r.affectedRows || r.rows.length };
  },
  async fechar(id: number, pasta: string) {
    const db = bancos.get(id);
    if (!db) return;
    await db.close();
    bancos.delete(id);
    soltarPasta(pasta);
  },
}, () => abertos.size > 0);
