// A pasta do DarkLune neste computador: dados, banco embutido, equipe (bots e skills) e cópias de segurança.
import { closeSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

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

// Confere também arquivos grandes, sem carregar o banco todo na memória.
export function conferirCopia(origem, destino) {
  const bloco = Buffer.allocUnsafe(256 * 1024);
  function resumo(pasta) {
    const hash = createHash('sha256');
    let bytes = 0;
    for (const nome of readdirSync(pasta, { recursive: true }).sort()) {
      const arquivo = path.join(pasta, nome);
      const info = lstatSync(arquivo);
      if (info.isSymbolicLink()) throw new Error('Há um atalho na pasta do banco.');
      hash.update(JSON.stringify([nome, info.isDirectory() ? null : info.size]));
      if (info.isDirectory()) continue;
      const fd = openSync(arquivo, 'r');
      try {
        let n;
        while ((n = readSync(fd, bloco)) > 0) { hash.update(bloco.subarray(0, n)); bytes += n; }
      } finally { closeSync(fd); }
    }
    if (!bytes) throw new Error('O banco está vazio.');
    return hash.digest('hex');
  }
  if (resumo(origem) !== resumo(destino)) throw new Error('A cópia ficou diferente do banco.');
}

/** Cópia do banco uma vez por dia (ou `forcar`, antes de atualizar). Só com o servidor parado. Guarda as 5 últimas. */
export function copiarBanco(raiz, { agora = new Date(), forcar = false, manter = 5 } = {}) {
  const c = caminhos(raiz);
  // Pela metade ou com a trava: não há banco bom para copiar.
  const impedimento = () => !existsSync(c.banco) ? 'O banco não foi encontrado.' :
    existsSync(path.join(raiz, MARCA)) ? 'O banco ainda está em preparo.' :
    existsSync(`${c.banco}.trava`) ? 'O banco ainda está aberto.' : null;
  const motivo = impedimento();
  if (motivo) { if (forcar) throw new Error(motivo); return null; }
  const d = (n) => String(n).padStart(2, '0');
  const dia = `${agora.getFullYear()}-${d(agora.getMonth() + 1)}-${d(agora.getDate())}`;
  mkdirSync(c.copias, { recursive: true });
  const nome = forcar ? `${dia}-${d(agora.getHours())}h${d(agora.getMinutes())}-antes-de-atualizar` : dia;
  const destino = path.join(c.copias, nome);
  if (existsSync(destino)) {
    if (forcar) throw new Error('Já existe uma cópia deste minuto. Tente de novo no próximo minuto.');
    return null;
  }
  const parcial = mkdtempSync(path.join(c.copias, '.parcial-'));
  try {
    cpSync(c.banco, parcial, { recursive: true });
    if (forcar) {
      conferirCopia(c.banco, parcial);
      const erro = impedimento();
      if (erro) throw new Error(erro);
    }
    renameSync(parcial, destino);
  } catch (e) {
    rmSync(parcial, { recursive: true, force: true });
    throw e;
  }
  const velhas = readdirSync(c.copias).filter((n) => /^\d{4}-\d\d-\d\d/.test(n)).sort().slice(0, -manter);
  for (const n of velhas) rmSync(path.join(c.copias, n), { recursive: true, force: true });
  return destino;
}
