// A caixa de e-mail dos bots: lê por IMAP e manda por SMTP, sem biblioteca, sempre com conexão cifrada. A senha (de
// app) mora no cofre e nunca vai para o bot. Ler é livre para o bot que o dono ligou; mandar espera o sim, sempre.

import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { connect, type TLSSocket } from 'node:tls';
import type { Cofre } from './cofre.ts';

export interface Caixa { endereco: string; nome: string; imap: string; smtp: string; bots: string[] }
export interface Resumo { id: string; de: string; assunto: string; data: string; lido: boolean }
export interface Mensagem extends Resumo { para: string; responderPara: string; referencia: string; texto: string; anexos: string[] }

/** Servidores conhecidos pelo fim do endereço. Fora da lista, a pessoa escreve os dois. */
const CONHECIDOS: Record<string, [string, string]> = {
  'gmail.com': ['imap.gmail.com:993', 'smtp.gmail.com:465'], 'googlemail.com': ['imap.gmail.com:993', 'smtp.gmail.com:465'],
  'icloud.com': ['imap.mail.me.com:993', ''], 'yahoo.com': ['imap.mail.yahoo.com:993', 'smtp.mail.yahoo.com:465'], 'yahoo.com.br': ['imap.mail.yahoo.com:993', 'smtp.mail.yahoo.com:465'],
  'zoho.com': ['imap.zoho.com:993', 'smtp.zoho.com:465'],
};
export const servidoresDe = (endereco: string): { imap: string; smtp: string } => { const c = CONHECIDOS[endereco.split('@')[1]?.toLowerCase() ?? '']; return { imap: c?.[0] ?? '', smtp: c?.[1] ?? '' }; };

const ENDERECO = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9](?:[a-z0-9.-]{0,250}[a-z0-9])?$/i;
export const enderecoVale = (e: string): boolean => ENDERECO.test(e) && !e.includes('..');
const SERVIDOR = /^([a-z0-9][a-z0-9.-]{1,250}):(\d{2,5})$/i;
const MAX_LER = 3 * 1024 * 1024;

/** Conversa por linhas numa conexão cifrada, com prazo. */
class Linha {
  private buf = Buffer.alloc(0);
  private acorda: (() => void) | null = null;
  private erro: Error | null = null;
  private constructor(private readonly s: TLSSocket) {
    s.on('data', (d: Buffer) => { this.buf = Buffer.concat([this.buf, d]); this.acorda?.(); });
    const cair = (e?: Error) => { this.erro ??= e ?? new Error('o servidor de e-mail desligou'); this.acorda?.(); };
    s.on('error', cair); s.on('close', () => cair());
    s.setTimeout(30_000, () => { cair(new Error('o servidor de e-mail não respondeu')); s.destroy(); });
  }
  static async abrir(servidor: string, ca?: string): Promise<Linha> {
    const m = SERVIDOR.exec(servidor);
    if (!m) throw new Error(`servidor inválido: ${servidor || '(vazio)'}. Escreva assim: imap.exemplo.com:993`);
    const s = connect({ host: m[1]!, port: Number(m[2]), servername: /^[\d.]+$/.test(m[1]!) ? undefined : m[1]!, ...(ca ? { ca } : {}) });
    const l = new Linha(s);
    await new Promise<void>((ok, falhou) => { s.once('secureConnect', ok); s.once('error', (e) => falhou(new Error(`não consegui falar com ${m[1]}: ${e.message}`))); s.once('timeout', () => falhou(new Error(`${m[1]} não respondeu`))); });
    return l;
  }
  private async esperar(): Promise<void> { if (this.erro) throw this.erro; await new Promise<void>((ok) => { this.acorda = ok; }); this.acorda = null; }
  async linha(): Promise<string> {
    for (;;) {
      const i = this.buf.indexOf('\r\n');
      if (i >= 0) { const l = this.buf.subarray(0, i).toString('utf8'); this.buf = this.buf.subarray(i + 2); return l; }
      if (this.buf.length > 1_000_000) throw new Error('resposta estranha do servidor de e-mail');
      await this.esperar();
    }
  }
  async bytes(n: number): Promise<Buffer> { while (this.buf.length < n) await this.esperar(); const b = this.buf.subarray(0, n); this.buf = this.buf.subarray(n); return b; }
  mandar(t: string | Buffer): void { this.s.write(t); }
  fechar(): void { this.s.destroy(); }
}

