// Skills nas pastas que cada CLI lê (fase 1 do guia). O Claude Code acha skills em <pasta>/.claude/skills e o
// Codex em <pasta>/.agents/skills; o DarkLune copia as skills do bot para as duas antes de cada rodada.
// Um manifesto guarda o hash de cada arquivo copiado: se alguém editou a cópia à mão, o DarkLune não sobrescreve e
// avisa, para a edição não sumir em silêncio.

import { emFundo } from '../core/em-fundo.ts';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { SkillResumo } from './prompt.ts';
import type { Rodada } from './store.ts';
import { Indice } from '../casa/busca.ts';

const fundo = emFundo(import.meta.url, {
  preparar(origem: OrigemSkills, nomes: string[], pasta: string) {
    let versao = '';
    sincronizarSkills(origem, nomes, pasta, v => { versao = v; });
    return versao;
  },
});
export const prepararSkills = (origem: OrigemSkills, nomes: string[], pasta: string) => fundo('preparar', origem, [...nomes], pasta);

export const POUCAS = 15;
export type BuscaDeSkills = (consulta: string, inicio: number, abrir: string) => Promise<string>;

/** O texto do histórico só participa da pontuação local. Nunca vai para o prompt. */
export function indiceDeSkills(todas: SkillResumo[], usos: Pick<Rodada, 'pedido' | 'skillsLidas'>[] = []) {
  const indice = new Indice(), porNome = new Map(todas.map(s => [s.nome, s]));
  const frequencia = new Map<string, number>();
  for (const { nome, descricao } of todas)
    indice.por({ id: nome, onde: nome, fonte: 'skill', texto: descricao, quando: '' });
  for (const r of usos) for (const nome of r.skillsLidas) {
    if (!porNome.has(nome)) continue;
    const n = (frequencia.get(nome) ?? 0) + 1;
    frequencia.set(nome, n);
    if (n <= 4) indice.por({ id: nome, onde: '', fonte: 'uso:' + nome, texto: r.pedido, quando: '' });
  }
  return (pedido: string) => {
    const notas = new Map<string, number>(), historico = new Map<string, number>();
    for (const a of indice.procurar(pedido, indice.tamanho)) {
      if (a.fonte === 'skill') notas.set(a.id, a.nota);
      else historico.set(a.id, Math.max(historico.get(a.id) ?? 0, a.nota));
    }
    for (const [id, valor] of historico) notas.set(id, (notas.get(id) ?? 0) + 0.65 * valor);
    const nota = (nome: string) => notas.get(nome)! * (1 + Math.min(0.25, (frequencia.get(nome) ?? 0) / 10));
    return [...notas.keys()].sort((a, b) => nota(b) - nota(a)).map(nome => porNome.get(nome)!);
  };
}

export function acervoDoBot(origem: OrigemSkills, nomes: string[], pasta: string, pedido: string, usos?: Pick<Rodada, 'pedido' | 'skillsLidas'>[], abertas = new Set<string>()) {
  const todas = resumoDasSkills(origem, nomes), procurar = indiceDeSkills(todas, usos);
  const skills = procurar(pedido).slice(0, 5);
  for (const s of skills) abertas.add(s.nome);
  const ligadas = [...abertas].filter(n => nomes.includes(n));
  const lidas = new Set<string>();
  let fila = Promise.resolve();
  const buscar: BuscaDeSkills = async (consulta, inicio, abrir) => {
    if (abrir) {
      if (!nomes.includes(abrir)) throw Error('Essa habilidade não está ligada a este bot.');
      const vez = fila.then(async () => {
        if (ligadas.includes(abrir)) return;
        await prepararSkills(origem, [...ligadas, abrir], pasta);
        ligadas.push(abrir);
        abertas.add(abrir);
      });
      fila = vez.catch(() => {});
      await vez;
      const fonte = pastaDaSkill(origem, abrir);
      if (!fonte) throw Error('SKILL.md indisponível para ' + abrir);
      const texto = await readFile(path.join(fonte, 'SKILL.md'), 'utf8');
      lidas.add(abrir);
      return PASTAS_DE_SKILL.map(p => p + '/' + abrir + '/SKILL.md').join(' ou ') + '\n\n' + texto;
    }
    const lista = consulta ? procurar(consulta) : todas;
    return lista.slice(inicio, inicio + 10).map(s => '- ' + s.nome + ': ' + s.descricao.slice(0, 400)).join('\n') +
      (lista.length > inicio + 10 ? '\nMais com inicio=' + (inicio + 10) : '') || 'Nenhuma encontrada.';
  };
  return { skills, buscar, ligadas, lidas, pronta: () => fila };
}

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

