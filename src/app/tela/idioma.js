// O idioma da tela. O português é o texto do código; os outros são listas de frases. Só traduz o que a tela escreve:
// mensagem, documento e nome de gente ou de bot passam do jeito que vieram (ver `cru`).
import { FRASES, MODELOS } from './en.js';

export const IDIOMAS = [['pt', 'Português'], ['en', 'English']];
/** Só muda quando a pessoa escolhe: navegador em inglês é comum em computador de brasileiro. */
export const idioma = () => (localStorage.getItem('night-idioma') === 'en' ? 'en' : 'pt');
let ingles = idioma() === 'en';
if (ingles) document.documentElement.lang = 'en';
const fuga = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const montarModelos = () => MODELOS.filter(([pt]) => /[a-zà-ú]{2}/i.test(pt)).map(([pt, en]) => [new RegExp(`^${pt.split('¤').map(fuga).join('([^]*?)')}$`), en]);
let modelos = ingles ? montarModelos() : [];
export function usarIdioma(id) {
  if (id !== 'pt' && id !== 'en') return;
  localStorage.setItem('night-idioma', id);
  ingles = id === 'en';
  if (ingles && !modelos.length) modelos = montarModelos();
  document.documentElement.lang = id;
}
const vistos = new Map();

export function traduzir(t) {
  if (!ingles || typeof t !== 'string' || t.length > 600) return t;
  if (Object.hasOwn(FRASES, t)) return FRASES[t];
  if (vistos.has(t)) return vistos.get(t);
  let r = t;
  for (const [re, en] of modelos) {
    const m = re.exec(t); if (!m) continue;
    let i = 0; r = en.replace(/¤|‹(s?)›/g, (x, s) => { const v = m[++i] ?? ''; return x === '¤' ? (Object.hasOwn(FRASES, v) ? FRASES[v] : v) : v ? s : ''; });
    break;
  }
  if (vistos.size > 2000) vistos.clear();
  vistos.set(t, r);
  return r;
}
