// Intérprete fixo. Recebe só o formato, os prefixos e as leituras. Sem código do modelo.
import { createHash } from 'node:crypto';
import { once } from 'node:events';

const [{ prefixos, formato, tamanhos: normal }] = await once(process, 'message');
const dados = [], formas = [], tamanhos = [];
const erro = /^(?:http\s*[45]\d\d|[45]\d\d$|erro(?:r)?\b|(?:[45]\d\d[\s:-]+)?(?:page not found|not found|bad gateway|service unavailable|internal server error|too many requests|página não encontrada|serviço indisponível))/im;
const login = /^(?:login\b|(?:please )?(?:log in|sign in)\b|faça (?:o )?login|entre para continuar|entrar\b[\s\S]{0,150}\bsenha\b)/im;
const bloqueio = /^(?:(?:[45]\d\d[\s:-]+)?(?:acesso (?:negado|bloqueado|restrito)|access denied|forbidden)|você foi bloqueado|captcha|just a moment|verifique se você é humano|verify (?:that )?you are human|request blocked)/im;
function forma(texto, prefixo, tamanho) {
  if (!/^[{[]/.test(texto)) {
    if (formato !== null) return texto.replace(/\d+(?:[.,]\d+)*/g, '#');
    if (prefixo) return /^(?:R\$|\$|€)?\s*[+-]?\d+(?:[.,]\d+)*\s*%?$/.test(texto) ? 'número' : 'texto';
    if (erro.test(texto) || login.test(texto) || bloqueio.test(texto)) throw Error();
    if (tamanho && (texto.length * 3 < tamanho || texto.length > tamanho * 3)) throw Error();
    return 'página';
  }
  // Em JSON, comparar chaves (inclusive as numéricas) e tipos, não os valores.
  return JSON.parse(texto, (_, v) => {
    if (v == null || (typeof v === 'string' && !v.trim())) throw Error();
    if (typeof v !== 'object') return typeof v;
    if (!Object.keys(v).length) throw Error();
    return Array.isArray(v) ? v : Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]]));
  });
}
for (const [i, prefixo] of prefixos.entries()) {
  process.send({ ler: i });
  const [texto] = await once(process, 'message');
  const linhas = texto.split('\n').filter(l => l.startsWith(prefixo));
  const valor = prefixo ? linhas.length === 1 && linhas[0].slice(prefixo.length).trim() : texto;
  try {
    if (!valor || valor === 'null') throw Error();
    formas.push(forma(valor, prefixo, normal?.[i]));
    tamanhos.push(valor.length);
  } catch {
    process.send({});
    break;
  }
  dados.push(valor);
}
if (dados.length === prefixos.length) {
  const assinatura = createHash('sha256').update(JSON.stringify(formas)).digest('hex');
  const resultado = formato === null ? null : formato.replace(/\{(\d+)\}/g, (_, n) => dados[n - 1]);
  process.send({ forma: assinatura, tamanhos, dados, resultado });
}
