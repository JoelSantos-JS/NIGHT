import { setTimeout as esperar } from 'node:timers/promises';
import type { Page } from 'playwright-core';
import type { OpcoesDoGarimpo, Ritmo } from './garimpo.ts';
import { abreBusca, fraseInteira } from './fora.ts';
import { bloqueou, doJson, doTexto, type Anuncio } from './ler.ts';
import { FRASES, type Oferta } from './nota.ts';
import { urlDaPagina } from '../radar/browser-source.ts';
import { lerPagina } from './fotos.ts';

/** Devagar de propósito: é o passo de alguém olhando. */
const RITMO: Ritmo = { abrir: 7500, rolar: 3200, rolagens: 8, entre: () => 25_000 + Math.random() * 20_000, pagina: 3000, queda: 60_000 };

export type Visitas = Pick<Navegacao, 'ler' | 'contagem' | 'pagina' | 'pausa'>;

// Só o processo da casa toca no navegador e nas permissões dele.
export class Navegacao {
  private readonly r: Ritmo;
  constructor(private o: OpcoesDoGarimpo) { this.r = { ...RITMO, ...o.ritmo }; }
  private espera(ms: number, signal: AbortSignal) { return esperar(ms, undefined, { signal }).catch(() => {}); }

  pausa(_: null, sinal: AbortSignal) { return this.espera(this.r.entre(), sinal); }
  private endereco(busca: string): string {
    const { pais, termo } = abreBusca(busca);
    const q = new URLSearchParams({ active_status: 'active', ad_type: 'all', country: pais, media_type: 'all', search_type: fraseInteira(pais, termo) || FRASES.some(f => f.toLowerCase() === termo.toLowerCase()) ? 'keyword_exact_phrase' : 'keyword_unordered', 'sort_data[mode]': 'total_impressions', 'sort_data[direction]': 'desc', q: termo });
    return `${this.o.biblioteca ?? 'https://www.facebook.com/ads/library/'}?${q}`;
  }
  async ler(termo: string, sinal: AbortSignal): Promise<{ anuncios: Anuncio[]; barrado: boolean }> {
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
        if (await this.porta(p) || bloqueou(t) && !vistos.size && !doTexto(t).length) return { anuncios: [], barrado: true };
        for (let i = 0, parado = 0; i < this.r.rolagens && mais !== false && parado < 2 && !sinal.aborted; i++) {
          const antes = `${vistos.size}:${t.length}`;
          await p.mouse.move(640, 500); await p.mouse.wheel(0, 4000); await this.espera(this.r.rolar, sinal);
          t = await tela(); parado = `${vistos.size}:${t.length}` === antes ? parado + 1 : 0;
        }
        return { anuncios: vistos.size ? [...vistos.values()] : doTexto(t), barrado: await this.porta(p) };
      } finally { p.off('response', ouvir); }
    }, sinal);
  }
  /** A Meta pediu login ou verificação por cima da página, mesmo com anúncio já carregado. */
  private async porta(p: Page): Promise<boolean> {
    const [onde, aviso] = await p.evaluate(`[location.pathname, [...document.querySelectorAll('[role="dialog"]')].map(x => x.innerText).join(' ')]`).catch(() => ['', '']) as [string, string];
    return /^\/(login|checkpoint)/.test(onde) || bloqueou(String(aviso));
  }

  async contagem(endereco: string, sinal: AbortSignal) {
    const url = new URL(endereco);
    return this.o.usar(async p => {
      await p.goto(this.o.biblioteca ? this.o.biblioteca + url.search : url.href, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await this.espera(this.r.abrir, sinal);
      return { texto: await p.evaluate('document.body ? document.body.innerText : ""') as string, porta: await this.porta(p) };
    }, sinal).catch(() => null);
  }
  async pagina(o: Oferta, sinal: AbortSignal) {
    return await this.o.permitido(o.link) ? null : this.o.usar(p => lerPagina(p, o, this.o.arquivo, () => this.espera(this.r.pagina, sinal), sinal), sinal).catch(() => null);
  }
}
