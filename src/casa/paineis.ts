// Painel que se atualiza: o bot faz a página uma vez, e o programa troca os dados dela sozinho, no mesmo endereço, sem
// modelo e sem gastar nada. Os dados moram num bloco <script type="application/json" id="dados"> da própria página.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { Guarda } from './guarda.ts';
import { buscarPagina, linhasDaPagina, MINIMO } from './vigias.ts';

export interface FonteDoPainel { nome: string; url?: string; app?: string; ferramenta?: string; argumentos?: Record<string, unknown> }
export interface Painel {
  id: string; bot: string; arquivo: string; nome: string; fontes: FonteDoPainel[]; minutos: number; ligado: boolean; criadoEm: string;
  tentou: string | null; atualizado: string | null; erro: string | null;
}
const MAX_PAINEIS = 20; const MAX_FONTES = 8; const MAX_LETRAS = 200_000;
const BLOCO = /(<script\b(?=[^>]*\bid=["']dados["'])(?=[^>]*\btype=["']application\/json["'])[^>]*>)([\s\S]*?)(<\/script>)/i;

/** Troca o que está no bloco de dados. O "<" sai escapado: dado de fora nunca fecha o bloco nem vira código. */
export function porDados(html: string, dados: unknown): string | null {
  if (!BLOCO.test(html)) return null;
  const j = JSON.stringify(dados).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return html.replace(BLOCO, (_t, a: string, _m, z: string) => `${a}${j}${z}`);
}

export interface OpcoesDosPaineis {
  arquivo: string;
  caminho: (bot: string, arquivo: string) => string;
  impede: () => Promise<string | null>;
  app?: (id: string, ferramenta: string, args: Record<string, unknown>) => Promise<string>;
  buscar?: (url: string) => Promise<{ corpo: string; tipo: string }>;
  aoMudar?: (bot: string) => void;
  agora?: () => number;
}

export class Paineis {
  private readonly g: Guarda<{ paineis: Painel[] }>;
  private timer: NodeJS.Timeout | null = null;
  private andando = false;
  constructor(private readonly o: OpcoesDosPaineis) { this.g = new Guarda(o.arquivo, () => ({ paineis: [] })); }
  private agora() { return this.o.agora?.() ?? Date.now(); }
  listar(): Painel[] { return this.g.ler().paineis; }

  private async ler(f: FonteDoPainel): Promise<unknown> {
    const r = f.url ? await (this.o.buscar ?? buscarPagina)(f.url) : this.o.app ? { corpo: await this.o.app(f.app!, f.ferramenta!, f.argumentos ?? {}), tipo: 'text/plain' } : null;
    if (!r) throw new Error('nenhum app conectado');
    if (/json/.test(r.tipo) || /^\s*[[{]/.test(r.corpo)) { if (r.corpo.length > MAX_LETRAS) throw new Error('resposta grande demais: peça só os campos que o painel usa'); try { return JSON.parse(r.corpo); } catch { /* texto que só parece JSON */ } }
    return linhasDaPagina(r.corpo, r.tipo).slice(0, 500);
  }

  /** Lê as fontes e grava na página. Fonte que falhou fica com o último dado bom, e a página sabe qual foi. */
  private async atualizar(p: Painel): Promise<Painel> {
    const onde = this.o.caminho(p.bot, p.arquivo); if (!existsSync(onde)) throw new Error('a página do painel não existe mais');
    let antes: Record<string, unknown> = {}; try { antes = JSON.parse(BLOCO.exec(readFileSync(onde, 'utf8'))?.[2] || '{}').fontes ?? {}; } catch { /* primeira vez */ }
    const lidas = await Promise.all(p.fontes.map(async (f) => { try { return { nome: f.nome, dado: await this.ler(f), erro: null }; } catch (e) { return { nome: f.nome, dado: Object.hasOwn(antes, f.nome) ? antes[f.nome] : null, erro: (e as Error).message.slice(0, 200) }; } }));
    const em = new Date(this.agora()).toISOString(); const falhas = lidas.filter((x) => x.erro);
    const atualizado = falhas.length === lidas.length ? p.atualizado : em;
    // Lê a página de novo depois de buscar: o bot pode ter mexido no desenho enquanto isso.
    const novo = porDados(readFileSync(onde, 'utf8'), { atualizadoEm: atualizado, fontes: Object.fromEntries(lidas.map((x) => [x.nome, x.dado])), erros: Object.fromEntries(falhas.map((x) => [x.nome, x.erro])) });
    if (novo === null) throw new Error('a página não tem o bloco <script type="application/json" id="dados">');
    writeFileSync(`${onde}.novo`, novo); renameSync(`${onde}.novo`, onde);
    return { ...p, tentou: em, atualizado, erro: falhas.length ? falhas.map((x) => `${x.nome}: ${x.erro}`).join('; ').slice(0, 300) : null };
  }

  /** Já enche a página uma vez; se nenhuma fonte responde, não cria. */
  async criar(p: { bot: string; arquivo: string; nome: string; fontes: FonteDoPainel[]; minutos?: number }): Promise<Painel> {
    const arquivo = p.arquivo.replace(/\\/g, '/').replace(/^\.\//, ''); if (!/\.html?$/i.test(arquivo)) throw new Error('o painel é uma página .html');
    if (!p.nome.trim()) throw new Error('falta o nome do painel');
    if (!p.fontes.length || p.fontes.length > MAX_FONTES) throw new Error(`diga de 1 a ${MAX_FONTES} fontes`);
    for (const f of p.fontes) { if (!/^[a-zA-Z][\w]{0,30}$/.test(f.nome)) throw new Error(`nome de fonte inválido: "${f.nome}" (letras e números, sem espaço)`); if (!f.url === !(f.app && f.ferramenta)) throw new Error(`fonte ${f.nome}: diga o endereço, ou o app e a ferramenta que lê`); }
    if (new Set(p.fontes.map((f) => f.nome)).size !== p.fontes.length) throw new Error('duas fontes com o mesmo nome');
    const outros = this.listar().filter((x) => !(x.bot === p.bot && x.arquivo === arquivo)); if (outros.length >= MAX_PAINEIS) throw new Error(`já são ${MAX_PAINEIS} painéis: tire um antes`);
    const minimo = p.fontes.some((f) => f.url) ? MINIMO.url : MINIMO.app;
    const novo = await this.atualizar({ id: randomUUID().slice(0, 8), bot: p.bot, arquivo, nome: p.nome.trim().slice(0, 80), fontes: p.fontes, minutos: Math.min(7 * 1440, Math.max(minimo, Math.round(p.minutos ?? 60))), ligado: true, criadoEm: new Date(this.agora()).toISOString(), tentou: null, atualizado: null, erro: null });
    if (!novo.atualizado) throw new Error(`nenhuma fonte respondeu: ${novo.erro}`);
    this.g.mudar((x) => { x.paineis = [...x.paineis.filter((y) => !(y.bot === novo.bot && y.arquivo === novo.arquivo)), novo]; }); this.o.aoMudar?.(novo.bot);
    return novo;
  }
  ligar(id: string, ligado: boolean): void { this.g.mudar((x) => { const p = x.paineis.find((y) => y.id === id); if (p) p.ligado = ligado; }); }
  tirar(id: string): void { this.g.mudar((x) => { x.paineis = x.paineis.filter((y) => y.id !== id); }); }

  async agoraMesmo(id: string): Promise<Painel> {
    const p = this.listar().find((x) => x.id === id); if (!p) throw new Error('esse painel não existe mais');
    let r: Painel; try { r = await this.atualizar(p); } catch (e) { r = { ...p, tentou: new Date(this.agora()).toISOString(), erro: (e as Error).message.slice(0, 300) }; }
    this.g.mudar((x) => { const y = x.paineis.find((z) => z.id === id); if (y) Object.assign(y, { tentou: r.tentou, atualizado: r.atualizado, erro: r.erro }); }); this.o.aoMudar?.(p.bot);
    return r;
  }
  async tick(): Promise<number> {
    if (this.andando) return 0;
    this.andando = true; let n = 0;
    try {
      const vez = this.listar().filter((p) => p.ligado && this.agora() - Date.parse(p.tentou ?? p.criadoEm) >= p.minutos * 60_000);
      if (!vez.length || await this.o.impede()) return 0;
      for (const p of vez) { await this.agoraMesmo(p.id); n++; }
    } finally { this.andando = false; }
    return n;
  }
  iniciar(ms = 60_000): void { if (this.timer) return; this.timer = setInterval(() => { void this.tick().catch((e: Error) => console.error(`[paineis] ${e.message}`)); }, ms); this.timer.unref(); }
  parar(): void { if (this.timer) clearInterval(this.timer); this.timer = null; }
}
