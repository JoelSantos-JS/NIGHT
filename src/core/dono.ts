// Quem usa este Night. Os textos do programa nasceram chamando o dono de Joel; aqui vira o nome de quem usa.
let dono = '';
export const definirDono = (nome: string): void => { dono = nome; };

/** Troca o nome que vem nos textos do Night pelo nome de quem usa, sem errar "do" e "da". */
export function comONome(texto: string, nome = dono): string {
  if (!nome || nome === 'Joel') return texto;
  const n = nome.replace(/\$/g, '$$$$');
  return texto.replace(/\b(d|a|n)?o Joel\b/gi, (m, c: string | undefined) => { const pre = c ? { d: 'de ', a: 'a ', n: 'em ' }[c.toLowerCase()]! : ''; const r = `${pre}${nome}`; return /^[A-Z]/.test(m) ? r[0]!.toUpperCase() + r.slice(1) : r; })
    .replace(/\bpelo Joel\b/gi, `por ${n}`).replace(/\bJoel\b/g, n);
}
