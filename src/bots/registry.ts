// Registro dos bots (fase 1 do guia): cada bot é um bots/<nome>/BOT.md com cabeçalho e cinco seções.
// O cabeçalho é um YAML pequeno (chave: valor e listas [a, b]); sem dependência, e o que não for esse formato
// é recusado com a linha e o motivo, para o Joel consertar o arquivo em vez de o bot rodar torto.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { lerSaida } from './regras.ts';
import { lerRotinas } from './rotinas.ts';
import { pastaDaSkill, type OrigemSkills } from './skills.ts';

export const MOTORES = ['claude', 'codex'] as const;
export type Motor = (typeof MOTORES)[number];

/** investigar = só lê; rascunho = escreve só na pasta dele; piloto = pode mais (definido por bot nas fases seguintes). */
export const AUTONOMIAS = ['investigar', 'rascunho', 'piloto'] as const;
export type Autonomia = (typeof AUTONOMIAS)[number];

/** As seções que todo BOT.md tem: é com elas que o prompt e a conferência trabalham. */
export const SECOES = ['Papel', 'Entradas', 'Saída', 'Pronto quando', 'Nunca'] as const;
export type Secao = (typeof SECOES)[number];
/**
 * Seções opcionais: a ficha de cargo (o que faz sem perguntar e o que volta para o Joel) e a personalidade (o jeito de
 * falar, no texto e na voz). "# Rotinas" lista as rotinas do bot (src/bots/rotinas.ts); não vai no prompt.
 */
export const SECOES_OPCIONAIS = ['Pode', 'Pergunta antes', 'Personalidade', 'Rotinas'] as const;
export type SecaoOpcional = (typeof SECOES_OPCIONAIS)[number];

/**
 * Vozes da voz ao vivo da OpenAI (protocolo v3, pelo login do ChatGPT no Codex; conferidas em 22/12/2026 com o
 * thread/realtime/listVoices). As 9 primeiras existem desde o Codex 0.156. NIGHT_VOZES_EXTRA=a,b aceita vozes novas sem
 * mudar o código.
 */
export const VOZES = [
  'juniper', 'maple', 'spruce', 'ember', 'vale', 'breeze', 'arbor', 'sol', 'cove',
  'marin', 'aube', 'bubbie', 'haetsal', 'hanul', 'himari', 'leher', 'miko', 'neer', 'porto', 'rindo', 'rio', 'rivage',
  'selva', 'sonna', 'tinta', 'viola',
] as const;
/** Nomes do protocolo v2: o v3 recusa ("realtime voice `coral` is not supported for v3"). BOT.md antigo vira a voz nova. */
export const VOZES_ANTIGAS: Record<string, (typeof VOZES)[number]> = {
  alloy: 'spruce', ash: 'arbor', ballad: 'maple', coral: 'juniper', echo: 'ember', sage: 'vale', shimmer: 'breeze', verse: 'sol', cedar: 'cove',
};
export function vozesAceitas(extra = process.env.NIGHT_VOZES_EXTRA ?? ''): string[] {
  return [...VOZES, ...extra.split(',').map((v) => v.trim().toLowerCase()).filter((v) => /^[a-z][a-z0-9_-]{1,30}$/.test(v))];
}

