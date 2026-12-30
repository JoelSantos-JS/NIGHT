import type { Page, Route } from 'playwright-core';
import type { Navegadores } from '../casa/navegador.ts';
import type { Achado, LerConta } from './ideias.ts';

// Só lê cartões. Não abre vídeos na conta, não clica e não copia cookies para o yt-dlp.
async function tela(p: Page, rede: Parameters<LerConta>[0]) {
  return p.evaluate(rede => {
    const alerta = document.querySelector('input[type=password], iframe[src*="captcha"], [role=alertdialog], [role=dialog][aria-modal=true], [data-testid=ocfEnterTextTextInput]');
    const aviso = /captcha|verify (you|your)|verifique sua|confirme que|atividade (incomum|suspeita)|unusual traffic|rate limit|limite de (taxa|acesso)|temporarily limited|account locked|conta bloqueada|you.ve been blocked/i;
    const mensagem = document.querySelector<HTMLElement>('[role=alert], [data-testid=toast]')?.innerText;
    if (alerta || mensagem || aviso.test(document.title + '\n' + document.body.innerText.slice(0, 1500))) return null;
    const itens: Achado[] = [];
    if (rede === 'youtube_feed' || rede === 'youtube_lista') {
      if (!document.querySelector('button#avatar-btn, #avatar-btn img')) return false;
      for (const a of document.querySelectorAll<HTMLAnchorElement>('a#video-title-link, a#video-title, h3 a[href*="/watch?v="]')) {
        const id = new URL(a.href).searchParams.get('v');
        const texto = a.title || a.innerText || a.getAttribute('aria-label');
        if (!texto?.trim() || !id || !/^[\w-]{11}$/.test(id)) continue;
        const autor = a.closest('ytd-rich-item-renderer, ytd-video-renderer, yt-lockup-view-model')?.querySelector<HTMLElement>('a[href^="/@"]')?.innerText;
        itens.push({ link: 'https://www.youtube.com/watch?v=' + id, texto, autor });
      }
    } else {
      if (!document.querySelector('shreddit-app[user-id^="t2_"], #expand-user-drawer-button img, [data-testid="user-drawer-button"]')) return false;
      for (const a of document.querySelectorAll<HTMLElement>('shreddit-comment, [data-testid=comment], [data-testid=search-comment], [data-testid=comment-search-result], shreddit-post')) {
        const href = a.getAttribute('permalink') || a.querySelector<HTMLAnchorElement>('a[href*="/comments/"]')?.href;
        const link = href && new URL(href, location.origin).href;
        if (!link?.startsWith('https://www.reddit.com/r/')) continue;
        const texto = a.querySelector<HTMLElement>('[slot=comment], [slot=title], p')?.innerText;
        if (texto) itens.push({ link, texto, autor: a.getAttribute('author') ?? undefined, comentario: !a.matches('shreddit-post'),
          data: a.getAttribute('created') || a.querySelector('time')?.dateTime, reacoes: a.getAttribute('score') ?? undefined });
      }
    }
    return itens.slice(0, 30);
  }, rede);
}

export function lerContas(nav: Navegadores): LerConta {
  return (rede, busca, sinal) => nav.usar('olheiro', async p => {
    const conferir = () => {
      sinal.throwIfAborted();
      if (nav.estado('olheiro').assumido) throw new Error('O dono está usando o navegador.');
    };
    conferir();
    const interromper = () => { if (!nav.estado('olheiro').assumido) void nav.fechar('olheiro'); };
    const semVideo = (r: Route) => r.request().resourceType() === 'media' || r.request().url().includes('/videoplayback') ? r.abort() : r.fallback();
    const parar = async (status?: number): Promise<never> => {
      if (!nav.estado('olheiro').assumido) await nav.fechar('olheiro');
      throw new Error((status ? status + ' ' : '') + 'Pare e avise o dono. Confira login, aviso, limite ou verificação no site.');
    };
    const semLogin = new Error((rede === 'reddit' ? 'Reddit' : 'YouTube') + ' sem login. Use só a busca pública.');
    const ler = async (url: string) => {
      conferir();
      const resposta = await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 9000 });
      conferir();
      if (!resposta?.ok()) return parar(resposta?.status());
      await p.waitForTimeout(2400);
      conferir();
      const alvo = new URL(url), atual = new URL(p.url());
      if (/^\/(?:i\/flow\/)?login\/?$/.test(atual.pathname)) throw semLogin;
      if (atual.origin !== alvo.origin || atual.pathname !== alvo.pathname) return parar();
      const itens = await tela(p, rede);
      conferir();
      if (itens === false) throw semLogin;
      if (!itens) return parar();
      return itens;
    };
    await p.route('**/*', semVideo);
    sinal.addEventListener('abort', interromper, { once: true });
    try {
      const q = encodeURIComponent(busca);
      if (rede === 'youtube_feed' || rede === 'youtube_lista') {
        const inicio = await ler('https://www.youtube.com/');
        if (rede === 'youtube_lista') return await ler('https://www.youtube.com/results?search_query=' + q);
        const inscricoes = await ler('https://www.youtube.com/feed/subscriptions');
        return [...inicio.map(a => ({ ...a, contexto: 'Início' })), ...inscricoes.map(a => ({ ...a, contexto: 'Inscrições' }))];
      }
      await ler('https://www.reddit.com/');
      return await ler('https://www.reddit.com/search/?type=comments&q=' + q);
    } finally {
      sinal.removeEventListener('abort', interromper);
      await p.unroute('**/*', semVideo).catch(() => {});
    }
  }, sinal);
}
