// Zip pequeno, sem dependência: escreve (para cópia de segurança, pacote e Word) e lê (habilidades e pacotes).
// A leitura recusa caminho que sai da pasta, arquivo cifrado e zip que cresce demais ao abrir.
import { medirOperacao } from '../app/operacao.ts';
import { promisify } from 'node:util';
import { deflateRaw, crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

export interface ArquivoZip { nome: string; dados: Buffer }

export function escreverZip(arquivos: ArquivoZip[]): Buffer {
  return medirOperacao('zip.criar', () => montar(arquivos, a => deflateRawSync(a.dados)));
}

export async function compactar(arquivos: ArquivoZip[]) {
  const comprimir = promisify(deflateRaw);
  const blocos = new Map<ArquivoZip, Buffer>();
  for (const a of arquivos) blocos.set(a, await comprimir(a.dados));
  return medirOperacao('zip.criar', () => montar(arquivos, a => blocos.get(a)!));
}

function montar(arquivos: ArquivoZip[], bloco: (a: ArquivoZip) => Buffer) {
  const partes: Buffer[] = [];
  const central: Buffer[] = [];
  let pos = 0;
  for (const a of arquivos) {
    const nome = Buffer.from(a.nome, 'utf8');
    const comp = bloco(a);
    const crc = crc32(a.dados) >>> 0;
    const comum = Buffer.alloc(26);
    comum.writeUInt16LE(20, 0); comum.writeUInt16LE(0x0800, 2); comum.writeUInt16LE(8, 4); comum.writeUInt32LE(0x5b210000, 6);
    comum.writeUInt32LE(crc, 10); comum.writeUInt32LE(comp.length, 14); comum.writeUInt32LE(a.dados.length, 18); comum.writeUInt16LE(nome.length, 22);
    const local = Buffer.concat([Buffer.from('504b0304', 'hex'), comum, nome, comp]);
    const fim = Buffer.alloc(14);
    fim.writeUInt32LE(pos, 10);
    central.push(Buffer.concat([Buffer.from('504b01021400', 'hex'), comum, fim, nome]));
    partes.push(local);
    pos += local.length;
  }
  const dir = Buffer.concat(central);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(arquivos.length, 8); e.writeUInt16LE(arquivos.length, 10); e.writeUInt32LE(dir.length, 12); e.writeUInt32LE(pos, 16);
  return Buffer.concat([...partes, dir, e]);
}

export function lerZip(b: Buffer, o: { maxArquivos?: number; maxBytes?: number } = {}): ArquivoZip[] {
  const maxArquivos = o.maxArquivos ?? 2000;
  const maxBytes = o.maxBytes ?? 60 * 1024 * 1024;
  let e = b.length - 22;
  while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('esse arquivo não é um zip');
  const total = b.readUInt16LE(e + 10);
  if (total > maxArquivos) throw new Error(`o zip tem arquivos demais (máximo ${maxArquivos})`);
  let p = b.readUInt32LE(e + 16);
  const out: ArquivoZip[] = [];
  let soma = 0;
  for (let i = 0; i < total; i++) {
    if (p + 46 > b.length || b.readUInt32LE(p) !== 0x02014b50) throw new Error('zip estragado');
    const flags = b.readUInt16LE(p + 8); const metodo = b.readUInt16LE(p + 10);
    const comp = b.readUInt32LE(p + 20); const real = b.readUInt32LE(p + 24);
    const nNome = b.readUInt16LE(p + 28); const nExtra = b.readUInt16LE(p + 30); const nCom = b.readUInt16LE(p + 32);
    const modo = b.readUInt32LE(p + 38) >>> 16; const local = b.readUInt32LE(p + 42);
    const nome = b.subarray(p + 46, p + 46 + nNome).toString('utf8').replace(/\\/g, '/');
    p += 46 + nNome + nExtra + nCom;
    if (nome.endsWith('/')) continue;
    if (flags & 1) throw new Error('o zip tem senha');
    if ((modo & 0xf000) === 0xa000) continue; // atalho (symlink)
    if (nome.startsWith('/') || /^[a-z]:/i.test(nome) || nome.split('/').includes('..') || nome.includes('\0')) throw new Error('o zip tem um caminho que sai da pasta');
    soma += real;
    if (soma > maxBytes) throw new Error('o zip é grande demais depois de aberto');
    const ini = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    const bruto = b.subarray(ini, ini + comp);
    if (metodo !== 0 && metodo !== 8) throw new Error('o zip usa uma compressão que não conheço');
    out.push({ nome, dados: metodo === 0 ? Buffer.from(bruto) : medirOperacao('zip.abrir', () => inflateRawSync(bruto, { maxOutputLength: Math.max(1, real) })) });
  }
  return out;
}
