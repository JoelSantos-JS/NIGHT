// Adaptado de Garimpo de Ofertas (c) 2026 thallisribeiro, licença MIT: ver LICENCA-garimpo-de-ofertas.txt.
// Junta os anúncios em ofertas, mede a prova, dá a nota pelo que a pessoa procura (com o motivo escrito) e mostra o que
// todo mundo repete e o que quase ninguém usa. Tempo no ar é sinal de venda, não prova.
import { abreBusca, juntaBusca, linguaDe, moedaDe, nomeDaLingua, PAISES, pareceBrasil, parecidos, pistasDeBrasil, precoFora, tipoFora } from './fora.ts';
import { ANGULOS, FUNIS, angulos, areaDe, funil, gancho, precos, tipo, type Anuncio, type Tipo } from './ler.ts';
import { digital, rubrica, type Dados } from './rubrica.ts';

const uma = (id: string, titulo: string, opcoes: [string, string, string?][]) => ({ id, varias: false, titulo, opcoes });
const varias = (id: string, titulo: string, opcoes: [string, string, string?][]) => ({ id, varias: true, titulo, opcoes });
/** Nada é obrigatório: sem resposta, vale o padrão. */
export const PERGUNTAS = [
  uma('objetivo', 'O que você procura?', [['caixa', 'Caixa rápido', 'Vender logo, com algo fácil de montar'], ['dura', 'Um negócio que dura', 'Uma dor que existe o ano inteiro'], ['recorrencia', 'Renda todo mês', 'Assinatura'], ['modelar', 'Modelar quem já vende', 'Muita prova'], ['espaco', 'Fugir da concorrência', 'Assunto que pouca gente procurou']]),
  varias('tipos', 'O que você venderia?', [['arquivo', 'Arquivo ou kit'], ['app', 'Aplicativo'], ['curso', 'Curso ou aula'], ['servico', 'Serviço'], ['fisico', 'Produto físico']]),
  uma('preco', 'Faixa de preço', [['0-99999', 'Qualquer uma'], ['0-47', 'Até R$ 47'], ['47-97', 'R$ 47 a R$ 97'], ['97-297', 'R$ 97 a R$ 297'], ['297-99999', 'Acima de R$ 297']]),
  uma('regua', 'Quanta prova você exige?', [['firme', 'Muita', '60 dias no ar e 10 variações'], ['normal', 'O padrão', '30 dias no ar e 5 variações'], ['aberta', 'Pouca, quero achar cedo', '14 dias no ar e 2 variações']]),
  uma('verba', 'Quanto pode gastar em anúncio para testar?', [['300', 'Até R$ 300'], ['1000', 'Até R$ 1 mil'], ['3000', 'Mais que isso']]),
  varias('evitar', 'O que você não quer de jeito nenhum?', [['saude', 'Promessa de saúde'], ['dinheiro', 'Promessa de dinheiro fácil'], ['fe', 'Religião'], ['epoca', 'Só vende numa época'], ['responsavel', 'Precisa de profissional que assine'], ['atendimento', 'Atender um por um']]),
];
export interface Perfil { objetivo: string; tipos: string[]; preco: string; regua: string; verba: string; evitar: string[] }
export const PADRAO: Perfil = { objetivo: 'caixa', tipos: ['arquivo', 'app', 'curso'], preco: '0-99999', regua: 'normal', verba: '1000', evitar: [] };
/** Só entra resposta que existe nas opções. */
export function limpar(r: Record<string, unknown> = {}): Perfil {
  const s: Record<string, unknown> = structuredClone(PADRAO) as unknown as Record<string, unknown>;
  for (const q of PERGUNTAS) {
    const v = r[q.id]; if (v === undefined || v === null) continue;
    if (q.varias) s[q.id] = [...new Set([v].flat().map(String))].filter((x) => q.opcoes.some(([k]) => k === x));
    else if (q.opcoes.some(([k]) => k === String(v))) s[q.id] = String(v);
  }
  if (!(s.tipos as string[]).length) s.tipos = [...PADRAO.tipos];
  return s as unknown as Perfil;
}

