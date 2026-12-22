// Quem usa este DarkLune. Os textos do programa nasceram chamando o dono de Joel; aqui vira o nome de quem usa.
let dono = '';
let ingles = false;
export const definirIdioma = (i: string): void => { ingles = i === 'en'; };
/** No fim do prompt de quem fala com a pessoa, quando a tela está em inglês. */
export const noIdioma = (prompt: string): string => (ingles ? `${prompt}\n\nA pessoa usa o DarkLune em inglês. Escreva para ela em inglês, também nos arquivos, a não ser que ela escreva em outro idioma. Só os nomes das linhas do bloco final (Objetivo, Checagens, Status, Resultado, Prova, Checagem, Desbloqueia) e os valores de Status, sim e não ficam em português: o programa lê essas palavras.` : prompt);
export const definirDono = (nome: string): void => { dono = nome; };

/** Troca o nome que vem nos textos do DarkLune pelo nome de quem usa, sem errar "do" e "da". */
export function comONome(texto: string, nome = dono): string {
  if (!nome || nome === 'Joel') return texto;
  const n = nome.replace(/\$/g, '$$$$');
  return texto.replace(/\b(d|a|n)?o Joel\b/gi, (m, c: string | undefined) => { const pre = c ? { d: 'de ', a: 'a ', n: 'em ' }[c.toLowerCase()]! : ''; const r = `${pre}${nome}`; return /^[A-Z]/.test(m) ? r[0]!.toUpperCase() + r.slice(1) : r; })
    .replace(/\bpelo Joel\b/gi, `por ${n}`).replace(/\bJoel\b/g, n);
}
