// A tela do DarkLune: arquivos prontos em src/app/tela/ (HTML, CSS e JavaScript simples, sem montagem). O servidor só põe
// o token deste início na página. Tudo que vem do servidor entra na página como texto (veja nucleo.js), nunca como HTML.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const PASTA = path.join(import.meta.dirname, 'tela');
const TIPOS: Record<string, string> = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

/** Ícone do DarkLune: quadrado preto de cantos suaves, lua crescente branca e uma estrela. Desenho próprio. */
export const ICONE_NIGHT = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
<defs><mask id="lua"><rect width="64" height="64" fill="#fff"/><circle cx="39" cy="25" r="14" fill="#000"/></mask></defs>
<rect width="64" height="64" rx="15" fill="#000"/>
<circle cx="30" cy="34" r="17" fill="#fff" mask="url(#lua)"/>
<path d="M47 12l1.6 3.4L52 17l-3.4 1.6L47 22l-1.6-3.4L42 17l3.4-1.6Z" fill="#fff"/>
</svg>`;

/** Muda quando qualquer arquivo da tela muda: a aba aberta sabe que há versão nova. */
export function versaoDaTela(): string {
  const h = createHash('sha256');
  for (const n of readdirSync(PASTA).sort()) h.update(readFileSync(path.join(PASTA, n)));
  return h.digest('hex').slice(0, 10);
}

export function paginaDoPainel(token: string, o: { sair?: boolean } = {}): string {
  return readFileSync(path.join(PASTA, 'index.html'), 'utf8').replaceAll('{{TOKEN}}', token).replaceAll('{{SAIR}}', o.sair ? '1' : '').replaceAll('{{VERSAO}}', versaoDaTela());
}

export function arquivoDaTela(rota: string): { tipo: string; corpo: Buffer; extra: Record<string, string> } | null {
  // O service worker precisa morar na raiz para valer na página inteira.
  const nome = rota === '/sw.js' || rota === '/night.webmanifest' ? rota.slice(1) : /^\/tela\/([a-z0-9-]+\.(?:js|css|png|svg|woff2))$/.exec(rota)?.[1];
  if (!nome) return null;
  const p = path.join(PASTA, nome);
  return existsSync(p) ? { tipo: TIPOS[path.extname(nome)]!, corpo: readFileSync(p), extra: { 'Cache-Control': 'no-cache' } } : null;
}