export interface Bot {
  nome: string;
  titulo: string;
  motor: Motor;
  /** "motor: auto": a IA é escolhida a cada pedido, pelo tipo de trabalho (quem-faz.ts). */
  auto?: boolean;
  skills: string[];
  autonomia: Autonomia;
  podeFalarCom: string[];
  /** Rodada pedida por convidado: sem terminal nenhum (quem decide é o runner, nunca o BOT.md). */
  semTerminal?: boolean;
  pastaSaida: string;
  /** Voz no chat de voz e na reunião (uma de VOZES); null = a voz padrão do DarkLune. */
  voz: string | null;
  /** Modelo do motor (vazio = o padrão da conta) e o endereço de outra IA cadastrada em Ajustes (src/casa/provedores.ts). */
  modelo: string | null;
  provedor: string | null;
  /** Motor que assume quando o primeiro chega no limite. */
  reserva: Motor | null;
  /** Pode pesquisar na internet; tem navegador próprio. Os dois nascem desligados. */
  web: boolean;
  navegador: boolean;
  /** Pode montar bots e habilidades novos (cada um só existe depois do sim do Joel). */
  criaBots: boolean;
  /** O bot principal: fala com todos, cria e melhora os outros por conta própria. No máximo um. */
  comanda?: boolean;
  /** Ferramentas conectadas (src/casa/conectores.ts) que este bot pode usar. */
  conectores: string[];
  /** Tokens novos por mês; null = sem limite. */
  limiteMes: number | null;
  /** Cor do avatar (#rrggbb) e a letra ou emoji; null = calculados do nome. */
  cor: string | null;
  icone: string | null;
  /** Texto de cada seção, sem o título. */
  secoes: Record<Secao, string> & Partial<Record<SecaoOpcional, string>>;
  /** Corpo inteiro (depois do cabeçalho), como está no arquivo. */
  corpo: string;
  arquivo: string;
  /** sha256 do arquivo: muda quando o BOT.md muda (o Dr. Lune usa para saber qual versão rodou). */
  hash: string;
}

export class BotInvalido extends Error {
  constructor(readonly arquivo: string, motivo: string) {
    super(`${arquivo}: ${motivo}`);
  }
}

const NOME_RE = /^[a-z][a-z0-9-]{1,30}$/;

type Valor = string | string[];

