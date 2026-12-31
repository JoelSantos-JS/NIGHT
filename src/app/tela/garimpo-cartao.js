import { h, semTraduzir, trocar, janela, acao, fazer } from './nucleo.js';
import { traduzir } from './idioma.js';
import { app } from './app.js';

const criterios = { anuncios: 'Anúncios ativos', dias: 'Dias no ar', nicho: 'Concorrentes no nicho', preco: 'Preço de origem', pdf: 'Cabe em PDF' };
const legivel = t => (t || '').normalize('NFKC').trim();
export const reais = (n, moeda = 'R$') => `${moeda} ${n.toFixed(2).replace('.', ',').replace(',00', '')}`;
const preco = o => o.preco == null ? 'Preço não visível' : reais(o.preco, o.moeda) + (o.recorrente ? '/mês' : '');
const planos = o => o.planos.map(p => reais(p, o.moeda));
const dias = o => o.dias == null ? 'Tempo no ar não visível' : o.dias === 1 ? '1 dia no ar' : `${o.dias} dias no ar`;
const ativos = o => o.ativos == null ? 'Anúncios não visíveis' : !o.ativosTotal ? `${o.ativos} ou mais anúncios` : o.ativos === 1 ? '1 anúncio' : `${o.ativos} anúncios`;
const anuncio = o => o.anuncioId ? `https://www.facebook.com/ads/library/?id=${encodeURIComponent(o.anuncioId)}` : '';

// Só a primeira vez entra com transição: o mural é refeito a cada letra e a cada aviso da rodada.
const vistas = new Set();
function foto(o, alt = '') {
  if (!o.foto && !o.img) return null;
  let reserva = o.foto && o.img;
  return h('img', { alt, width: 300, height: 390, miniatura: !alt && o.foto?.startsWith('/api/casa/garimpo-foto?'), loading: 'lazy', referrerPolicy: 'no-referrer', src: o.foto || o.img,
    onload: ({ currentTarget: img }) => { if (!vistas.has(img.src)) { vistas.add(img.src); img.classList.add('pronta'); } },
    onerror: ({ currentTarget: img }) => { if (reserva) { img.src = reserva; reserva = ''; } else img.remove(); } });
}

function chamada(o) {
  const [frase, ...outras] = [...new Set([o.angulo, o.titulo, o.nome].map(legivel).filter(Boolean))];
  return semTraduzir(() => h('span.oferta-texto', o.nicho ? h('span.oferta-nicho.uma', legivel(o.nicho)) : null,
    h('strong.duas-l', frase), outras.length ? h('span.sub.uma', outras.join(' · ')) : null));
}

function barra(c) {
  const rotulo = `${traduzir(criterios[c.criterio])} · ${c.pontos}/${c.de}`;
  return h('span.medida', { role: 'img', 'aria-label': rotulo, title: rotulo },
    h('i', { style: { width: `${100 * c.pontos / c.de}%` } }));
}

export function cartao(o, abrir) {
  const botao = { type: 'button', 'aria-haspopup': 'dialog', onclick: () => abrir(o) };
  const nota = h('span.oferta-nota', { class: o.nota >= 8 ? 'alta' : o.nota >= 6 ? 'boa' : '' },
    h('b', `Nota ${o.nota}`), o.conta.map(barra));
  const fato = (nome, valor, completo) => h('span', { title: completo, 'aria-label': completo, role: 'group' }, h('small', nome), h('b', String(valor)));
  const dados = h('span.oferta-dados',
    fato(o.recorrente && o.preco != null ? 'Preço/mês' : 'Preço', o.preco == null ? 'não visível' : reais(o.preco, o.moeda), preco(o)),
    fato('Dias', o.dias ?? '—', dias(o)), fato('Anúncios', o.ativos == null ? '—' : String(o.ativos) + (o.ativosTotal ? '' : '+'), ativos(o)));
  if (!o.serve || o.lista === 'resto') return h('button.lin.oferta', botao,
    h('span.lin-t', chamada(o), o.serve === null ? h('span.sub', 'Ainda não conferida') : null), nota, dados);
  return h('button.oferta', botao,
    h('span.oferta-capa', foto(o), o.gancho ? semTraduzir(() => h('span.duas-l', legivel(o.gancho))) : h('span.sub', 'Sem foto'),
      h('span.oferta-selos', o.nova ? h('span.selo.vivo-s', 'Nova') : null, o.expert ? h('span.selo', 'Depende de famoso') : null)),
    h('span.oferta-info', chamada(o), nota, dados));
}

