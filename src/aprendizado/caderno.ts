import { isDeepStrictEqual } from 'node:util';
import { comprovada, temComprador, type Proposta, type Prova } from './discussao.ts';
import type { CasaStore } from '../casa/store.ts';

export const CADERNO = 'Caderno de ideias';

function registro(linha: string) {
  if (!linha.trimStart().startsWith('{')) return;
  try { return JSON.parse(linha); } catch { return; }
}

// Um registro JSON por linha. Títulos, citações e comentários em prosa não mudam a situação.
export function ideiasDoCaderno(corpo: string, provas: Record<string, Prova>) {
  const registros = new Map<string, Proposta>();
  const codigos = new Set<string>();
  for (const linha of corpo.split('\n')) {
    const p = registro(linha);
    const id = p?.ideia;
    if (typeof id !== 'string' || !/^I[1-9]\d{0,8}$/.test(id)) continue;
    if (codigos.has(id)) { registros.delete(id); continue; }
    codigos.add(id);
    if (['pendente', 'entregue', 'gostou'].includes(p.situacao) && comprovada(p, provas)) registros.set(id, p);
  }
  return registros;
}

const padroesAntigos = ['IA, negócios, marketing digital, desenvolvimento, projetos que dão dinheiro e melhorias do DarkLune. YouTube mais voltado a negócios. X mais aberto.',
  'marketing digital, negócios, IA que resolve problema de empresa, produtos digitais, vendas e afiliados, programas e automação que alguém paga, renda online'];
export const assuntos = 'marketing digital, produto digital low ticket, oferta e página de vendas, tráfego pago para infoproduto, criativos e copy de anúncio, afiliado de produto digital, IA para marketing digital';
export const fora = 'Shopee, Mercado Livre e outros marketplaces, venda e revenda de produto físico';
const decisao = '28/12 — Pesquisar só oportunidades de ganhar dinheiro. Sem tema, usar o menos visto. Exigir quem paga e quanto. Melhorias do DarkLune só de passagem. Uma pesquisa por tema no perfil do Olheiro se já conectado.';
const secao = /^#{1,6} Assuntos do dono[^\S\n]*$/mi;
const secaoFora = /^#{1,6} Fora dos assuntos[^\S\n]*$/mi;
export const temasDoDono = (corpo: string) => corpo.split(secao)[1]?.split(/^#/m)[0]?.trim() || assuntos;
export const foraDoDono = (corpo: string) => secaoFora.test(corpo) ? corpo.split(secaoFora)[1]!.split(/^#/m)[0]!.trim() : fora;
export const listaDeTemas = (temas: string) => temas.split(/[,;\n]/).map(t => t.replace(/^\s*[-*]?\s*/, '').trim()).filter(Boolean);
export const chaveTema = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
export function proximoTema(corpo: string) {
  const temas = listaDeTemas(temasDoDono(corpo));
  const vistas = [...corpo.matchAll(/^## Discussão de (.+)$/gmi)].map(m => chaveTema(m[1]!));
  const conta = (tema: string) => vistas.filter(v => v === chaveTema(tema)).length;
  return temas.sort((a, b) => conta(a) - conta(b))[0];
}

function mudancas(anterior: string) {
  const antigas = new Map();
  for (const linha of anterior.split('\n')) {
    const { situacao, ...p } = registro(linha) ?? {};
    if (p.ideia) antigas.set(p.ideia, p);
  }
  return (linha: string) => {
    const atual = registro(linha);
    if (!atual?.ideia) return;
    const { situacao, ...p } = atual;
    if (!isDeepStrictEqual(p, antigas.get(p.ideia))) return atual;
  };
}

export function faltaPreco(corpo: string, anterior: string) {
  const dinheiro = (s: string) => s.split(/^## Ideias de dinheiro\s*$/mi)[1]?.split(/^## /m)[0] ?? '';
  return dinheiro(corpo).split('\n').map(mudancas(dinheiro(anterior))).some(p => p && !temComprador(p));
}

export function comComentarios(corpo: string, anterior: string, provas: Record<string, Prova>) {
  const alterada = mudancas(anterior);
  return corpo.split('\n').map(linha => {
    const p = alterada(linha);
    if (!p || (!p.prova && !p.frase)) return linha;
    if (!comprovada(p, provas)) throw Error('Confira a prova de ' + p.ideia + ' e cite uma frase literal com pelo menos 15 letras.');
    return JSON.stringify({ ...p, comentario: provas[p.prova]!.texto });
  }).join('\n');
}
const decisoes = `## Decisões do dono
Somar relatos independentes com frases e links. Só Joel entra nas contas. Sem interações, gastos ou publicação.`;

export async function migrarCaderno(store: Pick<CasaStore, 'docPorTitulo' | 'salvarDoc' | 'criarDoc'>) {
  const antigo = await store.docPorTitulo('Caderno de ideias do X');
  const novo = await store.docPorTitulo(CADERNO);
  const alvo = novo ?? antigo;
  let corpo = alvo?.corpo ?? '## Ideias de dinheiro\n\n## Melhorias do DarkLune';
  if (antigo && novo) {
    const marca = '<!-- caderno anterior ' + antigo.id + ' -->';
    if (!corpo.includes(marca)) corpo += '\n\n## Histórico do X\n' + marca + '\n' + antigo.corpo;
  }
  if (!/^#{1,6} Decisões do dono\s*$/mi.test(corpo)) corpo = decisoes + '\n\n' + corpo;
  if (!secao.test(corpo)) corpo = '## Assuntos do dono\n' + assuntos + '\n\n' + corpo;
  const velho = temasDoDono(corpo);
  if (padroesAntigos.includes(velho)) {
    const inicio = corpo.indexOf(velho, corpo.search(secao));
    corpo = corpo.slice(0, inicio) + assuntos + corpo.slice(inicio + velho.length);
  }
  if (!secaoFora.test(corpo)) corpo = corpo.replace(secao, t => '## Fora dos assuntos\n' + fora + '\n\n' + t);
  if (!corpo.includes(decisao)) corpo = corpo.replace(/^#{1,6} Decisões do dono[^\S\n]*$/mi, '$&\n' + decisao);
  if (!alvo) await store.criarDoc({ titulo: CADERNO, corpo, autor: 'olheiro' });
  else if (alvo.titulo !== CADERNO || alvo.corpo !== corpo) await store.salvarDoc(alvo.id, { titulo: CADERNO, corpo, versao: alvo.versao, autor: alvo.autor });
}
