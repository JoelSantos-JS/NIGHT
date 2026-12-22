// Roda antes do programa (node --import). Se a última melhoria que o Dr. Lune pôs no código deixou o DarkLune sem
// abrir, este arquivo põe de volta os arquivos de antes. É JavaScript puro e não importa nada do programa: precisa
// funcionar mesmo com o resto quebrado. Nenhuma melhoria pode mudar este arquivo (src/casa/melhorias.ts).
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const gravar = (arq, v) => { writeFileSync(`${arq}.novo`, JSON.stringify(v, null, 1)); renameSync(`${arq}.novo`, arq); };

/** Põe os arquivos de antes no lugar. Os que a melhoria criou saem. */
export function voltar(raiz, id) {
  const pasta = path.join(raiz, '.melhorias', id);
  const m = JSON.parse(readFileSync(path.join(pasta, 'melhoria.json'), 'utf8'));
  for (const a of m.arquivos) {
    const alvo = path.join(raiz, a.caminho);
    if (a.novo) rmSync(alvo, { force: true });
    else { mkdirSync(path.dirname(alvo), { recursive: true }); copyFileSync(path.join(pasta, 'antes', a.caminho), alvo); }
  }
  return m;
}

/** Devolve a frase para mostrar quando desfez, ou null. */
export function conferirAoAbrir(raiz) {
  const pend = path.join(raiz, '.melhorias', 'pendente.json');
  if (!existsSync(pend)) return null;
  const p = JSON.parse(readFileSync(pend, 'utf8'));
  if (!p.aberturas) { gravar(pend, { ...p, aberturas: 1 }); return null; }
  // Já tentou abrir uma vez com esta melhoria e o programa não chegou a ficar de pé.
  const m = voltar(raiz, p.id);
  gravar(path.join(raiz, '.melhorias', p.id, 'melhoria.json'), { ...m, estado: 'desfeita', motivo: 'o DarkLune não abriu com ela, então voltou sozinho', desfeitaEm: new Date().toISOString() });
  rmSync(pend, { force: true });
  return `A melhoria "${m.resumo}" não deixou o DarkLune abrir. Voltei ao que era antes.`;
}

if (process.env.NIGHT_MELHORIAS !== 'off') {
  try { const r = conferirAoAbrir(path.resolve(import.meta.dirname, '..', '..')); if (r) console.log(r); } catch (e) { console.error(`[melhorias] ${e.message}`); }
}
