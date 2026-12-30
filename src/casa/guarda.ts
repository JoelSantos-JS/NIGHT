// Um arquivo JSON na pasta de dados, gravado inteiro de uma vez. Para listas pequenas que só a casa lê e escreve.
import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

type Avisar = (texto: string) => Promise<void>;
let painel: Avisar | undefined;
export function avisosDaGuarda(avisar: Avisar) {
  painel = avisar;
  return () => { if (painel === avisar) painel = undefined; };
}

const falhas = new Set<string>(), vazios = new Set<string>();
export function avisarNoPainel(texto: string) {
  void painel?.(texto).catch(() => console.error('[guarda] Falhou o aviso no painel.'));
}

export function avisarArquivo(arquivo: string, texto: string) {
  if (falhas.has(arquivo)) return;
  console.error('[guarda]', arquivo, texto);
  avisarNoPainel(texto);
}

function gravarAtomico(arquivo: string, dados: Buffer, preservar?: string) {
  writeFileSync(arquivo + '.novo', dados, { mode: 0o600 });
  if (preservar) copyFileSync(arquivo, preservar);
  renameSync(arquivo + '.novo', arquivo);
}

export class Guarda<T> {
  constructor(private readonly arquivo: string, private readonly vazio: () => T) {}

  /** O arquivo está danificado e nem deu para separar: o vazio que ler() devolveu não é uma edição. */
  get estragado() { return falhas.has(this.arquivo) && vazios.has(this.arquivo); }

  private interpretar(texto: string): T {
    const v = JSON.parse(texto);
    // Um JSON substituído por null também derruba quem espera um objeto ou lista.
    if (v === null || typeof v !== 'object') {
      const padrao = this.vazio();
      if (padrao !== null && (v === null || typeof padrao !== typeof v)) throw new SyntaxError();
    }
    return v;
  }

  private copiar(dados: Buffer) {
    const copia = this.arquivo + '.bak';
    try { gravarAtomico(copia, dados); falhas.delete(copia); }
    catch {
      avisarArquivo(copia, 'Não consegui atualizar a cópia de ' + path.basename(this.arquivo));
      falhas.add(copia);
    }
  }

  ler(): T {
    const a = this.arquivo;
    if (!existsSync(a)) return this.vazio();
    const texto = readFileSync(a, 'utf8');
    let valor: T;
    try { valor = this.interpretar(texto); }
    catch { return this.recuperar(); }
    falhas.delete(a);
    // Arquivo de uma versão anterior do programa.
    if (!existsSync(a + '.bak')) this.copiar(Buffer.from(texto));
    return valor;
  }

  /** Sem cópia, undefined. Cópia presa por outro programa não é cópia vazia: falha, para a próxima gravação não apagar a única boa. */
  private lerCopia() {
    for (let i = 0; ; i++) {
      try { return readFileSync(this.arquivo + '.bak'); }
      catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
        if (i >= 20) throw e;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
      }
    }
  }

  private recuperar(): T {
    const a = this.arquivo, defeito = a + '.estragado-' + randomUUID();
    let copia: Buffer | undefined, valor: T;
    const dados = this.lerCopia();
    try {
      if (!dados) throw new SyntaxError();
      valor = this.interpretar(dados.toString());
      copia = dados;
    } catch { valor = this.vazio(); }
    if (copia) vazios.delete(a); else vazios.add(a);
    try {
      if (copia) gravarAtomico(a, copia, defeito);
      else renameSync(a, defeito);
      const resultado = copia ? 'Recuperei a última cópia válida.' : 'Li o JSON vazio por falta de cópia válida.';
      avisarArquivo(a, resultado + ' Arquivo danificado em ' + path.basename(defeito));
      falhas.delete(a);
    } catch {
      avisarArquivo(a, 'Não consegui separar o arquivo danificado. Confira ' + path.basename(a));
      falhas.add(a);
    }
    return valor;
  }

  gravar(v: T): void {
    const a = this.arquivo;
    mkdirSync(path.dirname(a), { recursive: true });
    const dados = Buffer.from(JSON.stringify(v, null, 1));
    gravarAtomico(a, dados, falhas.has(a) ? a + '.estragado-' + randomUUID() : undefined);
    falhas.delete(a);
    // A troca do principal já terminou. A cópia usa os mesmos bytes, em arquivo independente.
    this.copiar(dados);
  }
  mudar(f: (v: T) => void): T { const v = this.ler(); f(v); this.gravar(v); return v; }
}
