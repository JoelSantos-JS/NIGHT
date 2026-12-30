import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Page } from 'playwright-core';
import { precoFora } from './fora.ts';
import { dominioDe, precos, trechosDePreco } from './ler.ts';
import { chavePagina, type Oferta } from './nota.ts';
import { digital } from './rubrica.ts';

const social = /(^|\.)(wa\.me|whatsapp\.com|whatsapp\.net|instagram\.com|facebook\.com|fb\.com|fb\.me|m\.me)$/;
const destino = (link: string) => /^https?:\/\//i.test(link) && dominioDe(link) && !social.test(dominioDe(link));

export function candidatas(l: Oferta[]) {
  return l.filter(o => digital(o.tipo, o.serve, o.moeda) && (o.dias ?? 0) >= 7 && destino(o.link))
    .sort((a, b) => Number(b.serve === true) - Number(a.serve === true) || Number(b.rodada) - Number(a.rodada) || b.nota - a.nota || b.dias! - a.dias! || b.variacoes - a.variacoes);
}

export function paraAbrir(l: Oferta[], soServe = false, tentadas: ReadonlySet<string> = new Set()) {
  return candidatas(l).filter(o => !o.foto && !o.semFoto && !tentadas.has(o.link) && (!soServe || o.serve)).slice(0, 24);
}

const pasta = (arquivo: string) => join(dirname(arquivo), 'garimpo-fotos');
export function lerFoto(arquivo: string, id: string) {
  if (!/^[a-f0-9]{64}$/.test(id)) return null;
  try { return readFileSync(join(pasta(arquivo), id + '.jpg')); } catch { return null; }
}

/** Retorna os ids descartados para tirar também os links do mural. */
export function limitarFotos(arquivo: string, limite = 600) {
  const dir = pasta(arquivo);
  if (!existsSync(dir)) return new Set<string>();
  const fotos = readdirSync(dir).filter(f => /^[a-f0-9]{64}\.jpg$/.test(f));
  if (fotos.length <= limite) return new Set<string>();
  const antigas = fotos.map(f => ({ f, em: statSync(join(dir, f)).mtimeMs })).sort((a, b) => a.em - b.em).slice(0, fotos.length - limite);
  for (const { f } of antigas) unlinkSync(join(dir, f));
  return new Set(antigas.map(({ f }) => f.slice(0, -4)));
}

export async function lerPagina(p: Page, o: Oferta, arquivo: string, esperar: () => Promise<void>, sinal: AbortSignal) {
  const antes = p.viewportSize() ?? await p.evaluate('({ width: innerWidth, height: innerHeight })') as { width: number; height: number };
  try {
    await p.setViewportSize({ width: 390, height: 844 });
    await p.goto(o.link, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await esperar();
    if (sinal.aborted || !destino(p.url())) return null;
    const t = String(await p.evaluate('document.body ? document.body.innerText : ""')).slice(0, 20_000);
    const v = o.moeda === 'R$' ? precos(t) : precoFora(t, o.moeda);
    const rastro = await p.evaluate(`({ lang: document.documentElement.lang || '', hosts: [...document.querySelectorAll('a[href],script[src],iframe[src],form[action]')].map((x) => { try { return new URL(x.href || x.src || x.action).hostname } catch { return '' } }) })`) as { lang: string; hosts: string[] };
    const jpeg = await p.screenshot({ type: 'jpeg', quality: 50, fullPage: false, timeout: 10_000 }).catch(() => null);
    const foto = jpeg ? createHash('sha256').update(chavePagina(o.paises[0]!, o.link)).digest('hex') : '';
    if (jpeg) {
      mkdirSync(pasta(arquivo), { recursive: true });
      writeFileSync(join(pasta(arquivo), foto + '.jpg'), jpeg);
    }
    return { texto: t.slice(0, 7000), final: p.url(), foto, preco: v.principal, planos: v.planos, trechos: trechosDePreco(t), recorrente: v.recorrente,
      lang: String(rastro.lang).slice(0, 12), hosts: [...new Set(rastro.hosts.filter(Boolean))].slice(0, 60) };
  } finally { await p.setViewportSize(antes); }
}
