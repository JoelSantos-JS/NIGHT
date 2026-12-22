// Documentos do Night: os bots leem e escrevem os mesmos. Cada salvamento guarda a versão anterior.
import { h, ler, fazer, acao, cabeca, quando, markdown, vazio, janela, menu, iconeBtn, recado, confirmar, trocar, juntar } from './nucleo.js';
import { app } from './app.js';

export async function docs(v) {
  const novo = async () => { const d = await fazer('doc-novo', { titulo: 'Sem título' }); app.ir(`#/doc/${d.id}`); };
  const pinta = async () => { const l = await ler('docs'); trocar(v, cabeca('Documentos', l.length ? 'Os bots leem estes documentos quando precisam.' : null, acao('b.forte', 'Novo documento', novo)), l.length ? h('div.lista', l.map((d) => h('a.lin', { href: `#/doc/${d.id}` }, h('span.lin-t', h('strong', d.titulo), h('span.sub.uma', d.trecho || 'vazio')), h('span.sub.dir', `${d.autor === 'joel' ? 'você' : d.autor}, ${quando(d.mudouEm)}`)))) : vazio('Nenhum documento ainda.', 'Escreva o que os bots devem consultar: a oferta, o tom de voz, o passo a passo de um cliente.', acao('b.forte', 'Escrever o primeiro', novo))); };
  await pinta(); return { ouvir: (e) => { if (e.tipo === 'mudou' && e.o === 'docs') pinta().catch(() => {}); } };
}

export async function doc(v, id) {
  let d;
  try { d = await ler('doc', { id }); } catch (e) { const l = (await ler('docs')).find((x) => x.titulo.toLowerCase() === String(id).toLowerCase()); if (!l) throw e; d = await ler('doc', { id: l.id }); }
  let editando = !d.corpo; let sujo = false; let timer = null; let salvando = null;
  const titulo = h('input.doc-t', { type: 'text', value: d.titulo, maxLength: 200, 'aria-label': 'Título' }); const corpo = h('textarea.doc-c', { value: d.corpo, 'aria-label': 'Texto do documento', placeholder: 'Escreva em Markdown: # título, - lista, **negrito**, [[Outro documento]]' }); const est = h('span.sub', { role: 'status' }); const palco = h('div.folha');
  const salvar = async () => {
    clearTimeout(timer); if (!sujo) return salvando; sujo = false; est.textContent = 'Salvando…';
    salvando = fazer('doc-salvar', { id: d.id, titulo: titulo.value, corpo: corpo.value, versao: d.versao }).then((r) => { d.versao = r.versao; d.titulo = titulo.value; d.corpo = corpo.value; est.textContent = 'Salvo'; }, (e) => { sujo = true; est.textContent = 'Não salvou'; recado(e.message, true); }); return salvando;
  };
  const mexeu = () => { sujo = true; est.textContent = ''; clearTimeout(timer); timer = setTimeout(salvar, 1500); corpo.style.height = 'auto'; corpo.style.height = `${corpo.scrollHeight}px`; };
  titulo.oninput = mexeu; corpo.oninput = mexeu;
  const pinta = () => { b.textContent = editando ? 'Ver pronto' : 'Escrever'; trocar(palco, titulo, editando ? corpo : corpo.value ? markdown(corpo.value) : h('p.sub', 'Vazio.')); if (editando) requestAnimationFrame(() => { corpo.style.height = `${corpo.scrollHeight}px`; }); };
  const b = acao('b', '', async () => { await salvar(); editando = !editando; pinta(); if (editando) corpo.focus(); });
  juntar(v, h('header.topo.fina', h('a.ib', { href: '#/docs', 'aria-label': 'Documentos' }, '‹'), h('div.topo-t', est), h('div.acoes', b, acao('b', 'Word', async () => { await salvar(); location.href = `/api/casa/doc-word?id=${d.id}`; }), acao('b', 'PDF', async () => { await salvar(); const r = await fetch(`/api/casa/doc-pdf?id=${d.id}`); if (!r.ok) throw new Error((await r.json()).texto); const a = h('a', { href: URL.createObjectURL(await r.blob()), download: `${d.titulo}.pdf` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30_000); }),
    iconeBtn('pontos', 'Mais', (x) => { menu(x, [d.versoes.length ? { texto: `Versões anteriores (${d.versoes.length})`, fn: () => { janela('Versões', d.versoes.map((z) => h('div.lin', h('span.lin-t', h('strong', `Versão ${z.versao}`), h('span.sub', `${z.autor === 'joel' ? 'você' : z.autor}, ${quando(z.criadoEm)}`)), acao('b.p', 'Ver', async () => { const y = await ler('versao-do-doc', { id: d.id, versao: z.versao }); janela(y.titulo, [h('div.folha', markdown(y.corpo)), h('div.acoes.fim', acao('b.forte', 'Usar esta versão', () => { titulo.value = y.titulo; corpo.value = y.corpo; sujo = true; document.querySelectorAll('dialog.janela').forEach((q) => q.close()); pinta(); return salvar(); }))], { larga: true }); })))); } } : null,
      { texto: 'Arquivar', fn: async () => { if (!(await confirmar('Arquivar este documento?', 'Os bots deixam de ler. O texto continua guardado.', 'Arquivar'))) return; sujo = false; await fazer('doc-arquivar', { id: d.id }); app.ir('#/docs'); } }]); }))), palco);
  pinta(); if (editando) titulo.select();
  const tecla = (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); sujo = true; salvar(); } }; addEventListener('keydown', tecla);
  return { sair: () => { removeEventListener('keydown', tecla); salvar(); } };
}
