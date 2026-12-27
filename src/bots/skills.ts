// Skills nas pastas que cada CLI lê (fase 1 do guia). O Claude Code acha skills em <pasta>/.claude/skills e o
// Codex em <pasta>/.agents/skills; o DarkLune copia as skills do bot para as duas antes de cada rodada.
// Um manifesto guarda o hash de cada arquivo copiado: se alguém editou a cópia à mão, o DarkLune não sobrescreve e
// avisa, para a edição não sumir em silêncio.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { SkillResumo } from './prompt.ts';

/** As duas pastas, relativas à pasta de trabalho do bot. */
export const PASTAS_DE_SKILL = ['.claude/skills', '.agents/skills'] as const;
const MANIFESTO = '.night-skills.json';
/** Arquivos que não vão junto. */
// testes/ e evals/ ficam fora: o bot não pode ver os pedidos de exemplo nem a rubrica com que é medido (fase 5).
const IGNORAR = new Set(['__pycache__', '.DS_Store', 'evals', 'testes']);

type Manifesto = Record<string, Record<string, string>>; // skill -> arquivo relativo -> sha256

export interface ResultadoSync {
  copiadas: string[];
  /** Arquivos que o DarkLune não sobrescreveu porque a cópia foi editada à mão. */
  preservados: string[];
  removidas: string[];
}

const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

/** Origem das skills: uma pasta ou várias, em ordem (skills/ do DarkLune antes de openbot/skills de terceiros). */
export type OrigemSkills = string | readonly string[];

/** A pasta da skill na primeira origem que tem o SKILL.md dela; null se nenhuma tem. */
export function pastaDaSkill(origem: OrigemSkills, nome: string): string | null {
  for (const raiz of typeof origem === 'string' ? [origem] : origem) {
    const p = path.join(raiz, nome);
    if (existsSync(path.join(p, 'SKILL.md'))) return p;
  }
  return null;
}

function arquivosDe(raiz: string, base = raiz): string[] {
  const out: string[] = [];
  for (const e of readdirSync(raiz, { withFileTypes: true })) {
    if (IGNORAR.has(e.name)) continue;
    const p = path.join(raiz, e.name);
    if (e.isDirectory()) out.push(...arquivosDe(p, base));
    else if (e.isFile()) out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out.sort();
}

function lerManifesto(destino: string): Manifesto {
  try {
    return JSON.parse(readFileSync(path.join(destino, MANIFESTO), 'utf8')) as Manifesto;
  } catch {
    return {};
  }
}

/**
 * Copia as skills listadas de `origem/<skill>` para as duas pastas dentro de `pastaBot`.
 * Skill que saiu da lista do bot é apagada da cópia, a não ser que tenha arquivo editado à mão.
 */
export function sincronizarSkills(origem: OrigemSkills, skills: readonly string[], pastaBot: string, versao?: (hash: string) => void): ResultadoSync {
  const resultado: ResultadoSync = { copiadas: [], preservados: [], removidas: [] };
  // As duas CLIs recebem a mesma origem. Leia e calcule cada hash uma vez por sincronização.
  const fontes = new Map<string, { arq: string; caminho: string; hash: string }[]>();
  const atuais: string[] = [];
  for (const rel of PASTAS_DE_SKILL) {
    const destino = path.join(pastaBot, rel);
    mkdirSync(destino, { recursive: true });
    const antes = lerManifesto(destino);
    const depois: Manifesto = {};
    for (const skill of skills) {
      let arquivos = fontes.get(skill);
      if (!arquivos) {
        const fonte = pastaDaSkill(origem, skill);
        if (!fonte) throw new Error(`skill "${skill}" não tem SKILL.md em ${[origem].flat().join(' nem em ')}`);
        arquivos = arquivosDe(fonte).map(arq => {
          const caminho = path.join(fonte, arq);
          return { arq, caminho, hash: sha(readFileSync(caminho)) };
        });
        fontes.set(skill, arquivos);
      }
      depois[skill] = {};
      for (const { arq, caminho, hash: hashNovo } of arquivos) {
        const alvo = path.join(destino, skill, arq);
        const hashAntigo = antes[skill]?.[arq];
        if (existsSync(alvo)) {
          const atual = sha(readFileSync(alvo));
          if (atual === hashNovo) {
            depois[skill][arq] = atual;
            continue;
          }
          // Editado à mão: a cópia não bate com o que o DarkLune escreveu da última vez.
          if (hashAntigo === undefined || atual !== hashAntigo) {
            atuais.push(atual);
            resultado.preservados.push(`${rel}/${skill}/${arq}`);
            depois[skill][arq] = hashAntigo ?? atual;
            continue;
          }
        }
        mkdirSync(path.dirname(alvo), { recursive: true });
        const dados = readFileSync(caminho);
        writeFileSync(alvo, dados);
        depois[skill][arq] = sha(dados);
      }
      if (rel === PASTAS_DE_SKILL[0]) resultado.copiadas.push(skill);
    }
    for (const [skill, arquivos] of Object.entries(antes)) {
      if (skills.includes(skill)) continue;
      const editado = Object.entries(arquivos).some(([arq, h]) => {
        const alvo = path.join(destino, skill, arq);
        return existsSync(alvo) && sha(readFileSync(alvo)) !== h;
      });
      if (editado) {
        if (versao) {
          const pasta = path.join(destino, skill);
          for (const arq of arquivosDe(pasta)) atuais.push(arq, sha(readFileSync(path.join(pasta, arq))));
        }
        resultado.preservados.push(`${rel}/${skill}`);
        depois[skill] = arquivos;
        continue;
      }
      rmSync(path.join(destino, skill), { recursive: true, force: true });
      if (rel === PASTAS_DE_SKILL[0]) resultado.removidas.push(skill);
    }
    if (versao) atuais.push(JSON.stringify(depois));
    if (JSON.stringify(antes) !== JSON.stringify(depois)) {
      writeFileSync(path.join(destino, MANIFESTO), `${JSON.stringify(depois, null, 2)}\n`);
    }
  }
  versao?.(sha(atuais.join('')));
  return resultado;
}

/** A "description" do cabeçalho do SKILL.md (uma linha, entre aspas ou não, ou um bloco com > ou |). */
export function descricaoDaSkill(conteudo: string): string {
  const linhas = conteudo.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (linhas[0]?.trim() !== '---') return '';
  for (let i = 1; i < linhas.length && linhas[i]!.trim() !== '---'; i++) {
    const m = /^description:\s*(.*)$/.exec(linhas[i]!);
    if (!m) continue;
    const v = m[1]!.trim();
    if (v === '>' || v === '|' || v === '>-' || v === '|-') {
      const bloco: string[] = [];
      for (let j = i + 1; j < linhas.length && /^\s+\S/.test(linhas[j]!); j++) bloco.push(linhas[j]!.trim());
      return bloco.join(' ');
    }
    return v.replace(/^(['"])(.*)\1$/, '$2').replace(/\\"/g, '"');
  }
  return '';
}

export function resumoDasSkills(origem: OrigemSkills, skills: readonly string[]): SkillResumo[] {
  return skills.map((nome) => {
    const pasta = pastaDaSkill(origem, nome);
    return { nome, descricao: pasta ? descricaoDaSkill(readFileSync(path.join(pasta, 'SKILL.md'), 'utf8')) : '' };
  });
}
