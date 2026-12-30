import { abreBusca, nomeDaLingua, PAISES } from './fora.ts';
import { candidatas } from './fotos.ts';
import { FUNIS, trechosDePreco } from './ler.ts';
import { chavePagina, mercado, type Oferta, type PaginaLida } from './nota.ts';
import type { Memoria } from './palavras.ts';
import { valor } from './rubrica.ts';

function origem(o: Oferta, x: Memoria) {
  const de = o.termos.filter(t => abreBusca(t).pais === o.paises[0]).sort((a, b) => (x.lidos[b]?.em ?? '').localeCompare(x.lidos[a]?.em ?? ''))[0];
  return JSON.stringify({ oferta: o.chave, pais: o.paises[0], de });
}

/** O que iria para o mural, ou pode chegar a 6 com a contagem de anúncios, e a IA ainda não separou. */
const semMarca = (l: Oferta[]) => candidatas(l).filter(o => o.serve === null && (o.passou || o.nota + 3 - o.conta[0]!.pontos >= 6));
/** Serve, a página já foi aberta e falta dizer o que é ela. */
const semPagina = (l: Oferta[], x: Leitura) => candidatas(l).filter(o => o.serve && !o.pagina && daPagina(o, x)?.texto);
type Leitura = Memoria & { paginas: Record<string, PaginaLida> };
const daPagina = (o: Oferta, x: Leitura): PaginaLida | undefined => x.paginas[chavePagina(o.paises[0]!, o.link)];

/** A próxima leva da IA: primeiro separa pelo anúncio, em leva grande; depois completa pela página, só do que serve. A mensagem inteira cabe em 20 mil caracteres. */
export function paraMarcar(l: Oferta[], x: Leitura) {
  const separar = semMarca(l); const completar = semPagina(l, x);
  const todas = separar.length ? separar : completar; const fila = todas.slice(0, separar.length ? 50 : 20);
  if (!fila.length) return { faltam: 0, leva: '' };
  const nichos = [...new Set(Object.values(x.marcas ?? {}).map(m => m.nicho).filter(Boolean))];
  const cabeca = (separar.length ? 'Separe pelo anúncio: serve, nicho, pdf, angulo, preco, expert.' : 'Estas servem e a página já foi aberta. Complete pagina, preco (à vista, do plano principal; não é parcela, bônus nem o que se fatura) e, se mudou, angulo e pdf. Troque nicho largo (Artesanato) pelo estreito (moldes de caixa).')
    + '\nNichos já usados: ' + (nichos.join(', ').slice(0, 1500) || 'nenhum');
  const espaco = Math.floor((18_800 - cabeca.length) / fila.length);
  const leva = [cabeca, ...fila.map(o => {
    const id = `${origem(o, x)} | ${o.dias} dias`; const p = separar.length ? undefined : daPagina(o, x);
    const livre = Math.max(80, espaco - id.length - 60);
    const anuncio = [o.nome, o.titulo, o.texto].filter(Boolean).join(' ').replace(/\s+/g, ' ').slice(0, p ? 150 : livre);
    const precos = p ? (p.trechos ?? trechosDePreco(p.texto)).join(' / ').slice(0, 420) : '';
    return `${id}\nAnúncio: ${anuncio}` + (p ? `\nPreços na página: ${precos || 'nenhum'}\nPágina: ${p.texto.replace(/\s+/g, ' ').slice(0, Math.max(0, livre - anuncio.length - precos.length))}` : '');
  })].join('\n');
  return { faltam: todas.length, leva };
}

export function descrever(o: Oferta, x: Memoria) {
  return [
    `${o.nome}${o.titulo ? ' — ' + o.titulo : ''} | ${o.lista} | ${origem(o, x)}`,
    `Nota ${o.nota}/10. ${o.justificativa} ${o.variacoes} variações, ${o.novos30} novos em 30 dias.`,
    `Nicho: ${o.nicho || 'não visível'} | Página: ${o.pagina || 'não visível'} | Ângulo: ${o.angulo || 'não visível'}${o.expert ? ' | Depende de alguém famoso' : ''}`,
    `Planos: ${o.planos.map(n => valor(n, o.moeda)).join(', ') || 'não visível'}${o.recorrente ? ' | mensal' : ''}${o.precoDe ? ' | Preço lido ' + (o.precoDe === 'página' ? 'na página' : 'no anúncio') : ''} | ${FUNIS[o.funil] ?? ''}`,
    `Combina com você: ${o.gosto}/10. ${o.motivos.map(([s, t]) => s + ' ' + t).join('; ')}`,
    `Primeira frase: ${o.gancho} | ${nomeDaLingua(o.lingua) || 'língua não vista'}`,
    o.paises[0] !== 'BR' && `Onde vi: ${PAISES[o.paises[0]!]!.nome}. ${o.brasileiro ? 'Parece de brasileiro. ' : ''}${o.pistas.join('; ')}`,
    o.iguais.length && 'Quase o mesmo texto: ' + o.iguais.slice(0, 8).map(x => `${x.nome} (${x.paises.join(', ')})`).join('; '),
    `Anúncio: https://www.facebook.com/ads/library/?id=${o.anuncioId}`, o.link && 'Página: ' + o.link,
  ].filter(Boolean).join('\n   ');
}

export function comparar(l: Oferta[]) {
  const m = mercado(l);
  if (!m) return 'Ainda não há 5 ofertas para comparar o mercado.';
  const usos = (a: typeof m.livre) => a.map(x => `${x.nome} (${x.usam})`).join(', ');
  return `Mercado (${m.n} ofertas). Todo mundo repete: ${usos(m.repetido) || 'nada passou de 3 em cada 10'}. Quase ninguém usa: ${usos(m.livre) || 'nada sobrando'}. Preço do meio: ${m.precoDoMeio === null ? 'não visível' : valor(m.precoDoMeio, 'R$')}, lido em ${m.precosLidos}.`;
}
