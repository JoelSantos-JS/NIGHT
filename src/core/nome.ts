// O nome do programa e do bot principal vive aqui. Trocar: node scripts/trocar-nome.mjs "Novo" "Dr. Novo".
// Por dentro nada muda de nome: pasta de dados, banco, variáveis NIGHT_* e o id do bot (dr-night).
export const PRODUTO = 'DarkLune';
export const PRINCIPAL = 'Dr. Lune';
export const ID_PRINCIPAL = 'dr-night';

/** Como o nome de um bot é lido e falado: o principal tem nome próprio; os outros, o deles com maiúscula. */
let exibicao: ((id: string) => string | undefined) | undefined;
export function usarNomesDaEquipe(ler: (id: string) => string | undefined): () => void {
  exibicao = ler;
  return () => { if (exibicao === ler) exibicao = undefined; };
}
export const nomeDoBot = (id: string): string => exibicao?.(id) ?? (id === ID_PRINCIPAL ? PRINCIPAL : id.charAt(0).toUpperCase() + id.slice(1));

const limpo = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const fuga = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const solto = (s: string) => fuga(limpo(s));
/** "DarkLune" também chega da fala como "ecli bot"; o nome antigo continua valendo para quem se acostumou. */
const ANTIGOS = ['night', 'eclibot', 'ecli bot'];
const doProduto = [solto(PRODUTO), solto(PRODUTO.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')), ...ANTIGOS];
export const FALA_PRODUTO = `(?:${[...new Set(doProduto)].join('|')})`;
const semDr = limpo(PRINCIPAL).replace(/^(dr|doutor|doutora|dra)\.?\s+/, '');
/** Com o "Dr." na frente: "eclipse" sozinho, no meio da frase, pode ser só a lua. */
export const FALA_PRINCIPAL = `(?:dr\\.?|dra\\.?|doutor|doutora|doctor)[ -]*(?:${fuga(semDr)}|night|eclipse)`;
/** "@dr-eclipse" e "@eclipse" chamam o principal, que por dentro é dr-night. */
export const apelidoDoPrincipal = (n: string): boolean => limpo(n) === semDr || limpo(n) === 'eclipse' || new RegExp(`^${FALA_PRINCIPAL}$`).test(limpo(n));