export const CRITERIOS: Record<string, string> = { prova: 'Prova de que vende', caixa: 'Se paga na 1ª venda', dor: 'Tamanho da dor', volta: 'A pessoa volta a usar', facil: 'Fácil de fazer', custo: 'Custo por cliente', espaco: 'Espaço no mercado' };
type Notas = Record<string, number>;
const PESO: Notas = { prova: 25, dor: 20, volta: 20, facil: 15, custo: 10, espaco: 10 };
const PESO_CAIXA: Notas = { prova: 35, caixa: 25, facil: 20, dor: 10, custo: 5, espaco: 5 };
const PESO_DE: Record<string, Notas> = {
  caixa: PESO_CAIXA, dura: PESO,
  recorrencia: { prova: 20, volta: 35, dor: 20, facil: 10, custo: 10, espaco: 5 },
  modelar: { prova: 50, dor: 15, facil: 15, caixa: 10, custo: 5, espaco: 5 },
  espaco: { espaco: 35, prova: 20, dor: 20, volta: 10, facil: 10, custo: 5 },
};
const media = (n: Notas, peso: Notas): number => { let s = 0, t = 0; for (const [k, p] of Object.entries(peso)) if (n[k] != null) { s += n[k]! * p; t += p; } return t ? Math.round((s / t) * 10) / 10 : 0; };
function pesos(r: Perfil): Notas {
  const p: Notas = { ...PESO_DE[r.objetivo] };
  if (r.verba === '300') { p.caixa = (p.caixa ?? 0) + 5; p.custo = (p.custo ?? 0) + 5; }
  return p;
}
const REGUA: Record<string, { dias: number; variacoes: number }> = { firme: { dias: 60, variacoes: 10 }, normal: { dias: 30, variacoes: 5 }, aberta: { dias: 14, variacoes: 2 } };
export const regua = (r: Perfil) => REGUA[r.regua] ?? REGUA.normal!;
const lim = (x: number): number => Math.max(0, Math.min(10, Math.round(x * 10) / 10));
const URGENTE = /\bmultas?\b|fiscaliza|interdi[çt]|prazo|processad|preju[ií]zo|perd(er|endo|eu)|cansad[oa]|sofr|n[ãa]o consegue|obrigat[óo]ri|vergonha|medo|atras(o|ad)|erro/gi;
const REPETE = /todo (dia|m[êe]s)|toda semana|cada (cliente|obra|paciente|aluno|visita|servi[çc]o|or[çc]amento|pedido)|di[áa]ri[oa]|mensal|rotina|sempre que/i;
const EVITAR: Record<string, [string, RegExp]> = {
  saude: ['Faz promessa de saúde', /emagre[cç]|\bcura\b|curar|diabetes|press[ãa]o alta|ansiedade|menopausa|secar \d|perder (peso|\d+ ?kg)|dores? (na|no|nas|nos)/i],
  dinheiro: ['Promete dinheiro fácil', /renda extra|ganhe r\$|dinheiro (f[áa]cil|online|em casa)|viver de renda|fique rico|r\$ ?\d[\d.]* por (dia|semana)/i],
  fe: ['É de religião', /\bdeus\b|b[íi]bli|igreja|orix[áa]|\bfé\b|serm[ãa]o|devocional/i],
  epoca: ['Só vende numa época', /black friday|natal|p[áa]scoa|carnaval|volta às aulas|dia d(as|os|e) |imposto de renda|copa do mundo/i],
  responsavel: ['Pede profissional responsável', /\bart\b.{0,20}crea|respons[áa]vel t[ée]cnico|laudo assinado|\bcrm\b|\bcro\b|receitu[áa]rio/i],
  atendimento: ['Precisa atender um por um', /consultoria|mentoria individual|agende (uma|sua)|atendimento personalizado|sess[ãa]o individual/i],
};
// Endereços que muita gente divide: aqui a oferta é da página, não do site.
const DIVIDIDO = /^(pay|checkout|chk|compra)\.|(^|\.)(instagram\.com|facebook\.com|fb\.me|fb\.com|m\.me|wa\.me|whatsapp\.com|linktr\.ee|linktree\.com|bio\.link|beacons\.ai|hotmart\.com|kiwify\.com\.br|kiwify\.com|eduzz\.com|cakto\.com\.br|monetizze\.com\.br|braip\.com|ticto\.app|perfectpay\.com\.br|greenn\.com\.br|hubla\.com|lastlink\.com|play\.google\.com|apps\.apple\.com|google\.com|forms\.gle|youtube\.com|youtu\.be|t\.me|shopee\.com\.br|mercadolivre\.com\.br|amazon\.com\.br|bit\.ly|abre\.ai|tinyurl\.com|canva\.site|sympla\.com\.br|udemy\.com|onelink\.me|wiapy\.com|comprasprotegidas\.com\.br|hsforms\.com|typeform\.com|kirvano\.com|pepper\.com\.br|yampi\.com\.br|carrinho\.app|criteo\.com|inlead\.digital|muse\.ai|kiwify\.app|maps\.app\.goo\.gl|goo\.gl|app\.link|adjust\.com)$/;

