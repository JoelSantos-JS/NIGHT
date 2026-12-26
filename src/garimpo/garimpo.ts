// O garimpo: abre a Biblioteca de Anúncios da Meta no navegador do DarkLune (a tela aparece ao vivo), uma busca por vez e
// com pausa, junta as ofertas e abre a página de venda das melhores para achar o preço. Sem API, sem chave e sem conta.
//
// Trava: pediram login, verificação ou pausa, ele para e avisa. Não troca de conta, de perfil nem de rede, não resolve
// verificação e não volta sozinho. Quem decide continuar é a pessoa, e entrar no Facebook é escolha dela.
import type { Page } from 'playwright-core';
import { Guarda } from '../casa/guarda.ts';
import { abreBusca, buscasFora, juntaBusca, nomeDaLingua, PAISES, precoFora } from './fora.ts';
import { bloqueou, doJson, doTexto, FUNIS, precos, type Anuncio } from './ler.ts';
import { chavePagina, limpar, mercado, ofertas, PADRAO, porPais, regua, termos, type Mercado, type Oferta, type PaginaLida, type Perfil } from './nota.ts';

/** A janela dele no navegador do DarkLune: perfil próprio, separado dos bots. */
export const JANELA = 'garimpo';
const MAX_ANUNCIOS = 6000; const MAX_BUSCAS = 60; const PAGINAS_POR_VEZ = 12;

export type Fase = 'novo' | 'lendo' | 'paginas' | 'parado' | 'bloqueado' | 'erro' | 'fim';
export interface Andamento { fase: Fase; texto: string; termo: string; feitas: number; total: number; achados: number; em: string | null; fila: string[]; assunto: string; para: string | null }
interface Guardado { perfil: Perfil; anuncios: Anuncio[]; paginas: Record<string, PaginaLida & { em: string }>; lidos: Record<string, { em: string; n: number }>; andamento: Andamento }
export interface Ritmo { abrir: number; rolar: number; rolagens: number; entre: () => number; pagina: number }
/** Devagar de propósito: é o passo de alguém olhando. */
const RITMO: Ritmo = { abrir: 7500, rolar: 3200, rolagens: 8, entre: () => 25_000 + Math.random() * 20_000, pagina: 3000 };

export interface OpcoesDoGarimpo {
  arquivo: string;
  /** Usa a página da janela dele; espera enquanto a pessoa estiver no controle. */
  usar: <T>(f: (p: Page) => Promise<T>, sinal: AbortSignal) => Promise<T>;
  permitido: (url: string) => Promise<string | null>;
  disponivel: () => boolean;
  aoMudar?: () => void;
  /** Acabou, parou ou foi barrado. */
  aoTerminar?: (a: Andamento, resumo: string) => void;
  biblioteca?: string; ritmo?: Partial<Ritmo>; agora?: () => number;
}

const NOVO: Andamento = { fase: 'novo', texto: '', termo: '', feitas: 0, total: 0, achados: 0, em: null, fila: [], assunto: '', para: null };
const reais = (n: number) => `R$ ${n.toFixed(2).replace('.', ',').replace(',00', '')}`;

export function paraAbrir(l: Oferta[]): Oferta[] {
  return l.filter((o) => o.passou && !o.paginaAberta && !abreBusca(o.chave).termo.startsWith('pagina:') && /^https?:/.test(o.link))
    .sort((a, b) => Number(b.rodada) - Number(a.rodada)).slice(0, PAGINAS_POR_VEZ);
}

