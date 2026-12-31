import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, open, readFile, readdir, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { binFfmpeg } from '../transcricao/midia.ts';

export function larguraDaPrevia(q: URLSearchParams) {
  const valores = q.getAll('largura');
  if (valores.length !== 1 || !['160', '480', '640', '960'].includes(valores[0]!)) return null;
  return Number(valores[0]);
}

// Não entrega GIF, SVG, APNG, WebP animado ou formato desconhecido ao conversor.
// Só precisamos do cabeçalho. Se a largura não estiver nele, preservamos a imagem.
function larguraEstatica(b: Buffer): number {
  if (b.length < 30) return 0;
  if (b[0] === 255 && b[1] === 216) {
    for (let i = 2; i + 9 <= b.length && b[i] === 255;) {
      const marca = b[i + 1]!;
      if (marca === 255) { i++; continue; }
      if (marca >= 0xc0 && marca <= 0xc3) return b.readUInt16BE(i + 7);
      if (marca === 0xda) break;
      i += 2 + b.readUInt16BE(i + 2);
    }
  } else if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    switch (b.toString('ascii', 12, 16)) {
      case 'VP8X': return b[20]! & 2 ? 0 : b.readUIntLE(24, 3) + 1;
      case 'VP8L': return (b.readUInt16LE(21) & 0x3fff) + 1;
      case 'VP8 ': return b.readUInt16LE(26) & 0x3fff;
    }
  } else if (b.readUInt32BE(0) === 0x89504e47) {
    for (let i = 8; i + 8 <= b.length; i += 12 + b.readUInt32BE(i)) {
      const nome = b.toString('ascii', i + 4, i + 8);
      if (nome === 'acTL') return 0;
      if (nome === 'IDAT') return b.readUInt32BE(16);
    }
  }
  return 0;
}

// O FFmpeg que já reduz fotos em transcricao/midia usa libwebp. Só lê a imagem
// pelo descritor aberto, sem resolver URLs, listas ou padrões de nomes de arquivos.
async function converter(origem: string | Buffer, largura: number, pasta: string) {
  const entrada = join(pasta, '.entrada');
  const saida = join(pasta, '.saida.webp');
  await mkdir(pasta, { recursive: true });
  if (typeof origem !== 'string') await writeFile(entrada, origem);
  // A conversão espera na fila. Se o caminho virou atalho para outro lugar nesse meio-tempo, não vale mais.
  else if (await realpath(origem) !== origem) throw new Error('a imagem mudou de lugar');
  const f = await open(typeof origem === 'string' ? origem : entrada, 'r');
  try {
    const cab = Buffer.alloc(128 * 1024);
    const { bytesRead } = await f.read(cab, 0, cab.length, 0);
    if (larguraEstatica(cab.subarray(0, bytesRead)) <= largura) return null;
    await new Promise<void>((ok, erro) => {
      const processo = spawn(binFfmpeg(), ['-nostdin', '-v', 'error', '-y', '-threads', '1',
        '-protocol_whitelist', 'pipe', '-f', 'image2pipe', '-i', 'pipe:0', '-frames:v', '1',
        '-filter_threads', '1', '-vf', 'scale=' + largura + ':-1', '-c:v', 'libwebp', '-quality', '80', '-threads', '1', saida],
      { windowsHide: true, stdio: [f.fd, 'ignore', 'ignore'], timeout: 15000 });
      processo.once('error', erro);
      processo.once('close', codigo => codigo === 0 ? ok() : erro(Error('falha ao reduzir imagem')));
    });
    return await readFile(saida);
  } finally {
    await f.close();
    if (typeof origem !== 'string') await unlink(entrada);
    await unlink(saida).catch(() => {});
  }
}

export class Miniaturas {
  private readonly pasta: string;
  private fila = Promise.resolve();
  private readonly pendentes = new Map<string, Promise<Buffer | null>>();
  private indice?: Map<string, number>;
  private bytes = 0;

  constructor(data: string, private gerar = converter, private teto = 64 * 1024 * 1024) {
    this.pasta = join(data, 'miniaturas');
  }

  // Só recebe o caminho já autorizado pela rota, ou os bytes da foto do Garimpo.
  async obter(origem: string | Buffer, largura: number) {
    if (typeof origem !== 'string' && larguraEstatica(origem) <= largura) return null;
    const hash = createHash('sha256').update('v1:' + largura + ':');
    let tamanho: number;
    if (typeof origem === 'string') {
      origem = await realpath(origem);
      const s = await stat(origem, { bigint: true });
      tamanho = Number(s.size);
      hash.update([origem, s.size, s.mtimeNs, s.ctimeNs].join(':'));
    } else { tamanho = origem.length; hash.update(origem); }
    const nome = hash.digest('hex') + '.webp';
    const pendente = this.pendentes.get(nome);
    if (pendente) return pendente;
    const pedido = this.buscar(nome, origem, largura, tamanho).finally(() => this.pendentes.delete(nome));
    this.pendentes.set(nome, pedido);
    return pedido;
  }

  private async buscar(nome: string, origem: string | Buffer, largura: number, tamanho: number) {
    // Acertos em disco não esperam na fila de conversão. Um marcador vazio
    // evita repetir uma conversão que ficou maior que a própria entrada.
    const pronto = await readFile(join(this.pasta, nome)).catch(() => null);
    if (pronto) return pronto.length ? pronto : null;
    const trabalho = this.fila.then(async () => {
      const webp = await this.gerar(origem, largura, this.pasta);
      if (!webp) return null;
      const menor = webp.length < tamanho;
      await this.guardar(nome, menor ? webp : Buffer.alloc(0));
      return menor ? webp : null;
    });
    this.fila = trabalho.then(() => {}, () => {});
    return trabalho;
  }

  private async guardar(nome: string, b: Buffer) {
    if (b.length > this.teto) return;
    if (!this.indice) {
      await mkdir(this.pasta, { recursive: true });
      const entradas = [];
      for (const f of await readdir(this.pasta)) {
        if (!/^[a-f0-9]{64}\.webp$/.test(f)) continue;
        const s = await stat(join(this.pasta, f));
        entradas.push({ f, bytes: s.size, em: s.mtimeMs });
      }
      this.indice = new Map(entradas.sort((a, b) => a.em - b.em).map(x => [x.f, x.bytes]));
      this.bytes = entradas.reduce((n, e) => n + e.bytes, 0);
    }
    for (const [f, tamanho] of this.indice) {
      if (this.bytes + b.length <= this.teto && this.indice.size < 2000) break;
      await unlink(join(this.pasta, f));
      this.indice.delete(f);
      this.bytes -= tamanho;
    }
    const parcial = join(this.pasta, '.parcial');
    await writeFile(parcial, b);
    await rename(parcial, join(this.pasta, nome));
    this.indice.set(nome, b.length);
    this.bytes += b.length;
  }
}
