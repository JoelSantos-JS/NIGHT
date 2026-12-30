import { h, copiar, recado, semTraduzir } from './nucleo.js';
import { traduzir } from './idioma.js';
import { lerGrafico, valor } from './grafico-dados.js';

const tr = traduzir;
const cor = i => `var(--g${i + 1})`;
const soma = lista => {
  const ns = lista.filter(Number.isFinite);
  const total = ns.reduce((a, b) => a + b, 0);
  return ns.length && Number.isFinite(total) ? total : null;
};
const curto = (s, n) => s.length <= n ? s : s.slice(0, Math.max(1, n - 1)) + '…';

function maiores(lista, limite, peso) {
  if (lista.length <= limite) return [lista, []];
  const ordem = lista.map(x => ({ x, peso: peso(x) })).sort((a, b) => b.peso - a.peso);
  const manter = new Set(ordem.slice(0, limite - 1).map(o => o.x));
  return [lista.filter(x => manter.has(x)), lista.filter(x => !manter.has(x))];
}

function podeSomar(d) {
  if (d.formato === 'porcento') return false;
  const rotulos = [d.titulo, ...d.series.map(s => s.nome), ...d.categorias];
  const medidas = ['taxa', 'taxas', 'média', 'médias', 'médio', 'médios', 'media', 'rate', 'rates', 'average', 'avg'];
  return !rotulos.some(r => r.includes('%') || r.toLowerCase().split(/[^\p{L}]+/u).some(p => medidas.includes(p)));
}

function paraDesenhar(d) {
  if (d.itens) return d;
  const { categorias } = d;
  if (d.series.length > 6 && !podeSomar(d)) {
    return { ...d, tipo: d.tipo === 'rosca' ? 'barra' : d.tipo, series: d.series.slice(0, 6), cortouSeries: true };
  }
  const [series, resto] = maiores(d.series, 6, s => s.valores.reduce((a, v) => a + Math.abs(v), 0));
  if (resto.length) series.push({ nome: tr('Outras'), valores: categorias.map((_, i) => soma(resto.map(s => s.valores[i]))) });
  if (d.tipo !== 'rosca') return { ...d, series };
  const vs = series[0].valores;
  const total = soma(vs);
  // Uma parte negativa, ausente ou de outro total não cabe em uma rosca.
  if (series.length !== 1 || !total || vs.some(v => v === null || v < 0)) return { ...d, series, tipo: 'barra' };
  const [fatias, outras] = maiores(categorias.map((nome, i) => ({ nome, v: vs[i] })), 5, f => f.v);
  if (outras.length) fatias.push({ nome: tr('Outros'), v: soma(outras.map(f => f.v)) });
  return { ...d, total, categorias: fatias.map(f => f.nome), series: [{ ...series[0], valores: fatias.map(f => f.v) }] };
}

function linhas(d) {
  if (d.itens) return [[tr('Nome'), tr('Valor'), tr('Antes')], ...d.itens.map(i => [i.nome, valor(i.valor, i.formato), valor(i.antes, i.formato)])];
  return [[tr('Categoria'), tr('Série'), tr('Valor')], ...d.categorias.flatMap((c, i) => d.series.map(s => [c, s.nome, valor(s.valores[i], d.formato)]))];
}

function tabela(d) {
  const [cab, ...dados] = linhas(d);
  return h('table.gc-tabela', h('thead', h('tr', cab.map(c => h('th', { scope: 'col' }, c)))),
    h('tbody', dados.map(l => h('tr', l.map((c, i) => i ? h('td', c) : h('th', { scope: 'row' }, c))))));
}

function copiarDados(d, botao) {
  // Rótulos colados numa planilha não podem virar fórmulas.
  const seguro = s => /^[=+@-]/.test(s) ? "'" + s : s;
  const n = x => x === null ? '' : String(x).replace('.', ',');
  const dados = d.itens ? d.itens.map(i => [seguro(i.nome), n(i.valor), n(i.antes)])
    : d.categorias.flatMap((c, i) => d.series.map(s => [seguro(c), seguro(s.nome), n(s.valores[i])]));
  return copiar([linhas(d)[0], ...dados].map(l => l.join('\t')).join('\n'), botao);
}

function svg(tag, atributos, texto) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(atributos)) el.setAttribute(k, v);
  if (texto !== undefined) el.textContent = texto;
  return el;
}

