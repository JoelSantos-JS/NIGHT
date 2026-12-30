import { abreBusca, buscasFora, juntaBusca } from './fora.ts';
import type { Dados, Marca } from './rubrica.ts';
import type { Anuncio } from './ler.ts';
import { agrupar, chavePagina, intercalar, ofertas as montar, termos, type Oferta, type PaginaLida, type Perfil } from './nota.ts';

interface Palavra {
  vezes: number | null; antiga?: boolean; semBoas: number | null; passaram: string[]; novas: string[];
  leitura?: { achadas: string[]; primeiras: string[]; passaram: number; novas: number; semBoas: number };
  origem?: { oferta: string; de: string }; fonte?: 'assunto' | 'lista'; fixada?: boolean; tirada?: boolean;
}
export interface Memoria extends Dados {
  lidos: Record<string, { em: string; n: number }>;
  palavras: Record<string, Palavra>;
  vistas: string[];
}
const vazia = (): Palavra => ({ vezes: 0, semBoas: null, passaram: [], novas: [] });
const DIA = 864e5;

/** Antigamente só se gravava a última leitura. Não sabemos quantas houve nem quem viu primeiro. */
export function recuperar(x: Memoria & { anuncios: Anuncio[] }) {
  const termos = new Set([...Object.keys(x.lidos), ...x.anuncios.flatMap(a => a.termos)]);
  x.palavras = Object.fromEntries([...termos].map(t => [t, { ...vazia(), vezes: null, antiga: true }]));
  x.vistas = [...agrupar(x.anuncios).grupos.keys()];
}

/** Só vale a resposta desta busca. A prova da oferta continua sendo a do conjunto dos anúncios. */
export function registrar(x: Memoria & { anuncios: Anuncio[]; perfil: Perfil; paginas: Record<string, PaginaLida> }, busca: string, l: Anuncio[], agora: number, comAssunto: boolean) {
  const p: Palavra = Object.hasOwn(x.palavras, busca) ? x.palavras[busca]! : { ...vazia(), fonte: comAssunto ? 'assunto' : 'lista' };
  const ids = new Set(l.map(a => a.id)); const { pais } = abreBusca(busca);
  const vistas = new Set(x.vistas);
  const achadas: string[] = [];
  for (const [chave, grupo] of agrupar(x.anuncios).grupos) {
    if (grupo[0]!.paises![0] === pais && grupo.some(a => ids.has(a.id))) achadas.push(chave);
  }
  const primeiras = achadas.filter(c => !vistas.has(c));
  (x.novas ??= []).push(...primeiras);
  for (const c of primeiras) vistas.add(c);
  p.leitura = { achadas, primeiras, passaram: p.passaram.length, novas: p.novas.length, semBoas: p.semBoas ?? 0 };
  p.vezes = (p.vezes ?? 0) + 1;
  x.vistas = [...vistas];
  x.palavras = { ...x.palavras, [busca]: p };
  x.lidos = { ...x.lidos, [busca]: { em: new Date(agora).toISOString(), n: l.length } };
  const lista = montar(x.anuncios, x.perfil, x.paginas, agora, x);
  recontar(x, lista);
  return lista;
}

/** O preço, o total ou a IA podem mudar a lista depois da busca. Só acerta os créditos desta rodada. */
export function recontar(x: Memoria, ofertas: Oferta[]) {
  const boas = new Set(ofertas.filter(o => o.passou).map(o => o.chave));
  for (const p of Object.values(x.palavras)) {
    const r = p.leitura; if (!r) continue;
    const passaram = r.achadas.filter(c => boas.has(c));
    p.passaram = [...new Set([...p.passaram.slice(0, r.passaram), ...passaram])];
    p.novas = [...p.novas.slice(0, r.novas), ...r.primeiras.filter(c => boas.has(c))];
    p.semBoas = passaram.length ? 0 : r.semBoas + 1;
  }
}

