// A página que o cliente abre pelo link, sem conta: vê cada peça, aprova ou pede ajuste. Não mostra mais nada do DarkLune.
import { tipoDe } from './arquivos.ts';
import type { LinkCliente } from './store.ts';

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function paginaDoCliente(l: LinkCliente, urls: string[], nonce: string): string {
  const pecas = l.pecas.map((p, i) => {
    const nome = p.arquivo.split('/').at(-1)!;
    const u = esc(urls[i]!);
    const t = tipoDe(nome);
    const r = l.respostas[String(i)];
    const visto = t.startsWith('image/') ? `<img src="${u}" alt="${esc(nome)}">` : t.startsWith('video/') ? `<video src="${u}" controls playsinline></video>` : t.startsWith('text/html') || t === 'application/pdf' ? `<iframe src="${u}" sandbox="allow-scripts" title="${esc(nome)}"></iframe>` : `<p><a href="${u}" target="_blank" rel="noopener">Abrir ${esc(nome)}</a></p>`;
    return `<section data-i="${i}"><h2>${esc(nome)}</h2>${visto}<p class="r" role="status">${r ? (r.resposta === 'aprovado' ? 'Você aprovou.' : `Você pediu: ${esc(r.texto)}`) : ''}</p>
<label for="t${i}">Quer mudar algo?</label><textarea id="t${i}" rows="3" maxlength="2000"></textarea>
<div><button class="sim" data-r="aprovado">Aprovar</button><button data-r="ajuste">Pedir ajuste</button></div></section>`;
  }).join('');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(l.titulo)}</title>
<style>:root{color-scheme:light dark;--f:#f6f5f2;--c:#fff;--t:#1d1c1a;--s:#66625b;--b:#dcd8d0}@media(prefers-color-scheme:dark){:root{--f:#141518;--c:#1c1e22;--t:#eceae5;--s:#a19d95;--b:#33363c}}
*{box-sizing:border-box}body{margin:0;background:var(--f);color:var(--t);font:17px/1.5 system-ui,sans-serif}main{max-width:760px;margin:0 auto;padding:32px 16px 80px}h1{font-size:1.6rem;margin:0 0 24px;text-wrap:balance}h2{font-size:1.05rem;margin:0 0 12px;overflow-wrap:anywhere}
section{background:var(--c);border:1px solid var(--b);border-radius:14px;padding:18px;margin:0 0 20px}img,video,iframe{width:100%;border-radius:8px;display:block;border:0}iframe{height:70vh;background:#fff}label{display:block;margin:14px 0 6px;color:var(--s)}
textarea{width:100%;font:inherit;padding:10px;border-radius:9px;border:1px solid var(--b);background:var(--f);color:inherit}div{display:flex;gap:10px;margin-top:12px;flex-wrap:wrap}button{font:600 1rem system-ui;min-height:44px;padding:0 20px;border-radius:10px;border:1px solid var(--b);background:none;color:inherit;cursor:pointer}.sim{background:var(--t);color:var(--c)}.r{color:var(--s);min-height:1.5em;margin:12px 0 0}a{color:inherit}</style></head>
<body><main><h1>${esc(l.titulo)}</h1>${pecas}</main><script nonce="${nonce}">
for (const s of document.querySelectorAll('section')) for (const b of s.querySelectorAll('button')) b.onclick = async () => {
  const st = s.querySelector('.r'), t = s.querySelector('textarea').value.trim();
  if (b.dataset.r === 'ajuste' && !t) { st.textContent = 'Escreva o que você quer mudar.'; s.querySelector('textarea').focus(); return; }
  st.textContent = 'Enviando…';
  try { const r = await fetch(location.pathname + '/responder', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ peca: s.dataset.i, resposta: b.dataset.r, texto: t }) }); st.textContent = (await r.json()).texto; } catch { st.textContent = 'Não foi. Confira a internet e tente de novo.'; }
};
</script></body></html>`;
}
