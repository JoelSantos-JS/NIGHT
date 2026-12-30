import { aguardar, regra } from '../aprendizado/ficha.ts';
import type { Bot } from './registry.ts';
import { emUmaLinha, numerosDe, type Meta } from './metas.ts';
import type { Agendada } from './rotinas.ts';
import type { BotRunner } from './runner.ts';

// Compare valores inteiros, inclusive sinal e casas decimais. "8" não prova "48" nem "8,50".
const numeros = (texto: string) => texto.match(/(?<!\d)[−-]?\d+(?:[.,]\d+)*%?/g) ?? [];

export async function escreverRelatorio(curta: BotRunner['curtaRotina'], bot: Bot, pedido: string,
  dados: string[] | string, iniciar: () => Promise<void>, fila?: Agendada, metas: Meta[] = [], rotina?: string, referencia = '') {
  const ficha = bot.secoes;
  const programa = typeof dados === 'string';
  const daMeta = programa ? metas.map(m => `${emUmaLinha(m)} · id ${m.id}`) : [];
  const texto = [
    'Só escreva ou decida com os dados abaixo. Sem agir. Copie os números exatamente como vieram. Se faltar algo, retorne {}. Responda {"resultado":"..."}. ' + regra,
    ...(programa ? ['Entregue o relatório no resultado, sem criar arquivo. Se precisar de ferramenta, retorne {}.',
      '# Saída\n' + ficha.Saída, '# Pronto quando\n' + ficha['Pronto quando'], '# Personalidade\n' + (ficha.Personalidade ?? '')] : []),
    ...(daMeta.length ? ['# Suas metas\n' + daMeta.join('\n') + '\nSe o número de uma meta está nos dados, acrescente ao JSON "metas":[{"id":"...","valor":0}]. Não está? Escreva "não lido", nunca estime.'] : []),
    ...(referencia ? ['Novidade primeiro. Se nada mudou, resultado SEM_NOVIDADE. O pedido prevalece.'] : []),
    JSON.stringify({ pedido, dados, anterior: referencia.slice(0, 80) || undefined }),
  ].join('\n');
  const sinal = AbortSignal.timeout(60_000);
  let resultado, lidas: unknown;
  try {
    ({ resultado, metas: lidas } = JSON.parse(await aguardar(curta(bot, texto, sinal, iniciar, fila, rotina), sinal)));
  } catch { /* a rodada normal ainda pode resolver */ }
  if (typeof resultado !== 'string' || !resultado.trim()) throw Error('Falha na resposta curta.');
  const lidos = new Set(numeros([pedido, ...(programa ? [dados] : dados), ...daMeta].join('\n')));
  if (numeros(resultado).some(n => !lidos.has(n))) throw Error('A resposta não passou na conferência.');
  const fatos = programa ? numerosDe(dados) : new Set<number>();
  const medidas = (Array.isArray(lidas) ? lidas : []).filter((m): m is { id: string; valor: number } => metas.some(x => x.id === m?.id) && fatos.has(m.valor))
    .map(({ id, valor }) => ({ id, valor }));
  return { texto: resultado.trim(), medidas };
}
