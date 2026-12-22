// Um arquivo JSON na pasta de dados, gravado inteiro de uma vez. Para listas pequenas que só a casa lê e escreve.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export class Guarda<T> {
  constructor(private readonly arquivo: string, private readonly vazio: () => T) {}
  ler(): T { return existsSync(this.arquivo) ? JSON.parse(readFileSync(this.arquivo, 'utf8')) as T : this.vazio(); }
  gravar(v: T): void {
    mkdirSync(path.dirname(this.arquivo), { recursive: true });
    writeFileSync(`${this.arquivo}.novo`, JSON.stringify(v, null, 1), { mode: 0o600 });
    renameSync(`${this.arquivo}.novo`, this.arquivo);
  }
  mudar(f: (v: T) => void): T { const v = this.ler(); f(v); this.gravar(v); return v; }
}
