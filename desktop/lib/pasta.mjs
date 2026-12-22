// A pasta do DarkLune neste computador: dados, banco embutido, equipe (bots e skills) e cópias de segurança.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const MARCA = '.pela-metade';
/** Só estes nomes são do preparo: o que não é nosso, numa pasta que já existia, nunca é apagado. */
const DO_PREPARO = ['banco', 'banco.trava', 'equipe', 'bin'];

export const caminhos = (raiz) => ({
  raiz, banco: path.join(raiz, 'banco'), equipe: path.join(raiz, 'equipe'), copias: path.join(raiz, 'copias'),
  bin: path.join(raiz, 'bin'), ajustes: path.join(raiz, 'app.json'),
});

/** Primeira abertura: cria e marca como "pela metade" até o servidor subir. Se parou no meio, limpa e recomeça. */
export function prepararPasta(raiz) {
  const c = caminhos(raiz);
  const marca = path.join(raiz, MARCA);
  if (existsSync(marca)) for (const n of DO_PREPARO) rmSync(path.join(raiz, n), { recursive: true, force: true });
  if (existsSync(marca) || !existsSync(c.banco)) {
    mkdirSync(raiz, { recursive: true });
    writeFileSync(marca, new Date().toISOString());
  }
  return c;
}

export function pastaPronta(raiz) { rmSync(path.join(raiz, MARCA), { force: true }); }

export function lerAjustes(raiz) {
  try { return JSON.parse(readFileSync(caminhos(raiz).ajustes, 'utf8')); } catch { return {}; }
}
export function gravarAjustes(raiz, mudanca) {
  const f = caminhos(raiz).ajustes;
  mkdirSync(raiz, { recursive: true });
  const novo = { ...lerAjustes(raiz), ...mudanca };
  writeFileSync(`${f}.novo`, JSON.stringify(novo, null, 2));
  renameSync(`${f}.novo`, f);
  return novo;
}

/** Cópia do banco uma vez por dia (ou `forcar`, antes de atualizar). Só com o servidor parado. Guarda as 5 últimas. */
export function copiarBanco(raiz, { agora = new Date(), forcar = false, manter = 5 } = {}) {
  const c = caminhos(raiz);
  // Pela metade ou com a trava: não há banco bom para copiar.
  if (!existsSync(c.banco) || existsSync(path.join(raiz, MARCA)) || existsSync(`${c.banco}.trava`)) return null;
  const d = (n) => String(n).padStart(2, '0');
  const dia = `${agora.getFullYear()}-${d(agora.getMonth() + 1)}-${d(agora.getDate())}`;
  mkdirSync(c.copias, { recursive: true });
  const nome = forcar ? `${dia}-${d(agora.getHours())}h${d(agora.getMinutes())}-antes-de-atualizar` : dia;
  const destino = path.join(c.copias, nome);
  if (existsSync(destino)) return null;
  cpSync(c.banco, `${destino}.parcial`, { recursive: true });
  renameSync(`${destino}.parcial`, destino);
  const velhas = readdirSync(c.copias).filter((n) => /^\d{4}-\d\d-\d\d/.test(n)).sort().slice(0, -manter);
  for (const n of velhas) rmSync(path.join(c.copias, n), { recursive: true, force: true });
  return destino;
}
