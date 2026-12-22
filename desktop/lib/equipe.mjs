// A equipe (bots/ e skills/) mora na pasta de dados, porque o Dr. Eclipse e o dono mudam os arquivos. Versão nova do
// programa atualiza só o que ninguém mexeu: compara com o resumo (hash) do que foi instalado da última vez.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const PASTAS = ['bots', 'skills', 'openbot/skills'];
const LISTA = '.instalado.json';
const resumo = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');

function arquivos(raiz, rel) {
  const dir = path.join(raiz, rel);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? arquivos(raiz, `${rel}/${e.name}`) : e.isFile() ? [`${rel}/${e.name}`] : []));
}

/** Devolve o que mudou: novos, atualizados, tirados e os que o dono mudou (ficam como ele deixou). */
export function atualizarEquipe(programa, equipe) {
  const listaArq = path.join(equipe, LISTA);
  const antes = existsSync(listaArq) ? JSON.parse(readFileSync(listaArq, 'utf8')) : {};
  const agora = {};
  const r = { novos: 0, atualizados: 0, tirados: 0, mantidos: [] };
  const gravar = (rel, conteudo) => { mkdirSync(path.dirname(path.join(equipe, rel)), { recursive: true }); writeFileSync(path.join(equipe, rel), conteudo); };
  for (const rel of PASTAS.flatMap((p) => arquivos(programa, p))) {
    const novo = resumo(path.join(programa, rel));
    const destino = path.join(equipe, rel);
    agora[rel] = novo;
    if (!existsSync(destino)) {
      // Já esteve aqui e sumiu: o dono apagou (ex.: um bot que ele não quer). Não volta sozinho.
      if (antes[rel]) { r.mantidos.push(rel); continue; }
      gravar(rel, readFileSync(path.join(programa, rel))); r.novos++;
      continue;
    }
    const atual = resumo(destino);
    if (atual === novo) continue;
    if (atual === antes[rel]) { gravar(rel, readFileSync(path.join(programa, rel))); r.atualizados++; } else r.mantidos.push(rel);
  }
  // Saiu do programa e ninguém mexeu: sai daqui também.
  for (const [rel, h] of Object.entries(antes)) {
    const f = path.join(equipe, rel);
    if (!agora[rel] && existsSync(f) && resumo(f) === h) { rmSync(f); r.tirados++; }
  }
  mkdirSync(equipe, { recursive: true });
  writeFileSync(listaArq, JSON.stringify(agora));
  return r;
}