function escala(valores) {
  const min = Math.min(...valores, 0), max = Math.max(...valores, 0);
  // Normalizar antes de subtrair também serve para extremos de sinais opostos.
  const fator = Math.max(-min, max) || 1;
  const unidade = 10 ** Math.floor(Math.log10(fator) - 1) || fator;
  const passo = ([1, 2, 2.5, 5, 10, 20, 25, 50].find(p => p >= (max / unidade - min / unidade) / 4) || 50);
  const de = Math.floor(min / unidade / passo), ate = Math.ceil(max / unidade / passo) || (min ? 0 : 1);
  const marcas = Array.from({ length: ate - de + 1 }, (_, i) => (de + i) * passo * unidade).filter(Number.isFinite);
  return { marcas, pos: x => (x / unidade / passo - de) / (ate - de) };
}

function eixo(n, escala) {
  const x = Math.abs(n);
  if (x >= 1e12 || (x && x < 0.001)) return n.toExponential(1).replace('.', ',');
  const [div, sufixo] = escala >= 1e9 ? [1e9, ' bi'] : escala >= 1e6 ? [1e6, ' mi'] : escala >= 1e4 ? [1e3, ' mil'] : [1, ''];
  return x ? valor(Number((n / div).toPrecision(4))) + sufixo : '0';
}

function barra(zero, fim, inicio, espessura, deitada) {
  const raio = Math.min(4, espessura / 2, Math.abs(fim - zero));
  const b = fim - Math.sign(fim - zero) * raio;
  const p = (x, y) => deitada ? x + ',' + y : y + ',' + x;
  const a = inicio, z = inicio + espessura;
  return `M${p(zero, a)} L${p(b, a)} Q${p(fim, a)} ${p(fim, a + raio)} L${p(fim, z - raio)} Q${p(fim, z)} ${p(b, z)} L${p(zero, z)}Z`;
}

