// Arquivos da casa: o que o Joel manda na conversa (NIGHT_DATA/anexos) e o que os bots fazem (NIGHT_DATA/bots/<bot>),
// com as versões anteriores guardadas. Nenhum caminho sai da pasta certa, e o que o navegador abre vai com o tipo certo.

import { medirOperacao } from '../app/operacao.ts';
import { setImmediate as ceder } from 'node:timers/promises';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, rename, rm, rmdir } from 'node:fs/promises';
import { copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Anexo } from './store.ts';
import { Miniaturas } from './miniaturas.ts';

// A rota de convidados ainda recebe um Buffer inteiro, com seu limite original.
export const MAX_ANEXO = 25 * 1024 * 1024;
export const MAX_ANEXO_FLUXO = 100 * 1024 * 1024;
export const MAX_ANEXOS_MENSAGEM = 10;
export const LIMITE_ANEXOS = 'Cada mensagem pode ter até 10 anexos, somando no máximo 100 MiB.';
export class AnexoGrande extends Error {
  constructor() { super(LIMITE_ANEXOS); }
}
export function conferirAnexos(anexos: Anexo[]) {
  if (anexos.length > MAX_ANEXOS_MENSAGEM || anexos.reduce((s, a) => s + a.bytes, 0) > MAX_ANEXO_FLUXO) throw new AnexoGrande();
}
const MAX_VERSAO = 10 * 1024 * 1024;
const VERSOES = 20;

const TIPOS: Record<string, string> = {
  '.weba': 'audio/webm', '.opus': 'audio/ogg',
  '.mkv': 'video/x-matroska', '.m4v': 'video/mp4', '.avi': 'video/x-msvideo', '.flac': 'audio/flac', '.aac': 'audio/aac',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4',
  '.pdf': 'application/pdf', '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8', '.json': 'application/json', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.ts': 'text/plain; charset=utf-8', '.py': 'text/plain; charset=utf-8',
  '.yml': 'text/plain; charset=utf-8', '.yaml': 'text/plain; charset=utf-8', '.xml': 'text/xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.zip': 'application/zip',
};
export const tipoDe = (nome: string): string => TIPOS[path.extname(nome).toLowerCase()] ?? 'application/octet-stream';

export interface ArquivoDoBot { bot: string; caminho: string; bytes: number; mudouEm: string; tipo: string }

const recentes = (a: ArquivoDoBot, b: ArquivoDoBot) => b.mudouEm.localeCompare(a.mudouEm);

export class Arquivos {
  readonly miniaturas: Miniaturas;
  constructor(private readonly pasta: string, private readonly pastaDoBot: (bot: string) => string | null) {
    this.miniaturas = new Miniaturas(pasta);
  }

  // ---------- O que o Joel manda ----------

