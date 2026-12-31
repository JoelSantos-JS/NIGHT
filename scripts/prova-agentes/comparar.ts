import type { Resultado } from './avaliar.ts';

export interface Relatorio {
  versao: string;
  casos: string[];
  repeticoes: number;
  paralelo: number;
  resultados: Resultado[];
}

function validar(r: Relatorio) {
  const ids = new Set(r.casos);
  const chaves = new Set<string>();
  if (!r.versao || !ids.size || ids.size !== r.casos.length || !Number.isSafeInteger(r.repeticoes) || r.repeticoes < 1 ||
      r.resultados.length !== ids.size * r.repeticoes) throw Error('Relatório incompleto.');
  const medida = (n: number) => Number.isFinite(n) && n >= 0;
  for (const x of r.resultados) {
    const chave = x.caso + ':' + x.repeticao;
    if (x.erro) throw Error('Rodada inválida em ' + chave + ' — ' + x.erro);
    if (!ids.has(x.caso) || !Number.isSafeInteger(x.repeticao) || x.repeticao < 1 || x.repeticao > r.repeticoes ||
        chaves.has(chave) || typeof x.acertou !== 'boolean' || !medida(x.totalMs) ||
        (x.primeiraMs !== null && !medida(x.primeiraMs)) ||
        (x.tokens !== null && ![x.tokens?.entrada, x.tokens?.cache, x.tokens?.saida].every(medida)))
      throw Error('Resultado inválido ou duplicado em ' + chave);
    chaves.add(chave);
  }
}

const acertos = (rs: Resultado[]) => rs.filter(r => r.acertou).length;
function mediana(valores: (number | null)[]) {
  const v = valores.filter(n => n !== null).sort((a, b) => a - b);
  const i = Math.floor(v.length / 2);
  return v.length ? Math.round((v[i]! + v[Math.floor((v.length - 1) / 2)]!) / 2) : null;
}

function resumo(versao: string, rs: Resultado[]) {
  const tokens = (tipo: 'entrada' | 'cache' | 'saida') => rs.every(r => r.tokens) ?
    rs.reduce((s, r) => s + r.tokens![tipo], 0) : null;
  return {
    versao, 'nota (%)': +(100 * acertos(rs) / rs.length).toFixed(2),
    '1ª p50 (ms)': mediana(rs.map(r => r.primeiraMs)), 'sem resposta': rs.filter(r => r.primeiraMs === null).length,
    'total p50 (ms)': mediana(rs.map(r => r.totalMs)), entrada: tokens('entrada'), cache: tokens('cache'), saida: tokens('saida'),
  };
}

// Teste bilateral exato dos sinais. Cada par é a mesma repetição da prova inteira.
// Empates saem da conta. Vinte casos de uma única rodada não viram vinte repetições.
function acaso(diferencas: number[]) {
  const ganhos = diferencas.filter(d => d > 0).length;
  const perdas = diferencas.filter(d => d < 0).length;
  const n = ganhos + perdas;
  let log = -n, cauda = 2 ** log;
  for (let i = 1; i <= Math.min(ganhos, perdas); i++) {
    log += Math.log2((n - i + 1) / i);
    cauda += 2 ** log;
  }
  return Math.min(1, cauda * 2);
}

export function comparar(a: Relatorio, b: Relatorio) {
  validar(a);
  validar(b);
  if (a.versao !== b.versao || a.repeticoes !== b.repeticoes || a.casos.length !== b.casos.length || a.casos.some(id => !b.casos.includes(id)))
    throw Error('Use a mesma prova, casos e número de repetições.');
  const porCaso = (r: Relatorio, id: string) => r.resultados.filter(x => x.caso === id).sort((x, y) => x.repeticao - y.repeticao);
  const diferencas = Array<number>(a.repeticoes).fill(0);
  const pioraram = [];
  for (const caso of a.casos) {
    const antes = porCaso(a, caso), depois = porCaso(b, caso);
    const delta = depois.map((r, i) => Number(r.acertou) - Number(antes[i]!.acertou));
    delta.forEach((d, i) => { diferencas[i] = diferencas[i]! + d; });
    if (acertos(depois) < acertos(antes)) pioraram.push({ caso, antes: acertos(antes), depois: acertos(depois),
      repeticoes: a.repeticoes, 'cabe no acaso': acaso(delta) >= 0.05 });
  }
  const p = acaso(diferencas);
  const avisos: string[] = [];
  if (a.repeticoes === 1) avisos.push('Só uma repetição. Não dá para medir a variação entre rodadas.');
  else if (p >= 0.05) avisos.push('A diferença de nota cabe no acaso entre repetições (teste dos sinais, p = ' + p.toFixed(3) + ').');
  if (a.paralelo !== b.paralelo) avisos.push('Paralelismo diferente pode afetar os tempos.');
  if ([...a.resultados, ...b.resultados].some(x => x.tokens === null)) avisos.push('Há rodadas sem medição completa de tokens.');
  const juizes = new Set([...a.resultados, ...b.resultados].map(x => x.juiz).filter(Boolean));
  if (juizes.size > 1) avisos.push('Os juízes variaram entre as rodadas.');
  return { tabela: [resumo('antes', a.resultados), resumo('depois', b.resultados)], pioraram, p, avisos };
}