export class Garimpo {
  private readonly g: Guarda<Guardado>; private readonly r: Ritmo;
  private fim: AbortController | null = null; private rodando: Promise<void> | null = null;
  constructor(private readonly o: OpcoesDoGarimpo) {
    this.r = { ...RITMO, ...o.ritmo };
    this.g = new Guarda(o.arquivo, () => ({ perfil: { ...PADRAO }, anuncios: [], paginas: {}, lidos: {}, andamento: { ...NOVO } }));
  }
  private agora() { return this.o.agora?.() ?? Date.now(); }
  private hoje() { return new Date(this.agora()).toISOString(); }
  /** O programa fechou no meio: fica parado com o botão de continuar, e não volta sozinho. */
  abrir(): void { if (/lendo|paginas/.test(this.g.ler().andamento.fase)) this.anda({ fase: 'parado', texto: 'O DarkLune fechou no meio do garimpo.' }); }
  private anda(m: Partial<Andamento>): Andamento { const a = this.g.mudar((x) => { x.andamento = { ...x.andamento, ...m, em: this.hoje() }; }).andamento; this.o.aoMudar?.(); return a; }

  ver(): { perfil: Perfil; andamento: Andamento; ofertas: Oferta[]; mercado: Mercado | null; anuncios: number; buscas: number; pronto: boolean } {
    const x = this.g.ler(); const l = ofertas(x.anuncios, x.perfil, x.paginas, this.agora());
    return { perfil: x.perfil, andamento: x.andamento, ofertas: l, mercado: mercado(l), anuncios: x.anuncios.length, buscas: Object.keys(x.lidos).length, pronto: this.o.disponivel() };
  }
  mudarPerfil(p: Record<string, unknown>): void { this.g.mudar((x) => { x.perfil = limpar({ ...x.perfil, ...p }); }); this.o.aoMudar?.(); }
  limparTudo(): void { if (this.fim) throw new Error('pare o garimpo antes'); this.g.mudar((x) => { x.anuncios = []; x.paginas = {}; x.lidos = {}; x.andamento = { ...NOVO }; }); this.o.aoMudar?.(); }

  comecar(p: { assunto?: string; buscas?: number; para?: string | null; paises?: string[]; /** O assunto na língua de cada país. */ assuntos?: Record<string, string> } = {}): Andamento {
    if (this.fim) throw new Error('já tem um garimpo andando');
    if (!this.o.disponivel()) throw new Error('não achei Edge nem Chrome neste computador: instale um dos dois');
    const x = this.g.ler(); const n = Math.min(MAX_BUSCAS, Math.max(1, Math.round(p.buscas ?? 8)));
    const lidos = new Set(Object.keys(x.lidos));
    const onde = [...new Set((p.paises?.length ? p.paises : ['BR']).map((c) => c.trim().toUpperCase()))];
    for (const c of onde) if (!Object.hasOwn(PAISES, c)) throw new Error(`não conheço o país ${c}`);
    if (n < onde.length) throw new Error(`escolha pelo menos ${onde.length} buscas para consultar todos os países`);
    // Um país de cada vez, revezando: se parar no meio, já viu um pouco de todos.
    const filas = onde.map((c) => {
      const assunto = p.assuntos?.[c] ?? p.assunto ?? '';
      return c === 'BR' ? termos(assunto, x.perfil, n, lidos) : buscasFora(c, assunto, lidos);
    }); const fila: string[] = [];
    for (let i = 0; fila.length < n && filas.some((f) => i < f.length); i++) for (const f of filas) if (f[i] !== undefined && fila.length < n) fila.push(f[i]!);
    if (!fila.length) throw new Error('não sobrou busca nova: escreva um assunto');
    this.g.mudar((x) => { for (const a of x.anuncios) delete a.rodada; });
    return this.soltar({ ...NOVO, fila, total: fila.length, assunto: (p.assunto ?? '').trim().slice(0, 200), para: p.para ?? null });
  }
  /** Segue de onde parou, só quando a pessoa manda. */
  continuar(): Andamento {
    if (this.fim) throw new Error('já tem um garimpo andando');
    const a = this.g.ler().andamento; if (!a.fila.length) throw new Error('não ficou nada para continuar');
    return this.soltar(a);
  }
  private soltar(a: Andamento): Andamento {
    this.fim = new AbortController(); const r = this.anda({ ...a, fase: 'lendo', texto: 'Abrindo a Biblioteca de Anúncios', termo: '' });
    this.rodando = this.rodar(this.fim.signal).catch((e: Error) => { this.acaba({ fase: 'erro', texto: `Parei: ${e.message.split('\n')[0]!.slice(0, 200)}` }); }).finally(() => { this.fim = null; this.rodando = null; this.o.aoMudar?.(); });
    return r;
  }
  get andando(): boolean { return this.rodando !== null; }
  async parar(): Promise<void> { this.fim?.abort(); await this.rodando; }
  private acaba(m: Partial<Andamento> & { texto: string }): void { const a = this.anda({ ...m, termo: '' }); this.o.aoTerminar?.(a, this.resumo(10)); }
  private espera(ms: number, sinal: AbortSignal): Promise<void> { return new Promise((ok) => { if (sinal.aborted) return ok(); const t = setTimeout(fim, ms); function fim() { clearTimeout(t); sinal.removeEventListener('abort', fim); ok(); } sinal.addEventListener('abort', fim); }); }

