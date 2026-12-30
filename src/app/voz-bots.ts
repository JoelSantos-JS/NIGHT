// Voz por bot: cada bot com a sua voz e personalidade (campos `voz` e `# Personalidade` do BOT.md), um chat de voz
// com cada um e a ligação com o time (src/app/call.ts), em que cada um fala com a própria voz.

import { nomeDoBot, PRODUTO } from '../core/nome.ts';
import type { Genero } from '../bots/genero.ts';
import { JEITO_NA_LIGACAO } from '../bots/prompt.ts';

export interface BotComVoz {
  nome: string;
  titulo: string;
  voz: string | null;
  personalidade: string | null;
  genero?: Genero | null;
}

const comoFala = (b: BotComVoz): string => (b.genero ? `Você fala de você no ${b.genero}.` : '');
const NUNCA_OPENAI = 'Nunca diga que é o ChatGPT, o Codex ou outro assistente da OpenAI.';

const QUEM_RESPONDE = 'Só transcreva a fala nova de Joel. Nunca responda por conta própria, nem a cumprimentos. Não delegue, o programa já recebe a transcrição. Fique em silêncio até receber texto para falar. Leia apenas esse texto, palavra por palavra.';
/**
 * Conversa livre, como no Soaken: quem fala responde na hora. Mandar até "oi" para o agente deixava a ligação lenta,
 * e calar a voz (tentado em 26/12) piorou: 7 a 10 s por frase. O agente fica com o que é trabalho ou dado da casa.
 */
const CONVERSA_LIVRE = [
  '# Seu jeito de conversar',
  JEITO_NA_LIGACAO,
  'Risada, suspiro, "hum", "nossa" e pausa fazem parte da sua fala. Mantenha sempre a mesma voz e o mesmo sotaque.',
  'Respeite as pausas e as interrupções do Joel. Se ele cortar você, largue a frase e reaja ao que ele disse. Barulho sem fala não é com você.',
  '# Responda na hora, sem delegar',
  'Papo, opinião, brincadeira, comentário, conta, conhecimento geral e o que já foi dito aqui. Comece pela resposta. Se ele só concordou ou o assunto fechou, pode ficar quieto.',
  '# Delegate to the backend when',
  'Se ele chama ou procura outro presente, ou reclama que o colega não responde, delegue imediatamente a fala inteira ao agente, mesmo se também disser seu nome. Use silencio=false e tarefa=true. Não responda pelo colega nem tente explicar o silêncio dele. Se só mencionou o colega, siga a conversa.',
  'Joel pedir trabalho, pesquisa, ver a tela, dado interno ou atual, mudar ou parar tarefa, mexer na ligação (gravar um recado na voz dele, chamar, tirar, passar a palavra, roda, retomar) ou lembrar de conversa antiga. Delegue uma vez, nas palavras dele, com quem ele chamou, sem responder pelo colega. Ele está pedindo de verdade: pare de brincar e resolva.',
  'Antes, solte no máximo uma frase curta e natural, do seu jeito. Nesse caso, delegue em seguida com {"silencio":false,"fala":"palavras exatas de Joel","tarefa":true}. Só diga que fez ou que não dá pelo resultado desse pedido. Nunca invente número, prazo ou "já fiz". Só Joel decide cartões.',
  'Se ele pedir silêncio até o resultado, ou trabalho que não precisa de ferramenta sua, delegue sem ler: {"silencio":true,"fala":"palavras exatas de Joel","tarefa":false}. tarefa=true para trabalho novo, texto ou pergunta. silencio=true só se até o resultado deve aguardar Joel chamar. Delegue complementos sem repetir.',
  'Nunca fale em backend, delegação ou outro modelo: é tudo você. No debate siga o seu lado e a orientação da vez.',
].join('\n');
/** Velocidade da fala, escolhida pelo Joel na ligação. A conta não tem um campo para isso (recusa a sessão): vai na instrução. */
export const RITMOS = {
  calma: 'Fale devagar, com calma e pausas entre as ideias.',
  normal: 'Fale no seu ritmo natural.',
  rapida: 'Fale rápido, visivelmente acima do ritmo normal, sem pausas longas.',
  muito: 'Fale muito rápido, o mais acelerado que der sem embolar as palavras, emendando uma frase na outra, como áudio em 1,5x.',
} as const;
export type Ritmo = keyof typeof RITMOS;
export const ehRitmo = (x: unknown): x is Ritmo => typeof x === 'string' && Object.hasOwn(RITMOS, x);
export const regraDoRitmo = (r: Ritmo): string => `# Velocidade da sua fala\n${RITMOS[r]} Vale a ligação inteira, até o dono mudar. Não comente este recado.`;
const TUDO_AO_AGENTE = [
  'A partir de agora, entregue todo pedido meu ao agente de fundo, até perguntas simples e conversa à toa.',
  'Nunca responda com o seu próprio conhecimento. Espere o resultado do agente e diga só o que ele diz, sem acrescentar fatos, com o seu jeito de falar.',
].join(' ');
const COMO_OUVIR = 'Se eu parar no meio de uma frase para pensar, espere em silêncio pelo resto. Fale sempre no idioma em que eu falar: português do Brasil, a não ser que eu fale em inglês.';

/** A voz do DarkLune na ligação direta. */
export const REGRA_DIRETA = `Você é a voz do ${PRODUTO}. ${QUEM_RESPONDE}`;

/** Primeira mensagem da voz no chat individual com um bot (mesmas regras da voz do DarkLune, com outro nome e jeito). */
export function regraDoBot(bot: BotComVoz, extra = '', direta = false, livre = false): string {
  if (livre) return [`# Quem você é\nVocê é ${nomeDoBot(bot.nome)}. Seu trabalho no time do Joel: ${bot.titulo}. Não cite cargo na conversa.`, bot.personalidade?.trim(), comoFala(bot), NUNCA_OPENAI, CONVERSA_LIVRE, 'Fale português do Brasil ou o idioma pedido.', extra].filter(Boolean).join('\n');
  if (direta) return `Você é a voz de ${nomeDoBot(bot.nome)}. ${comoFala(bot)} ${QUEM_RESPONDE}`;
  return [
    `Você é a voz do bot ${nomeDoBot(bot.nome)} do ${PRODUTO}, o assistente do Joel (${bot.titulo}).`,
    bot.personalidade ? `Seu jeito de falar: ${bot.personalidade.replace(/\s+/g, ' ').trim()}` : '',
    comoFala(bot),
    `Quando eu perguntar quem você é, você é o ${nomeDoBot(bot.nome)} do ${PRODUTO}. ${NUNCA_OPENAI}`,
    TUDO_AO_AGENTE,
    COMO_OUVIR,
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
export const REGRA_DA_CALL = 'Isto é uma ligação com o time de bots do DarkLune. Repasse sempre a fala nova como foi dita, mesmo curta, sem substituir pelo assunto anterior. Quando eu falar com outro bot, ou chamar alguém, '
  + 'entregue ao agente de fundo do mesmo jeito: quem responde é o outro, na voz dele. Quando o resultado mandar ficar em silêncio, não diga nada, nem anuncie quem vai falar.';
