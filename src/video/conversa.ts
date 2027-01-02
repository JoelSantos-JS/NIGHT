// Diálogo entre personagens (modelo conversa-2d): quem fala, com que voz, emoção e gesto.
// Código puro. As listas são fechadas porque cada nome tem um desenho no estúdio.

export const EMOCOES = ['neutro', 'feliz', 'bravo', 'triste', 'surpreso', 'desconfiado', 'sem-graca'] as const;
export const GESTOS = ['parado', 'explica', 'aponta', 'cruza-bracos', 'mao-na-cabeca', 'comemora', 'da-de-ombros'] as const;
export const CAMERAS = ['auto', 'perto', 'todos'] as const;
export const CENARIOS_CONVERSA = ['sala', 'cozinha', 'rua', 'escritorio', 'loja'] as const;
export const CABECAS = ['caixa', 'pera', 'gota'] as const;
export const CABELOS = ['curto', 'topete', 'cacheado', 'longo', 'coque', 'careca'] as const;
export const ACESSORIOS = ['nenhum', 'oculos', 'bigode', 'barba', 'brinco', 'bone'] as const;
/** Vozes do Kokoro que o serviço aceita, por idioma. A mesma lista existe em services/speech. */
export const VOZES = {
  'pt-BR': ['pm_santa', 'pm_alex', 'pf_dora'],
  en: ['am_michael', 'am_puck', 'am_fenrir', 'af_heart', 'af_bella', 'bf_emma', 'bm_george'],
} as const;

export type Emocao = (typeof EMOCOES)[number];
export type Gesto = (typeof GESTOS)[number];
export type Camera = (typeof CAMERAS)[number];

export interface Visual {
  cabeca: (typeof CABECAS)[number]; cabelo: (typeof CABELOS)[number]; acessorio: (typeof ACESSORIOS)[number];
  pele: string; corCabelo: string; roupa: string;
}
export interface Personagem { id: string; nome: string; voz: string; /** Semitons, de -3 a 3. */ tom: number; visual: Visual }
export interface Fala { de: string; texto: string; emocao: Emocao; gesto: Gesto; camera: Camera; /** Silêncio antes da fala, em segundos. */ pausa?: number }

export const MAX_PERSONAGENS = 4;
export const MAX_FALAS = 12;
export const MAX_LETRAS_FALA = 220;

type Erro = (campo: string, problema: string) => void;
const objeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const COR = /^#[0-9a-f]{6}$/i;

function daLista<T extends string>(v: unknown, lista: readonly T[], campo: string, erro: Erro, padrao?: T): T | undefined {
  if (v === undefined && padrao !== undefined) return padrao;
  if (typeof v === 'string' && (lista as readonly string[]).includes(v)) return v as T;
  erro(campo, `esperava um de: ${lista.join(', ')}`);
  return undefined;
}

export function validarPersonagens(raw: unknown, idioma: 'pt-BR' | 'en' | undefined, erro: Erro): Personagem[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_PERSONAGENS) {
    erro('personagens', `deve ser uma lista de 1 a ${MAX_PERSONAGENS} personagens`);
    return undefined;
  }
  const ids = new Set<string>();
  const saida: Personagem[] = [];
  raw.forEach((p, i) => {
    const c = `personagens[${i}]`;
    if (!objeto(p)) { erro(c, 'deve ser um objeto'); return; }
    let ok = true;
    const ruim: Erro = (campo, problema) => { ok = false; erro(campo, problema); };
    const id = typeof p.id === 'string' ? p.id.trim() : '';
    if (!/^[a-z0-9-]{1,30}$/.test(id)) ruim(`${c}.id`, 'use letras minúsculas, números e hífen');
    else if (ids.has(id)) ruim(`${c}.id`, `id repetido: ${id}`);
    const nome = typeof p.nome === 'string' ? p.nome.trim() : '';
    if (!nome || nome.length > 30) ruim(`${c}.nome`, 'deve ter de 1 a 30 letras');
    const voz = daLista(p.voz, VOZES[idioma ?? 'pt-BR'] as readonly string[], `${c}.voz`, ruim);
    const tom = p.tom === undefined ? 0 : p.tom;
    if (typeof tom !== 'number' || !Number.isFinite(tom) || tom < -3 || tom > 3) ruim(`${c}.tom`, 'deve ser número de -3 a 3');
    const v = objeto(p.visual) ? p.visual : {};
    if (!objeto(p.visual)) ruim(`${c}.visual`, 'deve ser um objeto');
    const cabeca = daLista(v.cabeca, CABECAS, `${c}.visual.cabeca`, ruim);
    const cabelo = daLista(v.cabelo, CABELOS, `${c}.visual.cabelo`, ruim);
    const acessorio = daLista(v.acessorio, ACESSORIOS, `${c}.visual.acessorio`, ruim, 'nenhum');
    for (const k of ['pele', 'corCabelo', 'roupa']) if (typeof v[k] !== 'string' || !COR.test(v[k])) ruim(`${c}.visual.${k}`, 'deve ser cor no formato #RRGGBB');
    if (!ok) return;
    ids.add(id);
    saida.push({ id, nome, voz: voz!, tom: tom as number,
      visual: { cabeca: cabeca!, cabelo: cabelo!, acessorio: acessorio!, pele: v.pele as string, corCabelo: v.corCabelo as string, roupa: v.roupa as string } });
  });
  return saida;
}