  private async rodar(sinal: AbortSignal): Promise<void> {
    let vazias = 0;
    for (;;) {
      const a = this.g.ler().andamento; const termo = a.fila[0]; if (!termo || sinal.aborted) break;
      const b = abreBusca(termo); const nome = `"${b.termo}"${b.pais === 'BR' ? '' : `, ${PAISES[b.pais]!.nome}`}`; this.anda({ termo, texto: `Lendo ${nome}` });
      const r = await this.ler(termo, sinal); if (sinal.aborted) break;
      vazias = r.anuncios.length ? 0 : vazias + 1;
      // Três buscas seguidas sem nada também é a Meta fechando a porta: melhor parar do que insistir.
      if (r.barrado || vazias >= 3) { this.acaba({ fase: 'bloqueado', texto: r.barrado ? 'A Meta pediu login, verificação ou uma pausa. Parei aqui.' : 'Três buscas seguidas voltaram vazias. Parei: pode ser a Meta pedindo pausa.' }); return; }
      const novos = this.guardar(r.anuncios, termo);
      this.g.mudar((x) => { x.lidos[termo] = { em: this.hoje(), n: r.anuncios.length }; });
      this.anda({ fila: a.fila.slice(1), feitas: a.feitas + 1, achados: a.achados + novos, texto: `${r.anuncios.length} anúncios em ${nome}` });
      if (a.fila.length > 1) await this.espera(this.r.entre(), sinal);
    }
    if (!sinal.aborted) await this.abrirPaginas(sinal);
    if (sinal.aborted) { this.anda({ fase: 'parado', texto: 'Você parou o garimpo.', termo: '' }); return; }
    const n = this.ver().ofertas.filter((o) => o.passou).length; const g = regua(this.g.ler().perfil);
    this.acaba({ fase: 'fim', texto: n ? `${n} ${n === 1 ? 'oferta passou' : 'ofertas passaram'} na sua régua: ${g.dias} dias no ar e ${g.variacoes} variações.` : `Nenhuma oferta tem ${g.dias} dias no ar e ${g.variacoes} variações. Tente outro assunto ou peça menos prova.` });
  }

