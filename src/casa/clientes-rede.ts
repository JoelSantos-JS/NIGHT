// A URL escolhe a peça. Mesmo nos sites publicados o navegador só recebe arquivos locais.
import { realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import type { BrowserContext } from 'playwright-core';
import { tipoDe, type Arquivos } from './arquivos.ts';
import { SERVE, type Site } from './sites.ts';

const pagamento = /checkout|pagamento|payment|purchase|finalizar|comprar|order[-_]?now|(?:^|[^\p{L}])(pay|pagar|buy|pix|assinar|compre|pague)(?!\p{L})/iu;
export function parar(texto: string) {
  try { return pagamento.test(decodeURIComponent(texto.replace(/%(?![a-f0-9]{2})/gi, '%25'))); } catch { return true; }
}

export function destinoDosClientes(bot: string, alvo: string, arquivos: Pick<Arquivos, 'doBot' | 'raiz'>,
  sites: Pick<Site, 'bot' | 'nome' | 'pasta' | 'url'>[] = [], endereco?: (nome: string) => string) {
  const u = URL.parse(alvo);
  let caminho = alvo.replace(/\\/g, '/').replace(/^\.\//, '');
  let pasta = sites.filter(s => s.bot === bot && caminho.startsWith(s.pasta + '/'))
    .sort((a, b) => b.pasta.length - a.pasta.length)[0]?.pasta ?? '';
  if (u) {
    const site = sites.find(s => s.bot === bot && [s.url, endereco?.(s.nome)].some(a => a && new URL(a).origin === u.origin));
    if (!site || !['http:', 'https:'].includes(u.protocol) || u.username || u.password || parar(u.href)) throw Error('Endereço de fora ou de pagamento. Use uma página sua.');
    pasta = site.pasta;
    caminho = [pasta, decodeURIComponent(u.pathname.slice(1)) + (u.pathname.endsWith('/') ? 'index.html' : '')].filter(Boolean).join('/');
  }
  if (!/\.html?$/i.test(caminho) || parar(caminho)) throw Error('Use um arquivo HTML antes do pagamento.');
  const arquivo = arquivos.doBot(bot, caminho);
  const base = realpathSync(arquivos.raiz(bot)), raiz = realpathSync(path.join(base, pasta));
  if ((raiz !== base && !raiz.startsWith(base + path.sep)) || !arquivo.startsWith(raiz + path.sep)) throw Error('caminho fora da pasta');
  return { arquivo, raiz, caminho, origem: u?.origin };
}

export async function redeLocal(ctx: BrowserContext, arquivo: string, origem: string, atraso: number, falha: (m: string) => void, pasta = path.dirname(arquivo)) {
  const raiz = realpathSync(pasta);
  const rede = { bloqueados: 0, pedidos: 0 };
  await ctx.routeWebSocket('**/*', ws => { rede.bloqueados++; return ws.close(); });
  await ctx.route('**/*', async rota => {
    const req = rota.request(), u = new URL(req.url());
    rede.pedidos++;
    // Não há continue ou fetch. Até um redirecionamento, GET de anúncio ou envio no unload fica aqui.
    if (req.method() !== 'GET' || u.origin !== origem || parar(u.href) || /pixel|analytics|collect|beacon|gtag|doubleclick/i.test(u.pathname) || req.resourceType() === 'ping') {
      rede.bloqueados++;
      return rota.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': origem } });
    }
    let real: string | undefined;
    try {
      const partes = decodeURIComponent(u.pathname.slice(1)).split('/');
      if (!partes.at(-1)) partes[partes.length - 1] = 'index.html';
      if (partes.every(p => p && !p.startsWith('.') && !/[\\:]/.test(p) && p !== 'node_modules')) {
        const f = realpathSync(path.join(raiz, ...partes));
        if (f.startsWith(raiz + path.sep) && statSync(f).isFile() && SERVE.test(f)) real = f;
      }
    } catch { /* o próprio navegador recebe 404 */ }
    if (!real) {
      if (u.pathname !== '/favicon.ico') falha((req.isNavigationRequest() ? 'Link quebrado' : 'Pedido falhou') + ' (404) ' + u.pathname);
      return rota.fulfill({ status: 404, body: '404' });
    }
    if (atraso) await esperar(atraso);
    return rota.fulfill({ path: real, contentType: real.endsWith('.mjs') ? 'text/javascript' : tipoDe(real) });
  });
  await ctx.addInitScript(() => {
    window.open = () => null;
    Object.defineProperty(window, 'PaymentRequest', { value: undefined });
    document.addEventListener('submit', e => e.preventDefault(), true);
  });
  return rede;
}
