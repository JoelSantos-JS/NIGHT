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
  readonly db: Promise<PGlite>;
  usos = 0;
  private fila: Promise<void> = Promise.resolve();
  /** Travas pg_*advisory_lock por cliente: com uma sessão só, o PostgreSQL deixaria todo mundo passar. */
  readonly travas = new Map<string, object>();

  constructor(readonly pasta: string) {
    this.db = this.abrir();
    this.db.catch(() => abertos.delete(pasta));
  }

  private async abrir(): Promise<PGlite> {
    mkdirSync(path.dirname(this.pasta), { recursive: true });
    travarPasta(this.pasta);
    try {
      const { PGlite } = await import('@electric-sql/pglite');
      // Mesmos tipos do pg: bigint como texto; o resto (json, datas, booleano) já volta igual.
      return await PGlite.create({ dataDir: this.pasta, parsers: { 20: (v) => v } });
    } catch (err) {
      soltarPasta(this.pasta);
      throw err;
    }
  }

  /** Pega a vez; devolve quem solta. */
  async vez(): Promise<() => void> {
    let soltar!: () => void;
    const antes = this.fila;
    this.fila = new Promise((ok) => { soltar = ok; });
    await antes;
    return soltar;
  }

  async rodar(texto: string, valores?: unknown[]): Promise<Resultado> {
    const db = await this.db;
    if (!valores?.length && /;\s*\S/.test(texto)) {
      // Vários comandos juntos (arquivo de migração): o protocolo com parâmetros só aceita um.
      const r = (await db.exec(texto)).at(-1);
      return { rows: r?.rows ?? [], rowCount: r?.affectedRows || (r?.rows.length ?? 0) };
    }
    const r = await db.query<Record<string, unknown>>(texto, valores?.map(comoTexto));
    return { rows: r.rows, rowCount: r.affectedRows || r.rows.length };
  }

  async fechar(): Promise<void> {
    abertos.delete(this.pasta);
    const db = await this.db.catch(() => null);
    if (db) { await db.close(); soltarPasta(this.pasta); }
  }
}

/** undefined vira NULL, como no pg. */
const comoTexto = (v: unknown): unknown => (v === undefined ? null : v);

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
