import type { Page, Route } from 'playwright-core';
import { enderecoPublico, lerAte, pedirPublico } from '../casa/baixar.ts';
import type { Navegadores } from '../casa/navegador.ts';

export interface Captura { titulo: string; partes: string[]; fotos: Buffer[]; faltou: string[] }

// Só a coluna da publicação. A lista de um perfil pode reciclar o DOM a cada rolagem.
async function colher(p: Page) {
  return p.evaluate(() => {
    const principal = document.querySelector<HTMLElement>('main, [role="main"]') ?? document.body;
    const posts = Array.from(principal.querySelectorAll<HTMLElement>('article')).filter(a => a.offsetHeight);
    const partes = posts.map(a => {
      const link = a.querySelector<HTMLAnchorElement>('a[href*="/status/"],a[href*="/p/"],a[href*="/reel/"]')?.href;
      const texto = a.querySelector<HTMLElement>('[data-testid="tweetText"]')?.innerText ?? a.innerText;
      return [link, texto].filter(Boolean).join(' ');
    });
    const r = principal.getBoundingClientRect();
    const x = Math.max(0, r.left), y = Math.max(0, r.top);
    return {
      partes: partes.length ? partes : [principal.innerText.slice(0, 46000)],
      titulo: document.title, posicao: window.scrollY,
      cortado: !!principal.querySelector('[data-testid="tweet-text-show-more-link"],[aria-expanded="false"]'),
      clip: { x, y, width: Math.min(innerWidth, r.right) - x, height: Math.min(innerHeight, r.bottom) - y },
    };
  });
}

export async function capturar(nav: Navegadores, bot: string, link: string, sinal: AbortSignal, vigia = false): Promise<Captura> {
  const alvo = await enderecoPublico(link);
  return nav.usar(bot, async atual => {
    const origem = atual.context();
    const browser = origem.browser();
    if (!browser) throw new Error('Não consegui abrir uma página isolada.');
    const contexto = await browser.newContext({
      storageState: await origem.storageState(), serviceWorkers: 'block', acceptDownloads: false, locale: 'pt-BR',
    });
    const fim = new AbortController();
    let p: Page | undefined;
    // Não entregue redirecionamentos ao navegador sem conferir cada destino, inclusive nos recursos.
    const proteger = async (rota: Route) => {
      try {
        const req = rota.request();
        if (req.resourceType() === 'media' || sinal.aborted || !['GET', 'HEAD', 'OPTIONS'].includes(req.method())) return await rota.abort();
        const headers = await req.allHeaders();
        const signal = AbortSignal.any([sinal, fim.signal, AbortSignal.timeout(12_000)]);
        const resposta = await pedirPublico(req.url(), signal, headers, req.method());
        // O navegador não recebe Location para seguir fora da rota.
        if (resposta.status >= 300 && resposta.status < 400) {
          await resposta.body?.cancel();
          return await rota.abort();
        }
        const body = await lerAte(resposta, 12_000_000, 'Recurso grande demais.');
        await rota.fulfill({ status: resposta.status, headers: Object.fromEntries(resposta.headers), body });
      } catch { await rota.abort().catch(() => {}); }
    };
    try {
      await contexto.route('**/*', proteger);
      await contexto.routeWebSocket('**/*', ws => ws.close());
      p = await contexto.newPage();
      const pagina = p;
      const conferir = () => {
        sinal.throwIfAborted();
        if (nav.estado(bot).assumido) throw new Error('O dono assumiu o navegador. Leitura interrompida.');
        const atual = new URL(pagina.url());
        if (atual.origin !== alvo.origin || atual.pathname !== alvo.pathname || atual.search !== alvo.search) throw new Error('A página mudou ou pediu login. Não li outra página.');
      };
      const resposta = await p.goto(alvo.href, { waitUntil: 'domcontentloaded', timeout: 25_000 });
      if (resposta && [403, 429].includes(resposta.status())) throw new Error('HTTP ' + resposta.status());
      await p.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
      if (await p.locator('input[type="password"]:visible').count()) throw new Error('A página pediu login. Só o dono pode entrar.');
      const social = /(^|\.)(x\.com|twitter\.com|instagram\.com)$/.test(alvo.hostname);
      if (social && !await p.locator('article, [data-testid="tweetText"], [data-testid="twitterArticleReadView"], main img').count()) {
        throw new Error('Sem publicação visível. Confira se a página exige login no navegador do bot.');
      }
      const partes = new Set<string>(), fotos: Buffer[] = [], faltou = new Set<string>();
      let anterior = -1, titulo = '';
      for (let i = 0; i < 10; i++) {
        conferir();
        const tela = await colher(p);
        conferir();
        titulo = tela.titulo;
        if (tela.cortado) faltou.add('blocos recolhidos');
        for (const t of tela.partes) if (t.trim()) partes.add(t.trim());
        if (anterior === tela.posicao) break;
        anterior = tela.posicao;
        if (!vigia && fotos.length < 4) {
          const foto = await p.screenshot({ type: 'jpeg', quality: 80, clip: tela.clip, timeout: 4000 }).catch(() => null);
          conferir();
          if (foto) fotos.push(foto);
          else faltou.add('foto da página');
        } else if (!vigia) faltou.add('imagens depois da quarta tela');
        if (i === 9) faltou.add('continuação após 10 telas');
        else {
          await p.mouse.wheel(0, 650);
          await p.waitForTimeout(850);
        }
      }
      if (/(^|\.)(x\.com|twitter\.com)$/.test(alvo.hostname)) faltou.add('fim do fio ou do perfil sem confirmação, só publicações visíveis');
      if (/(^|\.)instagram\.com$/.test(alvo.hostname)) faltou.add('fotos fora da tela ou do restante do carrossel');
      if (!partes.size) throw new Error('Página sem publicação visível. Confira o acesso no navegador do bot.');
      return { titulo, partes: [...partes], fotos, faltou: [...faltou] };
    } finally {
      fim.abort();
      try { await p?.close(); } finally { await contexto.close(); }
    }
  }, sinal);
}
