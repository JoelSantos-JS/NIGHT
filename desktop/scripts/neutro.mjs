// Os textos do programa nasceram falando com quem o criou. No pacote de quem compra, viram "o dono", e o nome da pessoa
// entra uma vez no começo das instruções (src/core/dono.ts). Trocar o nome na hora mudaria também um cliente chamado Joel.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const maiuscula = (t) => t[0].toUpperCase() + t.slice(1);

export function neutro(texto) {
  return texto
    .replace(/(['"`])Joel\1/g, '$1Dono$1')
    .replace(/\bJoel (?:Santos)\b/g, 'DarkLune')
    .replace(/\b(d|a|n|pel)?o Joel\b/gi, (m) => m.slice(0, -4) + 'dono')
    .replace(/\bJoel's\b/g, "the owner's")
    .replace(/\bde Joel\b/g, 'do dono').replace(/\ba Joel\b/g, 'ao dono').replace(/\bpor Joel\b/g, 'pelo dono')
    .replace(/(^|[.!?:"“\n]\s*|['`]|[-*>] |\d\. )Joel\b/g, (_, antes) => antes + 'O dono')
    .replace(/\bJoel\b/g, 'o dono');
}

/** Passa por uma pasta montada. dono.js decide pelo sinal se ainda troca nomes. */
export function neutralizar(pasta) {
  for (const e of readdirSync(pasta, { withFileTypes: true })) {
    const c = path.join(pasta, e.name);
    if (e.isDirectory()) { neutralizar(c); continue; }
    if (!/\.(m?js|cjs|md|json|html|txt|sql|py)$/.test(e.name)) continue;
    const antes = readFileSync(c, 'utf8');
    const depois = e.name === 'dono.js' ? antes.replace('const NEUTRO = false', 'const NEUTRO = true') : neutro(antes);
    if (depois !== antes) writeFileSync(c, depois);
  }
}
