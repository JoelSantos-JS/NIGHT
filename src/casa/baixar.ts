// Traz para a pasta do bot o que uma ferramenta gerou: o arquivo que veio na resposta, ou o do link que ela deu (os
// links de áudio e vídeo costumam valer poucos minutos). Só endereço público por https; nunca a rede de casa.

import { lookup } from 'node:dns/promises';
import { createWriteStream, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { BlockList, isIP } from 'node:net';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const TIPOS: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav',
  'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/flac': 'flac', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'application/pdf': 'pdf', 'text/csv': 'csv', 'text/plain': 'txt', 'application/json': 'json', 'application/zip': 'zip',
};
const MAX = 500 * 1024 * 1024;
const casa = new BlockList();
for (const [ip, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const) casa.addSubnet(ip, n, 'ipv4');
for (const [ip, n] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96]] as const) casa.addSubnet(ip, n, 'ipv6');
export const daRedeDeCasa = (ip: string): boolean => { const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1] ?? ip; return isIP(v4) === 4 ? casa.check(v4, 'ipv4') : isIP(v4) === 6 ? casa.check(v4, 'ipv6') : true; };

export async function enderecoPublico(url: string, achar: (h: string) => Promise<{ address: string }[]> = (h) => lookup(h, { all: true })): Promise<URL> {
  const u = new URL(url);
  if (u.protocol !== 'https:' || u.username || u.password) throw new Error('só baixo de endereço https, sem senha nele');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const ips = isIP(host) ? [{ address: host }] : await achar(host);
  if (!ips.length || ips.some((x) => daRedeDeCasa(x.address))) throw new Error('esse endereço é da rede daqui, não da internet');
  return u;
}

/** Nome simples, com a extensão do tipo que veio. */
export function nomeDoArquivo(pedido: string, tipo: string): string {
  const t = tipo.split(';')[0]!.trim().toLowerCase();
  const ext = TIPOS[t];
  if (!ext) throw new Error(`não baixo arquivo do tipo ${t || 'desconhecido'}`);
  const base = path.basename(pedido.replace(/\\/g, '/')).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'arquivo';
  return `${base}.${ext}`;
}

export async function baixar(url: string, nome: string, pasta: string, o: { pedir?: typeof fetch; achar?: (h: string) => Promise<{ address: string }[]>; max?: number } = {}): Promise<{ arquivo: string; bytes: number }> {
  let onde = await enderecoPublico(url, o.achar);
  for (let i = 0; i < 6; i++) {
    const r = await (o.pedir ?? fetch)(onde, { redirect: 'manual', signal: AbortSignal.timeout(15 * 60_000) });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { await r.body?.cancel(); onde = await enderecoPublico(new URL(r.headers.get('location')!, onde).href, o.achar); continue; }
    if (!r.ok || !r.body) throw new Error(`o endereço respondeu ${r.status}${r.status === 403 || r.status === 410 ? ': o link pode ter vencido, gere de novo' : ''}`);
    let tipo = r.headers.get('content-type') ?? '';
    if (/octet-stream|^$/.test(tipo)) tipo = Object.entries(TIPOS).find(([, e]) => onde.pathname.toLowerCase().endsWith(`.${e}`))?.[0] ?? tipo;
    const arquivo = nomeDoArquivo(nome || onde.pathname, tipo);
    mkdirSync(pasta, { recursive: true });
    let bytes = 0; const max = o.max ?? MAX;
    const conta = new Transform({ transform(p: Buffer, _e, ok) { bytes += p.length; ok(bytes > max ? new Error('o arquivo é grande demais') : null, p); } });
    const destino = path.join(pasta, arquivo);
    try { await pipeline(Readable.fromWeb(r.body as any), conta, createWriteStream(destino)); } catch (e) { rmSync(destino, { force: true }); throw e; }
    return { arquivo, bytes };
  }
  throw new Error('o endereço redireciona sem parar');
}

/** O que veio dentro da resposta (imagem, áudio, arquivo em base64). */
export function guardarDados(dados: string, tipo: string, nome: string, pasta: string): string {
  const arquivo = nomeDoArquivo(nome, tipo);
  mkdirSync(pasta, { recursive: true });
  writeFileSync(path.join(pasta, arquivo), Buffer.from(dados, 'base64'));
  return arquivo;
}
