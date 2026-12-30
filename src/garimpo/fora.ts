// O garimpo em outros países: as buscas na língua de lá, o preço na moeda de lá, as pistas de que quem vende é brasileiro
// e quem está rodando quase o mesmo anúncio. Pista é pista: nada aqui afirma quem é a pessoa por trás da página.
import type { Tipo } from './ler.ts';

export interface Pais { nome: string; lingua: string; moeda: string }
export const PAISES: Record<string, Pais> = {
  BR: { nome: 'Brasil', lingua: 'pt', moeda: 'R$' }, PT: { nome: 'Portugal', lingua: 'pt', moeda: '€' }, ES: { nome: 'Espanha', lingua: 'es', moeda: '€' }, IT: { nome: 'Itália', lingua: 'it', moeda: '€' },
  FR: { nome: 'França', lingua: 'fr', moeda: '€' }, DE: { nome: 'Alemanha', lingua: 'de', moeda: '€' }, GB: { nome: 'Reino Unido', lingua: 'en', moeda: '£' }, US: { nome: 'Estados Unidos', lingua: 'en', moeda: '$' },
  MX: { nome: 'México', lingua: 'es', moeda: '$' }, AR: { nome: 'Argentina', lingua: 'es', moeda: '$' }, CO: { nome: 'Colômbia', lingua: 'es', moeda: '$' }, CL: { nome: 'Chile', lingua: 'es', moeda: '$' },
};
/** Quanto vale em real, arredondado (29/12/2026). Só escolhe a faixa da nota; o preço na tela fica na moeda de lá. */
const CAMBIO: Record<string, number> = { $: 5.7, '€': 6, '£': 7.2, MXN: 0.28, ARS: 0.0035, COP: 0.0017, CLP: 0.0056 };
export const emReais = (n: number, moeda: string): number => n * (CAMBIO[moeda] ?? 1);
export const LINGUAS: Record<string, string> = { pt: 'português de Portugal', es: 'espanhol', it: 'italiano', fr: 'francês', de: 'alemão', en: 'inglês' };
// Metade é o filtro que todo mundo usa (preço e garantia); a outra metade é o que a pessoa recebe, onde pouca gente procura.
const FRASES: Record<string, string> = {
  pt: 'apenas 9,90€|modelos prontos|garantia de 7 dias|para imprimir|acesso vitalício|receitas em pdf|acesso imediato|atividades para crianças|pagamento único|planeamento semanal|ebook|passo a passo em casa',
  es: 'garantía de 7 días|plantillas listas|acceso de por vida|para imprimir|pago único|recetas en pdf|acceso inmediato|actividades para niños|solo por hoy|planificador semanal|ebook|paso a paso en casa',
  it: 'garanzia 7 giorni|modelli pronti|accesso a vita|da stampare|pagamento unico|ricette pdf|accesso immediato|attività per bambini|solo per oggi|pianificatore settimanale|ebook|passo dopo passo a casa',
  fr: 'garantie 7 jours|modèles prêts|accès à vie|à imprimer|paiement unique|recettes pdf|accès immédiat|activités pour enfants|seulement aujourd’hui|planning hebdomadaire|ebook|pas à pas à la maison',
  de: '7 tage garantie|fertige vorlagen|lebenslanger zugang|zum ausdrucken|einmalige zahlung|rezepte pdf|sofortiger zugang|aktivitäten für kinder|nur heute|wochenplaner|ebook|schritt für schritt zuhause',
  en: '7 day guarantee|ready made templates|lifetime access|printable|one time payment|recipes pdf|instant access|activities for kids|today only|weekly planner|ebook|step by step at home',
};
/** Frase de venda se procura inteira: solta, "7 day guarantee" traz qualquer loja. */
export const fraseInteira = (pais: string, termo: string): boolean => pais !== 'BR' && termo.includes(' ') && FRASES[PAISES[pais]!.lingua]!.split('|').includes(termo);
const JUNTO: Record<string, string[]> = { pt: ['pdf', 'modelos prontos', 'ebook'], es: ['pdf', 'plantillas', 'ebook'], it: ['pdf', 'modelli', 'ebook'], fr: ['pdf', 'modèles', 'ebook'], de: ['pdf', 'vorlagen', 'ebook'], en: ['pdf', 'templates', 'ebook'] };