  private endereco(busca: string): string {
    const { pais, termo } = abreBusca(busca);
    const q = new URLSearchParams({ active_status: 'active', ad_type: 'all', country: pais, media_type: 'all', search_type: 'keyword_unordered', 'sort_data[mode]': 'total_impressions', 'sort_data[direction]': 'desc', q: termo });
    return `${this.o.biblioteca ?? 'https://www.facebook.com/ads/library/'}?${q}`;
  }
  private async ler(termo: string, sinal: AbortSignal): Promise<{ anuncios: Anuncio[]; barrado: boolean }> {
    return this.o.usar(async (p) => {
      const vistos = new Map<string, Anuncio>(); let mais: boolean | null = null;
      const somar = (t: string) => { const r = doJson(t); for (const a of r.anuncios) vistos.set(a.id, a); if (r.temMais !== null) mais = r.temMais; };
      const ouvir = (r: { url(): string; text(): Promise<string> }) => { if (/graphql/.test(r.url())) void r.text().then((t) => { if (t.includes('collation_count')) somar(t); }).catch(() => undefined); };
      p.on('response', ouvir);
      try {
        await p.goto(this.endereco(termo), { waitUntil: 'domcontentloaded', timeout: 60_000 });
        await this.espera(this.r.abrir, sinal);
        somar(await p.evaluate(`[...document.querySelectorAll('script[type="application/json"]')].map((x) => x.textContent || '').filter((x) => x.includes('collation_count') || x.includes('has_next_page')).join('\\n')`) as string);
        const tela = async () => await p.evaluate('document.body ? document.body.innerText : ""') as string;
        let t = await tela();
        if (bloqueou(t) && !vistos.size && !doTexto(t).length) return { anuncios: [], barrado: true };
        for (let i = 0, parado = 0; i < this.r.rolagens && mais !== false && parado < 2 && !sinal.aborted; i++) {
          const antes = `${vistos.size}:${t.length}`;
          await p.mouse.move(640, 500); await p.mouse.wheel(0, 4000); await this.espera(this.r.rolar, sinal);
          t = await tela(); parado = `${vistos.size}:${t.length}` === antes ? parado + 1 : 0;
        }
        return { anuncios: vistos.size ? [...vistos.values()] : doTexto(t), barrado: false };
      } finally { p.off('response', ouvir); }
    }, sinal);
  }
  private guardar(l: Anuncio[], termo: string): number {
    let novos = 0; const { pais } = abreBusca(termo);
    this.g.mudar((x) => {
      const m = new Map<string, Anuncio>();
      for (const a of x.anuncios.flatMap(porPais)) m.set(juntaBusca(a.paises![0]!, a.id), a);
      for (const a of l) {
        const k = juntaBusca(pais, a.id); const v = m.get(k);
        if (!v) novos++;
        m.delete(k);
        m.set(k, { ...a, rodada: true, variacoes: Math.max(a.variacoes, v?.variacoes ?? 1), termos: [...new Set([...(v?.termos ?? []), termo])], paises: [pais] });
      }
      x.anuncios = [...m.values()].slice(-MAX_ANUNCIOS);
    });
    return novos;
  }

  /** A página de venda das melhores, uma vez cada: preço, se cobra todo mês e o caminho da venda. */
  private async abrirPaginas(sinal: AbortSignal): Promise<void> {
    const x = this.g.ler(); const l = paraAbrir(ofertas(x.anuncios, x.perfil, x.paginas, this.agora()));
    if (l.length) this.anda({ fase: 'paginas', texto: `Abrindo ${l.length} páginas de venda para ver o preço` });
    for (const o of l) {
      if (sinal.aborted) return;
      if (await this.o.permitido(o.link)) continue;
      const lida = await this.o.usar(async (p) => {
        await p.goto(o.link, { waitUntil: 'domcontentloaded', timeout: 30_000 }); await this.espera(this.r.pagina, sinal);
        const t = String(await p.evaluate('document.body ? document.body.innerText : ""')).slice(0, 20_000); const v = o.moeda === 'R$' ? precos(t) : precoFora(t, o.moeda);
        const rastro = await p.evaluate(`({ lang: document.documentElement.lang || '', hosts: [...document.querySelectorAll('a[href],script[src],iframe[src],form[action]')].map((x) => { try { return new URL(x.href || x.src || x.action).hostname } catch { return '' } }) })`) as { lang: string; hosts: string[] };
        return { texto: t.slice(0, 7000), final: p.url(), preco: v.principal, recorrente: v.recorrente, lang: String(rastro.lang).slice(0, 12), hosts: [...new Set(rastro.hosts.filter(Boolean))].slice(0, 60), em: this.hoje() };
      }, sinal).catch(() => null);
      if (lida) { this.g.mudar((y) => { y.paginas[chavePagina(o.paises[0]!, o.link)] = lida; }); this.o.aoMudar?.(); }
    }
  }