// Força de 0 a 10: tempo no ar pesa 45%, variações 40%, textos diferentes 15%.
const forca = (dias: number, vari: number, textos: number) => Math.round(10 * (0.45 * Math.min(dias, 180) / 180 + 0.4 * Math.min(Math.log2(1 + vari) / Math.log2(61), 1) + 0.15 * Math.min(textos, 10) / 10) * 10) / 10;
const mais = (l: string[]): string => { const m = new Map<string, number>(); for (const x of l) if (x) m.set(x, (m.get(x) ?? 0) + 1); return [...m].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''; };
const SEM_TITULO = /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$|instagram photos and videos|^(saiba mais|clique aqui|quero (acessar|saber mais)|acesse( agora)?)\W*$/i;

/** O que a página de venda disse, quando foi aberta. */
export interface PaginaLida { texto: string; final: string; preco: number | null; recorrente: boolean; hosts?: string[]; lang?: string; planos?: number[]; /** O texto em volta de cada preço, da página inteira. */ trechos?: string[]; em?: string; /** Vazia: tentou e não deu. */ foto?: string }
export interface Oferta extends ReturnType<typeof rubrica> {
  paginaId: string; ativos: number; ativosTotal: boolean; nicho: string; noNicho: number;
  serve: boolean | null; pagina: string; angulo: string; expert: boolean; planos: number[]; foto: string; semFoto: boolean; nova: boolean;
  chave: string; nome: string; titulo: string; texto: string; link: string; dominio: string; anuncioId: string; img: string;
  dias: number | null; anuncios: number; variacoes: number; novos30: number; tipo: Tipo; area: string; preco: number | null; recorrente: boolean; precoDe: 'página' | 'anúncio' | '';
  angulos: string[]; funil: string; gancho: string; termos: string[]; notas: Notas; gosto: number; motivos: ['+' | '-', string][]; paginaAberta: boolean;
  paises: string[]; tambemEm: string[]; rodada: boolean; moeda: string; lingua: string; pistas: string[]; brasileiro: boolean; iguais: { chave: string; nome: string; paises: string[] }[];
}