const COMUNS: Record<string, string> = {
  pt: 'você não com uma para seu sua que mais são do da em ou os', es: 'el los las con una para tu su que más del en y es sin', it: 'il gli di con una per tuo tua che più della non e è senza',
  fr: 'le les des avec une pour votre vous que plus du est et sans', de: 'der die das mit eine für dein ihr und ist nicht sie ohne zu', en: 'the with your you and for is of to without this get',
};
/** A língua do anúncio, pelas palavras miúdas. Texto curto ou empate fica sem resposta. */
export function linguaDe(t: string): string {
  const w = t.slice(0, 4000).toLowerCase().split(/[^\p{L}]+/u); const n = Object.entries(COMUNS).map(([l, c]) => { const s = new Set(c.split(' ')); return [l, w.filter((x) => s.has(x)).length] as const; }).sort((a, b) => b[1] - a[1]);
  return n[0]![1] >= 3 && n[0]![1] >= n[1]![1] * 1.3 ? n[0]![0] : '';
}
export const nomeDaLingua = (l: string): string => (l === 'pt' ? 'português' : LINGUAS[l] ?? '');

/** Uma busca é "termo" no Brasil e "IT|termo" fora: o que já foi salvo antes continua valendo. */
export const juntaBusca = (pais: string, termo: string): string => (pais === 'BR' ? termo : `${pais}|${termo}`);
export function abreBusca(b: string): { pais: string; termo: string } { const m = /^([A-Z]{2})\|(.*)$/s.exec(b); return m && PAISES[m[1]!] ? { pais: m[1]!, termo: m[2]! } : { pais: 'BR', termo: b }; }
/** As buscas de um país, já com o país na frente. O assunto vem na língua de lá. */
export function buscasFora(pais: string, assunto: string, lidos: ReadonlySet<string>): string[] {
  const l = PAISES[pais]!.lingua; const a = assunto.split(/[,;\n]+/).map((x) => x.trim().toLowerCase().slice(0, 80)).filter((x) => x.length > 1).slice(0, 10);
  const t = a.length ? [...a, ...JUNTO[l]!.flatMap((f) => a.map((x) => `${x} ${f}`))] : FRASES[l]!.split('|');
  const r = [...new Set(t)].map((x) => juntaBusca(pais, x)); return a.length ? r : r.filter((x) => !lidos.has(x));
}

const TIPOS: [Tipo, RegExp][] = [
  ['fisico', /free shipping|livraison (gratuite|offerte)|spedizione gratuita|env[ií]o gratis|kostenloser versand|portes gr[áa]tis|contrareembolso|contrassegno/i],
  ['curso', /\b(curso|corso|cours|course|kurs|masterclass|webinar|formation|formazione)s?\b/i],
  ['arquivo', /\bpdf\b|e-?book|printable|templates?\b|plantillas?|modell[oi]\b|mod[èe]les?\b|vorlagen?|\bkit\b|\bpack\b|bundle|imprim|stampare|ausdrucken|ricett|recettes?|recetas?|rezepte/i],
  ['app', /\bapp\b|software|aplicaci[óo]n|applicazione|application|calculator|calculadora/i],
];
export const tipoFora = (t: string): Tipo => TIPOS.find(([, r]) => r.test(t))?.[0] ?? 'outro';

const SIMBOLO: Record<string, string> = { '€': '€|EUR\\b', '£': '£|GBP\\b', $: '(?<![A-Z])(?:US|MX|AR|CO|CL)?\\$|USD\\b' };
const PESOS: Record<string, [string, number]> = { MX: ['MXN', 100], AR: ['ARS', 1000], CO: ['COP', 5000], CL: ['CLP', 1000] };
export const moedaDe = (pais: string) => PESOS[pais]?.[0] ?? PAISES[pais]?.moeda ?? '€';

export function pedidoDeTraducao(assunto: string, linguas: string[]): string {
  return `Traduza o assunto abaixo, do jeito que quem compra escreveria em cada língua, mantendo as vírgulas. Responda uma linha por língua, só "código: tradução".\nLínguas: ${linguas.map((l) => `${l} (${LINGUAS[l]})`).join(', ')}\nAssunto: ${assunto}`;
}