function desenhar(d, largura) {
  const w = Math.max(240, Math.floor(largura)), margem = 16, fim = w - margem;
  const raiz = svg('svg', { 'aria-hidden': true, 'font-family': 'var(--mono)', 'font-size': 12 });
  const por = (tag, attrs, texto) => {
    const el = svg(tag, attrs, texto);
    raiz.append(el);
    return el;
  };
  const letra = (x, y, t, tam = 12, alinhar = 'start', forte = false) => por('text', {
    x, y, 'text-anchor': alinhar, 'font-size': tam, fill: forte ? 'var(--tinta)' : 'var(--tinta2)',
    'font-weight': forte ? 600 : 400,
  }, t);
  const risco = (x1, y1, x2, y2, stroke = 'var(--linha)') => por('line', { x1, y1, x2, y2, stroke });
  const chave = (i, x, y) => por('rect', { x, y: y - 7, width: 14, height: d.tipo === 'linha' ? 3 : 8, rx: 1.5, fill: cor(i) });
  let y = 12;
  let interacao;
  if (d.itens) {
    const colunas = Math.min(d.itens.length, Math.max(1, Math.floor((w - 12) / 175)));
    const passo = (w - 12) / colunas;
    d.itens.forEach((it, i) => {
      const x = margem + (i % colunas) * passo, topo = y + Math.floor(i / colunas) * 94;
      if (i % colunas) risco(x - 10, topo, x - 10, topo + 74);
      const v = valor(it.valor, it.formato);
      letra(x, topo + 12, curto(it.nome, Math.floor((passo - 20) / 8)));
      const tam = Math.min(30, Math.floor((passo - 20) / Math.max(1, v.length * .65)));
      letra(x, topo + 46, v, Math.max(10, tam), 'start', true);
      if (it.antes !== null) {
        const seta = it.valor === null || it.valor === it.antes ? '' : it.valor > it.antes ? '↑ ' : '↓ ';
        letra(x, topo + 68, curto(seta + tr('Antes') + ' ' + valor(it.antes, it.formato), Math.floor((passo - 20) / 7)), 11);
      }
    });
    const topo = y;
    interacao = {
      indice: (px, py) => Math.max(0, Math.floor((py - topo) / 94)) * colunas
        + Math.min(colunas - 1, Math.max(0, Math.floor((px - 6) / passo))),
      centro: i => topo + Math.floor(i / colunas) * 94 + 46,
    };
    y += Math.ceil(d.itens.length / colunas) * 94;
  } else if (d.tipo === 'rosca') {
    const lado = w >= 475;
    const cx = lado ? 114 : w / 2, cy = 108, r = 79, volta = 2 * Math.PI * r;
    const x = lado ? 230 : margem, topo = lado ? 108 - d.categorias.length * 16 : 218;
    const arcos = [];
    let angulo = 0;
    d.categorias.forEach((c, i) => {
      const v = d.series[0].valores[i], fracao = v / d.total, tamanho = volta * fracao;
      const a = por('circle', { cx, cy, r, fill: 'none', stroke: cor(i), 'stroke-width': 18,
        'stroke-dasharray': `${Math.max(0, tamanho - Math.min(2, tamanho / 4))} ${volta}`,
        transform: `rotate(${angulo * 360 - 90} ${cx} ${cy})` });
      angulo += fracao;
      arcos.push({ a, angulo });
      const base = topo + i * 32 + 19, t = valor(v, d.formato);
      chave(i, x, base);
      letra(x + 21, base, curto(c, Math.floor((fim - x - 30 - t.length * 7.5) / 8)));
      letra(fim, base, t, 12, 'end', true);
    });
    const total = valor(d.total, d.formato);
    letra(cx, cy - 10, tr('Total'), 12, 'middle');
    letra(cx, cy + 15, total, Math.min(22, 198 / total.length), 'middle', true);
    y = lado ? 214 : topo + d.categorias.length * 32 + 10;
    interacao = {
      indice(xp, yp) {
        if (lado ? xp >= x : yp >= topo) return Math.floor((yp - topo) / 32);
        const fracao = (Math.atan2(xp - cx, cy - yp) / (2 * Math.PI) + 1) % 1;
        return arcos.findIndex(o => o.angulo > fracao);
      },
      marcar(i) { arcos.forEach((o, j) => o.a.setAttribute('stroke-width', i === j ? 23 : 18)); },
    };
  } else {
    const { series, categorias: cats } = d;
    const n = cats.length, linha = d.tipo === 'linha';
    const esc = escala(series.flatMap(s => s.valores.filter(Number.isFinite)));
    const maior = Math.max(...esc.marcas.map(Math.abs));
    const rotuloEixo = v => eixo(v, maior);
    const esquerda = margem + Math.max(...esc.marcas.map(m => rotuloEixo(m).length)) * 7 + 12;
    const dir = fim - 5, largura = dir - esquerda;
    const deitada = !linha && (n > 7 || cats.some(c => Math.max(c.length * 8 + 8, series.length * 9) > largura / n));
    if (series.length > 1) {
      let x = margem;
      const unidade = { real: 'R$', dolar: 'US$', porcento: '%' }[d.formato];
      if (unidade) { letra(x, y + 10, unidade, 12, 'start', true); x += 42; }
      series.forEach((s, i) => {
        const t = curto(s.nome, Math.floor((w - 60) / 8));
        if (x + 24 + t.length * 8 > fim) { x = margem; y += 24; }
        chave(i, x, y + 10);
        letra(x + 21, y + 10, t);
        x += 40 + t.length * 8;
      });
      y += 28;
    } else if (linha) {
      // Numa linha, o número que importa é o mais recente. Nas barras cada uma já traz o seu.
      const s = series[0], i = s.valores.findLastIndex(Number.isFinite);
      const v = valor(s.valores[i], d.formato);
      const rotulo = [s.nome === d.titulo ? '' : s.nome, cats[i]].filter(Boolean).join(' · ');
      letra(margem, y + 11, curto(rotulo, Math.floor((w - 38) / 8)));
      letra(margem, y + 45, v, Math.min(29, (w - 35) / (v.length * .64)), 'start', true);
      y += 62;
    }
    if (deitada && series.length > 1) {
      let direita = 0;
      for (const v of esc.marcas) {
        const t = rotuloEixo(v), meio = t.length * 3.5;
        const x = Math.min(fim - meio, Math.max(margem + meio, margem + esc.pos(v) * (fim - margem)));
        if (x - meio < direita) continue;
        letra(x, y + 10, t, 11, 'middle');
        direita = x + meio + 10;
      }
      y += 20;
    }
    const passo = deitada ? 28 + Math.max(15, series.length * 10) : largura / n;
    const rotular = !deitada && !linha && series.length === 1 && series[0].valores.every(v => valor(v, d.formato).length * 7 + 6 <= passo);
    const topo = y + (rotular ? 22 : 10);
    const base = topo + (deitada ? passo * n : 174);
    const x = i => linha && n > 1 ? esquerda + largura * i / (n - 1) : esquerda + passo * (i + .5);
    const pos = v => deitada ? margem + esc.pos(v) * (fim - margem) : base - esc.pos(v) * (base - topo);
    const grupos = cats.map(() => []);
    if (!deitada) {
      for (const v of esc.marcas) {
        risco(esquerda, pos(v), dir, pos(v), v === 0 ? 'var(--linha2)' : 'var(--linha)');
        letra(esquerda - 10, pos(v) + 4, rotuloEixo(v), 11, 'end');
      }
      const salto = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(largura / 76))));
      cats.forEach((c, i) => {
        if (linha && i !== n - 1 && (i % salto || (i && n - 1 - i < salto))) return;
        const espaco = linha ? Math.min(76, largura / Math.min(2, n)) : passo;
        const a = linha && !i && n > 1 ? 'start' : linha && i === n - 1 && n > 1 ? 'end' : 'middle';
        letra(x(i), base + (rotular ? 32 : 22), curto(c, Math.floor(espaco / 7)), 11, a);
      });
    } else {
      cats.forEach((c, i) => {
        const yy = topo + passo * i;
        const v = series.length === 1 ? valor(series[0].valores[i], d.formato) : '';
        letra(margem, yy + 10, curto(c, Math.floor((fim - margem - 10 - v.length * 8) / 8)));
        if (v) letra(fim, yy + 10, v, 12, 'end', true);
        for (const v of esc.marcas) {
          if (series.length > 1 || !v) risco(pos(v), yy + 15, pos(v), yy + passo - 7, v ? 'var(--linha)' : 'var(--linha2)');
        }
      });
    }
    const guia = linha ? risco(esquerda, topo, esquerda, base, 'var(--tinta3)') : null;
    guia?.setAttribute('visibility', 'hidden');
    series.forEach((s, j) => {
      if (linha) {
        let caminho = '';
        const ultimo = s.valores.findLastIndex(Number.isFinite);
        s.valores.forEach((v, i) => {
          if (v === null) return;
          const inicio = !Number.isFinite(s.valores[i - 1]);
          caminho += (inicio ? 'M' : 'L') + x(i) + ',' + pos(v);
          if (!Number.isFinite(s.valores[i + 1])) {
            if (series.length === 1 && !inicio) {
              const primeiro = s.valores.lastIndexOf(null, i) + 1;
              por('path', { d: caminho + ` L${x(i)},${pos(0)} L${x(primeiro)},${pos(0)}Z`, fill: cor(j), opacity: .09 });
            }
            por('path', { d: caminho, stroke: cor(j), 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', fill: 'none' });
            caminho = '';
          }
        });
        s.valores.forEach((v, i) => {
          if (v === null) return;
          const visivel = i === ultimo || n <= 12 || (!Number.isFinite(s.valores[i - 1]) && !Number.isFinite(s.valores[i + 1]));
          grupos[i].push(por('circle', { cx: x(i), cy: pos(v), r: 4.5, fill: cor(j), stroke: 'var(--folha)', 'stroke-width': 2, opacity: visivel ? 1 : 0 }));
        });
      } else {
        const esp = Math.min(24, (deitada ? passo - 26 : passo * .76) / series.length - 2);
        s.valores.forEach((v, i) => {
          if (v === null) return;
          const inicio = deitada ? topo + i * passo + 17 : x(i) - (esp + 2) * series.length / 2 + 1;
          grupos[i].push(por('path', { d: barra(pos(0), pos(v), inicio + (esp + 2) * j, esp, deitada), fill: cor(j) }));
          if (rotular) {
            letra(x(i), pos(v) + (v < 0 ? 14 : -7), valor(v, d.formato), 11, 'middle', true);
          }
        });
      }
    });
    y = base + (deitada ? 5 : rotular ? 46 : 34);
    let anterior = -1;
    interacao = {
      centro: deitada ? i => topo + (i + .5) * passo : null,
      indice: (px, py) => deitada ? Math.floor((py - topo) / passo)
        : linha ? Math.round((px - esquerda) / largura * (n - 1)) : Math.floor((px - esquerda) / passo),
      marcar(i) {
        if (guia) {
          guia.setAttribute('visibility', i < 0 ? 'hidden' : 'visible');
          guia.setAttribute('x1', x(i)); guia.setAttribute('x2', x(i));
        }
        grupos[anterior]?.forEach(el => el.classList.remove('gc-ativo'));
        grupos[i]?.forEach(el => el.classList.add('gc-ativo'));
        anterior = i;
      },
    };
  }
  raiz.setAttribute('viewBox', `0 0 ${w} ${y}`);
  return { raiz, interacao, w, altura: y };
}