function estimar(o: Oferta, vizinhos: number, prova: number): Notas {
  const t = `${o.titulo} ${o.texto}`; const p = o.moeda === 'R$' ? o.preco : null;
  const base = { arquivo: [8, 10, 3], app: [5, 8, 6], curso: [5, 9, 2], servico: [3, 3, 4], fisico: [2, 2, 5], outro: [4, 6, 3] }[o.tipo] as [number, number, number];
  return {
    prova, caixa: p === null ? 5 : o.recorrente && p < 100 ? 4 : p < 20 ? 4 : p < 45 ? 6 : p < 90 ? 7 : p <= 300 ? 9 : 7,
    dor: lim(4 + 1.3 * new Set((t.match(URGENTE) ?? []).map((x) => x.toLowerCase())).size), volta: lim(Math.max(o.recorrente ? 8 : 0, base[2] + (REPETE.test(t) ? 3 : 0))),
    facil: base[0], custo: /\bia\b|intelig[êe]ncia artificial/i.test(t) ? Math.min(base[1], 6) : base[1], espaco: lim(10 - 1.7 * Math.log2(Math.max(1, vizinhos))),
  };
}
function avaliar(o: Oferta, r: Perfil): void {
  const n = o.notas; let nota = media(n, pesos(r)); const m = (s: '+' | '-', texto: string, v = 0) => { o.motivos.push([s, texto]); nota += v; };
  const g = regua(r);
  if (n.prova! >= 7) m('+', 'Prova forte: muito tempo e muitas variações no ar'); else if ((o.dias ?? 0) < g.dias || o.variacoes < g.variacoes) m('-', o.dias === null ? 'Não deu para ver desde quando está no ar' : 'Ainda tem pouca prova', -1);
  if (n.espaco! >= 7) m('+', 'Poucos vendendo a mesma coisa');
  if (n.caixa! >= 9) m('+', 'O preço dá para pagar o anúncio'); if (n.caixa! <= 4) m('-', 'Preço baixo para pagar anúncio');
  if (o.novos30 >= 5) m('+', `Subiu ${o.novos30} anúncios nos últimos 30 dias`);
  if (!r.tipos.includes(o.tipo) && !(o.moeda !== 'R$' && o.tipo === 'outro')) m('-', 'Não é um tipo que você quer vender', -2);
  const [de, ate] = r.preco.split('-').map(Number) as [number, number];
  if (o.preco !== null && o.moeda === 'R$' && (de || ate < 99999)) { if (o.preco >= de && o.preco <= ate) m('+', 'Está na sua faixa de preço', 0.3); else m('-', o.preco < de ? 'Mais barato que a sua faixa' : 'Mais caro que a sua faixa', -1); }
  if (r.objetivo === 'recorrencia') { if (o.recorrente) m('+', 'Cobra todo mês', 0.5); else m('-', 'Cobra uma vez só', -0.8); }
  if (o.lingua && !o.paises.some((c) => PAISES[c]?.lingua === o.lingua)) m('-', `Os anúncios estão em ${nomeDaLingua(o.lingua)}: não prova venda nesse país`, -2);
  if (o.brasileiro) m('+', 'Parece de brasileiro: a ideia já atravessou para outro país'); if (o.iguais.length) m('-', o.iguais.length === 1 ? 'Mais 1 anunciante roda quase o mesmo texto' : `Mais ${o.iguais.length} anunciantes rodam quase o mesmo texto`, -0.4 * Math.min(o.iguais.length, 5));
  if (o.preco === null) o.motivos.push(['-', 'Não achei o preço']);
  const t = `${o.nome} ${o.titulo} ${o.texto}`; for (const e of r.evitar) if (EVITAR[e]?.[1].test(t)) m('-', EVITAR[e]![0], -2.5);
  o.gosto = lim(nota);
}

export const chavePagina = (pais: string, link: string) => `${pais}|${link}`;

export function porPais(a: Anuncio): Anuncio[] {
  const paises = a.paises?.length ? a.paises : ['BR'];
  return [...new Set(paises)].map((pais) => ({
    ...a, paises: [pais],
    termos: paises.length === 1 ? a.termos : a.termos.filter((t) => abreBusca(t).pais === pais),
  }));
}

