const simples = t => t.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

export function pesquisa(busca) {
  const termo = simples(busca.trim());
  return o => !termo || simples([o.nicho, o.angulo, o.titulo, o.nome, o.gancho, o.texto, o.pagina].join('\n')).includes(termo);
}

// Mesmo com nomes longos no lugar do domínio, a URL precisa caber no GET.
export function* lotesDeCartoes(chaves) {
  let lote = [], tamanho = 0;
  for (const chave of chaves) {
    const n = encodeURIComponent(JSON.stringify(chave)).length + 3;
    if (lote.length === 60 || lote.length && tamanho + n > 12000) {
      yield lote;
      lote = []; tamanho = 0;
    }
    lote.push(chave); tamanho += n;
  }
  if (lote.length) yield lote;
}

export function nichosDe(ofertas) {
  const n = new Map();
  for (const { nicho } of ofertas) if (nicho) n.set(nicho, (n.get(nicho) || 0) + 1);
  return [...n].sort(([a, x], [b, y]) => y - x || a.localeCompare(b, 'pt-BR'));
}

export function filtrarOfertas(ofertas, pais = '', lingua = '', brasileiros = false, nicho = '', busca = '', ordem = 'nota') {
  const aceita = pesquisa(busca);
  const moeda = o => o.moeda === 'R$' ? '' : o.moeda || '';
  const valor = o => ordem === 'preco' ? -(o.preco ?? Infinity) : o[ordem] ?? -1;
  return ofertas.filter((o) => (!pais || o.paises.includes(pais)) && (!lingua || o.lingua === lingua)
    && (!brasileiros || o.brasileiro) && (!nicho || o.nicho === nicho)
    && aceita(o))
    .sort((a, b) => (ordem === 'preco' && moeda(a).localeCompare(moeda(b))) ||
      valor(b) - valor(a) || b.nota - a.nota || Number(!!b.foto) - Number(!!a.foto) || b.gosto - a.gosto);
}

// Limite por grupo, para um mural cheio não esconder o outro.
export function primeiras(l, limite = 60) {
  if (l.length <= limite) return l;
  const porPais = new Map();
  for (const o of l) if (!porPais.has(o.paises[0])) porPais.set(o.paises[0], o);
  const escolhidas = new Set(porPais.values());
  for (const o of l) {
    if (escolhidas.size >= limite) break;
    escolhidas.add(o);
  }
  return l.filter((o) => escolhidas.has(o));
}
