// Porta do modo servidor (instalador, passo 5): quando o DarkLune atende fora do computador do dono, ninguém entra sem
// login. Um dono só. A primeira conta nasce por um link de uso único, impresso ao ligar; do link, da senha e das
// sessões só o hash fica no disco (NIGHT_DATA/dono.json).
//
// No computador, só a entrada exclusiva do Tailscale usa esta porta. O QR abre uma sessão sem criar senha.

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
  sessoes?: { hash: string; criada: string; pessoa?: string; aparelho?: string }[];
  /** Quem o dono convidou: entra só nos grupos dele. */
  pessoas?: { id: string; nome: string; canais: string[]; criado: string; sal?: string; senha?: string; convite?: { hash: string; vence: string } }[];
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const idDoAparelho = (hash: string) => sha(hash).slice(0, 24);
const igual = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const derivar = (senha: string, sal: string) => new Promise<string>((ok, erro) => {
  scrypt(senha.normalize('NFKC'), Buffer.from(sal, 'hex'), 32, { N: 32_768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? erro(e) : ok(k.toString('hex'))));
});

/** Quem está do outro lado: o dono, ou alguém que ele convidou para alguns grupos. */
export interface Pessoa { id: string; nome: string; canais: string[] }
export type Quem = 'dono' | Pessoa;
const nomeIgual = (a: string, b: string) => a.trim().toLocaleLowerCase('pt-BR') === b.trim().toLocaleLowerCase('pt-BR');

export type Entrada = { ok: true; sessao: string } | { ok: false; motivo: string };