const quem = (a: Anuncio) => a.paginaId || a.pagina.toLowerCase();
export function agrupar(anuncios: Anuncio[]) {
  const porPagina = new Map<string, Anuncio[]>();
  for (const original of anuncios) for (const a of porPais(original)) {
    const pg = juntaBusca(a.paises![0]!, quem(a));
    if (!porPagina.has(pg)) porPagina.set(pg, []);
    porPagina.get(pg)!.push(a);
  }
  const G = new Map<string, Anuncio[]>();
  const onde = new Map<string, Set<string>>();
  for (const l of porPagina.values()) {
    const pais = l[0]!.paises![0]!;
    const proprios = [...new Set(l.map((a) => a.dominio).filter((d) => d && !DIVIDIDO.test(d)))];
    for (const a of l) {
      const k = a.dominio && !DIVIDIDO.test(a.dominio) ? a.dominio : proprios.length === 1 ? proprios[0]! : `pagina:${quem(a)}`;
      const chave = juntaBusca(pais, k);
      if (!G.has(chave)) G.set(chave, []);
      G.get(chave)!.push(a);
      if (!onde.has(k)) onde.set(k, new Set());
      onde.get(k)!.add(pais);
    }
  }
  return { grupos: G, onde };
}

function prova(l: Anuncio[], agora: number) {
  const idades = l.flatMap((a) => (a.inicio === null ? [] : [Math.max(0, Math.floor((agora - a.inicio) / 864e5))])); const dias = idades.length ? Math.max(...idades) : null;
  const variacoes = l.reduce((s, a) => s + a.variacoes, 0);
  return { idades, dias, variacoes };
}