  private novoAnexo(nome: string): Anexo {
    const limpo = path.basename(nome.replace(/\\/g, '/')).replace(/[\u0000-\u001f<>:"|?*]/g, '').slice(-120).replace(/^\.+|[. ]+$/g, '') || 'arquivo';
    return { nome: limpo, arquivo: `${randomUUID()}/${limpo}`, tipo: tipoDe(limpo).split(';')[0]!, bytes: 0 };
  }
  guardarAnexo(nome: string, dados: Buffer): Anexo {
    if (!dados.length) throw new Error('o arquivo veio vazio');
    if (dados.length > MAX_ANEXO) throw new Error('arquivo grande demais (máximo 25 MiB)');
    const a = this.novoAnexo(nome);
    const destino = path.join(this.pasta, 'anexos', a.arquivo);
    mkdirSync(path.dirname(destino), { recursive: true });
    writeFileSync(destino, dados);
    return { ...a, bytes: dados.length };
  }

  async guardarAnexoEmFluxo(nome: string, fluxo: AsyncIterable<Uint8Array>, tamanho?: number): Promise<Anexo> {
    if (tamanho !== undefined) {
      if (!Number.isSafeInteger(tamanho) || tamanho < 0) throw new Error('tamanho inválido');
      if (tamanho > MAX_ANEXO_FLUXO) throw new AnexoGrande();
    }
    const a = this.novoAnexo(nome);
    const destino = path.join(this.pasta, 'anexos', a.arquivo);
    const pasta = path.dirname(destino);
    const parcial = path.join(pasta, '.parcial');
    await mkdir(pasta, { recursive: true });
    try {
      const arquivo = await open(parcial, 'wx');
      try {
        for await (const parte of fluxo) {
          a.bytes += parte.byteLength;
          if (a.bytes > MAX_ANEXO_FLUXO) throw new AnexoGrande();
          await arquivo.writeFile(parte);
        }
      } finally { await arquivo.close(); }
      if (!a.bytes) throw new Error('o arquivo veio vazio');
      if (tamanho !== undefined && a.bytes !== tamanho) throw new Error('o arquivo chegou incompleto');
      await rename(parcial, destino);
      return a;
    } catch (erro) {
      await rm(parcial, { force: true });
      await rmdir(pasta);
      throw erro;
    }
  }
  caminhoDoAnexo(arquivo: string): string { return this.dentro(path.join(this.pasta, 'anexos'), arquivo); }

  // ---------- O que os bots fazem ----------

  /** Caminho real dentro da raiz, ou erro: sem "..", sem pasta escondida, sem atalho para fora. */
  private dentro(raiz: string, rel: string): string {
    const r = rel.replace(/\\/g, '/');
    if (!r || r.startsWith('/') || /^[a-z]:/i.test(r) || r.includes('\0') || r.split('/').some((p) => p === '' || p === '..' || p.startsWith('.'))) throw new Error('caminho inválido');
    const alvo = path.join(raiz, r);
    if (!existsSync(alvo) || !statSync(alvo).isFile()) throw new Error('esse arquivo não existe mais');
    const real = realpathSync(alvo);
    if (!real.startsWith(realpathSync(raiz) + path.sep)) throw new Error('caminho fora da pasta');
    return real;
  }
  raiz(bot: string): string {
    const p = this.pastaDoBot(bot);
    if (!p) throw new Error('esse bot não existe');
    return p;
  }
  doBot(bot: string, caminho: string): string { return this.dentro(this.raiz(bot), caminho); }
  private lixeira(bot: string): string { return path.join(this.pasta, 'lixeira', bot); }
  /** Tira o arquivo da pasta do bot. Fica na lixeira, e volta inteiro: por isso não pede licença. */
  apagar(bot: string, caminho: string): void {
    // Cada exclusão tem a sua pasta: apagar de novo um arquivo com o mesmo nome não destrói o anterior.
    const de = this.doBot(bot, caminho); const vez = path.join(this.lixeira(bot), `${String(Date.now()).padStart(15, '0')}-${randomUUID().slice(0, 8)}`);
    mkdirSync(path.dirname(path.join(vez, caminho)), { recursive: true }); renameSync(de, path.join(vez, caminho));
  }
  recuperar(bot: string, caminho: string): void {
    const raiz = this.raiz(bot); const lixo = this.lixeira(bot);
    const vez = (existsSync(lixo) ? readdirSync(lixo) : []).sort().reverse().find((d) => { try { this.dentro(path.join(lixo, d), caminho); return true; } catch { return false; } });
    if (!vez) throw new Error('esse arquivo não está na lixeira');
    const de = this.dentro(path.join(lixo, vez), caminho); const para = path.join(raiz, caminho);
    // A pasta de destino pode ter virado um atalho para fora depois: confere a parte que já existe antes de criar o resto.
    let existe = path.dirname(para); while (!existsSync(existe)) existe = path.dirname(existe);
    const real = realpathSync(existe); const base = realpathSync(raiz);
    if (real !== base && !real.startsWith(base + path.sep)) throw new Error('caminho fora da pasta');
    if (existsSync(para)) throw new Error('já existe um arquivo com esse nome na pasta: mude o nome dele antes');
    mkdirSync(path.dirname(para), { recursive: true });
    // O link falha se outro programa criou o arquivo neste meio-tempo; mudar o nome trocaria o dele.
    if (statSync(de).isFile()) { linkSync(de, para); unlinkSync(de); } else renameSync(de, para);
  }

  listar(bots: string[], limite = 400): ArquivoDoBot[] {
    return medirOperacao('arquivos.listar', () => [...this.percorrer(bots)].sort(recentes).slice(0, limite));
  }

  async listarEmPartes(bots: string[], limite: number) {
    const out: ArquivoDoBot[] = [];
    for (const a of this.percorrer(bots)) {
      out.push(a);
      if (out.length % 64 === 0) await ceder();
    }
    return out.sort(recentes).slice(0, limite);
  }

  private *percorrer(bots: string[]) {
    let n = 0;
    const vistas = new Set<string>();
    for (const bot of bots) {
      const raiz = this.pastaDoBot(bot);
      if (!raiz || !existsSync(raiz) || vistas.has(raiz)) continue;
      vistas.add(raiz);
      function* andar(dir: string, rel: string, fundo: number): Generator<ArquivoDoBot> {
        if (fundo > 6 || n > 5000) return;
        for (const e of readdirSync(dir, { withFileTypes: true })) {
          if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === '__pycache__') continue;
          const r = rel ? `${rel}/${e.name}` : e.name;
          if (e.isDirectory()) yield* andar(path.join(dir, e.name), r, fundo + 1);
          else if (e.isFile()) { const s = statSync(path.join(dir, e.name), { throwIfNoEntry: false }); if (!s) continue; n++; yield { bot, caminho: r, bytes: s.size, mudouEm: s.mtime.toISOString(), tipo: tipoDe(r).split(';')[0]! }; }
        }
      };
      yield* andar(raiz, '', 0);
    }
  }

  // ---------- Versões ----------

  private pastaDasVersoes(bot: string, caminho: string): string { return path.join(this.pasta, 'versoes', bot, createHash('sha256').update(caminho).digest('hex').slice(0, 24)); }

  /** Guarda como está agora o que o bot acabou de escrever. O igual à última versão não repete. */
  private fila = Promise.resolve();
  guardarDaRodada(bot: string, escritos: string[]) {
    const vez = this.fila.then(async () => {
      for (const e of new Set(escritos)) {
        medirOperacao('arquivos.versoes', () => this.guardarVersoes(bot, [e]));
        await ceder();
      }
    });
    this.fila = vez.catch(() => {});
    return vez;
  }

  guardarVersoes(bot: string, escritos: string[]): void {
    const raiz = this.pastaDoBot(bot);
    if (!raiz || !existsSync(raiz)) return;
    for (const e of new Set(escritos)) {
      const rel = (path.isAbsolute(e) ? path.relative(raiz, e) : e).replace(/\\/g, '/').replace(/^\.\//, '');
      let real: string;
      try { real = this.dentro(raiz, rel); } catch { continue; }
      if (statSync(real).size > MAX_VERSAO) continue;
      const pasta = this.pastaDasVersoes(bot, rel);
      const hash = createHash('sha256').update(readFileSync(real)).digest('hex').slice(0, 16);
      const antes = this.versoes(bot, rel);
      if (antes[0]?.id.endsWith(hash)) continue;
      mkdirSync(pasta, { recursive: true });
      copyFileSync(real, path.join(pasta, `${Date.now()}-${hash}`));
      for (const v of antes.slice(VERSOES - 1)) rmSync(path.join(pasta, v.id), { force: true });
    }
  }
  versoes(bot: string, caminho: string): { id: string; em: string; bytes: number }[] {
    const pasta = this.pastaDasVersoes(bot, caminho);
    if (!existsSync(pasta)) return [];
    return readdirSync(pasta).filter((n) => /^\d+-[0-9a-f]{16}$/.test(n)).sort((a, b) => Number(b.split('-')[0]) - Number(a.split('-')[0]))
      .map((id) => ({ id, em: new Date(Number(id.split('-')[0])).toISOString(), bytes: statSync(path.join(pasta, id)).size }));
  }
  caminhoDaVersao(bot: string, caminho: string, id: string): string {
    if (!/^\d+-[0-9a-f]{16}$/.test(id)) throw new Error('versão inválida');
    const p = path.join(this.pastaDasVersoes(bot, caminho), id);
    if (!existsSync(p)) throw new Error('essa versão não existe mais');
    return p;
  }
  /** Volta o arquivo para uma versão; a de agora fica guardada antes. */
  voltarVersao(bot: string, caminho: string, id: string): void {
    const alvo = this.doBot(bot, caminho);
    const de = this.caminhoDaVersao(bot, caminho, id);
    this.guardarVersoes(bot, [caminho]);
    if (existsSync(de)) copyFileSync(de, alvo);
  }
}
