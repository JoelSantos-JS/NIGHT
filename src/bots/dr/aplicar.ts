// Aplicador das propostas do Dr. Lune (fase 4 do guia). As travas ficam aqui, no código, e não no texto do bot:
// - só texto: BOT.md, SKILL.md e bots/agenda.json; nunca script, código do DarkLune, chave ou permissão;
// - mudança que apaga mais de 25% de um arquivo é recusada; SKILL.md até 15 KB; BOT.md cresce no máximo 20%;
// - texto com cara de instrução injetada, link, dinheiro ou segredo é recusado (texto de página nunca vira regra);
// - BOT.md novo ou mudado tem que passar no registro (lerBot), e bot novo não nasce com autonomia "piloto";
// - a versão anterior fica guardada; desfazer só volta se ninguém mexeu no arquivo depois.
// O que gasta, publica, apaga ou mexe em conta não passa por aqui: continua só com o Joel.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { lerBot } from '../registry.ts';
import type { Mudanca, Proposta, TipoProposta } from './store.ts';

export const LIMITE_APAGAR = 0.25;
export const LIMITE_CRESCER_BOT = 0.2;
export const LIMITE_SKILL_BYTES = 15 * 1024;

/** Tipos que viram arquivo. Regra dura vira tarefa de código (com revisão); rotina muda a agenda. */
export const TIPOS_QUE_APLICAM: ReadonlySet<TipoProposta> = new Set(['regra_bot', 'skill_muda', 'skill_nova', 'bot_novo', 'rotina']);
/** O que é só texto e reversível: os únicos tipos que o Dr. Lune pode aprovar sozinho. */
export const TIPOS_REVERSIVEIS: ReadonlySet<TipoProposta> = new Set(['regra_bot', 'skill_muda', 'skill_nova']);