/** Os anúncios viram ofertas (página e site do mesmo vendedor), já com a nota da pessoa, da melhor para a pior. */
export function ofertas(anuncios: Anuncio[], perfil: Perfil, paginas: Record<string, PaginaLida> = {}, agora = Date.now(), dados: Dados = {}): Oferta[] {
  const { grupos: G, onde } = agrupar(anuncios); const r: Oferta[] = [];
  // O total da Biblioteca é da página inteira: com dois sites na mesma página, não dá para saber de quem é.
  const sites = new Map<string, number>();
  for (const l of G.values()) for (const id of new Set(l.map(a => juntaBusca(a.paises![0]!, a.paginaId)))) sites.set(id, (sites.get(id) ?? 0) + 1);
  const novas = new Set(dados.novas);
  const nichos = new Map<string, Set<string>>();
  for (const [chave, l] of G) {
    const nicho = dados.marcas?.[chave]?.nicho?.toLowerCase();
    if (!nicho) continue;
    const ids = nichos.get(nicho) ?? new Set<string>();
    for (const a of l) ids.add(quem(a) || chave);
    nichos.set(nicho, ids);
  }
  for (const [chave, l] of G) {
    const pais = l[0]!.paises![0]!;
    const base = pais === 'BR' ? chave : chave.slice(3);
    const tambemEm = [...onde.get(base)!].filter((c) => c !== pais).sort();
    const { idades, dias, variacoes } = prova(l, agora);
    const forte = [...l].sort((a, b) => b.variacoes - a.variacoes || (a.inicio ?? agora) - (b.inicio ?? agora))[0]!;
    const tudo = [...new Set(l.map((a) => `${a.titulo} ${a.texto}`))].slice(0, 12).join('\n').slice(0, 15000);
    const paises = [pais]; const fora = pais !== 'BR'; const moeda = moedaDe(pais);
    const link = mais(l.map((a) => a.link));
    const atual = paginas[chavePagina(pais, link)];
    // O cache antigo não diz de qual país veio. Não o espalhe pelos outros mercados.
    const antigo = !fora || !tambemEm.length ? paginas[link] ?? paginas[base] : undefined;
    const p = atual ?? (antigo && fora ? { ...antigo, preco: precoFora(antigo.texto, moeda).principal } : antigo);
    const doAd = fora ? precoFora(tudo, moeda) : precos(tudo);
    const rastro = pistasDeBrasil({ texto: `${tudo}\n${p?.texto ?? ''}`, dominio: forte.dominio, hosts: p?.hosts ?? [], lang: p?.lang ?? '' }, pais);
    const termos = [...new Set(l.flatMap((a) => a.termos))];
    const marca = dados.marcas?.[chave];
    // Sem preço no anúncio ainda pode haver na página: o não só vale de vez depois que a IA leu a página.
    const preco = marca?.preco !== undefined ? marca.preco ?? (marca.pagina ? null : p?.preco ?? null) : p?.preco ?? doAd.principal;
    const dona = forte.paginaId || l.find(a => a.paginaId)?.paginaId || '';
    const paginaId = sites.get(juntaBusca(pais, dona)) === 1 ? dona : '';
    const total = paginaId ? dados.totais?.[chavePagina(pais, paginaId)]?.total : null;
    const ativos = total ?? l.length;
    const serve = marca?.serve ?? dados.serve?.[chave] ?? null;
    const nicho = marca?.nicho ?? ''; const noNicho = nichos.get(nicho.toLowerCase())?.size ?? 0;
    const produto = fora ? tipoFora(tudo) : tipo(tudo, forte.dominio);
    const pdf = marca?.pdf ?? (produto === 'arquivo' ? true : null);
    r.push({
      ...rubrica(ativos, total != null, dias, noNicho, preco, moeda, pdf, digital(produto, serve, moeda)),
      paginaId, ativos, ativosTotal: total != null, nicho, noNicho, serve, nova: novas.has(chave),
      pagina: marca?.pagina ?? '', angulo: marca?.angulo ?? '', expert: marca?.expert ?? false,
      planos: p?.planos ?? [], foto: p?.foto ? '/api/casa/garimpo-foto?id=' + p.foto : '', semFoto: p?.foto === '' && agora - Date.parse(p.em ?? '') < 864e5,
      chave, nome: mais(l.map((a) => a.pagina)) || chave, titulo: SEM_TITULO.test(forte.titulo.trim()) ? '' : forte.titulo, texto: forte.texto, link, dominio: forte.dominio, anuncioId: forte.id, img: forte.img || l.find((a) => a.img)?.img || '',
      dias, anuncios: l.length, variacoes, novos30: idades.filter((d) => d <= 30).length, tipo: produto, area: areaDe(termos, `${forte.pagina} ${tudo}`), preco, recorrente: p?.preco != null ? p.recorrente : doAd.recorrente, precoDe: preco === null ? '' : p?.preco != null ? 'página' : 'anúncio',
      angulos: angulos(tudo), funil: funil(link, forte.dominio, p ?? null), gancho: gancho(forte.texto || forte.titulo), termos, notas: { prova: forca(dias ?? 0, variacoes, new Set(l.map((a) => a.texto.slice(0, 120))).size) }, gosto: 0, motivos: [], paginaAberta: Boolean(p),
      paises, tambemEm, rodada: l.some((a) => a.rodada), moeda, lingua: linguaDe(tudo), pistas: rastro.map((x) => x.texto), brasileiro: pareceBrasil(rastro), iguais: [],
    });
  }
  const por = new Map(r.map((o) => [o.chave, o]));
  for (const [k, l] of parecidos(r.map((o) => ({ chave: o.chave, texto: `${o.titulo} ${o.texto}` })))) {
    const o = por.get(k)!;
    o.iguais = l.filter((c) => abreBusca(c).termo !== abreBusca(k).termo).map((c) => {
      const outro = por.get(c)!; return { chave: c, nome: outro.nome, paises: outro.paises };
    });
  }
  // Vizinhos: quantas ofertas com prova aparecem na mesma busca. Uma busca só, sem comparação, fica no meio.
  const cheio = new Map<string, number>(); for (const o of r) if ((o.dias ?? 0) >= 30 && o.variacoes >= 3) for (const t of o.termos) cheio.set(t, (cheio.get(t) ?? 0) + 1);
  for (const o of r) { o.notas = estimar(o, o.termos.length ? Math.min(...o.termos.map((t) => cheio.get(t) ?? 1)) : 4, o.notas.prova!); avaliar(o, perfil); }
  const ordem = { principal: 0, nicho: 1, resto: 2 };
  return r.sort((a, b) => ordem[a.lista] - ordem[b.lista] || b.nota - a.nota || b.gosto - a.gosto || (b.dias ?? -1) - (a.dias ?? -1) || a.chave.localeCompare(b.chave));
}