const aspas = (t: string) => { if (/[\r\n\0]/.test(t)) throw new Error('texto inválido'); return `"${t.replace(/[\\"]/g, '\\$&')}"`; };

class Imap {
  private n = 0;
  private constructor(private readonly l: Linha) {}
  static async entrar(servidor: string, usuario: string, senha: string, ca?: string): Promise<Imap> {
    const l = await Linha.abrir(servidor, ca);
    try {
      await l.linha();
      const i = new Imap(l);
      await i.pedir(`LOGIN ${aspas(usuario)} ${aspas(senha)}`).catch(() => { throw new Error('o e-mail não aceitou a senha. No Gmail, use uma senha de app'); });
      return i;
    } catch (e) { l.fechar(); throw e; }
  }
  /** Manda um comando e junta as respostas; literais ({n}) vêm inteiros. */
  async pedir(comando: string, literal?: Buffer): Promise<{ linha: string; literais: Buffer[] }[]> {
    const tag = `n${++this.n}`; const out: { linha: string; literais: Buffer[] }[] = [];
    this.l.mandar(`${tag} ${comando}\r\n`);
    for (;;) {
      let linha = await this.l.linha(); const literais: Buffer[] = [];
      if (literal && linha.startsWith('+')) { this.l.mandar(literal); this.l.mandar('\r\n'); literal = undefined; continue; }
      for (let m = /\{(\d+)\}$/.exec(linha); m; m = /\{(\d+)\}$/.exec(linha)) {
        const n = Number(m[1]);
        if (n > MAX_LER * 2) throw new Error('e-mail grande demais');
        literais.push(Buffer.from(await this.l.bytes(n)));
        linha = `${linha.slice(0, m.index)}\u0000${await this.l.linha()}`;
      }
      if (linha.startsWith(`${tag} `)) { if (/^\S+ OK/i.test(linha)) return out; throw new Error(`o e-mail recusou: ${linha.replace(/^\S+ (NO|BAD) ?/i, '').slice(0, 200)}`); }
      out.push({ linha, literais });
    }
  }
  fechar(): void { this.l.mandar('zz LOGOUT\r\n'); this.l.fechar(); }
}

// ---------- Ler a mensagem ----------

const decodificar = (b: Buffer, charset: string): string => { try { return new TextDecoder(charset || 'utf-8').decode(b); } catch { return new TextDecoder('windows-1252').decode(b); } };
const deQP = (t: string, noCabecalho = false): Buffer => {
  const x = noCabecalho ? t.replace(/_/g, ' ') : t.replace(/[ \t]+$/gm, '').replace(/=\r?\n/g, '');
  const out: number[] = [];
  for (let i = 0; i < x.length; i++) { const m = x[i] === '=' ? /^[0-9a-f]{2}/i.exec(x.slice(i + 1, i + 3)) : null; if (m) { out.push(parseInt(m[0], 16)); i += 2; } else out.push(...(x.charCodeAt(i) < 256 ? [x.charCodeAt(i)] : Buffer.from(x[i]!))); }
  return Buffer.from(out);
};
/** =?utf-8?B?...?= nos cabeçalhos. */
export const deCabecalho = (v: string): string => v.replace(/(\?=)\s+(=\?)/g, '$1$2').replace(/=\?([^?*]+)(?:\*[^?]*)?\?([bq])\?([^?]*)\?=/gi, (_t, c: string, e: string, d: string) => decodificar(e.toLowerCase() === 'b' ? Buffer.from(d, 'base64') : deQP(d, true), c)).replace(/[\u0000-\u001f]+/g, ' ').trim();

