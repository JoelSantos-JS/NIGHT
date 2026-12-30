#!/usr/bin/env node
// Verificação da página (skill verificar-design). Uso: node verificar-pagina.mjs <pasta-com-index.html>
// Código de saída: 0 passou, 1 falhou, 2 sem navegador (só a checagem do HTML rodou), 3 erro de uso.
// Sem dependência própria: o playwright-core vem do DarkLune (variável NIGHT_ROOT, que o DarkLune passa ao bot).

import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

export const TELAS = [{ nome: 'celular', largura: 390, altura: 844 }, { nome: 'pc', largura: 1440, altura: 900 }];
const MODELO = /lorem ipsum|R\$\s*X{2,}|\[inserir|\bTODO:|\[TODO\b|\bXXX\b|\[CONFIRMAR|imagem de (?:apresenta[çc][ãa]o|exemplo)|placeholder/i;

/** Página que vende tem preço ou compra. Jogo, ferramenta e tela de app não precisam de botão de compra nem de foto. */
export const ehPaginaDeVenda = (html) => /R\$\s?\d|\bcomprar\b|checkout|\bquero (?:o|a|meu|minha)\b/i.test(html);

/** Checagens do HTML, sem navegador. Cada item: { nome, passou, detalhe }. */
export function checarHtml(html, pasta) {
  const r = [];
  const add = (nome, passou, detalhe = '') => r.push({ nome, passou, detalhe });
  add('title', /<title>\s*[^<\s][^<]*<\/title>/i.test(html), 'a página precisa de <title>');
  add('viewport', /<meta[^>]+name=["']viewport["']/i.test(html), 'falta <meta name="viewport"> (sem ela o celular mostra a página miniatura)');
  add('lang', /<html[^>]+lang=["'][^"']+["']/i.test(html), 'falta lang no <html>');
  // Foto embutida é letra solta, e "o dia todo" é português.
  const modelo = html.replace(/data:[\w/+.-]+;base64,[\w+/=]*/g, ' ').replace(/\splaceholder=|::placeholder|:placeholder-shown/gi, ' ').match(MODELO);
  add('sem texto de modelo', !modelo, modelo ? `sobrou "${modelo[0]}"` : '');
  // O que o script escreve não é página pronta: a foto montada nele ainda não tem nome nem descrição.
  const parada = html.replace(/(<script\b[^>]*>)[\s\S]*?<\/script>/gi, '$1');
  const imgs = [...parada.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  const semAlt = imgs.filter((t) => !/\balt=["'][^"']*["']/i.test(t));
  add('imagens com alt', semAlt.length === 0, semAlt.length ? `${semAlt.length} imagem(ns) sem alt` : '');
  // data-src não é arquivo.
  const locais = [...parada.matchAll(/\s(?:href|src)=["']([^"']+)["']/gi)].map((m) => m[1])
    .filter((u) => !/^(https?:|mailto:|tel:|data:|#|\/\/|javascript:)/i.test(u));
  const faltando = locais.filter((u) => !existsSync(path.join(pasta, decodeURI(u.split(/[?#]/)[0]))));
  add('arquivos locais existem', faltando.length === 0, faltando.length ? `não existem: ${[...new Set(faltando)].join(', ')}` : '');
  const ids = new Set([...html.matchAll(/\bid=["']([^"']+)["']/gi)].map((m) => m[1]));
  const ancoras = [...html.matchAll(/\bhref=["']#([^"']+)["']/gi)].map((m) => m[1]).filter((a) => !ids.has(a));
  add('âncoras têm alvo', ancoras.length === 0, ancoras.length ? `sem alvo: #${[...new Set(ancoras)].join(', #')}` : '');
  const acoes = (html.match(/<button\b/gi)?.length ?? 0) + (html.match(/<a\b[^>]*class=["'][^"']*(btn|button|cta|botao)/gi)?.length ?? 0);
  if (ehPaginaDeVenda(html)) add('tem botão de ação', acoes > 0, acoes ? `${acoes} botão(ões)` : 'nenhum botão ou link de ação (classe btn/button/cta)');
  return r;
}

const CANDIDATOS = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

export function acharNavegador(env = process.env) {
  for (const v of [env.NIGHT_BROWSER, env.NIGHT_PDF_BROWSER]) if (v?.trim()) return v.trim();
  for (const c of CANDIDATOS) if (existsSync(c)) return c;
  for (const nome of ['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge']) {
    try { return execFileSync('which', [nome], { encoding: 'utf8' }).trim() || null; } catch { /* segue */ }
  }
  return null;
}

function carregarPlaywright() {
  const raizes = [process.env.NIGHT_ROOT, process.cwd()].filter(Boolean);
  for (const raiz of raizes) {
    try { return createRequire(path.join(raiz, 'package.json'))('playwright-core'); } catch { /* próxima */ }
  }
  return null;
}

/** Roda na página: o texto, o botão e a imagem que aparecem sem rolar. */
const PRIMEIRA_TELA = () => {
  const alto = window.innerHeight;
  const dentro = (e) => { const c = e.getBoundingClientRect(); return c.width > 0 && c.height > 0 && c.top < alto - 8 && c.bottom > 0; };
  const linhas = [];
  const andar = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (andar.nextNode()) { const n = andar.currentNode; const p = n.parentElement; if (n.textContent.trim() && p && !/^(SCRIPT|STYLE|NOSCRIPT)$/.test(p.tagName) && dentro(p)) linhas.push([p.closest('p,h1,h2,h3,li,a,button,div'), n.textContent.replace(/\s+/g, ' ')]); }
  let texto = ''; let ant = null;
  for (const [bloco, t] of linhas) { texto += bloco === ant ? t : `\n${t}`; ant = bloco; }
  return {
    texto: texto.trim(),
    botao: [...document.querySelectorAll('button, a[class*=btn], a[class*=button], a[class*=cta], a[class*=botao]')].some(dentro),
    imagem: [...document.images].some((i) => dentro(i) && i.naturalWidth >= 500 && !/\.svg(?:$|[?#])|^data:image\/svg/i.test(i.currentSrc || i.src))
      || [...document.querySelectorAll('header, section, div')].some((e) => dentro(e) && /url\(.*\.(?:png|jpe?g|webp|avif)/i.test(getComputedStyle(e).backgroundImage)),
  };
};

/** Em `fotos` ficam os recortes leves para o bot ver na resposta da ferramenta. */
export async function checarNavegador(arquivo, saida, executablePath, pw, vende, aberturas = false, fotos = [], sinal = undefined) {
  sinal?.throwIfAborted();
  const browser = await pw.chromium.launch({ executablePath, headless: true });
  const fechar = () => void browser.close().catch(() => {});
  sinal?.addEventListener('abort', fechar, { once: true });
  if (sinal?.aborted) fechar();
  const leve = async (page, nome, clip) => fotos.push({ nome, dados: await page.screenshot({ type: 'jpeg', quality: 60, ...(clip ? { fullPage: true, clip } : {}) }) });
  try {
    const capturar = async (tela, variante) => {
      const r = [];
      const page = await browser.newPage({ viewport: { width: tela.largura, height: tela.altura }, offline: true, serviceWorkers: 'block' });
      // Até a abertura para o print poderia disparar um pixel de venda.
      await page.context().route(/^https?:/i, rota => rota.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } }));
      await page.context().routeWebSocket('**/*', ws => ws.close());
      const erros = [];
      const falhas = [];
      page.on('pageerror', (e) => erros.push(String(e.message ?? e)));
      page.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()); });
      page.on('requestfailed', (req) => falhas.push(req.url()));
      const t0 = Date.now();
      const alvo = variante ? path.join(saida, variante + '.html') : arquivo;
      await page.goto(pathToFileURL(alvo).href, { waitUntil: 'load', timeout: 30_000 });
      const ms = Date.now() - t0;
      if (variante) {
        await page.screenshot({ path: path.join(saida, `${variante}-${tela.largura}.png`) });
        await leve(page, `${variante}-${tela.largura}`);
        return r;
      }
      if (tela.nome === 'baixo') {
        await page.screenshot({ path: path.join(saida, 'primeira-tela-360.png') });
        await leve(page, 'primeira-tela-360');
        return r;
      }
      await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise((ok) => setTimeout(ok, 30)); } window.scrollTo(0, 0); });
      const larguras = await page.evaluate(() => ({ pagina: document.documentElement.scrollWidth, tela: window.innerWidth }));
      await page.screenshot({ path: path.join(saida, `print-${tela.largura}.png`), fullPage: true });
      await page.screenshot({ path: path.join(saida, tela.nome === 'celular' ? 'primeira-tela.png' : 'primeira-tela-pc.png') });
      await leve(page, tela.nome === 'celular' ? 'primeira-tela' : 'primeira-tela-pc');
      if (tela.nome === 'celular') {
        // O que se lê sem rolar: é o que o leitor_frio lê.
        const alto = await page.evaluate(() => document.documentElement.scrollHeight);
        for (let y = tela.altura, n = 1; y < alto && n <= 4; y += 2000, n++) await leve(page, `celular-${n}`, { x: 0, y, width: tela.largura, height: Math.min(2000, alto - y) });
        const vista = await page.evaluate(PRIMEIRA_TELA);
        writeFileSync(path.join(saida, 'primeira-tela.txt'), `${vista.texto}\n`);
        if (vende) r.push({ nome: 'primeira tela: botão sem rolar', passou: vista.botao, detalhe: vista.botao ? '' : 'o botão de compra só aparece depois de rolar' });
        if (vende) r.push({ nome: 'primeira tela: imagem de verdade', passou: vista.imagem, detalhe: vista.imagem ? '' : 'falta foto ou imagem do produto (arquivo de imagem com 500 px ou mais); desenho em código não conta' });
      }
      r.push({ nome: `${tela.nome}: sem erro de JavaScript`, passou: erros.length === 0, detalhe: erros.slice(0, 5).join(' | ') });
      r.push({ nome: `${tela.nome}: tudo carregou`, passou: falhas.length === 0, detalhe: falhas.slice(0, 5).join(', ') });
      r.push({ nome: `${tela.nome}: cabe na largura`, passou: larguras.pagina <= larguras.tela + 1, detalhe: `página ${larguras.pagina}px, tela ${larguras.tela}px` });
      r.push({ nome: `${tela.nome}: tempo de carga`, passou: ms < 5000, detalhe: `${ms} ms` });
      return r;
    };
    const capturas = aberturas
      ? ['a', 'b'].flatMap(v => TELAS.map(tela => capturar(tela, v)))
      : [...TELAS, { nome: 'baixo', largura: 360, altura: 640 }].map(tela => capturar(tela));
    return (await Promise.all(capturas)).flat();
  } finally {
    sinal?.removeEventListener('abort', fechar);
    await browser.close();
  }
}

/** Código 0 passou, 1 falhou, 2 sem navegador, 3 erro de uso. O DarkLune chama esta função; o terminal, o main. */
export async function verificar(alvo, { aberturas = false, navegador = acharNavegador(), pw = navegador ? carregarPlaywright() : null, sinal } = {}) {
  const pasta = path.resolve(alvo), fotos = [];
  if (aberturas) {
    for (const nome of ['a.html', 'b.html']) if (!existsSync(path.join(pasta, nome))) return { codigo: 3, linhas: [`não achei ${nome} em ${pasta}`], fotos };
    if (!pw) return { codigo: 2, linhas: ['Falta navegador ou playwright-core.'], fotos };
    await checarNavegador(null, pasta, navegador, pw, false, true, fotos, sinal);
    return { codigo: 0, linhas: ['Compare a-390.png, b-390.png, a-1440.png e b-1440.png. Falta verificar a página final.'], fotos };
  }
  const arquivo = path.join(pasta, 'index.html');
  if (!existsSync(arquivo)) return { codigo: 3, linhas: [`não achei ${arquivo}`], fotos };
  const saida = path.join(pasta, 'verificacao');
  if (existsSync(saida) && lstatSync(saida).isSymbolicLink()) return { codigo: 3, linhas: ['a pasta verificacao aponta para outro lugar: apague o atalho'], fotos };
  mkdirSync(saida, { recursive: true });
  const html = readFileSync(arquivo, 'utf8'), checagens = checarHtml(html, pasta);
  let semNavegador = null;
  if (!navegador) semNavegador = 'não achei Edge nem Chrome (defina NIGHT_BROWSER)';
  else if (!pw) semNavegador = 'não achei o playwright-core do DarkLune (NIGHT_ROOT)';
  else checagens.push(...await checarNavegador(arquivo, saida, navegador, pw, ehPaginaDeVenda(html), false, fotos, sinal));
  const passou = checagens.every((c) => c.passou);
  const relatorio = { pagina: arquivo, quando: new Date().toISOString(), passou: passou && !semNavegador, semNavegador, checagens };
  writeFileSync(path.join(saida, 'relatorio.json'), `${JSON.stringify(relatorio, null, 2)}\n`);
  return { codigo: !passou ? 1 : semNavegador ? 2 : 0, fotos, linhas: [
    ...checagens.map(c => `${c.passou ? 'OK ' : 'FALHOU'} ${c.nome}${c.detalhe ? ` (${c.detalhe})` : ''}`),
    ...(semNavegador ? [`SEM NAVEGADOR: ${semNavegador}`] : []), `relatório: ${path.join(saida, 'relatorio.json')}`] };
}

async function main() {
  if (!process.argv[2]) { console.error('uso: node verificar-pagina.mjs <pasta> [--aberturas]'); process.exit(3); }
  const { codigo, linhas } = await verificar(process.argv[2], { aberturas: process.argv[3] === '--aberturas' });
  (codigo === 3 ? console.error : console.log)(linhas.join('\n'));
  process.exit(codigo);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