export interface Mercado { n: number; repetido: { nome: string; usam: number }[]; livre: { nome: string; usam: number }[]; precoDoMeio: number | null; precosLidos: number; mensais: number; funil: string }
/** Só conta oferta que passou na régua. Com menos de 5, não há mercado para comparar: null. */
export function mercado(l: Oferta[]): Mercado | null {
  // Os ângulos são lidos em português: o que só roda fora não entra na conta.
  const L = l.filter((o) => o.passou && o.paises.includes('BR') && (!o.lingua || o.lingua === 'pt')); const n = L.length; if (n < 5) return null;
  const a = Object.entries(ANGULOS).map(([k, [nome]]) => ({ nome, usam: L.filter((o) => o.angulos.includes(k)).length }));
  const ps = L.flatMap((o) => (o.preco === null ? [] : [o.preco])).sort((x, y) => x - y);
  return { n, repetido: a.filter((x) => x.usam >= 3 && x.usam / n >= 0.3).sort((x, y) => y.usam - x.usam), livre: a.filter((x) => x.usam / n < 0.1 || (n >= 10 && x.usam < 2)).sort((x, y) => x.usam - y.usam), precoDoMeio: ps.length ? (ps[Math.floor((ps.length - 1) / 2)]! + ps[Math.floor(ps.length / 2)]!) / 2 : null, precosLidos: ps.length, mensais: L.filter((o) => o.recorrente).length, funil: FUNIS[mais(L.map((o) => o.funil))] ?? '' };
}

const JUNTO: Record<string, string[]> = { arquivo: ['pdf', 'planilha', 'kit', 'modelos prontos'], app: ['aplicativo', 'sistema'], curso: ['curso online'], servico: ['consultoria'], fisico: ['frete grátis'] };
export const intercalar = <T>(ls: T[][]): T[] => { const r: T[] = []; for (let i = 0; i < Math.max(0, ...ls.map((l) => l.length)); i++) for (const l of ls) if (l[i] !== undefined) r.push(l[i]!); return r; };
export const FRASES = ['apenas R$ 47', 'apenas R$ 67', 'apenas R$ 97', 'de R$ 197 por R$ 67', 'acesso vitalício', 'curso completo passo a passo', 'método comprovado', 'garantia de 7 dias'];
/** O formato que o nicho pequeno escreve no anúncio: foi o que trouxe mais oferta do tipo do guia. */
const SEMENTES = [...FRASES, 'moldes para imprimir', 'projetos prontos'];
export function termos(assunto: string, r: Perfil, max: number, lidos: ReadonlySet<string> = new Set()): string[] {
  const a = assunto.split(/[,;\n]+/).map((x) => x.trim().toLowerCase().slice(0, 80)).filter((x) => x.length > 1).slice(0, 10);
  const fila = a.length ? [...a, ...intercalar(a.map((x) => intercalar(r.tipos.map((t) => JUNTO[t] ?? [])).map((f) => `${x} ${f}`)))] : SEMENTES.filter((t) => !lidos.has(t));
  return [...new Set(fila)].slice(0, max);
}