async function guardar(d, titulo, fonte, figura) {
  const { raiz, w, altura } = desenhar(d, 760);
  const estilo = getComputedStyle(figura);
  const tinta = estilo.getPropertyValue('--tinta').trim();
  const papel = estilo.getPropertyValue('--folha').trim();
  const cab = titulo.match(/.{1,55}/gu) || [], rodape = fonte.match(/.{1,88}/gu) || [];
  const topo = 18 + cab.length * 24, total = altura + topo + rodape.length * 18 + 14;
  const imagem = svg('svg', { width: w, height: total, viewBox: `0 0 ${w} ${total}`, 'font-family': 'sans-serif' });
  imagem.append(svg('rect', { width: w, height: total, fill: papel }));
  cab.forEach((t, i) => imagem.append(svg('text', { x: 16, y: 28 + i * 24, fill: tinta, 'font-size': 18, 'font-weight': 600 }, t)));
  rodape.forEach((t, i) => imagem.append(svg('text', { x: 16, y: altura + topo + 10 + i * 18, fill: tinta, 'font-size': 13 }, t)));
  raiz.setAttribute('width', w);
  raiz.setAttribute('height', altura);
  raiz.setAttribute('y', topo);
  raiz.setAttribute('font-family', 'monospace');
  for (const el of raiz.children) for (const a of ['fill', 'stroke']) {
    const v = el.getAttribute(a);
    if (v?.startsWith('var(')) el.setAttribute(a, estilo.getPropertyValue(v.slice(4, -1)).trim());
  }
  imagem.append(raiz);
  // PNG, com o dobro do tamanho: SVG não abre no WhatsApp nem na galeria do celular.
  const foto = new Image();
  foto.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(imagem));
  await foto.decode();
  const tela = h('canvas', { width: w * 2, height: Math.ceil(total * 2) });
  tela.getContext('2d').drawImage(foto, 0, 0, tela.width, tela.height);
  const blob = await new Promise(pronto => tela.toBlob(pronto, 'image/png'));
  if (!blob) throw new Error('Não deu para guardar a imagem.');
  const href = URL.createObjectURL(blob);
  h('a', { href, download: 'grafico.png' }).click();
  setTimeout(() => URL.revokeObjectURL(href), 30000);
}