/** Boas hoje muda junto com as marcas. As contagens feitas na hora da leitura ficam intactas. */
export function listar(x: Memoria & { perfil: Perfil }, ofertas: Oferta[], agora: number) {
  const boas = new Map<string, number>();
  for (const o of ofertas) if (o.passou && x.marcas?.[o.chave]?.serve !== false) for (const t of o.termos) {
    if (abreBusca(t).pais === o.paises[0]) boas.set(t, (boas.get(t) ?? 0) + 1);
  }
  return Object.entries(x.palavras).map(([busca, p]) => {
    const em = x.lidos[busca]?.em ?? null;
    const volta = em && (p.semBoas ?? 0) >= 2 && !p.fixada ? Date.parse(em) + 30 * DIA : 0;
    return { busca, ...abreBusca(busca), fonte: p.fonte ?? null, origem: p.origem ?? null, boas: boas.get(busca) ?? 0,
      vezes: p.vezes, desdeMigracao: !!p.antiga,
      passaram: p.vezes === null ? null : p.passaram.length, novas: p.vezes === null ? null : p.novas.length,
      em, semBoas: p.semBoas, fixada: !!p.fixada, tirada: !!p.tirada, descanso: volta > agora ? new Date(volta).toISOString() : null };
  });
}

/** O preço que a IA leu só vale se o número está mesmo escrito no anúncio ou na página. */
export const temNumero = (t: string, n: number) => (t.match(/\d[\d.,]*/g) ?? []).some(x => {
  const s = x.replace(/[.,]+$/, ''); const v = /[.,]\d{1,2}$/.test(s) ? s.slice(0, s.search(/[.,]\d{1,2}$/)).replace(/\D/g, '') + '.' + s.match(/\d{1,2}$/)![0] : s.replace(/\D/g, '');
  return Number(v) === n;
});

/** A palavra que só trouxe oferta marcada como fora conta como leitura sem oferta boa. */
export function marcar(x: Memoria & { anuncios?: Anuncio[]; paginas?: Record<string, PaginaLida> }, ofertas: Oferta[], marcas: unknown) {
  if (!Array.isArray(marcas)) return 0;
  const grupos = agrupar(x.anuncios ?? []).grupos; const deles = new Map(ofertas.map(o => [o.chave, o]));
  const paginaDe = (o: Oferta) => { const p = x.paginas?.[chavePagina(o.paises[0]!, o.link)]; return [p?.texto ?? '', ...p?.trechos ?? []]; };
  const textos = (chave: string) => { const o = deles.get(chave)!; return [...(grupos.get(chave) ?? []).map(a => `${a.titulo} ${a.texto}`), ...paginaDe(o)].join('\n'); };
  const existe = new Set(ofertas.map(o => o.chave)); const salvas = x.marcas ??= {}; let n = 0;
  for (const m of marcas.slice(0, 60)) {
    if (!existe.has(m?.oferta) || typeof m.serve !== 'boolean') continue;
    const marca: Marca = { ...salvas[m.oferta], serve: m.serve };
    for (const k of ['pdf', 'expert'] as const) if (typeof m[k] === 'boolean') marca[k] = m[k];
    if (m.preco === null) marca.preco = null;
    else if (typeof m.preco === 'number' && m.preco > 0 && temNumero(textos(m.oferta), m.preco)) marca.preco = m.preco;
    for (const [k, max] of [['nicho', 60], ['pagina', 60], ['angulo', 300]] as const) {
      if (typeof m[k] !== 'string' || m[k].length > max) continue;
      const t = m[k].trim().replace(/\s+/g, ' ');
      if (t && (k !== 'nicho' || t.split(' ').length <= 3)) marca[k] = t;
    }
    salvas[m.oferta] = marca; n++;
  }
  const foraDaLista = (chave: string) => (salvas[chave]?.serve ?? x.serve?.[chave]) === false;
  x.palavras = Object.fromEntries(Object.entries(x.palavras)
    // Sugestão ainda não lida que nasceu de loja sai da fila, salvo se o dono fixou.
    .filter(([, p]) => !(p.origem && p.vezes === 0 && !p.fixada && !p.tirada && foraDaLista(p.origem.oferta))).map(([k, p]) => {
    if (!p.passaram.length) return [k, p];
    const fora = p.passaram.every(foraDaLista);
    return [k, { ...p, semBoas: fora ? p.semBoas || 1 : p.semBoas }];
  }));
  return n;
}

