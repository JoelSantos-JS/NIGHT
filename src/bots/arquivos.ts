// Achar os arquivos que um bot entregou, por caminho com * e ** (teste de skill e regras duras).

import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

/** Arquivos da pasta (relativos, com /) que casam com o caminho; aceita * (um nível) e ** (qualquer nível). */
export function acharArquivos(pasta: string, caminho: string): string[] {
  const alvo = caminho.replace(/\\/g, '/');
  if (!alvo.includes('*')) return existsSync(path.join(pasta, alvo)) ? [alvo] : [];
  const re = new RegExp(`^${alvo.split('/').map((p) => (p === '**' ? '(?:.+/)?' : `${p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}/`)).join('').replace(/\/$/, '')}$`);
  const achados: string[] = [];
  const andar = (dir: string, rel: string, fundo: number) => {
    if (fundo > 6 || !existsSync(dir)) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === '.claude' || e.name === '.agents') continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) andar(path.join(dir, e.name), r, fundo + 1);
      else if (re.test(r)) achados.push(r);
    }
  };
  andar(pasta, '', 0);
  return achados.sort();
}