export class Porta {
  private qr: { codigo: string; vence: number } | null = null;
  private readonly fluxos = new Map<() => void, string>();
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
    for (const [fechar, hash] of this.fluxos) if (!g.sessoes?.some(s => s.hash === hash)) fechar();
  }

  /** O QR só existe na memória deste processo. Ler a tela de novo não estende o prazo. */
  codigo(): string {
    if (!this.qr || this.qr.vence <= this.agora()) this.qr = { codigo: randomBytes(16).toString('base64url'), vence: this.agora() + 300_000 };
    return this.qr.codigo;
  }

  cancelarCodigo(): void { this.qr = null; }

  parear(codigo: string, aparelho: string): string | null {
    if (!this.qr || this.qr.vence <= this.agora() || !igual(sha(codigo), sha(this.qr.codigo))) return null;
    this.qr = null;
    return this.abrirSessao(undefined, aparelho);
  }

  aparelhos() {
    return this.vivas(this.ler()).filter(s => !s.pessoa).map(s => ({ id: idDoAparelho(s.hash), nome: s.aparelho || 'Navegador', desde: s.criada }));
  }

  idDaSessao(sessao: string): string { return idDoAparelho(sha(sessao)); }

  tirarAparelho(id: string): void {
    const g = this.ler();
    this.gravar({ ...g, sessoes: this.vivas(g).filter(s => s.pessoa || idDoAparelho(s.hash) !== id) });
  }

  /** Também encerra o fluxo de eventos que já estava aberto quando o aparelho saiu. */
  aoSair(sessao: string, fechar: () => void): () => void {
    this.fluxos.set(fechar, sha(sessao));
    return () => this.fluxos.delete(fechar);
  }

  esquecerSenha(): void {
    this.cancelarCodigo();
    this.gravar({});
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

  // ---------- Pessoas convidadas ----------

  pessoas(): (Pessoa & { entrou: boolean })[] { return (this.ler().pessoas ?? []).map((p) => ({ id: p.id, nome: p.nome, canais: p.canais, entrou: p.senha !== undefined })); }

  /** Convida para alguns grupos. Devolve o convite (vale 24 horas, uma vez só); no disco fica só o hash. */
  convidarPessoa(nome: string, canais: string[]): { pessoa: Pessoa; convite: string } {
    const g = this.ler();
    if (!g.dono) throw new Error('crie primeiro a sua senha, em "No celular"');
    const limpo = nome.replace(/[<>\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!limpo) throw new Error('escreva o nome da pessoa');
    if (!canais.length) throw new Error('escolha pelo menos um grupo');
    if ((g.pessoas ?? []).some((p) => nomeIgual(p.nome, limpo))) throw new Error('já existe alguém com esse nome');
    const convite = randomBytes(24).toString('base64url');
    const pessoa = { id: randomBytes(9).toString('base64url'), nome: limpo, canais: [...new Set(canais)] };
    this.gravar({ ...g, pessoas: [...(g.pessoas ?? []), { ...pessoa, criado: new Date(this.agora()).toISOString(), convite: { hash: sha(convite), vence: new Date(this.agora() + CONVITE_MS).toISOString() } }] });
    return { pessoa, convite };
  }
  /** Link novo para quem perdeu o convite ou esqueceu a senha: a senha antiga e os aparelhos caem. */
  convidarDeNovo(id: string): string {
    const g = this.ler();
    const p = g.pessoas?.find((x) => x.id === id);
    if (!p) throw new Error('essa pessoa não está mais aqui');
    const convite = randomBytes(24).toString('base64url');
    delete p.sal; delete p.senha;
    p.convite = { hash: sha(convite), vence: new Date(this.agora() + CONVITE_MS).toISOString() };
    this.gravar({ ...g, sessoes: (g.sessoes ?? []).filter((s) => s.pessoa !== id) });
    return convite;
  }
  // O SSE guarda os grupos da abertura. Reabra com as permissões atuais.
  private renovarFluxos(g: Guardado, id: string) {
    for (const [fechar, hash] of this.fluxos) if (g.sessoes?.some(s => s.hash === hash && s.pessoa === id)) fechar();
  }
  renovarFluxosDoGrupo(id: string): void {
    const g = this.ler();
    for (const p of g.pessoas ?? []) if (p.canais.includes(id)) this.renovarFluxos(g, p.id);
  }
  mudarPessoa(id: string, canais: string[]): void {
    const g = this.ler();
    const p = g.pessoas?.find((x) => x.id === id);
    if (!p) throw new Error('essa pessoa não está mais aqui');
    if (!canais.length) throw new Error('escolha pelo menos um grupo');
    p.canais = [...new Set(canais)];
    this.gravar(g);
    this.renovarFluxos(g, id);
  }
  esquecerGrupos(ids: string[]): void {
    const g = this.ler();
    if (!g.pessoas?.some((p) => p.canais.some((id) => ids.includes(id)))) return;
    for (const p of g.pessoas) p.canais = p.canais.filter((id) => !ids.includes(id));
    this.gravar(g);
    for (const p of g.pessoas) this.renovarFluxos(g, p.id);
  }
  tirarPessoa(id: string): void {
    const g = this.ler();
    this.gravar({ ...g, pessoas: (g.pessoas ?? []).filter((p) => p.id !== id), sessoes: (g.sessoes ?? []).filter((s) => s.pessoa !== id) });
  }
  /** De quem é este convite de pessoa, se ainda vale. */
  pessoaDoConvite(convite: string): Pessoa | null {
    const h = sha(convite);
    const p = this.ler().pessoas?.find((x) => x.convite && igual(h, x.convite.hash) && Date.parse(x.convite.vence) > this.agora());
    return p ? { id: p.id, nome: p.nome, canais: p.canais } : null;
  }
  async aceitar(convite: string, senha: string): Promise<Entrada> {
    const espera = this.espera();
    if (espera) return espera;
    if (!this.pessoaDoConvite(convite)) return this.errou('Este convite não vale mais. Peça outro a quem mandou.');
    if (senha.length < SENHA_MINIMA || senha.length > 200) return { ok: false, motivo: `A senha precisa de ${SENHA_MINIMA} letras ou mais.` };
    const sal = randomBytes(16).toString('hex');
    const hash = await derivar(senha, sal);
    // De novo depois da conta demorada: dois cliques com o mesmo convite não criam duas senhas.
    const quem = this.pessoaDoConvite(convite);
    if (!quem) return { ok: false, motivo: 'Este convite não vale mais.' };
    const g = this.ler();
    const p = g.pessoas!.find((x) => x.id === quem.id)!;
    p.sal = sal; p.senha = hash; delete p.convite;
    this.gravar(g);
    return { ok: true, sessao: this.abrirSessao(p.id) };
  }

  /** Cria o dono com o convite (que some) e já abre a sessão. */
  async criarDono(convite: string, senha: string, aparelho?: string): Promise<Entrada> {
    const espera = this.espera();
    if (espera) return espera;
    if (!this.conviteVale(convite)) return this.errou('Este link não vale mais. Reinicie o servidor para receber outro.');
    if (senha.length < SENHA_MINIMA || senha.length > 200) return { ok: false, motivo: `A senha precisa de ${SENHA_MINIMA} letras ou mais.` };
    const sal = randomBytes(16).toString('hex');
    const hash = await derivar(senha, sal);
    // Dois pedidos ao mesmo tempo com o mesmo link: só o primeiro vira dono.
    if (!this.conviteVale(convite)) return { ok: false, motivo: 'Este link não vale mais.' };
    this.gravar({ dono: { sal, senha: hash, criado: new Date(this.agora()).toISOString() }, sessoes: this.vivas(this.ler()) });
    return { ok: true, sessao: this.abrirSessao(undefined, aparelho) };
  }

  async entrar(senha: string, nome = '', aparelho?: string): Promise<Entrada> {
    const espera = this.espera();
    if (espera) return espera;
    const { dono: oDono, pessoas } = this.ler();
    const pessoa = nome.trim() ? pessoas?.find((p) => nomeIgual(p.nome, nome) && p.senha && p.sal) : undefined;
    // Nome que não existe gasta o mesmo tempo e dá o mesmo recado: a tela não conta quem foi convidado.
    const dono = nome.trim() ? { sal: pessoa?.sal ?? '00'.repeat(16), senha: pessoa?.senha ?? '' } : oDono;
    if (!dono) return { ok: false, motivo: 'Este DarkLune ainda não tem dono: use o link que apareceu ao ligar o servidor.' };
    if (senha.length > 200 || !igual(await derivar(senha, dono.sal), dono.senha)) return this.errou(nome.trim() ? 'Nome ou senha errados.' : 'Senha errada.');
    const atual = this.ler();
    if ((pessoa ? atual.pessoas?.find(p => p.id === pessoa.id) : atual.dono)?.senha !== dono.senha) return this.errou('Senha errada.');
    this.erros = 0;
    return { ok: true, sessao: this.abrirSessao(pessoa?.id, aparelho) };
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

  private abrirSessao(pessoa?: string, aparelho?: string): string {
    const sessao = randomBytes(32).toString('base64url');
    const g = this.ler();
    // O limite é por pessoa: convidado entrando muitas vezes não tira o dono dos aparelhos dele.
    const vivas = this.vivas(g);
    const minhas = [...vivas.filter((s) => s.pessoa === pessoa), { hash: sha(sessao), criada: new Date(this.agora()).toISOString(), ...(pessoa ? { pessoa } : { aparelho }) }].slice(-MAX_SESSOES);
    this.gravar({ ...g, sessoes: [...vivas.filter((s) => s.pessoa !== pessoa), ...minhas] });
    return sessao;
  }

  /** Sessão do dono. */
  sessaoVale(sessao: string | null): boolean {
    if (!sessao) return false;
    const h = sha(sessao);
    return this.vivas(this.ler()).some((s) => igual(s.hash, h) && !s.pessoa);
  }

  /** O dono, a pessoa convidada ou ninguém (null). */
  quem(sessao: string | null): Quem | null {
    if (!sessao) return null;
    const h = sha(sessao);
    const g = this.ler();
    const s = this.vivas(g).find((x) => igual(x.hash, h));
    if (!s) return null;
    if (!s.pessoa) return 'dono';
    const p = g.pessoas?.find((x) => x.id === s.pessoa);
    return p ? { id: p.id, nome: p.nome, canais: p.canais } : null;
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
