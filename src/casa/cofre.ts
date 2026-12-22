// Cofre: chaves de outras IAs, logins de ferramentas conectadas e senhas que o Joel guarda para um bot usar.
// Fica em NIGHT_DATA/cofre.json, cifrado com a chave de NIGHT_DATA/cofre.chave (AES-256-GCM). O valor nunca vai para a
// tela, para o banco, para a cópia de segurança nem para o texto de um bot: quem usa é o código.

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

interface Guardado { valor: string; iv: string; tag: string; bots: string[]; site: string; em: string }
export interface ItemDoCofre { nome: string; bots: string[]; site: string; em: string }

const NOME = /^[\p{L}\p{N} ._:@/-]{1,80}$/u;

export class Cofre {
  private readonly arquivo: string;
  private readonly arquivoChave: string;
  constructor(pasta: string) {
    this.arquivo = path.join(pasta, 'cofre.json');
    this.arquivoChave = path.join(pasta, 'cofre.chave');
  }

  private chave(): Buffer {
    if (!existsSync(this.arquivoChave)) {
      // Cofre com itens e sem a chave: criar outra esconderia que os itens se perderam.
      if (Object.keys(this.tudo()).length) throw new Error('o cofre tem itens, mas o arquivo cofre.chave sumiu da pasta de dados');
      mkdirSync(path.dirname(this.arquivoChave), { recursive: true });
      writeFileSync(this.arquivoChave, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
    }
    return Buffer.from(readFileSync(this.arquivoChave, 'utf8').trim(), 'hex');
  }
  private tudo(): Record<string, Guardado> { return existsSync(this.arquivo) ? JSON.parse(readFileSync(this.arquivo, 'utf8')) as Record<string, Guardado> : {}; }
  private gravar(v: Record<string, Guardado>): void {
    mkdirSync(path.dirname(this.arquivo), { recursive: true });
    writeFileSync(`${this.arquivo}.novo`, JSON.stringify(v, null, 2), { mode: 0o600 });
    renameSync(`${this.arquivo}.novo`, this.arquivo);
  }

  guardar(nome: string, valor: string, o: { bots?: string[]; site?: string } = {}): void {
    if (!NOME.test(nome)) throw new Error('nome inválido: até 80 letras, números, espaço, ponto ou traço');
    if (!valor || valor.length > 20_000) throw new Error('valor vazio ou grande demais');
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.chave(), iv);
    const cifrado = Buffer.concat([c.update(valor, 'utf8'), c.final()]);
    this.gravar({ ...this.tudo(), [nome]: { valor: cifrado.toString('base64'), iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), bots: o.bots ?? [], site: o.site ?? '', em: new Date().toISOString() } });
  }
  ler(nome: string): string | null {
    const g = Object.hasOwn(this.tudo(), nome) ? this.tudo()[nome] : undefined;
    if (!g) return null;
    const d = createDecipheriv('aes-256-gcm', this.chave(), Buffer.from(g.iv, 'base64'));
    d.setAuthTag(Buffer.from(g.tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(g.valor, 'base64')), d.final()]).toString('utf8');
  }
  tirar(nome: string): void { const v = this.tudo(); delete v[nome]; this.gravar(v); }
  /** Só nomes e quem pode usar. Os do sistema (com ":") só com `sistema`. */
  listar(sistema = false): ItemDoCofre[] {
    return Object.entries(this.tudo()).filter(([n]) => sistema || !n.includes(':')).map(([nome, g]) => ({ nome, bots: g.bots, site: g.site, em: g.em }));
  }
}