/** Lê o cabeçalho entre as linhas "---". Comentário com # depois do valor é ignorado. */
export function lerCabecalho(texto: string, arquivo = 'BOT.md'): { campos: Record<string, Valor>; corpo: string } {
  const linhas = texto.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (linhas[0]?.trim() !== '---') throw new BotInvalido(arquivo, 'falta o cabeçalho: a primeira linha tem que ser ---');
  const fim = linhas.findIndex((l, i) => i > 0 && l.trim() === '---');
  if (fim < 0) throw new BotInvalido(arquivo, 'o cabeçalho não fecha: falta a segunda linha ---');
  const campos: Record<string, Valor> = {};
  for (let i = 1; i < fim; i++) {
    const linha = linhas[i]!.replace(/\s+#.*$/, '').trimEnd();
    if (!linha.trim() || linha.trim().startsWith('#')) continue;
    const m = /^([a-z_]+):\s*(.*)$/.exec(linha);
    if (!m) throw new BotInvalido(arquivo, `linha ${i + 1} do cabeçalho não é "chave: valor": ${linha.trim()}`);
    const chave = m[1]!;
    const bruto = m[2]!.trim();
    if (chave in campos) throw new BotInvalido(arquivo, `o campo "${chave}" aparece duas vezes`);
    if (bruto.startsWith('[')) {
      if (!bruto.endsWith(']')) throw new BotInvalido(arquivo, `a lista de "${chave}" não fecha com ]`);
      campos[chave] = bruto.slice(1, -1).split(',').map(tirarAspas).filter(Boolean);
    } else {
      campos[chave] = tirarAspas(bruto);
    }
  }
  return { campos, corpo: linhas.slice(fim + 1).join('\n').trim() };
}

const tirarAspas = (s: string): string => s.trim().replace(/^(['"])(.*)\1$/, '$2').trim();

/** Divide o corpo pelas seções "# Título". Texto antes da primeira seção é recusado: não teria lugar no prompt. */
export function lerSecoes(corpo: string, arquivo = 'BOT.md'): Record<Secao, string> & Partial<Record<SecaoOpcional, string>> {
  const achadas = new Map<string, string[]>();
  let atual: string[] | null = null;
  for (const linha of corpo.split(/\r?\n/)) {
    const titulo = /^#\s+(.+?)\s*$/.exec(linha)?.[1];
    if (titulo) {
      const secao = [...SECOES, ...SECOES_OPCIONAIS].find((s) => normalizar(s) === normalizar(titulo));
      if (!secao) throw new BotInvalido(arquivo, `seção desconhecida "# ${titulo}"; use: ${[...SECOES, ...SECOES_OPCIONAIS].join(', ')}`);
      if (achadas.has(secao)) throw new BotInvalido(arquivo, `a seção "# ${secao}" aparece duas vezes`);
      atual = [];
      achadas.set(secao, atual);
      continue;
    }
    if (atual) atual.push(linha);
    else if (linha.trim()) throw new BotInvalido(arquivo, 'há texto antes da primeira seção (# Papel)');
  }
  const secoes = {} as Record<Secao, string> & Partial<Record<SecaoOpcional, string>>;
  for (const s of SECOES) {
    const texto = achadas.get(s)?.join('\n').trim();
    // As travas gerais já valem para todos: "Nunca" só existe quando o dono proibiu algo a este bot.
    if (!texto && s !== 'Nunca') throw new BotInvalido(arquivo, `falta a seção "# ${s}" (ou ela está vazia)`);
    secoes[s] = texto ?? '';
  }
  for (const s of SECOES_OPCIONAIS) {
    const texto = achadas.get(s)?.join('\n').trim();
    if (texto) secoes[s] = texto;
  }
  return secoes;
}

const normalizar = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();

function texto(campos: Record<string, Valor>, chave: string, arquivo: string, obrigatorio: true): string;
function texto(campos: Record<string, Valor>, chave: string, arquivo: string, obrigatorio: false): string | null;
function texto(campos: Record<string, Valor>, chave: string, arquivo: string, obrigatorio: boolean): string | null {
  const v = campos[chave];
  if (v === undefined || v === '') {
    if (obrigatorio) throw new BotInvalido(arquivo, `falta o campo "${chave}" no cabeçalho`);
    return null;
  }
  if (Array.isArray(v)) throw new BotInvalido(arquivo, `o campo "${chave}" é texto, não lista`);
  return v;
}

function lista(campos: Record<string, Valor>, chave: string, arquivo: string): string[] {
  const v = campos[chave];
  if (v === undefined || v === '') return [];
  if (!Array.isArray(v)) throw new BotInvalido(arquivo, `o campo "${chave}" é uma lista: escreva [a, b]`);
  return v;
}

const CAMPOS = new Set(['comanda', 'nome', 'titulo', 'motor', 'skills', 'autonomia', 'pode_falar_com', 'pasta_saida', 'voz',
  'modelo', 'provedor', 'reserva', 'web', 'navegador', 'cria_bots', 'conectores', 'limite_mes', 'cor', 'icone']);

function simOuNao(campos: Record<string, Valor>, chave: string, arquivo: string): boolean {
  const v = texto(campos, chave, arquivo, false)?.toLowerCase() ?? 'nao';
  if (v === 'sim') return true;
  if (v === 'nao' || v === 'não') return false;
  throw new BotInvalido(arquivo, `o campo "${chave}" é sim ou nao`);
}

/** Lê e valida um BOT.md. A pasta do arquivo tem que ter o mesmo nome do bot. */
export function lerBot(arquivo: string, conteudo = readFileSync(arquivo, 'utf8')): Bot {
  const { campos, corpo } = lerCabecalho(conteudo, arquivo);
  for (const chave of Object.keys(campos)) {
    if (!CAMPOS.has(chave)) throw new BotInvalido(arquivo, `campo desconhecido "${chave}"; use: ${[...CAMPOS].join(', ')}`);
  }
  const nome = texto(campos, 'nome', arquivo, true);
  if (!NOME_RE.test(nome)) throw new BotInvalido(arquivo, `nome "${nome}" inválido: minúsculas, números e hífen, 2 a 31 letras`);
  const pasta = path.basename(path.dirname(arquivo));
  if (pasta !== nome) throw new BotInvalido(arquivo, `o nome "${nome}" tem que ser igual ao nome da pasta "${pasta}"`);
  const motor = texto(campos, 'motor', arquivo, true);
  if (motor !== 'auto' && !(MOTORES as readonly string[]).includes(motor)) throw new BotInvalido(arquivo, `motor "${motor}" inválido; use ${MOTORES.join(', ')} ou auto`);
  const autonomia = texto(campos, 'autonomia', arquivo, false) ?? 'rascunho';
  if (!(AUTONOMIAS as readonly string[]).includes(autonomia)) {
    throw new BotInvalido(arquivo, `autonomia "${autonomia}" inválida; use ${AUTONOMIAS.join(', ')}`);
  }
  const skills = lista(campos, 'skills', arquivo);
  for (const s of skills) if (!NOME_RE.test(s)) throw new BotInvalido(arquivo, `skill "${s}" com nome inválido`);
  const podeFalarCom = lista(campos, 'pode_falar_com', arquivo);
  for (const b of podeFalarCom) {
    if (!NOME_RE.test(b)) throw new BotInvalido(arquivo, `"${b}" em pode_falar_com não é nome de bot`);
    if (b === nome) throw new BotInvalido(arquivo, 'um bot não fala consigo mesmo em pode_falar_com');
  }
  const pastaSaida = texto(campos, 'pasta_saida', arquivo, false) ?? nome;
  if (!/^[a-z0-9][a-z0-9-]*$/.test(pastaSaida)) throw new BotInvalido(arquivo, `pasta_saida "${pastaSaida}" inválida: só minúsculas, números e hífen`);
  const escrita = texto(campos, 'voz', arquivo, false)?.toLowerCase() ?? null;
  const voz = escrita && Object.hasOwn(VOZES_ANTIGAS, escrita) ? VOZES_ANTIGAS[escrita]! : escrita;
  if (voz && !vozesAceitas().includes(voz)) throw new BotInvalido(arquivo, `voz "${voz}" não existe; use ${vozesAceitas().join(', ')}`);
  const modelo = texto(campos, 'modelo', arquivo, false);
  if (modelo && !/^[\w.:/@[\]-]{1,80}$/.test(modelo)) throw new BotInvalido(arquivo, `modelo "${modelo}" inválido`);
  const provedor = texto(campos, 'provedor', arquivo, false);
  if (provedor && !NOME_RE.test(provedor)) throw new BotInvalido(arquivo, `provedor "${provedor}" inválido`);
  if (provedor && motor !== 'claude') throw new BotInvalido(arquivo, 'provedor só funciona com motor: claude (é ele que fala com o endereço da outra IA)');
  const reserva = texto(campos, 'reserva', arquivo, false);
  if (reserva && !(MOTORES as readonly string[]).includes(reserva)) throw new BotInvalido(arquivo, `reserva "${reserva}" inválida; use ${MOTORES.join(' ou ')}`);
  const conectores = lista(campos, 'conectores', arquivo);
  for (const c of conectores) if (!NOME_RE.test(c)) throw new BotInvalido(arquivo, `conector "${c}" com nome inválido`);
  const limite = texto(campos, 'limite_mes', arquivo, false);
  if (limite && !/^[1-9]\d{0,11}$/.test(limite)) throw new BotInvalido(arquivo, `limite_mes "${limite}" inválido: número de tokens por mês`);
  // Um # depois de espaço é comentário no cabeçalho: a cor vai sem ele (cor: 2a7fb4).
  const cor = texto(campos, 'cor', arquivo, false)?.replace(/^#/, '') ?? null;
  if (cor && !/^[0-9a-f]{6}$/i.test(cor)) throw new BotInvalido(arquivo, `cor "${cor}" inválida: seis letras ou números, como 2a7fb4`);
  const icone = texto(campos, 'icone', arquivo, false);
  if (icone && [...icone].length > 4) throw new BotInvalido(arquivo, 'icone é uma letra ou um emoji');
  const secoes = lerSecoes(corpo, arquivo);
  if ((secoes.Personalidade?.length ?? 0) > 1200) throw new BotInvalido(arquivo, 'a seção "# Personalidade" passa de 1200 caracteres: ela vai em toda fala do bot');
  const rotinas = lerRotinas(nome, secoes.Rotinas);
  if (typeof rotinas === 'string') throw new BotInvalido(arquivo, rotinas);
  return {
    nome,
    titulo: texto(campos, 'titulo', arquivo, true),
    motor: motor === 'auto' ? 'claude' : motor as Motor,
    ...(motor === 'auto' ? { auto: true } : {}),
    ...(simOuNao(campos, 'comanda', arquivo) ? { comanda: true } : {}),
    skills,
    autonomia: autonomia as Autonomia,
    podeFalarCom,
    pastaSaida,
    voz,
    modelo,
    provedor,
    reserva: reserva as Motor | null,
    web: simOuNao(campos, 'web', arquivo),
    navegador: simOuNao(campos, 'navegador', arquivo),
    criaBots: simOuNao(campos, 'cria_bots', arquivo) || simOuNao(campos, 'comanda', arquivo),
    conectores,
    limiteMes: limite ? Number(limite) : null,
    cor: cor ? `#${cor.toLowerCase()}` : null,
    icone,
    secoes,
    corpo,
    arquivo,
    hash: createHash('sha256').update(conteudo).digest('hex'),
  };
}

export interface Registro {
  bots: Map<string, Bot>;
  /** Arquivos recusados, com o motivo: aparecem no painel em vez de derrubar o DarkLune. */
  erros: string[];
}

/**
 * Lê todos os bots/<nome>/BOT.md. Um arquivo com erro não derruba os outros. Depois confere o que só dá para
 * conferir com todos lidos: skill que não existe e "pode_falar_com" apontando para bot que não existe.
 */
export function carregarBots(pastaBots: string, pastaSkills?: OrigemSkills): Registro {
  const bots = new Map<string, Bot>();
  const erros: string[] = [];
  if (!existsSync(pastaBots)) return { bots, erros: [`a pasta ${pastaBots} não existe`] };
  for (const e of readdirSync(pastaBots, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!e.isDirectory()) continue;
    const arquivo = path.join(pastaBots, e.name, 'BOT.md');
    if (!existsSync(arquivo)) continue;
    try {
      const bot = lerBot(arquivo);
      // Esquema de entrega quebrado recusa o bot: rodar sem as regras duras seria pior que não rodar.
      lerSaida(path.dirname(arquivo));
      bots.set(bot.nome, bot);
    } catch (err) {
      erros.push((err as Error).message);
    }
  }
  for (const bot of [...bots.values()]) {
    const faltando = bot.podeFalarCom.filter((b) => !bots.has(b));
    const semSkill = pastaSkills ? bot.skills.filter((s) => !pastaDaSkill(pastaSkills, s)) : [];
    if (faltando.length || semSkill.length) {
      bots.delete(bot.nome);
      const partes = [
        ...(faltando.length ? [`pode_falar_com cita bot que não existe: ${faltando.join(', ')}`] : []),
        ...(semSkill.length ? [`skill sem SKILL.md em ${[pastaSkills].flat().join(' nem em ')}: ${semSkill.join(', ')}`] : []),
      ];
      erros.push(`${bot.arquivo}: ${partes.join('; ')}`);
    }
  }
  // O principal fala com todo mundo, sem lista para manter. Dois no comando seria nenhum.
  const chefes = [...bots.values()].filter((b) => b.comanda);
  for (const b of chefes.slice(1)) { bots.delete(b.nome); erros.push(`${b.arquivo}: já existe um bot no comando (${chefes[0]!.nome})`); }
  if (chefes[0]) bots.set(chefes[0].nome, { ...chefes[0], podeFalarCom: [...bots.keys()].filter((n) => n !== chefes[0]!.nome) });
  return { bots, erros };
}