export function propor(x: Memoria, ofertas: Oferta[], sugestoes: unknown) {
  // Palavra a mais não pode derrubar as marcas que vieram no mesmo pedido.
  const lista = Array.isArray(sugestoes) ? sugestoes.slice(0, 12) : [];
  const fontes = new Map(ofertas.filter(o => o.passou && x.marcas?.[o.chave]?.serve !== false).map(o => [o.chave, o]));
  const porOferta = new Map<string, number>();
  const limpar = (t: string) => t.normalize().trim().toLowerCase().replace(/\s+/g, ' ');
  const usadas = new Set(Object.entries(x.palavras).map(([k, p]) => {
    if (p.origem && !p.tirada) porOferta.set(p.origem.oferta, (porOferta.get(p.origem.oferta) ?? 0) + 1);
    return limpar(k);
  }));
  const aceitas: string[] = [];
  for (const s of lista) {
    const o = fontes.get(s?.oferta);
    if (!o || o.paises[0] !== s.pais || typeof s.palavra !== 'string') continue;
    const termo = limpar(s.palavra); const busca = juntaBusca(s.pais, termo);
    const de = s.de;
    if (!de || !o.termos.includes(de) || abreBusca(de).pais !== s.pais) continue;
    const n = porOferta.get(o.chave) ?? 0;
    if (n >= 3 || termo.length < 2 || termo.length > 80 || termo.includes('|') || usadas.has(limpar(busca))) continue;
    x.palavras = { ...x.palavras, [busca]: { ...vazia(), origem: { oferta: o.chave, de } } };
    aceitas.push(busca); usadas.add(limpar(busca)); porOferta.set(o.chave, n + 1);
  }
  return aceitas;
}

function filaDoPais(pais: string, assunto: string, perfil: Perfil, max: number, palavras: ReturnType<typeof listar>, agora: number) {
  const locais = palavras.filter(p => p.pais === pais);
  const bloqueadas = new Set(locais.filter(p => p.tirada || p.descanso || p.em && agora - Date.parse(p.em) < DIA).map(p => p.busca));
  const base = pais === 'BR' ? termos(assunto, perfil, max, bloqueadas) : buscasFora(pais, assunto, bloqueadas);
  if (assunto.trim()) return base;
  const aptas = locais.filter(p => !bloqueadas.has(p.busca));
  const fixas = aptas.filter(p => p.fixada);
  // Um assunto só não toma a rodada: reveza as ofertas de origem e divide a fila com as frases de sempre.
  const porOrigem = new Map<string, string[]>();
  for (const p of aptas) if (p.vezes === 0 && !p.fixada) porOrigem.set(p.origem?.oferta ?? '', [...porOrigem.get(p.origem?.oferta ?? '') ?? [], p.busca]);
  const novas = intercalar([...porOrigem.values()].reverse());
  const voltar = aptas.filter(p => p.boas || (p.semBoas ?? 0) >= 2)
    .sort((a, b) => b.boas - a.boas || (a.em ?? '').localeCompare(b.em ?? ''));
  return [...new Set([...fixas.map(p => p.busca), ...intercalar([novas, base]), ...voltar.map(p => p.busca)])];
}

/** Reveza os países, respeitando a prioridade dentro de cada um. */
export function montarFila(assuntos: Record<string, string>, perfil: Perfil, n: number, palavras: ReturnType<typeof listar>, agora: number) {
  const filas = Object.entries(assuntos).map(([pais, assunto]) => filaDoPais(pais, assunto, perfil, n, palavras, agora));
  const fila: string[] = [];
  for (let i = 0; fila.length < n && filas.some(f => f[i]); i++) {
    for (const f of filas) if (f[i] && fila.length < n) fila.push(f[i]!);
  }
  return fila;
}
