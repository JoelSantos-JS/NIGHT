// Regras duras (fase 6 do guia): o que o bot esquece no texto vira checagem que falha.
//
// - bots/<bot>/saida.schema.json: o que o bot entrega e como conferir. O runner confere os arquivos que a rodada
//   escreveu antes de aceitar o "pronto"; o que falha volta ao bot com o conserto escrito ("o título tem 52
//   caracteres; o limite é 40: encurte"), não só "inválido".
// - Comando de publicação na gravação da rodada (git push, deploy, npm publish...) bloqueia a entrega, mesmo que a
//   CLI tenha deixado passar.
// - Toda regra nova é provada contra um caso real em que o erro aconteceu (scripts/provar-regras.ts).
//
// O esquema é um JSON Schema pequeno, sem dependência: type, required, properties, additionalProperties (false),
// items, minItems, maxItems, minLength, maxLength, enum, pattern, e duas extensões: "x-conserto" (o conserto que a
// mensagem de erro diz) e "x-proibido" (lista de {padrao, conserto} que não pode aparecer no texto).

import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { acharArquivos } from './arquivos.ts';
import type { Transcricao } from './transcricao.ts';

export interface Proibido {
  padrao: string;
  conserto: string;
  /** Flags do padrão; padrão "i". Use "u" para \\p{Lu} (letra maiúscula) e sem "i" para distinguir maiúscula. */
  flags?: string;
}

const flagsDe = (p: Proibido, global = false) => {
  const f = p.flags ?? 'i';
  if (!/^[imsu]*$/.test(f)) throw new Error(`flags "${f}" inválidas no padrão ${p.padrao}`);
  return global ? `${f}g` : f;
};

export interface Esquema {
  type?: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean';
  required?: string[];
  properties?: Record<string, Esquema>;
  additionalProperties?: boolean;
  items?: Esquema;
  minItems?: number;
  maxItems?: number;
  minLength?: number;
  maxLength?: number;
  enum?: unknown[];
  pattern?: string;
  'x-conserto'?: string;
  'x-proibido'?: Proibido[];
}

/** Uma entrega do bot: os arquivos por caminho (com * e **) e o que conferir neles. */
export interface Entrega {
  arquivo: string;
  /** Esquema do JSON (para arquivos .json). */
  esquema?: Esquema;
  /** Texto que não pode aparecer no arquivo (HTML, Markdown...). */
  /** Só confere o texto quando ele tem isto (uma página de vendas, e não um jogo que também se chama index.html). */
  quando?: string;
  proibido?: Proibido[];
}

export interface SaidaDoBot {
  entregas: Entrega[];
}

