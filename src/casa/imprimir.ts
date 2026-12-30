// PDF (e-book, proposta, relatório) ou imagem (arte de anúncio, capa) a partir do HTML que o bot escreve.
// O navegador do computador faz tudo: não precisa de Python nem de instalar nada na máquina de quem usa.

import { randomUUID } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Browser, Page } from 'playwright-core';
import { semCaixa } from '../lowticket/pdf.ts';
import { acharNavegador, enderecoPermitido } from './navegador.ts';

/** A folha A4 em pontos de tela. */
const FOLHA = { width: 794, height: 1123 };
const PRAZO_MS = 60_000;
/** Vem antes do estilo do bot, que pode trocar tudo. */
const BASE = '<style>@page{size:A4;margin:16mm}</style>';

export interface Impresso { arquivo: string; bytes: number; paginas?: number; avisos: string[]; previas: Buffer[] }

export async function imprimir(o: {
  pasta: string; nome: string; html: string; largura?: number; altura?: number; sinal?: AbortSignal; navegador?: string | null;
}): Promise<Impresso> {
  if (!/^[\p{L}\p{N}_-][\p{L}\p{N} ._-]{0,110}\.(pdf|png|jpe?g)$/iu.test(o.nome)) throw Error('Use um nome simples terminado em .pdf, .png ou .jpg.');
  const bin = o.navegador === undefined ? acharNavegador() : o.navegador;
  if (!bin) throw Error('Não achei Edge nem Chrome neste computador.');
  const pasta = realpathSync(o.pasta), alvo = path.join(pasta, o.nome), pdf = /\.pdf$/i.test(o.nome);
  // O rascunho fica na pasta do bot para as imagens dele abrirem pelo nome.
  const rascunho = path.join(pasta, `.imprimir-${randomUUID()}.html`);
  // Só troca a versão anterior quando a nova está inteira.
  const saida = rascunho.replace(/html$/, o.nome.split('.').at(-1)!.toLowerCase());
  const lado = (n: number | undefined, padrao: number) => Math.round(Math.min(4000, Math.max(100, n || padrao)));
  const tela = pdf ? FOLHA : { width: lado(o.largura, 1080), height: lado(o.altura, 1350) };
  const prazo = AbortSignal.any([AbortSignal.timeout(PRAZO_MS), ...(o.sinal ? [o.sinal] : [])]);
  let nav: Browser | undefined;
  const fechar = () => void nav?.close().catch(() => {});
  prazo.addEventListener('abort', fechar, { once: true });
  try {
    await writeFile(rascunho, '<!doctype html><meta charset="utf-8">' + (pdf ? BASE : '') + o.html.replace(/^\s*<!doctype[^>]*>/i, ''));
    const { chromium } = await import('playwright-core');
    prazo.throwIfAborted();
    nav = await chromium.launch({ executablePath: bin, headless: true, args: semCaixa() ? ['--no-sandbox'] : [] });
    prazo.throwIfAborted();
    const page = await nav.newPage({ viewport: tela });
    const faltou = new Set<string>();
    await page.route('**/*', async rota => {
      const url = rota.request().url();
      if (/^(data|blob|about):/.test(url)) return rota.continue();
      const bom = url.startsWith('file:') ? daPasta(url, pasta) : !await enderecoPermitido(url);
      if (bom) return rota.continue();
      faltou.add(nomeDe(url));
      return rota.abort();
    });
    page.on('requestfailed', r => faltou.add(nomeDe(r.url())));
    await page.goto(pathToFileURL(rascunho).href, { waitUntil: 'load', timeout: PRAZO_MS });
    if (pdf) await page.emulateMedia({ media: 'print' });
    await page.evaluate('document.fonts.ready');
    const { largura, altura } = await page.evaluate('({ largura: document.documentElement.scrollWidth, altura: document.documentElement.scrollHeight })') as { largura: number; altura: number };
    const avisos = [...(faltou.size ? ['Não abriu: ' + [...faltou].join(', ')] : []),
      ...(largura > tela.width + 1 ? [`Passou da largura em ${largura - tela.width} px`] : []),
      ...(!pdf && altura > tela.height + 1 ? [`Passou da altura em ${altura - tela.height} px, e o resto ficou cortado`] : [])];
    if (pdf) await page.pdf({ path: saida, format: 'A4', preferCSSPageSize: true, printBackground: true });
    else await page.screenshot({ path: saida, ...(/\.png$/i.test(saida) ? {} : { type: 'jpeg' as const, quality: 90 }) });
    const previas = pdf ? await olhar(page, altura) : [await page.screenshot({ type: 'jpeg', quality: 70 })];
    const { size: bytes } = await stat(saida);
    const paginas = pdf ? { paginas: await folhas(saida) } : {};
    prazo.throwIfAborted();
    await rename(saida, alvo);
    return { arquivo: o.nome, bytes, avisos, previas, ...paginas };
  } catch (err) {
    if (o.sinal?.aborted) throw Error('parado');
    if (prazo.aborted) throw Error('A página demorou mais de um minuto para abrir.');
    throw err;
  } finally {
    prazo.removeEventListener('abort', fechar);
    await nav?.close().catch(() => {});
    await Promise.all([rascunho, saida].map(x => rm(x, { force: true })));
  }
}

/** A mesma verificação da skill verificar-design, aqui fora: na caixa do Codex o navegador não abre no Windows. */
export async function verPagina(pasta: string, aberturas: boolean, sinal?: AbortSignal): Promise<{ codigo: number; linhas: string[]; fotos: { nome: string; dados: Buffer }[] }> {
  const script = new URL('../../skills/verificar-design/scripts/verificar-pagina.mjs', import.meta.url).href;
  const { verificar } = await import(script);
  return verificar(pasta, { aberturas, sinal, navegador: acharNavegador(), pw: await import('playwright-core') });
}

function nomeDe(url: string): string {
  const fim = url.split('/').at(-1)!.slice(0, 80);
  try { return decodeURIComponent(fim); } catch { return fim; }
}

function daPasta(url: string, pasta: string): boolean {
  try {
    const arquivo = fileURLToPath(url);
    if (!existsSync(arquivo)) return false;
    const dentro = path.relative(pasta, realpathSync(arquivo));
    return !!dentro && !dentro.startsWith('..') && !path.isAbsolute(dentro);
  } catch { return false; }
}

/** Até quatro fotos do conteúdo, duas folhas em cada. */
async function olhar(page: Page, altura: number): Promise<Buffer[]> {
  const passo = FOLHA.height * 2, fotos: Buffer[] = [];
  for (let y = 0; y < altura && fotos.length < 4; y += passo) {
    fotos.push(await page.screenshot({ type: 'jpeg', quality: 60, fullPage: true, clip: { x: 0, y, width: FOLHA.width, height: Math.min(passo, altura - y) } }));
  }
  return fotos;
}

async function folhas(arquivo: string): Promise<number> {
  return (await readFile(arquivo, 'latin1')).match(/\/Type\s*\/Page\b/g)?.length ?? 0;
}