function explorar(area, d, desenho, estado) {
  const { interacao, w, altura } = desenho;
  const max = (d.itens || d.categorias).length - 1;
  const dica = h('div.gc-dica', { hidden: true, 'aria-hidden': 'true' });
  area.append(dica);
  area.tabIndex = 0;
  area.setAttribute('role', 'slider');
  area.setAttribute('aria-label', tr('Explore os valores com as setas'));
  area.setAttribute('aria-valuemin', 1);
  area.setAttribute('aria-valuemax', max + 1);
  function mostrar(n, px, py, abrir = true) {
    const i = estado.i = Math.max(0, Math.min(max, n));
    const item = d.itens?.[i];
    const categoria = item ? item.nome : d.categorias[i];
    const linhas = item ? [
      { nome: tr('Valor'), texto: valor(item.valor, item.formato) },
      ...(item.antes === null ? [] : [{ nome: tr('Antes'), texto: valor(item.antes, item.formato) }]),
    ] : d.series.map((s, j) => {
      const v = s.valores[i];
      const texto = valor(v, d.formato) + (d.total ? ' · ' + valor(+(100 * (v / d.total)).toFixed(1), 'porcento') : '');
      return { nome: s.nome, texto, cor: cor(d.total ? i : j) };
    });
    area.setAttribute('aria-valuenow', i + 1);
    area.setAttribute('aria-valuetext', [categoria, ...linhas.map(l => l.nome + ' ' + l.texto)].join(', '));
    if (!abrir) return;
    interacao.marcar?.(i);
    dica.replaceChildren(...semTraduzir(() => [h('strong', categoria), ...linhas.map(l =>
      h('div.gc-item', l.cor && h('i', { style: { background: l.cor } }), h('b', l.texto), h('span', l.nome)))]));
    dica.hidden = false;
    const x = px ?? area.clientWidth / 2, y = py ?? interacao.centro?.(i) ?? 0;
    dica.style.left = Math.max(0, Math.min(area.clientWidth - dica.offsetWidth, x - dica.offsetWidth / 2)) + 'px';
    dica.style.top = (y > dica.offsetHeight + 16 ? y - dica.offsetHeight - 12 : y + 12) + 'px';
    if (py === undefined && interacao.centro) dica.scrollIntoView({ block: 'nearest' });
  }
  const fechar = () => { dica.hidden = true; interacao.marcar?.(-1); };
  const apontar = e => {
    const r = area.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const indice = interacao.indice(x * w / r.width, y * altura / r.height);
    if (e.pointerType === 'touch' && indice === estado.i && !dica.hidden) fechar();
    else mostrar(indice, x, y);
  };
  area.onpointermove = e => { if (e.pointerType === 'mouse') apontar(e); };
  area.onpointerdown = apontar;
  area.onpointerleave = e => { if (e.pointerType === 'mouse') fechar(); };
  area.onfocus = () => { if (area.matches(':focus-visible')) mostrar(estado.i); };
  area.onblur = fechar;
  area.onkeydown = e => {
    const para = { ArrowRight: estado.i + 1, ArrowUp: estado.i + 1, ArrowLeft: estado.i - 1, ArrowDown: estado.i - 1, Home: 0, End: max };
    if (e.key === 'Escape') fechar();
    if (!Object.hasOwn(para, e.key)) return;
    e.preventDefault();
    mostrar(para[e.key]);
  };
  mostrar(estado.i ?? 0, 0, 0, false);
}

