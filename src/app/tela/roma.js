// Fala em idioma asiático aparece primeiro como se lê, em letras nossas. O original fica a um toque.
// Coreano e kana saem na hora, aqui mesmo. O que precisa de dicionário (chinês, kanji, tailandês…) o servidor lê.

const OUTRAS = 'Han|Thai|Lao|Khmer|Myanmar|Devanagari|Bengali|Tamil|Telugu|Kannada|Malayalam|Gujarati|Gurmukhi|Sinhala|Tibetan|Mongolian|Bopomofo|Arabic';
const classe = (nomes) => nomes.split('|').map((n) => `\\p{Script=${n}}`).join('');
const ASIATICO = new RegExp(`[${classe(`Hangul|Hiragana|Katakana|${OUTRAS}`)}]`, 'u');
const PEDE_LEITURA = new RegExp(`[${classe(`Hiragana|Katakana|${OUTRAS}`)}]`, 'u');
export const temAsiatico = (t) => ASIATICO.test(t);

// ---------- Coreano (romanização oficial, com as ligações entre as sílabas) ----------
const L = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
const VOGAIS = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
//               –   ㄱ   ㄲ   ㄳ   ㄴ   ㄵ   ㄶ   ㄷ   ㄹ   ㄺ   ㄻ   ㄼ   ㄽ   ㄾ   ㄿ   ㅀ   ㅁ   ㅂ   ㅄ   ㅅ   ㅆ   ㅇ    ㅈ   ㅊ   ㅋ   ㅌ   ㅍ   ㅎ
const FIM = ['', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k', 'm', 'l', 'l', 'l', 'p', 'l', 'm', 'p', 'p', 't', 't', 'ng', 't', 't', 'k', 't', 'p', ''];
const LIGA = ['', 'g', 'kk', 'ks', 'n', 'nj', 'n', 'd', 'r', 'lg', 'lm', 'lb', 'ls', 'lt', 'lp', 'r', 'm', 'b', 'ps', 's', 'ss', 'ng', 'j', 'ch', 'k', 't', 'p', ''];
const COM_H = { 6: 'n', 15: 'l', 27: '' };
const N = 2, R = 5, M = 6, S = 9, VAZIO = 11, H = 18, VOGAL_I = 20;
const ASPIRA = { 0: 'k', 3: 't', 12: 'ch' };
const NASAL = { k: 'ng', t: 'n', p: 'm' };

function palavraCoreana(p) {
  const s = [...p].map((c) => { const x = c.codePointAt(0) - 0xac00; return { i: Math.floor(x / 588), v: Math.floor((x % 588) / 28), f: x % 28 }; });
  let out = '';
  for (const [n, a] of s.entries()) {
    out += (a.inicio ?? L[a.i]) + VOGAIS[a.v];
    const b = s[n + 1]; const f = a.f;
    if (!b) { out += FIM[f]; continue; }
    if (b.i === VAZIO) {
      if ((f === 7 || f === 25 || f === 13) && b.v === VOGAL_I) out += { 7: 'j', 25: 'ch', 13: 'lch' }[f];
      else out += LIGA[f];
      continue;
    }
    if (f in COM_H && (b.i in ASPIRA || b.i === S || b.i === N)) {
      out += b.i === N && f === 27 ? 'n' : COM_H[f];
      if (b.i === N && f === 15) b.inicio = 'l';
      if (b.i in ASPIRA) b.inicio = ASPIRA[b.i];
      else if (b.i === S) b.inicio = 'ss';
      continue;
    }
    if (b.i === H && (f === 22 || f === 5)) { out += f === 5 ? 'n' : ''; b.inicio = 'ch'; continue; }
    let fim = FIM[f];
    if (b.i === N || b.i === M) {
      if (fim === 'l' && b.i === N) b.inicio = 'l'; else fim = NASAL[fim] ?? fim;
    } else if (b.i === R) {
      if (fim === 'l' || fim === 'n') { fim = 'l'; b.inicio = 'l'; } else if (fim) { fim = NASAL[fim] ?? fim; b.inicio = 'n'; }
    }
    out += fim;
  }
  return out;
}

// ---------- Kana ----------
const KANA = Object.fromEntries(('あa いi うu えe おo かka きki くku けke こko さsa しshi すsu せse そso たta ちchi つtsu てte とto なna にni ぬnu ねne のno はha ひhi ふfu へhe ほho '
  + 'まma みmi むmu めme もmo やya ゆyu よyo らra りri るru れre ろro わwa をo んn がga ぎgi ぐgu げge ごgo ざza じji ずzu ぜze ぞzo だda ぢji づzu でde どdo '
  + 'ばba びbi ぶbu べbe ぼbo ぱpa ぴpi ぷpu ぺpe ぽpo ぁa ぃi ぅu ぇe ぉo ゔvu').split(' ').map((x) => [x[0], x.slice(1)]));
const PEQUENO = { ゃ: 'a', ゅ: 'u', ょ: 'o' };
const FRASES = { こんにちは: 'konnichiwa', こんばんは: 'konbanwa' };
function kana(t) {
  const s = [...t.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))];
  if (FRASES[s.join('')]) return FRASES[s.join('')];
  let out = '', dobra = false;
  for (const [n, c] of s.entries()) {
    if (c === 'っ') { dobra = true; continue; }
    if (c === 'ー') { out += /[aeiou]$/.exec(out)?.[0] ?? ''; continue; }
    if (c in PEQUENO) { out = /(?:sh|ch|j)i$/.test(out) ? out.slice(0, -1) + PEQUENO[c] : out.replace(/i$/, 'y') + PEQUENO[c]; continue; }
    let r = KANA[c] ?? c;
    if (dobra) { r = (r.startsWith('ch') ? 't' : r[0] ?? '') + r; dobra = false; }
    if (r.length === 1 && 'aiueo'.includes(r) && 'ぁぃぅぇぉ'.includes(c) && n) out = out.replace(/[aiueo]$/, '');
    out += r;
  }
  return out;
}

const PONTO = { '。': '. ', '、': ', ', '！': '! ', '？': '? ', '「': '"', '」': '"', '　': ' ' };
/** O que dá para ler sem perguntar a ninguém. */
export function rapida(t) {
  return t.replace(/[가-힣]+/g, palavraCoreana).replace(/[ぁ-ゖァ-ヶー]+/g, kana).replace(/[。、！？「」　]/g, (c) => PONTO[c]).replace(/ {2,}/g, ' ').trim();
}
/** Só o coreano sai inteiro daqui. Kana sozinho sai junto demais, e kanji não sai. */
export const precisaDeLeitura = (t) => PEDE_LEITURA.test(t);

const lidas = new Map();
/** A leitura caprichada, uma vez por frase. Sem resposta, fica a rápida. */
export function leitura(t, pedir) {
  if (!lidas.has(t)) {
    if (lidas.size > 200) lidas.delete(lidas.keys().next().value);
    lidas.set(t, pedir(t).then((r) => (r && !temAsiatico(r) ? r : null)).catch(() => { lidas.delete(t); return null; }));
  }
  return lidas.get(t);
}