export function validarFalas(raw: unknown, campo: string, erro: Erro): Fala[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_FALAS) {
    erro(campo, `deve ser uma lista de 1 a ${MAX_FALAS} falas`);
    return undefined;
  }
  const saida: Fala[] = [];
  raw.forEach((f, i) => {
    const c = `${campo}[${i}]`;
    if (!objeto(f)) { erro(c, 'deve ser um objeto'); return; }
    let ok = true;
    const ruim: Erro = (onde, problema) => { ok = false; erro(onde, problema); };
    const de = typeof f.de === 'string' ? f.de.trim() : '';
    if (!de) ruim(`${c}.de`, 'diga quem fala');
    const texto = typeof f.texto === 'string' ? f.texto.trim().replace(/\s+/g, ' ') : '';
    if (!texto || texto.length > MAX_LETRAS_FALA) ruim(`${c}.texto`, `deve ter de 1 a ${MAX_LETRAS_FALA} letras`);
    const emocao = daLista(f.emocao, EMOCOES, `${c}.emocao`, ruim, 'neutro');
    const gesto = daLista(f.gesto, GESTOS, `${c}.gesto`, ruim, 'parado');
    const camera = daLista(f.camera, CAMERAS, `${c}.camera`, ruim, 'auto');
    if (f.pausa !== undefined && (typeof f.pausa !== 'number' || !(f.pausa >= 0 && f.pausa <= 1.5))) ruim(`${c}.pausa`, 'deve ser número de 0 a 1.5');
    if (ok) saida.push({ de, texto, emocao: emocao!, gesto: gesto!, camera: camera!, ...(f.pausa !== undefined ? { pausa: f.pausa as number } : {}) });
  });
  return saida;
}

/** A narração de uma cena com falas é a soma delas: legenda, duração e revisão continuam iguais. */
export const juntarFalas = (falas: readonly { texto: unknown }[]) =>
  falas.map((f) => (typeof f?.texto === 'string' ? f.texto.trim().replace(/\s+/g, ' ') : '')).filter(Boolean).join(' ');

export function conferirConversa(personagens: readonly Personagem[] | undefined, cenas: readonly { n: number; falas?: Fala[]; cenario?: string }[], modelo: string | undefined, erro: Erro): void {
  const daConversa = modelo === 'conversa-2d';
  if (!daConversa) return;
  if (!personagens?.length) { erro('personagens', 'conversa-2d precisa de personagens'); return; }
  const ids = new Set(personagens.map((p) => p.id));
  cenas.forEach((c, i) => {
    if (!c.falas?.length) { erro(`cenas[${i}].falas`, 'conversa-2d precisa de falas em todas as cenas'); return; }
    c.falas.forEach((f, j) => { if (!ids.has(f.de)) erro(`cenas[${i}].falas[${j}].de`, `personagem não existe: ${f.de}`); });
    // No plano aberto cabem dois. Uma terceira pessoa entra em outra cena.
    if (new Set(c.falas.map((f) => f.de)).size > 2) erro(`cenas[${i}].falas`, 'no máximo 2 personagens por cena');
    if (c.cenario !== undefined && !(CENARIOS_CONVERSA as readonly string[]).includes(c.cenario)) erro(`cenas[${i}].cenario`, `esperava um de: ${CENARIOS_CONVERSA.join(', ')}`);
  });
}

