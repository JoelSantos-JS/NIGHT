#!/usr/bin/env node
// Verificação dos anúncios (skill verificar-marketing). Uso: node verificar-anuncios.mjs <pasta-com-anuncios.json>
// Código de saída: 0 passou, 1 falhou, 3 erro de uso.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** Limites do DarkLune por formato (caracteres). null = o formato não usa o campo. */
export const LIMITES = {
  feed: { titulo: 40, texto: 125, descricao: 30 },
  stories: { titulo: 40, texto: 125, descricao: null },
  reels: { titulo: 40, texto: 125, descricao: null },
};

/** Promessas que não passam sem prova (saúde, ganho garantido) e depoimento inventado. */
export const PROIBIDAS = [
  [/\b(cura|curar|curou|tratamento definitivo)\b/i, 'promessa de cura'],
  [/\bemagre\w*\s+\d+\s?(kg|quilos)/i, 'promessa de peso'],
  [/\b(resultado|retorno|lucro|renda)s?\s+garantid[oa]s?\b|\bgarantid[oa]s?\s+(resultado|lucro)\b|\b100% garantid/i, 'resultado garantido'],
  [/\b(fique rico|dinheiro f[aá]cil|ganhe \S+ por dia)\b/i, 'promessa de dinheiro fácil'],
  [/["“][^"”]{10,}["”]\s*[-–—]\s*\p{Lu}\p{L}+/u, 'depoimento entre aspas com nome'],
];

export function checarAnuncio(a) {
  const r = [];
  const add = (nome, passou, detalhe = '') => r.push({ nome, passou, detalhe });
  const lim = LIMITES[a?.formato];
  add('formato', Boolean(lim), lim ? a.formato : `formato "${a?.formato}" inválido; use ${Object.keys(LIMITES).join(', ')}`);
  if (!lim) return r;
  for (const campo of ['titulo', 'texto', 'descricao']) {
    const v = typeof a[campo] === 'string' ? a[campo].trim() : '';
    const max = lim[campo];
    if (max === null) { if (v) add(`${campo}: não usado em ${a.formato}`, false, `tire a ${campo} do ${a.formato}`); continue; }
    if (campo !== 'descricao' && !v) { add(`${campo}: preenchido`, false, `falta ${campo}`); continue; }
    if (v) add(`${campo}: até ${max}`, [...v].length <= max, `${[...v].length} caracteres`);
  }
  add('fonte da promessa', typeof a.fonte === 'string' && a.fonte.trim().length > 3, 'diga de onde veio a promessa (oferta, página, Joel)');
  const tudo = `${a.titulo ?? ''} ${a.texto ?? ''} ${a.descricao ?? ''}`;
  for (const [re, nome] of PROIBIDAS) {
    const m = tudo.match(re);
    if (m) add(`sem ${nome}`, false, `"${m[0]}"`);
  }
  return r;
}

function main() {
  const alvo = process.argv[2];
  if (!alvo) { console.error('uso: node verificar-anuncios.mjs <pasta-com-anuncios.json>'); process.exit(3); }
  const pasta = path.resolve(alvo);
  const arquivo = path.join(pasta, 'anuncios.json');
  if (!existsSync(arquivo)) { console.error(`não achei ${arquivo}`); process.exit(3); }
  let lista;
  try { lista = JSON.parse(readFileSync(arquivo, 'utf8')); } catch (e) { console.error(`anuncios.json não é JSON: ${e.message}`); process.exit(1); }
  if (!Array.isArray(lista) || !lista.length) { console.error('anuncios.json tem que ser uma lista com pelo menos um anúncio'); process.exit(1); }
  const anuncios = lista.map((a, i) => ({ indice: i + 1, titulo: a?.titulo ?? '', checagens: checarAnuncio(a) }));
  const passou = anuncios.every((a) => a.checagens.every((c) => c.passou));
  mkdirSync(path.join(pasta, 'verificacao'), { recursive: true });
  const saida = path.join(pasta, 'verificacao', 'anuncios.json');
  writeFileSync(saida, `${JSON.stringify({ arquivo, quando: new Date().toISOString(), passou, anuncios }, null, 2)}\n`);
  for (const a of anuncios) for (const c of a.checagens) if (!c.passou) console.log(`FALHOU anúncio ${a.indice} ${c.nome} (${c.detalhe})`);
  console.log(`${passou ? 'PASSOU' : 'FALHOU'}: ${anuncios.length} anúncio(s). relatório: ${saida}`);
  process.exit(passou ? 0 : 1);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
