// Uma segunda IA, com a chave da pessoa, deixa a copy mais direta e mais forte. O que volta é sugestão: número, prova e
// resultado que não estavam nos fatos são marcados aqui, por programa, antes de o bot usar.
export const pedidoDeReforco = (copy: string, paraQuem: string, fatos: string): string => `Você é redator de resposta direta. Reescreva a copy abaixo em 3 versões mais fortes, na mesma língua dela.
Mais forte é: a dor na primeira frase, cena concreta no lugar de adjetivo, frase curta, uma ideia por frase, chamada clara. Pode provocar e incomodar.
Use só o que está em FATOS. Não crie número, resultado, depoimento, cliente, prazo nem garantia. Faltou prova? Mostre o produto funcionando.
Mude o ângulo de uma versão para a outra, não só as palavras. Responda só com as versões, numeradas.

PARA QUEM: ${paraQuem}

FATOS:
${fatos}

COPY:
${copy}`;

const simples = (t: string) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const PROVA: [RegExp, string][] = [
  [/\b(aprovad|usad|testad|recomendad)[oa]s? por\b/, 'diz que gente ou alguém aprova'],
  [/\b(clientes|alunos|alunas|pessoas|familias|maes|empresas|profissionais) (ja )?(usam|usaram|compraram|aprovaram|conseguiram|mudaram)\b/, 'diz que outros já usam'],
  [/\b(ganhei|faturei|emagreci|perdi|aprendi|consegui) \b/, 'fala como quem teve o resultado'],
  [/\b(garantid[oa]|100%|comprovad[oa]|cientificamente|sem falhar)\b/, 'promete certeza'],
  [/\bgarantia\b/, 'fala de garantia'],
  [/\b(ultimas (vagas|unidades|horas)|so hoje|acaba hoje|vagas limitadas)\b/, 'cria escassez'],
];
/** O que apareceu na versão nova e não estava no que o bot mandou. */
export function conferirReforco(novo: string, sabido: string): string[] {
  const s = simples(sabido); const fora: string[] = [];
  const numeros = (t: string) => t.match(/\d+(?:[.,]\d+)*/g)?.map((n) => n.replace(/[.,]00$/, '')) ?? [];
  const tem = new Set(numeros(sabido));
  // O número da versão ("1.", "Versão 2:") não é promessa.
  const corpo = novo.replace(/^[\s#*]*(?:vers[ãa]o\s*)?\d{1,2}\s*[.):\-*]+(?=\s|\*|$)/gim, '').replace(/^[\s#*]*vers[ãa]o\s*\d{1,2}\b/gim, '');
  for (const n of new Set(numeros(corpo))) if (!tem.has(n)) fora.push(`o número ${n}`);
  const c = simples(corpo); for (const [r, porque] of PROVA) { const m = r.exec(c); if (m && !r.test(s)) fora.push(`"${m[0].trim()}": ${porque}`); }
  return fora;
}