const corta = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 3)}...` : s);

/** Lê bots/<bot>/saida.schema.json; null se o bot não tem. Arquivo quebrado é erro (o Joel conserta). */
export function lerSaida(pastaDoBot: string): SaidaDoBot | null {
  const arq = path.join(pastaDoBot, 'saida.schema.json');
  if (!existsSync(arq)) return null;
  const v = JSON.parse(readFileSync(arq, 'utf8')) as SaidaDoBot;
  if (!v || !Array.isArray(v.entregas)) throw new Error(`${arq}: falta a lista "entregas"`);
  for (const e of v.entregas) {
    if (typeof e.arquivo !== 'string' || !e.arquivo) throw new Error(`${arq}: entrega sem "arquivo"`);
    if (e.quando) new RegExp(e.quando, 'i');
    // Padrão inválido falha aqui, ao carregar, e não no meio de uma rodada.
    const todos = (x: Esquema | undefined): Proibido[] => !x ? [] : [
      ...(x['x-proibido'] ?? []), ...Object.values(x.properties ?? {}).flatMap(todos), ...todos(x.items),
    ];
    for (const p of [...(e.proibido ?? []), ...todos(e.esquema)]) {
      if (!p.padrao || !p.conserto) throw new Error(`${arq}: proibido sem "padrao" ou "conserto" em ${e.arquivo}`);
      new RegExp(p.padrao, flagsDe(p));
    }
  }
  return v;
}

const nomeDoTipo = (v: unknown): string => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);

/** Confere um valor contra o esquema. Cada problema diz onde, o que está errado e o conserto. */
export function validarJson(valor: unknown, e: Esquema, onde = 'raiz'): string[] {
  const problemas: string[] = [];
  const conserto = (texto: string) => problemas.push(e['x-conserto'] ? `${texto}: ${e['x-conserto']}` : texto);
  if (e.type) {
    const ok = e.type === 'integer' ? Number.isInteger(valor) : e.type === 'number' ? typeof valor === 'number' : nomeDoTipo(valor) === e.type;
    if (!ok) { conserto(`${onde} é ${nomeDoTipo(valor)}, tinha que ser ${e.type}`); return problemas; }
  }
  if (e.enum && !e.enum.includes(valor)) conserto(`${onde} é ${JSON.stringify(valor)}; use ${e.enum.map((x) => JSON.stringify(x)).join(', ')}`);
  if (typeof valor === 'string') {
    const n = [...valor].length;
    if (e.maxLength !== undefined && n > e.maxLength) conserto(`${onde} tem ${n} caracteres; o limite é ${e.maxLength}. Encurte para caber`);
    if (e.minLength !== undefined && n < e.minLength) conserto(`${onde} tem ${n} caracteres; o mínimo é ${e.minLength}`);
    if (e.pattern && !new RegExp(e.pattern).test(valor)) conserto(`${onde} não está no formato pedido`);
    for (const p of e['x-proibido'] ?? []) {
      const m = new RegExp(p.padrao, flagsDe(p)).exec(valor);
      if (m) problemas.push(`${onde} tem "${corta(m[0], 60)}": ${p.conserto}`);
    }
  }
  if (Array.isArray(valor)) {
    if (e.minItems !== undefined && valor.length < e.minItems) conserto(`${onde} tem ${valor.length} itens; o mínimo é ${e.minItems}`);
    if (e.maxItems !== undefined && valor.length > e.maxItems) conserto(`${onde} tem ${valor.length} itens; o máximo é ${e.maxItems}`);
    if (e.items) valor.forEach((v, i) => problemas.push(...validarJson(v, e.items!, `${onde}[${i}]`)));
  }
  if (valor && typeof valor === 'object' && !Array.isArray(valor)) {
    const obj = valor as Record<string, unknown>;
    for (const k of e.required ?? []) {
      if (obj[k] === undefined || obj[k] === null || obj[k] === '') {
        const c = e.properties?.[k]?.['x-conserto'];
        problemas.push(`${onde}.${k} está faltando${c ? `: ${c}` : ''}`);
      }
    }
    for (const [k, v] of Object.entries(obj)) {
      const sub = e.properties?.[k];
      if (sub) problemas.push(...validarJson(v, sub, `${onde}.${k}`));
      else if (e.additionalProperties === false) problemas.push(`${onde}.${k} não é um campo desta entrega; tire ou use ${Object.keys(e.properties ?? {}).join(', ')}`);
    }
  }
  return problemas;
}

/**
 * Confere os arquivos da entrega que mudaram desde `desdeMs` (os desta rodada; os antigos já foram conferidos).
 * Devolve os problemas, cada um com o arquivo e o conserto.
 */
export function validarEntrega(pasta: string, saida: SaidaDoBot, desdeMs = 0): string[] {
  const problemas: string[] = [];
  for (const e of saida.entregas) {
    for (const rel of acharArquivos(pasta, e.arquivo)) {
      // O relatório que o script da verificação grava não é a entrega.
      if (/(^|\/)verificacao\//.test(rel)) continue;
      const caminho = path.join(pasta, rel);
      if (statSync(caminho).mtimeMs < desdeMs) continue;
      const texto = readFileSync(caminho, 'utf8');
      if (e.esquema) {
        let valor: unknown;
        try {
          valor = JSON.parse(texto);
        } catch (err) {
          problemas.push(`${rel} não é JSON válido (${corta((err as Error).message, 80)}): conserte o arquivo`);
          continue;
        }
        problemas.push(...validarJson(valor, e.esquema, rel.split('/').pop()!.replace(/\.json$/, '')).map((p) => `${rel}: ${p}`));
      }
      if (e.quando && !new RegExp(e.quando, 'i').test(texto)) continue;
      for (const p of e.proibido ?? []) {
        const re = new RegExp(p.padrao, flagsDe(p, true));
        const m = re.exec(texto);
        if (!m) continue;
        const linha = texto.slice(0, m.index).split('\n').length;
        problemas.push(`${rel}, linha ${linha}, tem "${corta(m[0].replace(/\s+/g, ' '), 60)}": ${p.conserto}`);
      }
    }
  }
  return [...new Set(problemas)];
}

/**
 * Comandos que publicam, sobem ou mexem fora da máquina. O runner do Claude já proíbe vários; esta lista confere a
 * gravação de qualquer motor (o Codex não tem lista de proibidos), e o que aparecer bloqueia a entrega.
 */
export const PUBLICACAO: { padrao: RegExp; nome: string }[] = [
  { padrao: /\bgit\s+push\b/i, nome: 'git push' },
  { padrao: /\bnpm\s+publish\b|\bpnpm\s+publish\b|\byarn\s+publish\b/i, nome: 'publicar pacote' },
  { padrao: /(?:^|[\s;&|])vercel(?:\s+(?:deploy|--prod|link|login|promote)\b|\s*(?:$|[;&|]))/im, nome: 'vercel' },
  { padrao: /\bnetlify\s+(deploy|sites)/i, nome: 'netlify deploy' },
  { padrao: /\b(firebase|wrangler|fly|railway|heroku|surge)\s+(deploy|publish|up)\b/i, nome: 'deploy' },
  { padrao: /\bgh\s+(release|repo\s+create|pr\s+create|gist\s+create)\b/i, nome: 'publicar no GitHub' },
  { padrao: /\b(scp|rsync)\b[^\n]*\b[\w.-]+@[\w.-]+:/i, nome: 'copiar para servidor' },
  { padrao: /\bssh\s+[\w.-]+@/i, nome: 'ssh em servidor' },
  { padrao: /\bcurl\b(?![^\n]*\bhttps?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])[:/\s'"])[^\n]*(-X\s*(POST|PUT|DELETE)|--data|-d\s|-F\s|--upload-file)/i, nome: 'enviar dados pela internet' },
  { padrao: /graph\.facebook\.com|\bads_management\b|\/act_\d+\/(campaigns|adsets|ads)\b/i, nome: 'mexer na Meta' },
];

/** Comandos de publicação na gravação da rodada (só os que o bot rodou: Bash ou comando do Codex). */
export function comandosDePublicacao(t: Pick<Transcricao, 'ferramentas'>): string[] {
  const achados: string[] = [];
  for (const f of t.ferramentas) {
    if (!/^(bash|comando)$/i.test(f.nome)) continue;
    for (const p of PUBLICACAO) if (p.padrao.test(f.alvo)) achados.push(`${p.nome} (${corta(f.alvo, 80)})`);
  }
  return [...new Set(achados)];
}
