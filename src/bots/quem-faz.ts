// Quem faz cada tipo de trabalho, sem ninguém precisar escolher: página de vendas, imagem, PDF e produto vão para o Codex (ChatGPT);
// pesquisa, oferta e modelar oferta, para o Claude; pensar, qualquer um. Só vale para bot com "motor: auto".

import type { Bot, Motor } from './registry.ts';

export const TIPOS_DE_TRABALHO = ['pagina', 'imagem', 'pdf', 'produto', 'pesquisa', 'oferta'] as const;
export type TipoDeTrabalho = (typeof TIPOS_DE_TRABALHO)[number];
export const DONO_DO_TIPO: Record<TipoDeTrabalho, Motor> = { pagina: 'codex', imagem: 'codex', pdf: 'codex', produto: 'codex', pesquisa: 'claude', oferta: 'claude' };
export const NOME_DA_IA: Record<Motor, string> = { claude: 'Claude', codex: 'ChatGPT' };
export const outra = (m: Motor): Motor => (m === 'claude' ? 'codex' : 'claude');

const FAZER = '(?:cri[ae]\\w*|fa[zç]\\w*|ger[ae]\\w*|mont[ae]\\w*|desenh\\w*|produz\\w*|refa[zç]\\w*|quero|preciso|manda|transform\\w*|vir[ae]\\w*|entreg\\w*|exporta\\w*)';
/** "cria uma imagem", "faz a capa": o verbo perto, antes da coisa. "Analisa esta imagem" não é criar. */
const criar = (coisa: string) => new RegExp(`\\b${FAZER}\\b[^.!?\\n]{0,90}?\\b(?:${coisa})\\b`, 'i');
const REGRAS: [TipoDeTrabalho, RegExp][] = [
  ['pesquisa', /\b(pesquis\w*|investig\w*|descubr\w*|descobr\w*|levant[ae]\w*|mape[ia]\w*|concorr\w*|tend[êe]ncias?|compar[ae]\w*|garimp\w*|ach[ae] (?:algo|ofertas?|produtos?|canais|v[íi]deos?))\b/i],
  ['oferta', /\b(modela\w*|ofertas?|headlines?|promessas?|copy|copies|ganchos?|[âa]ngulos?|funil|quiz|textos? d[ae] p[áa]gina)\b/i],
  ['pagina', criar('p[áa]ginas?(?! \\d)|landing(?:[ -]?pages?)?|sites?|telas?')],
  ['imagem', criar('imagens?|imagem|fotos?|capas?|banners?|thumb\\w*|miniaturas?|logos?|logotipos?|ilustra\\w+|artes?|mockups?|criativos? est[áa]tic\\w+')],
  ['pdf', criar('pdfs?|e-?books?|apostilas?|slides?|apresenta[çc][ãa]o|workbooks?|docx?')],
  ['produto', criar('produtos?|infoprodutos?|mini-?cursos?|cursos?|planilhas?|checklists?|templates?')],
];
/** Os tipos de trabalho que o pedido tem. Vazio = conversa, ou algo que qualquer uma faz bem. */
export function tiposDoTrabalho(texto: string): TipoDeTrabalho[] {
  const t = texto.replace(/https?:\/\/\S+/g, ' ').slice(0, 6000);
  return REGRAS.filter(([, re]) => re.test(t)).map(([tipo]) => tipo);
}

export type Contas = Record<Motor, boolean>;
export interface Escolha {
  motor: Motor;
  tipos: TipoDeTrabalho[];
  /** O que vai junto do pedido, para o bot saber o que falta. */
  recado: string | null;
}

/**
 * Escolhe a IA deste pedido. Com partes dos dois tipos, começa pelo Claude (pesquisa e oferta vêm antes de produzir) e a
 * parte do outro é pedida no meio, pela ferramenta parte_com. Sem tipo nenhum, segue com a que já vinha na conversa.
 */
export function escolherIA(bot: Pick<Bot, 'titulo' | 'motor'>, pedido: string, contas: Contas, daSessao?: Motor | null): Escolha {
  const tipos = tiposDoTrabalho(pedido);
  const donos = new Set(tipos.map((t) => DONO_DO_TIPO[t]));
  const base = (): Motor => { const d = tiposDoTrabalho(`faz ${bot.titulo}`); return d.length ? DONO_DO_TIPO[d[0]!] : 'claude'; };
  // Bot cujo cargo é fazer página ou imagem começa por ela: o texto da oferta já chega pronto de outro.
  const cargo = tiposDoTrabalho(`faz ${bot.titulo}`)[0];
  const quer: Motor = (cargo === 'pagina' || cargo === 'imagem') && tipos.includes(cargo) ? DONO_DO_TIPO[cargo] : donos.has('claude') ? 'claude' : donos.has('codex') ? 'codex' : daSessao ?? base();
  const motor = contas[quer] || !contas[outra(quer)] ? quer : outra(quer);
  const recado = tipos.includes('imagem') && !contas.codex
    ? 'O ChatGPT não está conectado neste computador e só ele cria imagem de verdade. Faça o resto do pedido, diga em uma frase que a imagem ficou faltando e que basta conectar o ChatGPT em Ajustes. Não finja a imagem com código, a não ser que ele aceite.'
    : null;
  return { motor, tipos, recado };
}
