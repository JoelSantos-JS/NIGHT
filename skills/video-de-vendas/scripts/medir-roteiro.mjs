#!/usr/bin/env node
// Mede a fala de um roteiro de vídeo de vendas. Uso: medir-roteiro.mjs <roteiro.md> [--minutos 8] [--ritmo 140]
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const contar = (t) => t.match(/[\p{L}\p{N}]+(?:[.,'-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
export const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** `ritmo` em palavras por minuto. Só conta o que está em "# Fala", sem as linhas de tela e sem [falta: ...]. */
export function medir(texto, ritmo = 140) {
  const blocos = [], faltas = [], longas = [];
  let dentro = false, preco = null, palavras = 0;
  for (const linha of texto.split(/\r?\n/)) {
    const titulo = /^(#{1,2})\s+(.+?)\s*$/.exec(linha);
    if (titulo) {
      if (titulo[1] === '#') dentro = /^fala$/i.test(titulo[2]);
      else if (dentro) blocos.push({ nome: titulo[2], palavras: 0, comeca: (palavras / ritmo) * 60 });
      continue;
    }
    if (!dentro) continue;
    for (const f of linha.matchAll(/\[falta:\s*([^\]]+)\]/gi)) faltas.push(f[1].trim());
    if (/^\s*>/.test(linha)) continue;
    const fala = linha.replace(/\[[^\]]*\]/g, '').replace(/[*_`]/g, '');
    if (!fala.trim()) continue;
    if (!blocos.length) blocos.push({ nome: '(sem título)', palavras: 0, comeca: 0 });
    // Preço de verdade é o da oferta: valor citado antes (o que ela já gastou) não abre o botão.
    if (preco === null && /oferta/i.test(blocos.at(-1).nome)) {
      const m = /R\$\s*\d|\breais\b/i.exec(fala);
      if (m) preco = ((palavras + contar(fala.slice(0, m.index))) / ritmo) * 60;
    }
    for (const frase of fala.split(/(?<=[.!?…])\s+/)) if (contar(frase) > 25) longas.push(frase.trim());
    const n = contar(fala);
    palavras += n;
    blocos.at(-1).palavras += n;
  }
  return { palavras, segundos: (palavras / ritmo) * 60, preco, faltas, longas, blocos: blocos.map((b) => ({ ...b, segundos: (b.palavras / ritmo) * 60 })) };
}

function main() {
  const [arquivo, ...resto] = process.argv.slice(2);
  const opcao = (nome, padrao) => { const i = resto.indexOf(`--${nome}`); const v = i < 0 ? padrao : Number(resto[i + 1]); if (v !== null && !(v > 0)) throw new Error(`--${nome} precisa ser um número maior que zero`); return v; };
  if (!arquivo) { console.error('uso: medir-roteiro.mjs <roteiro.md> [--minutos 8] [--ritmo 140]'); process.exit(3); }
  const pedido = opcao('minutos', null);
  const r = medir(readFileSync(arquivo, 'utf8'), opcao('ritmo', 140));
  if (!r.palavras) throw new Error('não achei fala: o texto falado fica depois de uma linha "# Fala"');
  for (const b of r.blocos) console.log(`${mmss(b.comeca)}  ${b.nome}: ${Math.round(b.segundos)} s, ${b.palavras} palavras, ${Math.round((b.palavras / r.palavras) * 100)}%${b.palavras ? '' : '  VAZIO'}`);
  console.log(`Total: ${mmss(r.segundos)}, ${r.palavras} palavras.`);
  if (pedido) {
    const dif = Math.round((r.segundos / (pedido * 60) - 1) * 100);
    console.log(Math.abs(dif) <= 15 ? `Cabe nos ${pedido} min pedidos (${dif > 0 ? '+' : ''}${dif}%).` : `FORA dos ${pedido} min pedidos: ${Math.abs(dif)}% ${dif > 0 ? 'a mais' : 'a menos'}.`);
  }
  console.log(r.preco === null ? 'Preço: não é dito no bloco Oferta, então falta saber quando mostrar o botão.' : `Botão: aparece em ${mmss(r.preco)}, quando o preço é dito.`);
  if (r.longas.length) console.log(`Frases com mais de 25 palavras (${r.longas.length}):\n${r.longas.map((f) => `- ${f}`).join('\n')}`);
  if (r.faltas.length) console.log(`Falta (${r.faltas.length}):\n${r.faltas.map((f) => `- ${f}`).join('\n')}`);
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) { try { main(); } catch (e) { console.error(`FALHOU ${e.message}`); process.exit(1); } }