  /** Para os bots: o que foi achado, em texto. O que veio de anúncio é dado de terceiro. */
  resumo(quantas = 15, assunto = '', so: { pais?: string; lingua?: string; brasileiros?: boolean } = {}): string {
    const x = this.g.ler();
    const q = assunto.toLowerCase().trim();
    const todas = ofertas(x.anuncios, x.perfil, x.paginas, this.agora());
    const filtradas = todas.filter((o) => (!so.pais || o.paises.includes(so.pais)) && (!so.lingua || o.lingua === so.lingua) && (!so.brasileiros || o.brasileiro)).filter((o) => !q || `${o.nome} ${o.titulo} ${o.texto} ${o.termos.join(' ')}`.toLowerCase().includes(q));
    const l = filtradas.slice(0, Math.min(30, Math.max(1, quantas)));
    const v = { perfil: x.perfil, anuncios: x.anuncios.length, buscas: Object.keys(x.lidos).length, mercado: mercado(filtradas) };
    if (!l.length && (so.pais || so.lingua || so.brasileiros)) return `Nada assim no que já foi garimpado${so.brasileiros ? '. A pista de brasileiro só aparece fora do Brasil, e quase sempre depois de abrir a página' : ''}.`;
    if (!l.length) return q ? `Nada sobre "${assunto}" no que já foi garimpado.` : 'Nenhuma oferta garimpada ainda.';
    const m = v.mercado; const g = regua(v.perfil);
    return [`${v.anuncios} anúncios lidos em ${v.buscas} buscas. Régua: ${g.dias} dias no ar e ${g.variacoes} variações. A nota é estimada pelo texto e pelos números; tempo no ar é sinal de venda, não prova.`,
      ...l.map((o, i) => `${i + 1}. ${o.nome} | nota ${o.nota} | ${o.passou ? 'passou na régua' : 'pouca prova'} | ${o.dias ?? '?'} dias no ar, ${o.variacoes} variações, ${o.novos30} anúncios novos em 30 dias | ${o.lingua ? `em ${nomeDaLingua(o.lingua)}` : 'língua não vista'} | ${o.preco === null ? 'preço não achado' : `${o.moeda === 'R$' ? reais(o.preco) : `${o.moeda} ${o.preco}`}${o.recorrente ? ' por mês' : ''} (lido ${o.precoDe === 'página' ? 'na página' : 'no anúncio'})`} | ${FUNIS[o.funil] ?? ''}\n   Primeira frase: "${o.gancho}"\n   Por quê: ${o.motivos.map(([s, t]) => `${s} ${t}`).join('; ')}${o.paises.join() === 'BR' ? '' : `\n   Onde vi: ${o.paises.map((c) => PAISES[c]?.nome ?? c).join(', ')}${o.pistas.length ? `. ${o.brasileiro ? 'Parece de brasileiro' : 'Pista fraca de brasileiro'}: ${o.pistas.join('; ')}` : ''}`}${o.iguais.length ? `\n   Quase o mesmo texto: ${o.iguais.slice(0, 8).map((x) => `${x.nome} (${x.paises.join(', ')})`).join('; ')}` : ''}\n   Anúncio: https://www.facebook.com/ads/library/?id=${o.anuncioId}${o.link ? `\n   Página: ${o.link}` : ''}`),
      m ? `Mercado (${m.n} ofertas com prova). Todo mundo repete: ${m.repetido.map((x) => `${x.nome} (${x.usam})`).join(', ') || 'nada passou de 3 em cada 10'}. Quase ninguém usa: ${m.livre.map((x) => `${x.nome} (${x.usam})`).join(', ') || 'nada sobrando'}. Preço do meio: ${m.precoDoMeio === null ? 'não achado' : reais(m.precoDoMeio)}, lido em ${m.precosLidos}.` : 'Ainda não há 5 ofertas com prova para comparar o mercado.'].join('\n');
  }
}
