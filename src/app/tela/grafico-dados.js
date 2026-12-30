// Sem DOM. A tela e as saídas em texto leem exatamente os mesmos números.
const nome = t => typeof t === 'string' || typeof t === 'number' ? String(t).replace(/\s+/g, ' ').trim().slice(0, 160) : '';
const formato = f => ['real', 'dolar', 'porcento'].includes(f) ? f : 'numero';

function numero(x) {
  if (typeof x === 'string') {
    let t = x.trim().replace(/^(?:R|US)?\$\s*|\s*%$/gi, '');
    if (t.includes(',')) {
      if (!/^[+-]?(?:\d{1,3}(?:\.\d{3})*|\d+),\d+$/.test(t)) return null;
      t = t.replaceAll('.', '').replace(',', '.');
    // Sem vírgula, "1.240" escrito como texto é mil duzentos e quarenta; "0.125" continua fração.
    } else if (/^[+-]?[1-9]\d{0,2}(?:\.\d{3})+$/.test(t)) t = t.replaceAll('.', '');
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(t)) return null;
    x = Number(t);
  }
  return Number.isFinite(x) ? x : null;
}

const comum = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 6 });
const dinheiro = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 6 });
export function valor(x, f) {
  if (!Number.isFinite(x)) return '—';
  const moeda = f === 'real' ? 'R$ ' : f === 'dolar' ? 'US$ ' : '';
  const n = Math.abs(x);
  const texto = n >= 1e15 || (n && n < 1e-6) ? n.toExponential(3).replace('.', ',') : (moeda ? dinheiro : comum).format(n);
  return (x < 0 ? '-' : '') + moeda + texto + (f === 'porcento' ? '%' : '');
}

// Fecha só recipientes abertos. Aspas, chaves e vírgulas dentro de rótulos são dados.
// Se o corte caiu numa chave ou num valor, a última vírgula ainda é um limite seguro.
function prefixo(t) {
  const pilha = [];
  let aspas = false, fim = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (aspas) {
      if (c === '\\') i++;
      else if (c === '"') aspas = false;
    } else if (c === '"') aspas = true;
    else if (c === '{' || c === '[') {
      if (pilha.length >= 12) return null;
      pilha.push(c === '{' ? '}' : ']');
      fim = i + 1;
    } else if (c === '}' || c === ']') {
      if (pilha.pop() !== c) return null;
      fim = i + 1;
    } else if (c === ',') fim = i;
  }
  const fechar = pilha.reverse().join('');
  const parcial = aspas ? t : t.replace(/(\d)(?:\.|[eE][+-]?)$/, '$1');
  try { return JSON.parse(parcial + fechar); } catch { return JSON.parse(t.slice(0, fim) + fechar); }
}

export function lerGrafico(t, parcial = false) {
  if (!t || t.length > 64000) return null;
  // Alguns geradores gravam NaN e Infinity sem aspas. Preserve strings como "Infinity".
  if (/NaN|Infinity/.test(t)) t = t.replace(/"(?:[^"\\]|\\.)*"|-?Infinity|NaN/g, x => x.startsWith('"') ? x : 'null');
  let d;
  try { d = JSON.parse(t); } catch {
    if (!parcial) return null;
    try { d = prefixo(t); } catch { return null; }
  }
  const tipo = nome(d?.tipo).toLowerCase();
  const base = { tipo, titulo: nome(d?.titulo), fonte: nome(d?.fonte), formato: formato(d?.formato) };
  if (tipo === 'numeros') {
    if (!Array.isArray(d.itens) || d.itens.length > 12) return null;
    const itens = d.itens.map(i => ({ nome: nome(i?.nome), valor: numero(i?.valor), antes: numero(i?.antes), formato: formato(i?.formato ?? d.formato) }));
    return itens.some(i => i.valor !== null) ? { ...base, itens } : null;
  }
  if (!['barra', 'linha', 'rosca'].includes(tipo) || !Array.isArray(d.categorias) || !Array.isArray(d.series)
      || d.series.length > 12 || d.categorias.length > 400 || d.series.length * d.categorias.length > 400) return null;
  const categorias = d.categorias.map(nome);
  const series = [];
  for (const s of d.series) {
    if (!Array.isArray(s?.valores)) {
      if (parcial) continue;
      return null;
    }
    if (s.valores.length > categorias.length) return null;
    series.push({ nome: nome(s.nome) || String(series.length + 1), valores: categorias.map((_, i) => numero(s.valores[i])) });
  }
  return series.some(s => s.valores.some(Number.isFinite)) ? { ...base, categorias, series } : null;
}

function resumo(d) {
  if (!d) return 'Gráfico indisponível';
  const curto = t => t.length <= 30 ? t : t.slice(0, 29) + '…';
  const partes = [];
  if (d.itens) {
    for (const i of d.itens.filter(i => i.valor !== null).slice(0, 3)) {
      partes.push(curto(i.nome) + ' ' + valor(i.valor, i.formato) + (i.antes === null ? '' : ' (antes ' + valor(i.antes, i.formato) + ')'));
    }
  } else {
    for (const s of d.series) {
      if (partes.length === 3) break;
      const pontos = s.valores.flatMap((v, i) => v === null ? [] : [curto(d.categorias[i]) + ' ' + valor(v, d.formato)]);
      if (!pontos.length) continue;
      const trecho = pontos.length <= 3 ? pontos : [pontos[0], '…', pontos.at(-1)];
      partes.push((s.nome === d.titulo ? '' : curto(s.nome) + ' · ') + trecho.join(', '));
    }
  }
  return [curto(d.titulo), ...partes].filter(Boolean).join(' · ').slice(0, 280);
}

export function graficoAberto(texto) {
  let cerca = '';
  for (const [linha, marca] of texto.matchAll(/^[ \t>]*(\x60{3,}|~{3,})[^\n]*/gm)) {
    if (cerca && marca.startsWith(cerca)) cerca = '';
    else if (!cerca && /(?:\x60|~)[ \t]*grafico\b/i.test(linha)) cerca = marca;
  }
  return !!cerca;
}

export function graficosEmTexto(texto) {
  return trocarBlocos(texto, json => resumo(lerGrafico(json)));
}

export function separarGraficos(texto) {
  const blocos = [];
  const corpo = trocarBlocos(texto, (json, marca, fechado) => {
    if (!fechado) return 'Gráfico indisponível';
    blocos.push(marca + 'grafico\n' + json + '\n' + marca);
    return '';
  });
  return { corpo, blocos };
}

function trocarBlocos(texto, trocar) {
  if (!/(\x60{3}|~~~)[ \t]*grafico\b/i.test(texto)) return texto;
  const linhas = texto.split(/\r?\n/), saida = [];
  for (let i = 0; i < linhas.length; i++) {
    const m = /^[ \t>]*(\x60{3,}|~{3,})[ \t]*grafico\b/i.exec(linhas[i]);
    if (!m) { saida.push(linhas[i]); continue; }
    const bloco = [];
    while (++i < linhas.length) {
      const linha = linhas[i].replace(/^(?:[ \t]*>)+[ \t]?/, '');
      if (linha.trimStart().startsWith(m[1])) break;
      bloco.push(linha);
    }
    const json = bloco.join('\n');
    saida.push(trocar(json, m[1], i < linhas.length));
  }
  return saida.join('\n');
}