function partir(cru: Buffer): { cab: Map<string, string>; corpo: Buffer } {
  let i = cru.indexOf('\r\n\r\n'); let pulo = 4;
  if (i < 0) { i = cru.indexOf('\n\n'); pulo = 2; }
  const topo = (i < 0 ? cru : cru.subarray(0, i)).toString('utf8').replace(/\r?\n[ \t]+/g, ' ');
  const cab = new Map<string, string>();
  for (const l of topo.split(/\r?\n/)) { const m = /^([\w-]+):\s*(.*)$/.exec(l); if (m && !cab.has(m[1]!.toLowerCase())) cab.set(m[1]!.toLowerCase(), m[2]!); }
  return { cab, corpo: i < 0 ? Buffer.alloc(0) : cru.subarray(i + pulo) };
}
const parametro = (v: string, nome: string) => { const m = new RegExp(`(?:^|;)\\s*${nome}\\*?=(?:"((?:[^"\\\\]|\\\\.)*)"|([^;\\s]+))`, 'i').exec(v); return m ? deCabecalho(decodeURIComponentSeguro((m[1] ?? m[2] ?? '').replace(/^[\w-]+''/, ''))) : ''; };
const decodeURIComponentSeguro = (t: string) => { try { return decodeURIComponent(t); } catch { return t; } };
const deHtml = (h: string) => h.replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, '').replace(/<(br|\/p|\/div|\/tr|\/h\d|\/li)\b[^>]*>/gi, '\n').replace(/<li\b[^>]*>/gi, '- ')
  .replace(/<a\b[^>]*href="(https?:[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, '$2 ($1)').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_t, n: string) => (Number(n) < 0x110000 ? String.fromCodePoint(Number(n)) : '')).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

function juntarPartes(cru: Buffer, r: { puro: string[]; html: string[]; anexos: string[] }, fundo = 0): void {
  const { cab, corpo } = partir(cru);
  const tipo = cab.get('content-type') ?? 'text/plain';
  const limite = parametro(tipo, 'boundary');
  if (/^multipart\//i.test(tipo) && limite && fundo < 8) {
    const marca = Buffer.from(`--${limite}`); let de = corpo.indexOf(marca);
    for (let i = 0; de >= 0 && i < 100; i++) {
      const ate = corpo.indexOf(marca, de + marca.length);
      if (ate < 0 || corpo.subarray(de + marca.length, de + marca.length + 2).toString() === '--') break;
      const ini = corpo.indexOf('\n', de) + 1;
      if (ini > 0 && ini < ate) juntarPartes(corpo.subarray(ini, ate), r, fundo + 1);
      de = ate;
    }
    return;
  }
  const nome = parametro(cab.get('content-disposition') ?? '', 'filename') || parametro(tipo, 'name');
  if (nome || /^attachment/i.test(cab.get('content-disposition') ?? '') || !/^text\//i.test(tipo)) { r.anexos.push(nome || tipo.split(';')[0]!); return; }
  const jeito = (cab.get('content-transfer-encoding') ?? '').toLowerCase().trim();
  const b = jeito === 'base64' ? Buffer.from(corpo.toString('latin1'), 'base64') : jeito === 'quoted-printable' ? deQP(corpo.toString('latin1')) : corpo;
  (/^text\/html/i.test(tipo) ? r.html : r.puro).push(decodificar(b, parametro(tipo, 'charset')));
}
export function lerMensagem(cru: Buffer): Omit<Mensagem, 'id' | 'lido'> {
  const { cab } = partir(cru); const r = { puro: [] as string[], html: [] as string[], anexos: [] as string[] };
  juntarPartes(cru, r);
  const c = (k: string) => deCabecalho(cab.get(k) ?? '');
  const texto = (r.puro.join('\n').trim() || deHtml(r.html.join('\n'))).replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return { de: c('from'), para: c('to'), responderPara: c('reply-to') || c('from'), assunto: c('subject') || '(sem assunto)', data: c('date'), referencia: c('message-id'), texto, anexos: r.anexos };
}
/** "Ana <ana@x.com>" -> "ana@x.com" */
export const soEndereco = (v: string): string => { const m = /<([^<>]+)>\s*$/.exec(v) ?? /([^\s<>,;]+@[^\s<>,;]+)/.exec(v); return m && enderecoVale(m[1]!) ? m[1]! : ''; };

// ---------- Escrever a mensagem ----------

const paraCabecalho = (t: string) => { const x = t.replace(/[\r\n\0]+/g, ' ').trim(); return /^[\x20-\x7e]*$/.test(x) ? x : (x.match(/[\s\S]{1,18}/gu) ?? []).map((p) => `=?utf-8?B?${Buffer.from(p).toString('base64')}?=`).join('\r\n '); };
export function montarMensagem(m: { de: string; nome: string; para: string[]; assunto: string; texto: string; respondendo?: string }): Buffer {
  const id = `<${randomBytes(16).toString('hex')}@${m.de.split('@')[1]}>`;
  const ref = m.respondendo && /^<[^<>\s]{3,300}>$/.test(m.respondendo) ? [`In-Reply-To: ${m.respondendo}`, `References: ${m.respondendo}`] : [];
  const nome = m.nome.replace(/["\\<>]/g, '');
  return Buffer.from([
    `From: ${nome ? `${/^[\x20-\x7e]*$/.test(nome) ? `"${nome}"` : paraCabecalho(nome)} <${m.de}>` : m.de}`, `To: ${m.para.join(', ')}`, `Subject: ${paraCabecalho(m.assunto)}`, `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`, `Message-ID: ${id}`, ...ref,
    'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', Buffer.from(m.texto.replace(/\r?\n/g, '\r\n')).toString('base64').replace(/.{1,76}/g, '$&\r\n').trimEnd(),
  ].join('\r\n'));
}

async function mandarSmtp(servidor: string, usuario: string, senha: string, de: string, para: string[], corpo: Buffer, ca?: string, somenteTeste = false): Promise<void> {
  const l = await Linha.abrir(servidor, ca);
  const resposta = async (certo: number, oque: string, auth = false) => {
    let t: string;
    do t = await l.linha(); while (/^\d{3}-/.test(t));
    const codigo = /^\d{3}(?= |$)/.exec(t)?.[0];
    if (codigo && Math.floor(Number(codigo) / 100) === certo) return;
    // O servidor pode repetir as credenciais em base64 na resposta ao AUTH.
    if (auth) throw new Error(codigo ? `${oque} (${codigo})` : oque);
    throw new Error(`${oque}: ${t.slice(4, 200)}`);
  };
  const fala = async (t: string, certo: number, oque: string) => { l.mandar(`${t}\r\n`); await resposta(certo, oque, t.startsWith('AUTH ')); };
  try {
    await resposta(2, 'o servidor não atendeu');
    await fala('EHLO night.local', 2, 'o servidor não atendeu');
    await fala(`AUTH PLAIN ${Buffer.from(`\0${usuario}\0${senha}`).toString('base64')}`, 2, 'o e-mail não aceitou a senha');
    if (somenteTeste) {
      l.mandar('QUIT\r\n');
      return;
    }
    await fala(`MAIL FROM:<${de}>`, 2, 'o servidor recusou o remetente');
    for (const p of para) await fala(`RCPT TO:<${p}>`, 2, `o servidor recusou ${p}`);
    await fala('DATA', 3, 'o servidor recusou a mensagem');
    l.mandar(corpo.toString('latin1').replace(/^\./gm, '..')); await fala('\r\n.', 2, 'o servidor não confirmou o envio');
    l.mandar('QUIT\r\n');
  } finally { l.fechar(); }
}

export class Correio {
  private readonly arquivo: string;
  /** `ca`: só nos testes, para o servidor falso. */
  constructor(pasta: string, private readonly cofre: Cofre, private readonly ca?: string) { this.arquivo = path.join(pasta, 'correio.json'); }

  caixa(): Caixa | null { return existsSync(this.arquivo) ? JSON.parse(readFileSync(this.arquivo, 'utf8')) as Caixa : null; }
  pode(bot: string): boolean { return this.caixa()?.bots.includes(bot) ?? false; }
  private senha(): string { const s = this.cofre.ler('correio:senha'); if (!s) throw new Error('a senha do e-mail não está mais guardada; conecte de novo'); return s; }
  private async imap<T>(c: Caixa, senha: string, f: (i: Imap) => Promise<T>): Promise<T> { const i = await Imap.entrar(c.imap, c.endereco, senha, this.ca); try { return await f(i); } finally { i.fechar(); } }

  /** Só guarda depois de entrar de verdade. */
  async salvar(d: { endereco: string; nome: string; senha: string; imap: string; smtp: string; bots: string[] }): Promise<void> {
    const endereco = d.endereco.trim();
    if (!enderecoVale(endereco)) throw new Error('esse endereço de e-mail não parece certo');
    const pronto = servidoresDe(endereco); const antes = this.caixa();
    const c: Caixa = { endereco, nome: d.nome.trim().slice(0, 80), imap: d.imap.trim() || pronto.imap, smtp: d.smtp.trim() || pronto.smtp, bots: [...new Set(d.bots)] };
    if (!SERVIDOR.test(c.imap) || !SERVIDOR.test(c.smtp)) throw new Error('escreva o servidor de receber e o de enviar, assim: imap.exemplo.com:993 e smtp.exemplo.com:465');
    const mesma = antes && antes.endereco === c.endereco && antes.imap === c.imap && antes.smtp === c.smtp;
    // A senha guardada só vale para a mesma conta e o mesmo servidor: trocar o servidor pede a senha de novo.
    const senha = d.senha.replace(/^(\w{4}) (\w{4}) (\w{4}) (\w{4})$/, '$1$2$3$4') || (mesma ? this.senha() : '');
    if (!senha) throw new Error('escreva a senha do e-mail');
    await this.imap(c, senha, (i) => i.pedir('EXAMINE INBOX'));
    await mandarSmtp(c.smtp, c.endereco, senha, c.endereco, [], Buffer.alloc(0), this.ca, true);
    this.cofre.guardar('correio:senha', senha);
    mkdirSync(path.dirname(this.arquivo), { recursive: true });
    writeFileSync(this.arquivo, `${JSON.stringify(c, null, 2)}\n`, { mode: 0o600 });
  }
  tirar(): void { if (existsSync(this.arquivo)) writeFileSync(this.arquivo, 'null'); this.cofre.tirar('correio:senha'); }

  private aberta(): Caixa { const c = this.caixa(); if (!c) throw new Error('nenhum e-mail conectado'); return c; }

  async listar(procura = '', quantos = 15): Promise<Resumo[]> {
    const c = this.aberta();
    return this.imap(c, this.senha(), async (i) => {
      await i.pedir('EXAMINE INBOX');
      const q = procura.replace(/[\r\n\0]/g, ' ').trim().slice(0, 200);
      const r = q ? await i.pedir(`UID SEARCH CHARSET UTF-8 TEXT {${Buffer.byteLength(q)}}`, Buffer.from(q)) : await i.pedir('UID SEARCH ALL');
      const ids = r.flatMap((x) => (/^\* SEARCH/i.test(x.linha) ? x.linha.split(/\s+/).slice(2) : [])).filter((x) => /^\d+$/.test(x)).map(Number).sort((a, b) => b - a).slice(0, Math.min(40, Math.max(1, quantos)));
      if (!ids.length) return [];
      const l = await i.pedir(`UID FETCH ${ids.join(',')} (UID FLAGS BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])`);
      return l.flatMap((x) => { const id = /\bUID (\d+)/i.exec(x.linha)?.[1]; if (!id || !x.literais[0]) return []; const m = lerMensagem(x.literais[0]); return [{ id, de: m.de, assunto: m.assunto, data: m.data, lido: /\\Seen/i.test(x.linha) }]; }).sort((a, b) => Number(b.id) - Number(a.id));
    });
  }
  async ler(id: string): Promise<Mensagem> {
    if (!/^\d{1,10}$/.test(id)) throw new Error('id inválido');
    const c = this.aberta();
    return this.imap(c, this.senha(), async (i) => {
      await i.pedir('EXAMINE INBOX');
      const r = (await i.pedir(`UID FETCH ${id} (UID FLAGS BODY.PEEK[]<0.${MAX_LER}>)`)).find((x) => x.literais[0]);
      if (!r) throw new Error('esse e-mail não existe mais');
      return { id, lido: /\\Seen/i.test(r.linha), ...lerMensagem(r.literais[0]!) };
    });
  }
  conferirEnvio(para: string[], assunto: string, texto: string): void {
    this.aberta();
    if (!para.length || para.length > 5) throw new Error('escreva de 1 a 5 endereços');
    const ruim = para.find((p) => !enderecoVale(p));
    if (ruim) throw new Error(`"${ruim}" não é um endereço de e-mail`);
    if (!assunto.trim() || !texto.trim()) throw new Error('falta o assunto ou o texto');
  }
  async enviar(m: { para: string[]; assunto: string; texto: string; respondendo?: string }): Promise<void> {
    this.conferirEnvio(m.para, m.assunto, m.texto);
    const c = this.aberta();
    await mandarSmtp(c.smtp, c.endereco, this.senha(), c.endereco, m.para, montarMensagem({ de: c.endereco, nome: c.nome, ...m }), this.ca);
  }
}