export async function assuntosPorPais(assunto: string, paises: string[], dados: unknown, perguntar?: (p: string) => Promise<string>): Promise<Record<string, string>> {
  const r: Record<string, string> = {};
  if (dados && typeof dados === 'object' && !Array.isArray(dados)) {
    for (const [k, v] of Object.entries(dados)) {
      const c = k.trim().toUpperCase();
      if (paises.includes(c) && typeof v === 'string' && v.trim()) r[c] = v.trim().slice(0, 200);
    }
  }
  if (!assunto.trim() || !perguntar) return r;
  const faltam = paises.filter((c) => !r[c] && PAISES[c] && PAISES[c]!.lingua !== 'pt');
  const linguas = [...new Set(faltam.map((c) => PAISES[c]!.lingua))];
  if (!linguas.length) return r;
  const t = await perguntar(pedidoDeTraducao(assunto, linguas)).catch(() => '');
  for (const linha of t.split('\n')) {
    const m = /^\s*([a-z]{2})\s*:\s*(.+)$/i.exec(linha);
    if (!m || !m[2]!.trim()) continue;
    for (const c of faltam) if (PAISES[c]!.lingua === m[1]!.toLowerCase()) r[c] = m[2]!.trim().slice(0, 200);
  }
  return r;
}
/** O menor preço que não é o riscado, na moeda do país. */
export function precoFora(t: string, moeda: string) {
  const peso = Object.entries(PESOS).find(([, [codigo]]) => codigo === moeda);
  const s = peso ? `\\b${moeda}\\b|\\b${peso[0]}\\$|(?<![A-Z])\\$` : SIMBOLO[moeda];
  if (!s) return { principal: null, recorrente: false, planos: [] };
  const n = '(\\d{1,3}(?:[.,\\s]\\d{3})+(?:[.,]\\d{2})?|\\d{1,6}(?:[.,]\\d{2})?)(?![\\d])';
  if (peso || moeda === '$') {
    // Um código explícito vale mais que o cifrão, inclusive em "$ 27 USD".
    t = t.replace(/\b(USD|MXN|ARS|COP|CLP)\s*\$/gi, '$1 ')
      .replace(/(?<![A-Z])\$\s*([\d.,]+)\s*(USD|MXN|ARS|COP|CLP)\b/gi, '$2 $1')
      .replace(/\b(USD|MXN|ARS|COP|CLP|US\$|MX\$|AR\$|CO\$|CL\$)/gi, (x) => x.toUpperCase());
    if (moeda === '$') t = t.replace(/\b(?:MX|AR|CO|CL)\$/g, ' ');
  }
  const num = (x: string) => { const m = /^(.*?)(?:[.,](\d{2}))?$/.exec(x.trim())!; return Number(`${m[1]!.replace(/\D/g, '')}.${m[2] ?? '00'}`); };
  const l = [...t.matchAll(new RegExp(`(?:${s})\\s?${n}|${n}\\s?(?:${s})`, 'g'))].map((m) => ({
    v: num(m[1] ?? m[2]!), minimo: peso && !/[A-Z]/.test(m[0]) ? peso[1][1] : 1,
    de: /(\bde|\bda|\bdesde|\bstatt|\bwas|\bantes|\bavant|\bprima|\binvece di|\bau lieu de|\ben vez de|\binstead of|\bvalor|\bvalue|\bworth|\bvaleur|\bvalore)\s*:?\s*$/i.test(t.slice(Math.max(0, m.index - 16), m.index)),
    parcela: /\d\s*x\s*(de|di|of|à)?\s*$/i.test(t.slice(Math.max(0, m.index - 10), m.index)), mes: /^\s*(\/|al?|per|por|par|pro)?\s*(m[êe]s|mes|mese|mois|month|monat|mo)\b/i.test(t.slice(m.index + m[0].length, m.index + m[0].length + 14)),
  })).filter((x) => x.v >= x.minimo && x.v < 1_000_000);
  const bons = l.filter((x) => !x.de && !x.parcela);
  const p = bons.find((x) => x.mes) ?? [...bons].sort((a, b) => a.v - b.v)[0];
  return { planos: [...new Set(bons.map(x => x.v))].slice(0, 4), principal: p?.v ?? null, recorrente: p?.mes ?? false };
}