// O chat remonta o Markdown inteiro. Guarde só a vista e a posição, nunca a mensagem.
const vistos = new Map();
export function grafico(json, { id, indice, parcial, aberto }) {
  const original = lerGrafico(json, parcial && aberto);
  if (!original) return parcial ? h('div.gc-espera', tr('Preparando gráfico…')) : null;
  const chave = id ? id + '/' + indice : null;
  const estado = vistos.get(chave) || {};
  const primeira = chave && !vistos.has(chave);
  if (chave) {
    vistos.set(chave, estado);
    if (vistos.size > 1000) vistos.delete(vistos.keys().next().value);
  }
  const d = paraDesenhar(original);
  const titulo = d.titulo || (d.itens ? tr('Números') : d.series.length === 1 ? d.series[0].nome : tr('Gráfico'));
  d.titulo = titulo;
  const fonte = d.fonte ? tr('Fonte') + ' · ' + d.fonte : '';
  const area = h('div.gc-area');
  const quadro = h('div.gc-quadro');
  const alternar = h('button', { type: 'button', onclick: () => { estado.tabela = !estado.tabela; trocar(); } });
  const aviso = d.cortouSeries ? h('small.gc-fonte', tr('As demais séries estão na tabela.')) : null;
  const figura = h('figure.gc', { 'data-leitura': chave }, h('figcaption', titulo), area, aviso, quadro, fonte && h('small.gc-fonte', fonte),
    h('div.gc-acoes', alternar, h('button', { type: 'button', onclick: e => copiarDados(original, e.currentTarget) }, tr('Copiar números')),
      h('button', { type: 'button', onclick: () => guardar(d, titulo, fonte, figura).catch(e => recado(e.message, true)) }, tr('Guardar imagem'))));
  function trocar() {
    alternar.textContent = estado.tabela ? tr('Ver gráfico') : tr('Ver tabela');
    area.hidden = !!estado.tabela;
    if (aviso) aviso.hidden = !!estado.tabela;
    quadro.hidden = !estado.tabela;
    if (estado.tabela && !quadro.firstChild) quadro.append(semTraduzir(() => tabela(original)));
  }
  trocar();
  let largura;
  function pintar(w) {
    if (!w || largura === w) return;
    largura = estado.largura = w;
    const desenho = desenhar(d, w);
    area.replaceChildren(desenho.raiz);
    explorar(area, d, desenho, estado);
  }
  pintar(estado.largura || 520);
  if (typeof ResizeObserver !== 'undefined') {
    const observador = new ResizeObserver(([entrada]) => pintar(Math.floor(entrada.contentRect.width)));
    observador.observe(area);
  }
  if (primeira && figura.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    figura.animate([{ opacity: .65 }, { opacity: 1 }], { duration: 180 });
  }
  return figura;
}