function detalhe(o, nomeDoPais) {
  const campo = (nome, valor) => h('div', h('dt', nome), h('dd', valor || 'não visível'));
  const anunciantes = o.noNicho === 1 ? '1 anunciante' : `${o.noNicho} anunciantes`;
  return [foto(o, 'Prévia da oferta'), h('div.garimpo-ficha',
    h('div.garimpo-abre', chamada(o), h('p.sub', o.paises.map(nomeDoPais).join(', '), ' · ', h('b', preco(o)))),
    h('div.garimpo-nota', h('h3', `Nota ${o.nota}/10`), o.conta.map(c => h('div',
      h('span', criterios[c.criterio]), barra(c), h('b', `${c.pontos}/${c.de}`), h('small', c.texto))),
      o.justificativa ? h('details', h('summary', 'Justificativa'), h('p.sub', o.justificativa)) : null),
    h('dl', campo('Planos', planos(o).join(' · ')), campo('Nicho', o.nicho && [semTraduzir(() => h('span', legivel(o.nicho))), ' · ', anunciantes]),
      campo('Tipo de página', o.pagina), campo('Dias no ar', dias(o)), campo('Anúncios ativos', ativos(o)),
      campo('Variações', o.variacoes === 1 ? '1 variação' : `${o.variacoes} variações`)),
    o.gancho ? h('div', h('h3', 'Gancho'), semTraduzir(() => h('blockquote', legivel(o.gancho)))) : null,
    h('div', h('h3', 'Combina com você', ' · ', String(o.gosto).replace('.', ','), '/10'),
      h('ul.porque', o.motivos.map(([s, t]) => h('li', { class: s === '+' ? 'bom' : 'ruim' }, h('b', { 'aria-hidden': 'true' }, s === '+' ? '+' : '−'), h('span', t))))),
    o.tambemEm?.length ? h('p.sub', `Também em ${o.tambemEm.map(nomeDoPais).join(', ')}.`) : null,
    o.pistas.length ? h('div', h('p.sub', o.brasileiro ? 'Por que parece de brasileiro' : 'Pista fraca de brasileiro'), h('ul.porque', o.pistas.map(x => h('li', h('span', x))))) : null,
    o.iguais.length ? h('p.sub', `Quase o mesmo texto: ${o.iguais.slice(0, 8).map(x => `${legivel(x.nome)} (${x.paises.map(nomeDoPais).join(', ')})`).join('; ')}.`) : null)];
}

// Fechar com Esc não cancela o pedido que já saiu.
let enviando = false;
export function abrirOferta(o, lista, nomeDoPais, aoFechar) {
  if (enviando) return;
  let i = lista.indexOf(o), exibida;
  const corpo = h('div.garimpo-mais', { tabIndex: 0 }), acoes = h('div.acoes.garimpo-acoes');
  const posicao = h('span.sub', { 'aria-live': 'polite' });
  const antes = h('button.b.p', { type: 'button', onclick: () => mostrar(i - 1) }, 'Anterior');
  const depois = h('button.b.p', { type: 'button', onclick: () => mostrar(i + 1) }, 'Próxima');
  const j = janela('Oferta', [corpo, acoes], { larga: true, aoFechar: () => aoFechar(lista[i].chave) });
  j.d.querySelector('h2').after(h('div.garimpo-nav', antes, posicao, depois));
  j.d.onkeydown = e => {
    if (e.altKey || e.ctrlKey || e.metaKey || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    mostrar(i + (e.key === 'ArrowRight' ? 1 : -1));
  };
  const link = (url, texto) => /^https?:/.test(url) ? h('a.b.p', { href: url, target: '_blank', rel: 'noreferrer' }, texto) : null;
  const navegar = () => {
    antes.disabled = enviando || i === 0;
    depois.disabled = enviando || i === lista.length - 1;
    trocar(posicao, `${i + 1} de ${lista.length}`);
  };
  const transformar = acao('b.forte', 'Transformar em web app', async () => {
    if (enviando || !j.d.open) return;
    enviando = true; navegar();
    try {
      await fazer('garimpo-webapp', { chave: lista[i].chave });
      if (!j.d.open) return;
      j.fechar();
      app.ir('#/conversa/bot%3Adr-night');
    } finally { enviando = false; navegar(); }
  });
  function mostrar(n, atualizar = false) {
    if (!lista[n] || (enviando && !atualizar)) return;
    i = n;
    navegar();
    const atual = lista[i], topo = corpo.scrollTop;
    exibida = JSON.stringify(atual);
    trocar(corpo, detalhe(atual, nomeDoPais));
    corpo.scrollTop = atualizar ? topo : 0;
    trocar(acoes, link(anuncio(atual), 'Ver o anúncio'), link(atual.link, 'Ver a página'), transformar);
    if (!j.d.contains(document.activeElement)) corpo.focus();
  }
  mostrar(i);
  return { ...j, chaves: () => lista.map(x => x.chave), atualizar(ofertas) {
    if (!j.d.open) return;
    const porChave = new Map(ofertas.map(x => [x.chave, x]));
    const atual = porChave.get(lista[i].chave);
    if (!atual) return j.fechar();
    lista = lista.map(x => porChave.get(x.chave)).filter(Boolean);
    i = lista.indexOf(atual);
    if (exibida === JSON.stringify(atual)) navegar();
    else mostrar(i, true);
  } };
}
