// Porta do modo servidor (instalador, passo 5): quando o Night atende fora do computador do dono, ninguém entra sem
// login. Um dono só. A primeira conta nasce por um link de uso único, impresso ao ligar; do link, da senha e das
// sessões só o hash fica no disco (NIGHT_DATA/dono.json).
//
// No app de computador isto não entra: o servidor atende só em 127.0.0.1, como sempre.

import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const COOKIE = 'night_sessao';
const DIAS = 30;
const CONVITE_MS = 24 * 3_600_000;
const SENHA_MINIMA = 10;
const MAX_SESSOES = 10;

interface Guardado {
  convite?: { hash: string; vence: string };
  dono?: { sal: string; senha: string; criado: string };
  sessoes?: { hash: string; criada: string }[];
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const igual = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const derivar = (senha: string, sal: string) => new Promise<string>((ok, erro) => {
  scrypt(senha.normalize('NFKC'), Buffer.from(sal, 'hex'), 32, { N: 32_768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? erro(e) : ok(k.toString('hex'))));
});

export type Entrada = { ok: true; sessao: string } | { ok: false; motivo: string };

export class Porta {
  private erros = 0;
  private liberaEm = 0;
  constructor(private readonly arquivo: string, private readonly agora: () => number = Date.now) {}

  private ler(): Guardado {
    return existsSync(this.arquivo) ? JSON.parse(readFileSync(this.arquivo, 'utf8')) as Guardado : {};
  }

  private gravar(g: Guardado): void {
    mkdirSync(path.dirname(this.arquivo), { recursive: true });
    writeFileSync(`${this.arquivo}.novo`, JSON.stringify(g, null, 2), { mode: 0o600 });
    renameSync(`${this.arquivo}.novo`, this.arquivo);
  }

  temDono(): boolean { return this.ler().dono !== undefined; }

  /** Convite novo a cada vez que o servidor liga sem dono; o anterior deixa de valer. null = já tem dono. */
  convidar(): string | null {
    const g = this.ler();
    if (g.dono) return null;
    const convite = randomBytes(24).toString('base64url');
    this.gravar({ ...g, convite: { hash: sha(convite), vence: new Date(this.agora() + CONVITE_MS).toISOString() } });
    return convite;
  }

  conviteVale(convite: string): boolean {
    const g = this.ler();
    return !g.dono && g.convite !== undefined && Date.parse(g.convite.vence) > this.agora() && igual(sha(convite), g.convite.hash);
  }

  /** Cria o dono com o convite (que some) e já abre a sessão. */
  async criarDono(convite: string, senha: string): Promise<Entrada> {
    const espera = this.espera();
    if (espera) return espera;
    if (!this.conviteVale(convite)) return this.errou('Este link não vale mais. Reinicie o servidor para receber outro.');
    if (senha.length < SENHA_MINIMA || senha.length > 200) return { ok: false, motivo: `A senha precisa de ${SENHA_MINIMA} letras ou mais.` };
    const sal = randomBytes(16).toString('hex');
    const hash = await derivar(senha, sal);
    // Dois pedidos ao mesmo tempo com o mesmo link: só o primeiro vira dono.
    if (!this.conviteVale(convite)) return { ok: false, motivo: 'Este link não vale mais.' };
    this.gravar({ dono: { sal, senha: hash, criado: new Date(this.agora()).toISOString() }, sessoes: [] });
    return { ok: true, sessao: this.abrirSessao() };
  }

  async entrar(senha: string): Promise<Entrada> {
    const espera = this.espera();
    if (espera) return espera;
    const { dono } = this.ler();
    if (!dono) return { ok: false, motivo: 'Este Night ainda não tem dono: use o link que apareceu ao ligar o servidor.' };
    if (senha.length > 200 || !igual(await derivar(senha, dono.sal), dono.senha)) return this.errou('Senha errada.');
    this.erros = 0;
    return { ok: true, sessao: this.abrirSessao() };
  }

  private espera(): Entrada | null {
    const falta = Math.ceil((this.liberaEm - this.agora()) / 1000);
    return falta > 0 ? { ok: false, motivo: `Muitas tentativas. Espere ${falta} segundos.` } : null;
  }

  /** Depois de 5 erros, cada novo erro dobra a espera (30 s até 15 min). */
  private errou(motivo: string): Entrada {
    this.erros++;
    if (this.erros >= 5) this.liberaEm = this.agora() + Math.min(900_000, 30_000 * 2 ** (this.erros - 5));
    return { ok: false, motivo };
  }

  private vivas(g: Guardado) { return (g.sessoes ?? []).filter((s) => this.agora() - Date.parse(s.criada) < DIAS * 86_400_000); }

  private abrirSessao(): string {
    const sessao = randomBytes(32).toString('base64url');
    const g = this.ler();
    this.gravar({ ...g, sessoes: [...this.vivas(g), { hash: sha(sessao), criada: new Date(this.agora()).toISOString() }].slice(-MAX_SESSOES) });
    return sessao;
  }

  sessaoVale(sessao: string | null): boolean {
    if (!sessao) return false;
    const h = sha(sessao);
    return this.vivas(this.ler()).some((s) => igual(s.hash, h));
  }

  sair(sessao: string | null): void {
    if (!sessao) return;
    const g = this.ler();
    this.gravar({ ...g, sessoes: this.vivas(g).filter((s) => s.hash !== sha(sessao)) });
  }
}

export function sessaoDoCookie(cookie: string | undefined): string | null {
  return new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]{20,100})(?:;|$)`).exec(cookie ?? '')?.[1] ?? null;
}

export function cookieDaSessao(sessao: string, https: boolean): string {
  const vida = sessao ? DIAS * 86_400 : 0;
  return `${COOKIE}=${sessao}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${vida}${https ? '; Secure' : ''}`;
}

/** Endereço público do modo servidor (NIGHT_ENDERECO). Fora do próprio computador e do Tailscale, só https. */
export function enderecoDoServidor(texto: string | undefined): URL | null {
  if (!texto?.trim()) return null;
  const u = new URL(texto.trim());
  if (u.protocol === 'https:' || (u.protocol === 'http:' && enderecoPrivado(u.hostname))) return new URL(u.origin);
  throw new Error(`NIGHT_ENDERECO precisa ser https:// (veio ${u.origin}): sem https, a senha passa aberta pela rede.`);
}

/** 127.0.0.1, localhost e a rede do Tailscale (que já é cifrada: 100.64.0.0/10 e *.ts.net). */
export function enderecoPrivado(host: string): boolean {
  if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.ts.net')) return true;
  const m = /^100\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(host);
  return m !== null && Number(m[1]) >= 64 && Number(m[1]) <= 127;
}
