// Vigia: o programa olha uma página ou um app de tempos em tempos, sem modelo e sem gastar nada, e só acorda o bot
// quando aparece algo novo, com só a diferença. A primeira olhada é o ponto de partida: o que já existia não conta.

import { createHash, randomUUID } from 'node:crypto';
import { enderecoPublico } from './baixar.ts';
import { Guarda } from './guarda.ts';

export interface Vigia {
  id: string; bot: string; nome: string; pedido: string;
  /** Página pública, ou ferramenta só de leitura de um app conectado. */
  url?: string; app?: string; ferramenta?: string; argumentos?: Record<string, unknown>;
  /** Só acorda se o que é novo tem uma destas palavras. */
  soSe: string[];
  minutos: number; ligado: boolean; criadoEm: string;
  olhou: string | null; olhadas: number; acordou: number; ultimaVez: string | null; erro: string | null; erros: number;
}
interface Guardado { vigias: Vigia[]; vistos: Record<string, string[]> }

export const MINIMO: Record<'url' | 'app', number> = { url: 15, app: 10 };
const MAX_VIGIAS = 40; const MAX_LINHAS = 4000; const ERROS_PARA_AVISAR = 5;
const marca = (l: string) => createHash('sha1').update(l).digest('base64url').slice(0, 14);
const liso = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** Resposta de API: "campo: valor", um por linha. */
function linhasDoJson(v: unknown, onde = '', out: string[] = []): string[] {
  if (out.length >= MAX_LINHAS || v === null || v === undefined) return out;
  if (Array.isArray(v)) v.forEach((x) => linhasDoJson(x, onde, out));
  else if (typeof v === 'object') for (const [k, x] of Object.entries(v)) linhasDoJson(x, onde ? `${onde}.${k}` : k, out);
  else out.push(`${onde}: ${String(v).slice(0, 500)}`);
  return out;
}
/** O texto de uma página, uma linha por pedaço. Relógio, contador e código ficam de fora: mudam sempre e não dizem nada. */
export function linhasDaPagina(corpo: string, tipo = 'text/html'): string[] {
  if (/json/.test(tipo) || /^\s*[[{]/.test(corpo)) { try { return [...new Set(linhasDoJson(JSON.parse(corpo)))].slice(0, MAX_LINHAS); } catch { /* não era JSON inteiro */ } }
  const t = /html|xml/.test(tipo) || /^\s*</.test(corpo)
    ? corpo.replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<\/?(p|div|li|tr|h\d|br|section|article|td|th|item|entry|title|link|description|pubDate)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
    : corpo;
  return [...new Set(t.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l.length >= 3 && !/^(há |ha )?\d+\s*(s|seg|segundos?|min|minutos?|h|horas?|dias?|seconds?|minutes?|hours?|days?)( atr[aá]s| ago)?$/i.test(l) && !/^(\d{1,2}:\d{2}(:\d{2})?|\d+)$/.test(l)))].slice(0, MAX_LINHAS);
}

export interface OpcoesDasVigias {
  arquivo: string;
  pedir: (bot: string, titulo: string, pedido: string, dados: string) => Promise<void>;
  impede: () => Promise<string | null>;
  /** Só ferramenta de leitura; quem liga confere antes. */
  app?: (id: string, ferramenta: string, args: Record<string, unknown>) => Promise<string>;
  avisar?: (v: Vigia, texto: string) => void;
  buscar?: (url: string) => Promise<{ corpo: string; tipo: string }>;
  agora?: () => number;
}

export async function buscarPagina(url: string, o: { pedir?: typeof fetch; achar?: (h: string) => Promise<{ address: string }[]> } = {}): Promise<{ corpo: string; tipo: string }> {
  let onde = await enderecoPublico(url, o.achar);
  for (let i = 0; i < 6; i++) {
    const r = await (o.pedir ?? fetch)(onde, { redirect: 'manual', signal: AbortSignal.timeout(30_000), headers: { 'user-agent': 'Mozilla/5.0 (vigia de pagina)', 'accept-language': 'pt-BR,pt;q=0.9,en;q=0.7' } });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { await r.body?.cancel(); onde = await enderecoPublico(new URL(r.headers.get('location')!, onde).href, o.achar); continue; }
    if (!r.ok) throw new Error(`a página respondeu ${r.status}`);
    return { corpo: (await r.text()).slice(0, 3_000_000), tipo: r.headers.get('content-type') ?? '' };
  }
  throw new Error('a página redireciona sem parar');
}

export class Vigias {
  private readonly g: Guarda<Guardado>;
  private timer: NodeJS.Timeout | null = null;
  private olhando = false;
  constructor(private readonly o: OpcoesDasVigias) { this.g = new Guarda(o.arquivo, () => ({ vigias: [], vistos: {} })); }
  private agora() { return this.o.agora?.() ?? Date.now(); }

  listar(): Vigia[] { return this.g.ler().vigias; }

  /** Olha uma vez para ter o ponto de partida; se não der para ler, não cria. */
  async criar(p: { bot: string; nome: string; pedido: string; url?: string; app?: string; ferramenta?: string; argumentos?: Record<string, unknown>; soSe?: string[]; minutos?: number }): Promise<{ vigia: Vigia; linhas: number }> {
    const nome = p.nome.replace(/\s+/g, ' ').trim().slice(0, 80); const pedido = p.pedido.trim().slice(0, 1500);
    if (!nome || pedido.length < 5) throw new Error('falta o nome ou o que fazer quando mudar');
    if (!p.url === !(p.app && p.ferramenta)) throw new Error('diga a página, ou o app e a ferramenta que lê');
    if (this.listar().length >= MAX_VIGIAS) throw new Error(`já são ${MAX_VIGIAS} vigias: tire uma antes`);
    const minutos = Math.min(7 * 1440, Math.max(MINIMO[p.url ? 'url' : 'app'], Math.round(p.minutos ?? 60)));
    const v: Vigia = { id: randomUUID().slice(0, 8), bot: p.bot, nome, pedido, ...(p.url ? { url: p.url } : { app: p.app!, ferramenta: p.ferramenta!, argumentos: p.argumentos ?? {} }), soSe: (p.soSe ?? []).map((x) => x.trim()).filter(Boolean).slice(0, 12), minutos, ligado: true, criadoEm: new Date(this.agora()).toISOString(), olhou: new Date(this.agora()).toISOString(), olhadas: 1, acordou: 0, ultimaVez: null, erro: null, erros: 0 };
    const linhas = await this.ler(v);
    if (!linhas.length) throw new Error('essa página vem vazia para quem só lê: ela monta tudo depois de abrir. Use outra fonte (RSS, API, um app conectado) ou uma rotina com o navegador');
    this.g.mudar((x) => { x.vigias = x.vigias.filter((y) => !(y.bot === v.bot && y.nome === v.nome)); x.vigias.push(v); x.vistos[v.id] = linhas.map(marca); });
    return { vigia: v, linhas: linhas.length };
  }

  ligar(id: string, ligado: boolean): void { this.g.mudar((x) => { const v = x.vigias.find((y) => y.id === id); if (v) { v.ligado = ligado; v.erros = 0; v.erro = null; } }); }
  tirar(id: string): void { this.g.mudar((x) => { x.vigias = x.vigias.filter((y) => y.id !== id); delete x.vistos[id]; }); }

  private async ler(v: Vigia): Promise<string[]> {
    if (v.url) { const r = await (this.o.buscar ?? buscarPagina)(v.url); return linhasDaPagina(r.corpo, r.tipo); }
    if (!this.o.app) throw new Error('nenhum app conectado');
    return linhasDaPagina(await this.o.app(v.app!, v.ferramenta!, v.argumentos ?? {}), 'text/plain');
  }

  /** Uma volta. Devolve quem acordou. */
  async tick(): Promise<string[]> {
    if (this.olhando) return [];
    this.olhando = true; const acordou: string[] = [];
    try {
      const vez = this.listar().filter((v) => v.ligado && this.agora() - Date.parse(v.olhou ?? v.criadoEm) >= v.minutos * 60_000);
      if (!vez.length || await this.o.impede()) return [];
      for (const v of vez) {
        const em = new Date(this.agora()).toISOString();
        try {
          const linhas = await this.ler(v); const vistos = new Set(this.g.ler().vistos[v.id] ?? []);
          const novas = linhas.filter((l) => !vistos.has(marca(l)));
          const servem = v.soSe.length ? novas.filter((l) => v.soSe.some((p) => liso(l).includes(liso(p)))) : novas;
          // Guarda antes de acordar: se o bot cair, a mesma novidade não volta para sempre. O que saiu da página continua visto.
          this.g.mudar((x) => { const y = x.vigias.find((z) => z.id === v.id); if (!y) return; Object.assign(y, { olhou: em, olhadas: y.olhadas + 1, erro: null, erros: 0, ...(servem.length ? { acordou: y.acordou + 1, ultimaVez: em } : {}) }); x.vistos[v.id] = [...new Set([...linhas.map(marca), ...vistos])].slice(0, MAX_LINHAS * 2); });
          if (servem.length) { acordou.push(v.id); await this.o.pedir(v.bot, v.nome, v.pedido, `Só o que é novo em ${v.url ?? `${v.app} (${v.ferramenta})`} desde a última olhada:\n${servem.slice(0, 80).map((l) => `- ${l.slice(0, 500)}`).join('\n')}${servem.length > 80 ? `\n(e mais ${servem.length - 80})` : ''}`); }
        } catch (e) {
          const erro = (e as Error).message.slice(0, 200); let n = 0;
          this.g.mudar((x) => { const y = x.vigias.find((z) => z.id === v.id); if (y) { y.olhou = em; y.erro = erro; n = y.erros += 1; } });
          if (n === ERROS_PARA_AVISAR) this.o.avisar?.(v, `Não consigo mais ler: ${erro}. Continuo tentando.`);
        }
      }
    } finally { this.olhando = false; }
    return acordou;
  }

  iniciar(ms = 60_000): void { if (this.timer) return; this.timer = setInterval(() => { void this.tick().catch(() => undefined); }, ms); this.timer.unref(); }
  parar(): void { if (this.timer) clearInterval(this.timer); this.timer = null; }
}
