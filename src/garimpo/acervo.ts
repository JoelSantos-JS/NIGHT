import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Guarda } from '../casa/guarda.ts';
import type { Andamento, Guardado } from './garimpo.ts';

type Marca = { numero: number; hash: string };
// O SQLite remonta estes três campos no fim, mesmo se o JSON antigo os escreveu no início.
const assinatura = ({ anuncios, paginas, andamento, ...estado }: Guardado) =>
  createHash('sha256').update(JSON.stringify({ ...estado, anuncios, paginas, andamento })).digest('hex');

// A versão antiga preserva o número da reserva ao editar, mas perde até o número ao limpar.
export class Acervo {
  private banco: string;
  private migrado = false;
  private antigo: Guarda<Guardado & { versaoGarimpo?: number }>;
  private marca?: Marca;
  private pendente = false;
  constructor(private arquivo: string, vazio: () => Guardado) {
    this.banco = arquivo + '.sqlite';
    this.antigo = new Guarda(arquivo, vazio);
  }
  versao() {
    const s = statSync(this.banco, { bigint: true, throwIfNoEntry: false }) ?? statSync(this.arquivo, { bigint: true, throwIfNoEntry: false });
    return s ? `${s.ino}:${s.mtimeNs}:${s.ctimeNs}:${s.size}` : '';
  }
  private usar<T>(f: (db: DatabaseSync) => T): T {
    mkdirSync(dirname(this.banco), { recursive: true });
    for (let tentativa = 1; ; tentativa++) {
      const novo = !existsSync(this.banco);
      const db = new DatabaseSync(this.banco);
      try {
        if (novo) chmodSync(this.banco, 0o600);
        db.exec('PRAGMA busy_timeout=500; CREATE TABLE IF NOT EXISTS partes (k TEXT PRIMARY KEY, valor TEXT NOT NULL)');
        return f(db);
      } catch (e) {
        // SQLITE_BUSY ou SQLITE_LOCKED. Fechar desfaz a transação antes de repetir.
        if (tentativa >= 3 || ![5, 6].includes((e as { errcode: number }).errcode & 255)) throw e;
      } finally { db.close(); }
    }
  }
  private escolher(banco?: Guardado, marca?: Marca): Guardado {
    this.marca = marca;
    this.migrado = this.pendente = !!banco;
    const original = this.antigo.ler();
    // A Guarda também afasta um JSON estragado sem cópia. O vazio não é uma edição.
    if (banco && (!existsSync(this.arquivo) || this.antigo.estragado)) return banco;
    const { versaoGarimpo, ...json } = original;
    const numero = versaoGarimpo ?? marca?.numero ?? 0;
    // Uma reserva mais velha nunca ganha pela data.
    if (banco && marca && numero < marca.numero) return banco;
    const hash = assinatura(json);
    if (banco) {
      const atual = assinatura(banco);
      if (hash === marca?.hash) {
        this.pendente = !versaoGarimpo || atual !== hash || numero !== marca.numero;
        return banco;
      }
      if (hash === atual) return banco; // queda entre a gravação do JSON e a da marca
      // Sem base comum ou com alterações dos dois lados, preserve o JSON antes da próxima reserva.
      if (atual !== marca?.hash) {
        const copia = this.arquivo + '.conflito-' + hash + '.json';
        if (!existsSync(copia)) new Guarda(copia, () => original).gravar(original);
        console.warn('[garimpo] Mantive o SQLite. Edição da versão antiga em', copia);
        return banco;
      }
    }
    // A versão antiga editou a reserva. Grave a marca junto com a importação para não repeti-la.
    this.marca = { numero, hash };
    this.migrado = false;
    return json;
  }
  ler(): Guardado {
    if (!existsSync(this.banco)) return this.escolher();
    return this.usar(db => {
      const partes = new Map<string, unknown>();
      for (const { k, valor } of db.prepare('SELECT k, valor FROM partes').iterate()) partes.set(String(k), JSON.parse(String(valor)));
      if (!partes.has('estado')) return this.escolher();
      const item = (k: string) => {
        if (!partes.has(k)) throw Error('Dados incompletos no garimpo.');
        return partes.get(k);
      };
      const x = item('estado') as { anuncios: string[]; paginas: string[] };
      const dados = { ...x, andamento: item('andamento'), anuncios: x.anuncios.map(item),
        paginas: Object.fromEntries(x.paginas.map(k => [k, item('p' + k)])) } as Guardado;
      return this.migrado ? dados : this.escolher(dados, partes.get('reserva') as Marca | undefined);
    });
  }
  migrar(x: Guardado) { if (!this.migrado && existsSync(this.arquivo)) this.gravar(x); }
  reservar() {
    if (!this.pendente) return;
    const x = this.ler();
    const marca = { numero: (this.marca?.numero ?? 0) + 1, hash: assinatura(x) };
    this.antigo.gravar({ ...x, versaoGarimpo: marca.numero });
    this.usar(db => db.prepare("INSERT OR REPLACE INTO partes VALUES ('reserva', ?)").run(JSON.stringify(marca)));
    this.marca = marca;
    this.pendente = false;
  }
  andar(andamento: Andamento): void {
    if (!this.migrado) return this.gravar({ ...this.ler(), andamento });
    this.usar(db => db.prepare("INSERT OR REPLACE INTO partes VALUES ('andamento', ?)").run(JSON.stringify(andamento)));
    this.pendente = true;
  }
  gravar({ anuncios, paginas, andamento, ...estado }: Guardado) {
    this.usar(db => {
      db.exec('BEGIN IMMEDIATE');
      const antigas = new Set(db.prepare('SELECT k FROM partes').all().map(r => String(r.k)));
      const salvar = db.prepare('INSERT INTO partes VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET valor=excluded.valor WHERE valor<>excluded.valor');
      const guardar = (k: string, valor: unknown) => { antigas.delete(k); salvar.run(k, JSON.stringify(valor)); };
      // A ordem muda a cada busca. Mover um anúncio não regrava o texto. Preserve até duplicatas antigas.
      const vistos = new Set<string>();
      const ordem = anuncios.map((a, i) => {
        let k = 'a' + JSON.stringify([a.paises, a.id]);
        if (vistos.has(k)) k += ':' + i;
        vistos.add(k);
        guardar(k, a);
        return k;
      });
      for (const [k, p] of Object.entries(paginas)) guardar('p' + k, p);
      guardar('estado', { ...estado, anuncios: ordem, paginas: Object.keys(paginas) });
      guardar('andamento', andamento);
      if (this.marca) guardar('reserva', this.marca);
      const tirar = db.prepare('DELETE FROM partes WHERE k=?');
      for (const k of antigas) tirar.run(k);
      db.exec('COMMIT');
      this.migrado = true;
      this.pendente = true;
    });
  }
  mudar(f: (x: Guardado) => void) { const x = this.ler(); f(x); this.gravar(x); }
}
