// Notificação no aparelho (Web Push), direto do DarkLune para o serviço do navegador, sem empresa no meio. O conteúdo vai
// cifrado (RFC 8291): só o aparelho que se inscreveu lê. A chave do servidor (VAPID, RFC 8292) fica no cofre.

import { createCipheriv, createECDH, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, sign } from 'node:crypto';
import type { Cofre } from './cofre.ts';

export interface Inscricao { endpoint: string; keys: { p256dh: string; auth: string } }
const CHAVE = 'push:vapid';
const b64 = (b: Buffer | string) => Buffer.from(b as Buffer).toString('base64url');

export function chaveDoServidor(cofre: Cofre): { publica: string; privada: string } {
  const g = cofre.ler(CHAVE);
  if (g) return JSON.parse(g) as { publica: string; privada: string };
  const jwk = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
  const k = { publica: b64(Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x!, 'base64url'), Buffer.from(jwk.y!, 'base64url')])), privada: jwk.d! };
  cofre.guardar(CHAVE, JSON.stringify(k));
  return k;
}

/** Cifra o texto para um aparelho (aes128gcm). `teste` fixa a chave e o sal para conferir com o exemplo do padrão. */
export function cifrar(texto: string, keys: Inscricao['keys'], teste?: { privada: Buffer; sal: Buffer }): Buffer {
  const deles = Buffer.from(keys.p256dh, 'base64url');
  const ecdh = createECDH('prime256v1');
  if (teste) ecdh.setPrivateKey(teste.privada); else ecdh.generateKeys();
  const nossa = ecdh.getPublicKey();
  const sal = teste?.sal ?? randomBytes(16);
  const h = (ikm: Buffer, salt: Buffer, info: Buffer, n: number) => Buffer.from(hkdfSync('sha256', ikm, salt, info, n));
  const ikm = h(ecdh.computeSecret(deles), Buffer.from(keys.auth, 'base64url'), Buffer.concat([Buffer.from('WebPush: info\0'), deles, nossa]), 32);
  const c = createCipheriv('aes-128-gcm', h(ikm, sal, Buffer.from('Content-Encoding: aes128gcm\0'), 16), h(ikm, sal, Buffer.from('Content-Encoding: nonce\0'), 12));
  const corpo = Buffer.concat([c.update(Buffer.concat([Buffer.from(texto), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const cab = Buffer.alloc(5);
  cab.writeUInt32BE(4096, 0); cab.writeUInt8(nossa.length, 4);
  return Buffer.concat([sal, cab, nossa, corpo]);
}

export function autorizacao(endpoint: string, k: { publica: string; privada: string }, contato: string, agora = Date.now()): string {
  const pub = Buffer.from(k.publica, 'base64url');
  const chave = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: k.privada, x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)) } });
  const corpo = `${b64('{"typ":"JWT","alg":"ES256"}')}.${b64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(agora / 1000) + 12 * 3600, sub: contato }))}`;
  return `vapid t=${corpo}.${b64(sign('sha256', Buffer.from(corpo), { key: chave, dsaEncoding: 'ieee-p1363' }))}, k=${k.publica}`;
}

/** Só os serviços de push dos navegadores: um endereço qualquer viraria um jeito de o servidor chamar outros sites. */
const SERVICOS = /(^|\.)(googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/;
export function inscricaoValida(v: unknown): v is Inscricao {
  const i = v as Inscricao | null;
  try {
    const u = new URL(i!.endpoint);
    return u.protocol === 'https:' && SERVICOS.test(u.hostname) && Buffer.from(i!.keys.p256dh, 'base64url').length === 65 && Buffer.from(i!.keys.auth, 'base64url').length === 16;
  } catch { return false; }
}

/** 'fim' = o aparelho cancelou: tirar da lista. */
export async function mandarPush(i: Inscricao, texto: string, k: { publica: string; privada: string }, contato: string): Promise<'ok' | 'fim' | 'erro'> {
  try {
    const r = await fetch(i.endpoint, { method: 'POST', signal: AbortSignal.timeout(15_000), headers: { Authorization: autorizacao(i.endpoint, k, contato), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high' }, body: new Uint8Array(cifrar(texto.slice(0, 3000), i.keys)) });
    await r.body?.cancel();
    return r.ok ? 'ok' : r.status === 404 || r.status === 410 ? 'fim' : 'erro';
  } catch { return 'erro'; }
}
