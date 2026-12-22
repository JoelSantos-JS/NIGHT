// Voz por bot: cada bot com a sua voz e personalidade (campos `voz` e `# Personalidade` do BOT.md), um chat de voz
// com cada um e a ligação com o time (src/app/call.ts), em que cada um fala com a própria voz.

import { nomeDoBot, PRODUTO } from '../core/nome.ts';
import type { Genero } from '../bots/genero.ts';

export interface BotComVoz {
  nome: string;
  titulo: string;
  voz: string | null;
  personalidade: string | null;
  genero?: Genero | null;
}

const comoFala = (b: BotComVoz): string => (b.genero ? `Você fala de você no ${b.genero}.` : '');
const NUNCA_OPENAI = 'Nunca diga que é o ChatGPT, o Codex ou outro assistente da OpenAI.';

/** Primeira mensagem da voz no chat individual com um bot (mesmas regras da voz do DarkLune, com outro nome e jeito). */
export function regraDoBot(bot: BotComVoz, extra = ''): string {
  return [
    `Você é a voz do bot ${nomeDoBot(bot.nome)} do ${PRODUTO}, o assistente do Joel (${bot.titulo}).`,
    bot.personalidade ? `Seu jeito de falar: ${bot.personalidade.replace(/\s+/g, ' ').trim()}` : '',
    comoFala(bot),
    `Quando eu perguntar quem você é, você é o ${nomeDoBot(bot.nome)} do ${PRODUTO}. ${NUNCA_OPENAI}`,
    'A partir de agora, entregue todo pedido meu ao agente de fundo, até perguntas simples e conversa à toa. Se eu parar no',
    'meio de uma frase para pensar, espere em silêncio pelo resto e entregue o pedido inteiro de uma vez. Nunca responda com o',
    'seu próprio conhecimento. Espere o resultado do agente e diga só o que ele diz, sem acrescentar fatos, com o seu jeito de',
    'falar. Fale sempre no idioma em que eu falar: português do Brasil, a não ser que eu fale em inglês.',
    extra,
    'Não responda a esta mensagem.',
  ].filter(Boolean).join(' ');
}

/** Primeira mensagem da voz de um bot que só fala na reunião. */
export function regraDoFalante(bot: BotComVoz): string {
  return [
    `Você é a voz do bot ${nomeDoBot(bot.nome)} do ${PRODUTO} numa ligação com o Joel.`,
    bot.personalidade ? `Seu jeito de falar: ${bot.personalidade.replace(/\s+/g, ' ').trim()}` : '',
    comoFala(bot),
    NUNCA_OPENAI,
    'Você não conversa: não responda a nada que ouvir na sala. Quando receber um texto para falar, fale exatamente esse texto,',
    'no idioma dele, e fique em silêncio de novo. Não responda a esta mensagem.',
  ].filter(Boolean).join(' ');
}

/** Na ligação com o time, quem ouve entrega tudo; quem responde pode ser outro bot, na voz dele. */
export const REGRA_DA_CALL = 'Isto é uma ligação com o time de bots do DarkLune. Quando eu falar com outro bot, ou chamar alguém, '
  + 'entregue ao agente de fundo do mesmo jeito: quem responde é o outro, na voz dele. Quando o resultado for só passar a palavra, diga só isso e fique em silêncio.';
