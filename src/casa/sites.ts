// App com endereço próprio: o que o bot fez (uma pasta com index.html) ganha um nome e abre em http://nome.localhost, neste
// computador, de graça. Pôr na internet é outro passo: usa a conta da pessoa na Netlify, com o sim dela a cada vez, e o
// endereço continua o mesmo quando o app muda. O que vai para o ar é uma cópia: o bot mexer na pasta não muda o app.

import { cpSync, existsSync, readFileSync, renameSync, rmSync, statSync, readdirSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { Guarda } from './guarda.ts';
import { compactar } from './zip.ts';

export interface Site { nome: string; bot: string; pasta: string; em: string; url: string | null; siteId: string | null; publicadoEm: string | null; mudou: boolean; /** O endereço da internet abriu e mostrou este app. */ abriu?: boolean }
export const CHAVE = 'netlify:token';
const API = 'https://api.netlify.com/api/v1'; const MAX_ARQUIVOS = 500; const MAX_BYTES = 40 * 1024 * 1024;
export const SERVE = /\.(html?|css|m?js|json|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|mp3|wav|ogg|mp4|webm|txt|webmanifest|xml|pdf|wasm|csv|glb)$/i;
export interface OpcoesDosSites { pasta: string; token: () => string | null; api?: string; aoMudar?: () => void; agora?: () => Date; esperaMs?: number; /** Só nos testes: abre um endereço. */ abrir?: (url: string) => Promise<{ ok: boolean; texto: string }> }

export class Sites {
  private readonly g: Guarda<{ sites: Site[] }>;
  constructor(private readonly o: OpcoesDosSites) { this.g = new Guarda(path.join(o.pasta, 'sites.json'), () => ({ sites: [] })); }
  listar(): Site[] { return this.g.ler().sites; }
  achar(nome: string): Site | undefined { return this.listar().find((s) => s.nome === nome); }
  private onde(nome: string): string { return path.join(this.o.pasta, nome); }
  private mudar(nome: string, m: Partial<Site>): Site { this.g.mudar((x) => { const s = x.sites.find((y) => y.nome === nome); if (s) Object.assign(s, m); }); this.o.aoMudar?.(); return this.achar(nome)!; }

  /** O que vai na cópia: só arquivo de página. Chave, código do servidor e pasta escondida ficam. */
  private conferir(de: string): string[] {
    const fora: string[] = []; const vao: string[] = []; let soma = 0;
    const andar = (rel: string) => { for (const d of readdirSync(path.join(de, rel), { withFileTypes: true })) { const r = path.join(rel, d.name); if (d.name.startsWith('.') || d.name === 'node_modules' || d.isSymbolicLink()) continue; if (d.isDirectory()) { andar(r); continue; } if (!d.isFile() || !SERVE.test(d.name)) { fora.push(r); continue; } vao.push(r); soma += statSync(path.join(de, r)).size; if (vao.length > MAX_ARQUIVOS || soma > MAX_BYTES) throw new Error('o app passou de 500 arquivos ou 40 MB'); } };
    andar(''); if (!vao.includes('index.html')) throw new Error('a pasta precisa ter um index.html, que é por onde o app abre');
    return vao;
  }
  /** Neste computador. Mesmo nome e mesmo bot: troca o que está no ar aqui. */
  colocar(bot: string, de: string, pasta: string, nome: string): Site {
    const n = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
    if (n.length < 2) throw new Error('dê um nome curto ao app, com letras'); const ja = this.achar(n); if (ja && ja.bot !== bot) throw new Error(`já existe um app chamado ${n}, do ${ja.bot}; escolha outro nome`);
    if (!existsSync(de) || !statSync(de).isDirectory()) throw new Error('essa pasta não existe; diga a pasta que tem o index.html');
    const vao = this.conferir(de); const novo = `${this.onde(n)}.novo`; rmSync(novo, { recursive: true, force: true });
    for (const f of vao) { mkdirSync(path.dirname(path.join(novo, f)), { recursive: true }); cpSync(path.join(de, f), path.join(novo, f)); }
    rmSync(this.onde(n), { recursive: true, force: true }); renameSync(novo, this.onde(n));
    const em = (this.o.agora?.() ?? new Date()).toISOString();
    if (ja) return this.mudar(n, { pasta, em, mudou: ja.url !== null, abriu: false });
    this.g.mudar((x) => { x.sites.push({ nome: n, bot, pasta, em, url: null, siteId: null, publicadoEm: null, mudou: false }); }); this.o.aoMudar?.(); return this.achar(n)!;
  }
  /** O arquivo de um pedido, ou null. */
  arquivo(nome: string, caminho: string): string | null {
    if (!this.achar(nome)) return null; let c: string; try { c = decodeURIComponent(caminho); } catch { return null; }
    const raiz = this.onde(nome); const alvo = path.resolve(raiz, `.${c.endsWith('/') ? `${c}index.html` : c}`);
    if (!alvo.startsWith(raiz + path.sep) || !existsSync(alvo) || !statSync(alvo).isFile()) return null; return alvo;
  }

  private async pedir(caminho: string, m: RequestInit): Promise<any> {
    const t = this.o.token(); if (!t) throw new Error('falta conectar a conta da Netlify, em Ferramentas');
    const r = await fetch(`${this.o.api ?? API}${caminho}`, { ...m, headers: { ...(m.headers as Record<string, string>), Authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(120_000), redirect: 'error' }).catch(() => { throw new Error('a Netlify não respondeu'); });
    if (r.status === 401) throw new Error('a Netlify não aceitou a chave; troque em Ferramentas'); if (r.status === 404 && m.method === 'DELETE') return null;
    const j = await r.json().catch(() => null) as any; if (!r.ok) throw new Error(r.status === 422 ? 'esse nome já é de outra pessoa na Netlify; escolha outro' : `a Netlify recusou (${r.status})`); return j;
  }
  temConta(): boolean { return this.o.token() !== null; }
  /** Na internet, para qualquer pessoa. Quem chama já tem o sim. */
  async publicar(nome: string): Promise<Site> {
    const s = this.achar(nome); if (!s) throw new Error('esse app não existe');
    // Vai o que o dono aprovou, mesmo que a pasta mude enquanto a vez não chega.
    const raiz = this.onde(nome);
    const arquivos = this.conferir(raiz).map((f) => ({ nome: f.split(path.sep).join('/'), dados: readFileSync(path.join(raiz, f)) }));
    // Uma de cada vez por app: a versão velha não pode terminar depois e ficar por cima da nova.
    const vez = (this.publicando.get(nome) ?? Promise.resolve()).catch(() => {}).then(() => this.publicarAgora(nome, s.em, arquivos));
    this.publicando.set(nome, vez);
    return vez;
  }
  private readonly publicando = new Map<string, Promise<unknown>>();
  private async publicarAgora(nome: string, em: string, arquivos: { nome: string; dados: Buffer }[]): Promise<Site> {
    const s = this.achar(nome); if (!s) throw new Error('esse app não existe'); let id = s.siteId;
    if (!id) { const novo = await this.pedir('/sites', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nome }) }); id = String(novo.id); this.mudar(nome, { siteId: id }); }
    const indexPublicado = arquivos.find((f) => f.nome === 'index.html')!.dados.toString('utf8');
    const zip = await compactar(arquivos);
    let d = await this.pedir(`/sites/${encodeURIComponent(id)}/deploys`, { method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: new Uint8Array(zip) });
    for (let i = 0; i < 60 && d.state !== 'ready'; i++) { if (d.state === 'error') throw new Error('a Netlify não conseguiu pôr no ar'); await new Promise((ok) => setTimeout(ok, this.o.esperaMs ?? 2000)); d = await this.pedir(`/deploys/${encodeURIComponent(d.id)}`, { method: 'GET' }); }
    if (d.state !== 'ready') throw new Error('a Netlify ainda está preparando; olhe de novo em alguns minutos');
    const url = String(d.ssl_url ?? d.url ?? ''); if (!/^https:\/\//.test(url)) throw new Error('a Netlify não disse o endereço');
    const abriu = await this.conferirNoAr(url, indexPublicado);
    const mudou = this.achar(nome)?.em !== em;
    return this.mudar(nome, { url, abriu, publicadoEm: (this.o.agora?.() ?? new Date()).toISOString(), mudou });
  }
  /** Abre o endereço como qualquer pessoa e vê se é mesmo este app: a Netlify dizer que recebeu não basta. */
  private async conferirNoAr(url: string, index: string): Promise<boolean> {
    const abrir = this.o.abrir ?? (async (u: string) => { const r = await fetch(u, { signal: AbortSignal.timeout(20_000), headers: { 'Cache-Control': 'no-cache' } }); return { ok: r.ok, texto: (await r.text()).slice(0, 2_000_000) }; });
    const normalizar = (t: string) => t.replace(/\r\n/g, '\n').trim();
    const esperado = normalizar(index);
    if (!esperado) return false;
    for (let i = 0; i < 6; i++) {
      const r = await abrir(url).catch(() => null);
      if (r?.ok && normalizar(r.texto) === esperado) return true;
      await new Promise((ok) => setTimeout(ok, this.o.esperaMs ?? 3000));
    }
    return false;
  }
  async tirarDoAr(nome: string): Promise<void> { const s = this.achar(nome); if (!s?.siteId) return; await this.pedir(`/sites/${encodeURIComponent(s.siteId)}`, { method: 'DELETE' }); this.mudar(nome, { url: null, siteId: null, publicadoEm: null, mudou: false, abriu: false }); }
  tirar(nome: string): void { const s = this.achar(nome); if (!s) return; if (s.siteId) throw new Error('tire da internet primeiro'); rmSync(this.onde(nome), { recursive: true, force: true }); this.g.mudar((x) => { x.sites = x.sites.filter((y) => y.nome !== nome); }); this.o.aoMudar?.(); }
}