// ---------- Parece de brasileiro? ----------
const DAQUI = /(?:^|\.)(kiwify|cakto|perfectpay|ticto|braip|monetizze|greenn|lastlink|eduzz|hubla|appmax|yampi|kirvano|pepper|payt|guru|voompplay|hotmart|cartpanda)\.(?:com\.br|com|app|io|net|digital|shop)$/i;
const TAMBEM_DE_FORA = /^(hotmart|cartpanda)$/i;
/** `hosts`: para onde a página de venda aponta (botão, script, moldura). `lang`: a língua que o próprio site declara. */
export interface Rastro { texto: string; dominio: string; hosts?: string[]; lang?: string }
export function pistasDeBrasil(r: Rastro, pais: string): { texto: string; forte: boolean }[] {
  if (pais === 'BR') return []; const p: { texto: string; forte: boolean }[] = []; const hosts = [r.dominio, ...(r.hosts ?? [])].filter(Boolean);
  const casa = new Set(hosts.map((h) => DAQUI.exec(h)?.[1]?.toLowerCase()).filter((x): x is string => !!x));
  for (const c of casa) p.push(TAMBEM_DE_FORA.test(c) ? { texto: `Vende pela ${c}, que muito brasileiro usa`, forte: false } : { texto: `Vende pela ${c}, que é do Brasil`, forte: true });
  if (hosts.some((h) => /\.br$/i.test(h) && !DAQUI.test(h))) p.push({ texto: 'Usa um site .br', forte: true });
  if (/^pt-br$/i.test(r.lang ?? '')) p.push({ texto: 'O site está marcado como português do Brasil', forte: true });
  if (/R\$\s?\d/.test(r.texto)) p.push({ texto: 'Sobrou preço em real', forte: true });
  if (/\bCNPJ\b|\bCPF\b|(?:\+|00)55\s?\(?\d{2}/.test(r.texto)) p.push({ texto: 'Tem CNPJ, CPF ou telefone do Brasil', forte: true });
  if (PAISES[pais]?.lingua === 'pt') { if (/\b(planilhas?|celular|cadastro|cardápio|apostilas?|ônibus|banheiro)\b/i.test(r.texto)) p.push({ texto: 'Escreve em português do Brasil', forte: false }); }
  else { const s = r.texto.match(/\b(você|não|grátis|clique aqui|quero (?:comprar|acessar|garantir)|garanta|compre agora|acesso vitalício|perguntas frequentes)(?![\p{L}])/giu); if (s) p.push({ texto: `Sobrou português no texto: "${s[0]}"`, forte: true }); }
  return p;
}
export const pareceBrasil = (p: { forte: boolean }[]): boolean => p.some((x) => x.forte) || p.length >= 2;

// ---------- Quem está rodando quase o mesmo anúncio ----------
const limpo = (t: string) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\d+/g, '#').split(/[^a-z#]+/).filter(Boolean);
const pedacos = (t: string): Set<string> => { const w = limpo(t).slice(0, 160); const s = new Set<string>(); for (let i = 0; i + 2 < w.length; i++) s.add(`${w[i]} ${w[i + 1]} ${w[i + 2]}`); return s; };
/** Para cada texto, os outros que repetem boa parte dele. Texto curto demais não se compara. */
export function parecidos(l: { chave: string; texto: string }[]): Map<string, string[]> {
  const x = l.map((o) => ({ k: o.chave, s: pedacos(o.texto) })).filter((o) => o.s.size >= 6); const r = new Map<string, string[]>(); const onde = new Map<string, number[]>();
  x.forEach((o, i) => {
    for (const p of o.s) {
      const ids = onde.get(p);
      if (!ids) onde.set(p, [i]);
      else if (ids.length <= 60) ids.push(i); // Com 61 já é comum demais para comparar.
    }
  });
  x.forEach((o, i) => {
    const n = new Map<number, number>(); for (const p of o.s) { const d = onde.get(p)!; if (d.length <= 60) for (const j of d) if (j !== i) n.set(j, (n.get(j) ?? 0) + 1); }
    const c = [...n].filter(([j, q]) => q / (o.s.size + x[j]!.s.size - q) >= 0.4).map(([j]) => x[j]!.k); if (c.length) r.set(o.k, c);
  });
  return r;
}
