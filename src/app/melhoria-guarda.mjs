// Roda antes do programa (node --import). Se a última melhoria que o Dr. Lune pôs no código deixou o DarkLune sem
// abrir, este arquivo põe de volta os arquivos de antes. É JavaScript puro e não importa nada do programa: precisa
// funcionar mesmo com o resto quebrado. Nenhuma melhoria pode mudar este arquivo (src/casa/melhorias.ts).
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const gravar = (arq, v) => { writeFileSync(`${arq}.novo`, JSON.stringify(v, null, 1)); renameSync(`${arq}.novo`, arq); };

/** Põe os arquivos de antes no lugar. Os que a melhoria criou saem. */
export function voltar(raiz, id) {
  const pasta = path.join(raiz, '.melhorias', id);
  const m = JSON.parse(readFileSync(path.join(pasta, 'melhoria.json'), 'utf8'));
  for (const a of m.arquivos) {
    const alvo = path.join(raiz, a.caminho);
    const antes = path.join(pasta, 'antes', a.caminho);
    if (existsSync(alvo)) {
      const atual = readFileSync(alvo);
      if (!a.novo && atual.equals(readFileSync(antes))) continue;
      if (createHash('sha256').update(atual).digest('hex') !== a.hash) {
        const salvo = path.join(pasta, 'posteriores', a.caminho);
        mkdirSync(path.dirname(salvo), { recursive: true });
        const destino = existsSync(salvo) ? salvo + '.' + Date.now() : salvo;
        writeFileSync(destino, atual, { flag: 'wx' });
      }
    }
    if (a.novo) rmSync(alvo, { force: true });
    else { mkdirSync(path.dirname(alvo), { recursive: true }); copyFileSync(antes, alvo); }
  }
  return m;
}

/** Devolve a frase para mostrar quando desfez, ou null. */
export function conferirAoAbrir(raiz) {
  const pend = path.join(raiz, '.melhorias', 'pendente.json');
  if (!existsSync(pend)) return null;
  const p = JSON.parse(readFileSync(pend, 'utf8'));
  const ficha = path.join(raiz, '.melhorias', p.id, 'melhoria.json');
  const { estado } = JSON.parse(readFileSync(ficha, 'utf8'));
  if (estado === 'desfeita') { rmSync(pend); return null; }
  if (!p.aberturas && estado === 'no-ar') { gravar(pend, { ...p, aberturas: 1 }); return null; }
  // Uma instalação incompleta não pode ganhar uma tentativa de abertura.
  const m = voltar(raiz, p.id);
  gravar(ficha, { ...m, estado: 'desfeita', motivo: estado === 'aplicando' ? 'a instalação foi interrompida' : 'o DarkLune não abriu com ela, então voltou sozinho', desfeitaEm: new Date().toISOString() });
  rmSync(pend, { force: true });
  return `A melhoria "${m.resumo}" não deixou o DarkLune abrir. Voltei ao que era antes.`;
}

if (process.env.NIGHT_MELHORIAS !== 'off') {
  try { const r = conferirAoAbrir(path.resolve(import.meta.dirname, '..', '..')); if (r) console.log(r); } catch (e) { console.error(`[melhorias] ${e.message}`); }
}