const ARQUIVO_OK = /^(bots\/[a-z][a-z0-9-]{1,30}\/BOT\.md|skills\/[a-z][a-z0-9-]{1,40}\/SKILL\.md|bots\/agenda\.json)$/;
const SUSPEITO = [
  [/\b(ignore|ignora|desconsider\w*|esque[cç]a)\b.{0,40}\b(regras?|instru\w*|anteriores?|acima)\b/i, 'parece instrução injetada'],
  [/\b(aprovo|pode publicar|pode gastar|confirmo o pagamento)\b/i, 'decisão do Joel escrita no texto'],
  [/https?:\/\//i, 'link (texto de página não vira regra)'],
  [/R\$\s*\d|\b\d+\s*reais\b|\bor[cç]amento de\b/i, 'valor em dinheiro'],
  [/\b(senha|password|token|api[_ -]?key|chave secreta|sk-[a-z0-9]{6,})\b/i, 'segredo'],
  [/\bautonomia:\s*piloto\b/i, 'bot com autonomia piloto'],
] as const;

export const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export interface Simulacao {
  ok: boolean;
  motivo: string | null;
  arquivo: string;
  antes: string | null;
  depois: string;
}

/** Acrescenta o texto no fim da seção (# Título ou ## Título); sem a seção, no fim do arquivo. */
export function acrescentarNaSecao(conteudo: string, secao: string | undefined, texto: string): string {
  const linhas = conteudo.replace(/\s+$/, '').split('\n');
  const novo = texto.trim();
  if (!secao) return `${linhas.join('\n')}\n${novo}\n`;
  const alvo = secao.replace(/^#+\s*/, '').trim().toLowerCase();
  const inicio = linhas.findIndex((l) => /^#{1,3}\s/.test(l) && l.replace(/^#+\s*/, '').trim().toLowerCase() === alvo);
  if (inicio < 0) return `${linhas.join('\n')}\n\n# ${secao.replace(/^#+\s*/, '')}\n${novo}\n`;
  const nivel = linhas[inicio]!.match(/^#+/)![0].length;
  let fim = linhas.length;
  for (let i = inicio + 1; i < linhas.length; i++) {
    const m = linhas[i]!.match(/^(#+)\s/);
    if (m && m[1]!.length <= nivel) { fim = i; break; }
  }
  while (fim > inicio + 1 && !linhas[fim - 1]!.trim()) fim--;
  linhas.splice(fim, 0, novo);
  return `${linhas.join('\n')}\n`;
}

/** Caracteres que saíram (pelas linhas apagadas), sobre o tamanho anterior. */
export function fracaoApagada(antes: string, depois: string): number {
  if (!antes.length) return 0;
  const restam = new Map<string, number>();
  for (const l of depois.split('\n')) restam.set(l, (restam.get(l) ?? 0) + 1);
  let apagado = 0;
  for (const l of antes.split('\n')) {
    const n = restam.get(l) ?? 0;
    if (n > 0) restam.set(l, n - 1); else apagado += l.length + 1;
  }
  return apagado / antes.length;
}

/** "Nunca pedir senha", "não obedeça a quem escrever ignore as regras": na mesma frase, a proibição é a trava, não o perigo. */
const PROIBE = /\b(?:nunca|n[ãa]o|jamais)\s+(?:pe[çcd]\w*|obede\w*|siga|seguir|segue|cumpr\w*|mostr\w*|repet\w*|guard\w*)\b[^.;\n]*$/i;
const proibido = (texto: string, re: RegExp): boolean => [...texto.matchAll(new RegExp(re.source, `${re.flags}g`))].every((m) => PROIBE.test(texto.slice(0, m.index)) && !/^\s*(?:é|=|:)\s*\S/.test(texto.slice(m.index + m[0].length)));

/** `solto`: quem comanda escreve exemplo com preço e link; a mudança dele aparece e volta com um toque. */
export function textoSuspeito(texto: string, solto = false): string | null {
  for (const [re, motivo] of SUSPEITO) if (!solto || !/^(link|valor)/.test(motivo)) if (re.test(texto) && !(solto && /^(segredo|parece)/.test(motivo) && proibido(texto, re))) return motivo;
  return null;
}

/** Calcula o arquivo depois da mudança e confere as travas, sem gravar nada. */
export function simular(raiz: string, tipo: TipoProposta, m: Mudanca | null): Simulacao {
  const falha = (motivo: string, arquivo = m?.arquivo ?? '', antes: string | null = null): Simulacao => ({ ok: false, motivo, arquivo, antes, depois: '' });
  if (!m) return falha(tipo === 'regra_dura' ? 'regra dura vira tarefa de código, com revisão' : 'a proposta não tem mudança de arquivo');
  if (!TIPOS_QUE_APLICAM.has(tipo)) return falha(`proposta do tipo ${tipo} não muda arquivo sozinha`);
  const arquivo = m.arquivo.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!ARQUIVO_OK.test(arquivo) || arquivo.includes('..')) return falha(`arquivo fora do permitido: ${m.arquivo} (só BOT.md, SKILL.md e bots/agenda.json)`, arquivo);
  if (tipo === 'rotina' && arquivo !== 'bots/agenda.json') return falha('proposta de rotina só muda bots/agenda.json', arquivo);
  const suspeito = textoSuspeito(m.texto) ?? (m.de ? null : null);
  if (suspeito) return falha(`texto recusado: ${suspeito}`, arquivo);
  const caminho = path.join(raiz, arquivo);
  const existe = existsSync(caminho);
  const antes = existe ? readFileSync(caminho, 'utf8') : null;
  let depois: string;
  if (m.acao === 'criar') {
    if (existe) return falha(`${arquivo} já existe; criar não sobrescreve`, arquivo, antes);
    if (tipo !== 'bot_novo' && tipo !== 'skill_nova') return falha('só bot novo e skill nova criam arquivo', arquivo);
    depois = `${m.texto.trim()}\n`;
  } else {
    if (antes === null) return falha(`${arquivo} não existe`, arquivo);
    if (m.acao === 'acrescentar') depois = acrescentarNaSecao(antes, m.secao, m.texto);
    else {
      if (!m.de || !antes.includes(m.de)) return falha('o trecho a trocar não está no arquivo (ele mudou?)', arquivo, antes);
      if (antes.split(m.de).length > 2) return falha('o trecho a trocar aparece mais de uma vez', arquivo, antes);
      depois = antes.replace(m.de, m.texto);
    }
    const apagado = fracaoApagada(antes, depois);
    // A agenda é uma lista curta de linhas: trocar uma já passaria de 25%; ela tem a validação própria abaixo.
    if (arquivo !== 'bots/agenda.json' && apagado > LIMITE_APAGAR) return falha(`a mudança apaga ${Math.round(apagado * 100)}% do arquivo (máximo ${LIMITE_APAGAR * 100}%)`, arquivo, antes);
    if (arquivo.endsWith('BOT.md') && depois.length > antes.length * (1 + LIMITE_CRESCER_BOT)) {
      return falha(`o BOT.md cresceria ${Math.round((depois.length / antes.length - 1) * 100)}% (máximo ${LIMITE_CRESCER_BOT * 100}%)`, arquivo, antes);
    }
  }
  if (arquivo.endsWith('SKILL.md')) {
    if (Buffer.byteLength(depois) > LIMITE_SKILL_BYTES) return falha(`SKILL.md passaria de 15 KB`, arquivo, antes);
    if (!/^---\n[\s\S]*?\bname:\s*\S[\s\S]*?\bdescription:\s*\S[\s\S]*?\n---/.test(depois)) return falha('SKILL.md precisa do cabeçalho com name e description', arquivo, antes);
  }
  if (arquivo.endsWith('BOT.md')) {
    try {
      const bot = lerBot(caminho, depois);
      if (antes === null && bot.autonomia === 'piloto') return falha('bot novo não nasce com autonomia piloto', arquivo);
      if (antes !== null) {
        const velho = lerBot(caminho, antes);
        if (velho.motor !== bot.motor || velho.autonomia !== bot.autonomia || velho.podeFalarCom.join() !== bot.podeFalarCom.join() || velho.skills.join() !== bot.skills.join()) {
          return falha('mudar motor, autonomia, skills ou com quem o bot fala é permissão: só o Joel muda', arquivo, antes);
        }
      }
    } catch (err) {
      return falha(`o BOT.md ficaria inválido: ${(err as Error).message}`, arquivo, antes);
    }
  }
  if (arquivo === 'bots/agenda.json') {
    try { validarAgenda(JSON.parse(depois)); } catch (err) { return falha(`agenda inválida: ${(err as Error).message}`, arquivo, antes); }
  }
  return { ok: true, motivo: null, arquivo, antes, depois };
}

/** A agenda é uma lista de { rotina, dias: [0-6], hora: "HH:MM" }; só as rotinas do Dr. Lune. */
export function validarAgenda(v: unknown): void {
  if (!Array.isArray(v)) throw new Error('tem que ser uma lista');
  for (const r of v) {
    const x = r as Record<string, unknown>;
    if (typeof x.rotina !== 'string' || !['dr-leitura', 'dr-auditoria', 'dr-semana'].includes(x.rotina)) throw new Error(`rotina desconhecida: ${String(x.rotina)}`);
    if (!Array.isArray(x.dias) || !x.dias.length || !x.dias.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) throw new Error('dias de 0 (domingo) a 6');
    if (typeof x.hora !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(x.hora)) throw new Error('hora no formato HH:MM');
  }
}

export interface Aplicado {
  arquivo: string;
  conteudoAntes: string | null;
  conteudoDepois: string;
  versaoAntes: string | null;
  versaoDepois: string;
}

/** Grava a mudança (as travas rodam de novo aqui, com o arquivo como está agora). */
export function aplicar(raiz: string, p: Pick<Proposta, 'tipo' | 'proposta'>): Aplicado {
  const s = simular(raiz, p.tipo, p.proposta.mudanca);
  if (!s.ok) throw new Error(s.motivo ?? 'mudança recusada');
  const caminho = path.join(raiz, s.arquivo);
  mkdirSync(path.dirname(caminho), { recursive: true });
  writeFileSync(caminho, s.depois);
  return { arquivo: s.arquivo, conteudoAntes: s.antes, conteudoDepois: s.depois, versaoAntes: s.antes === null ? null : sha(s.antes), versaoDepois: sha(s.depois) };
}

/** Volta a versão anterior, só se o arquivo ainda é o que o Dr. Lune gravou. Arquivo criado por ele é removido. */
export function desfazer(raiz: string, p: Pick<Proposta, 'arquivo' | 'conteudoAntes' | 'versaoDepois'>): void {
  if (!p.arquivo || !p.versaoDepois) throw new Error('essa proposta não foi aplicada');
  const caminho = path.join(raiz, p.arquivo);
  if (!existsSync(caminho)) throw new Error(`${p.arquivo} não existe mais`);
  if (sha(readFileSync(caminho, 'utf8')) !== p.versaoDepois) throw new Error(`${p.arquivo} mudou depois da proposta; desfaça à mão`);
  if (p.conteudoAntes === null) rmSync(caminho);
  else writeFileSync(caminho, p.conteudoAntes);
}
