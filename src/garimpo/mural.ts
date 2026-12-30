import type { Oferta } from './nota.ts';
// @ts-expect-error A tela é JS puro. A busca usa a mesma normalização e os mesmos campos.
import { pesquisa } from '../app/tela/garimpo-filtro.js';

// Copiar só os valores mutáveis evita duplicar também o texto de milhares de anúncios.
export function copia(o: Oferta): Oferta {
  return { ...o, notas: { ...o.notas }, planos: [...o.planos], angulos: [...o.angulos], termos: [...o.termos],
    paises: [...o.paises], tambemEm: [...o.tambemEm], pistas: [...o.pistas], motivos: o.motivos.map(m => [...m]),
    conta: o.conta.map(c => ({ ...c })), iguais: o.iguais.map(i => ({ ...i, paises: [...i.paises] })) };
}

// Só os cartões visíveis precisam de imagem, chamada e detalhe.
function indice(o: Oferta) {
  const { chave, lista, serve, paises, lingua, nicho, brasileiro, nota, gosto, dias, ativos, preco, moeda, foto } = o;
  return { chave, lista, serve, paises: [...paises], lingua, nota, gosto, dias, ativos, preco, moeda,
    nicho: nicho || undefined, brasileiro: brasileiro || undefined, foto: foto ? true : undefined };
}

export function mural(ofertas: Oferta[], origens: Set<string | undefined>) {
  if (ofertas.length <= 60) return ofertas.map(cartao);
  return ofertas.map(o => origens.has(o.chave) ? { ...indice(o), titulo: o.titulo, nome: o.nome } : indice(o));
}

export function cartao(o: Oferta) {
  const { nome, titulo, angulo, gancho, foto, img, nova, expert, ativosTotal, recorrente, conta, justificativa,
    planos, noNicho, pagina, variacoes, motivos, tambemEm, pistas, iguais, anuncioId, link, passou, precoDe } = o;
  return structuredClone({ ...indice(o), nome, titulo, nicho: o.nicho, angulo, gancho, foto, img, nova, expert, ativosTotal, recorrente,
    conta, justificativa, planos, noNicho, pagina, variacoes, motivos, tambemEm, pistas, iguais: iguais.slice(0, 8), anuncioId, link, passou, precoDe });
}

export function procurar(lista: Oferta[], busca: string) {
  return lista.filter(pesquisa(busca)).map(o => o.chave);
}