function lerManifesto(destino: string, origem: OrigemSkills) {
  let salvo;
  try {
    salvo = JSON.parse(readFileSync(path.join(destino, MANIFESTO), 'utf8'));
  } catch {
    return { antes: {} as Manifesto, migrar: false };
  }
  if (salvo?.versao === 2) return { antes: salvo.skills as Manifesto, migrar: false };
  const antes: Manifesto = {};
  for (const [nome, hashes] of Object.entries((salvo ?? {}) as Manifesto)) {
    const fonte = pastaDaSkill(origem, nome);
    antes[nome] = {};
    const pasta = path.join(destino, nome);
    if (!existsSync(pasta)) continue;
    for (const arq of arquivosDe(pasta)) {
      const hash = hashes?.[arq], alvo = path.join(destino, nome, arq);
      if (!hash || !existsSync(alvo)) continue;
      const dados = readFileSync(alvo);
      if (sha(dados) !== hash) continue; // Editado depois do manifesto.
      // O formato antigo também registrava arquivos particulares. Guarde a versão
      // incerta fora da pasta lida pelo motor antes de atualizar ou retirar.
      const original = fonte && path.join(fonte, arq);
      if (!original || !existsSync(original) || hash !== sha(readFileSync(original))) {
        const copia = path.join(destino, '..', 'skills-antigas', hash, nome, arq);
        mkdirSync(path.dirname(copia), { recursive: true });
        if (!existsSync(copia) || sha(readFileSync(copia)) !== hash) writeFileSync(copia, dados, { flag: 'wx' });
      }
      antes[nome][arq] = hash;
    }
  }
  return { antes, migrar: true };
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
    const { antes, migrar } = lerManifesto(destino, origem);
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
            if (hashAntigo !== undefined) depois[skill][arq] = hashAntigo;
            continue;
          }
        }
        mkdirSync(path.dirname(alvo), { recursive: true });
        const dados = readFileSync(caminho);
        writeFileSync(alvo, dados);
        depois[skill][arq] = sha(dados);
      }
      // Na atualização, só retire arquivos que ainda são a cópia que gravamos.
      const antigos = antes[skill] ?? {};
      if (Object.keys(antigos).some(arq => !Object.hasOwn(depois[skill]!, arq))) {
        const pasta = path.join(destino, skill);
        for (const arq of arquivosDe(pasta)) {
          const hash = antigos[arq];
          if (!hash || Object.hasOwn(depois[skill]!, arq)) continue;
          const alvo = path.join(pasta, arq), atual = sha(readFileSync(alvo));
          if (atual === hash) rmSync(alvo);
          else {
            depois[skill][arq] = hash;
            atuais.push(atual);
            resultado.preservados.push(`${rel}/${skill}/${arq}`);
          }
        }
      }
      if (rel === PASTAS_DE_SKILL[0]) resultado.copiadas.push(skill);
    }
    for (const [skill, arquivos] of Object.entries(antes)) {
      if (skills.includes(skill)) continue;
      const pasta = path.join(destino, skill);
      // Sair da seleção da rodada não pode apagar um arquivo acrescentado à cópia.
      const extra = existsSync(pasta) && arquivosDe(pasta).some(arq => !Object.hasOwn(arquivos, arq));
      const editado = extra || Object.entries(arquivos).some(([arq, h]) => {
        const alvo = path.join(destino, skill, arq);
        return existsSync(alvo) && sha(readFileSync(alvo)) !== h;
      });
      if (editado) {
        if (versao) {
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
    if (migrar || JSON.stringify(antes) !== JSON.stringify(depois)) {
      writeFileSync(path.join(destino, MANIFESTO), `${JSON.stringify({ versao: 2, skills: depois }, null, 2)}\n`);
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