/** Elenco da casa. Entra quando o pedido não traz outro. */
export function elencoPadrao(idioma: 'pt-BR' | 'en'): Personagem[] {
  const pt = idioma === 'pt-BR';
  return [
    { id: 'nilo', nome: pt ? 'Nilo' : 'Niles', voz: pt ? 'pm_santa' : 'am_puck', tom: 0,
      visual: { cabeca: 'caixa', cabelo: 'topete', acessorio: 'bigode', pele: '#C98B5E', corCabelo: '#2A1E1A', roupa: '#E4572E' } },
    { id: 'bia', nome: pt ? 'Bia' : 'Bea', voz: pt ? 'pf_dora' : 'af_heart', tom: 0,
      visual: { cabeca: 'gota', cabelo: 'cacheado', acessorio: 'oculos', pele: '#8A5A3C', corCabelo: '#1B1420', roupa: '#2A9D8F' } },
    { id: 'tonho', nome: pt ? 'Seu Tonho' : 'Mr. Tony', voz: pt ? 'pm_alex' : 'bm_george', tom: -1.5,
      visual: { cabeca: 'pera', cabelo: 'careca', acessorio: 'barba', pele: '#E3B28B', corCabelo: '#B9B4AE', roupa: '#5B5EA6' } },
  ];
}

export const JEITOS: Record<string, string> = {
  nilo: 'orgulhoso, pão-duro, acha que tem razão e piora tudo quando explica',
  bia: 'prática e rápida, faz a pergunta curta que desmonta o outro',
  tonho: 'calmo, literal, responde sério ao que era brincadeira',
};

/** O que o roteirista precisa saber para escrever um diálogo. */
export function dicasDaConversa(elenco: readonly (Personagem & { jeito?: string })[]): string[] {
  return [
    'Este vídeo é um DIÁLOGO. Não existe narrador. Cada cena tem "falas"; "narracao" é a junção dos textos das falas, na ordem.',
    `Copie "personagens" exatamente assim: ${JSON.stringify(elenco.map(({ jeito: _, ...p }) => p))}`,
    elenco.length > 2 ? 'Nem todo mundo precisa aparecer: use só quem a história pede.' : elenco.length === 2 ? 'Use os dois.' : 'Só existe uma pessoa em cena: ela fala com quem assiste.',
    `Jeito de cada um: ${elenco.map((p) => `${p.id}: ${p.jeito || JEITOS[p.id] || 'decida um jeito claro e mantenha'}`).join('; ')}.`,
    `Formato de cada fala: { "de": "${elenco[0]?.id ?? 'nilo'}", "texto": "...", "emocao": "...", "gesto": "...", "camera": "auto", "pausa": 0 }.`,
    `emocao: ${EMOCOES.join(', ')}. gesto: ${GESTOS.join(', ')}. camera: auto na maioria; "perto" na reação que importa. pausa: 0.4 a 0.9 só antes da virada.`,
    `Em cada cena, "cenario" é um de: ${CENARIOS_CONVERSA.join(', ')}. No máximo 2 personagens por cena. Troque de cena só quando muda o lugar ou o tempo.`,
    'Comece já no conflito, na primeira frase, sem cumprimento. Falas de 2 a 14 palavras. Uma coisa que um quer e o outro atrapalha. A situação piora, vira no meio e a graça fica na última fala.',
    'Escreva como gente fala: frase curta, interrupção, resposta torta. Não explique a piada, não feche com moral e não use bordão, personagem ou roteiro de outra obra.',
    'Ficção não leva fonte: mande "fontes" e "afirmacoes" vazias. Se alguém citar um fato real, marque a dúvida ou a fonte.',
  ];
}
