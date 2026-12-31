// O que o bot principal sabe do próprio DarkLune antes de começar: o que existe, onde fica e como está agora. Sem isto ele
// dizia que "não existe esse mecanismo" para coisas que o programa já fazia (26/12), e o dono tinha que explicar o básico.

import type { Bot } from '../bots/registry.ts';

export interface EstadoAgora {
  bots: Pick<Bot, 'nome' | 'titulo'>[];
  contatos?: Pick<Bot, 'nome' | 'titulo'>[];
  /** Quem trabalha agora, com o que faz. */
  trabalhando: { bot: string; pedido: string }[];
  /** Quem está na ligação de voz aberta; null = sem ligação. */
  ligacao: string[] | null;
  inicioLigacao?: number | undefined;
  esperandoSim: number;
  rotinasLigadas: number;
  /** "Claude (pro)", "ChatGPT (team)"... */
  contas: string[];
  limites?: { ia: string; ate: number | null }[];
  esperando?: string[];
  /** Mexe no próprio código neste computador? */
  codigo: boolean;
}

export function tempoDeLigacao(inicio?: number): string {
  if (inicio === undefined) return '';
  const s = Math.max(0, Math.floor((Date.now() - inicio) / 1000));
  const hora = new Date(inicio).toLocaleTimeString('pt-BR');
  return `, começou às ${hora}, há ${s >= 3600 ? Math.floor(s / 3600) + ' h ' : ''}${Math.floor(s / 60) % 60} min ${s % 60} s`;
}

const O_QUE_EXISTE = `- Conversas: uma com cada bot, grupos com vários, fio em cada mensagem, anexos. Voz: ligação ao vivo com um ou vários bots, cada um com a voz dele.
- Trabalho: quadro de Tarefas, Rotinas no horário, vigias de página, prazos, Garimpo de ofertas que já vendem.
- Coisas prontas: Documentos, Arquivos dos bots, apps com endereço próprio, painéis que se atualizam.
- Time: ficha de cada bot, habilidades, ferramentas e apps conectados, navegador de cada bot, e-mail, anotador do Google Meet.
- Dono: Início, avisos, aprovações, Gasto, e Ajustes (contas do Claude e do ChatGPT, modelos, vozes, cofre, celular, pessoas).`;

// O relógio pertence ao pedido. O chat compara as instruções inteiras para reaproveitar o fio.
export function dadosComHora(dados?: string): string {
  const agora = new Date().toLocaleString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return [dados, 'Agora, ' + agora + '.'].filter(Boolean).join('\n\n');
}

export function mapaDoPrograma(e: EstadoAgora): string {
  const curto = (t: string, n: number) => { const x = t.replace(/\s+/g, ' ').trim(); return x.length > n ? `${x.slice(0, n - 1)}…` : x; };
  // A lista de contatos já leva os cargos inteiros. Preserve títulos diferentes (apelidos).
  const outros = e.bots.filter(b => !e.contatos?.some(c => c.nome === b.nome && c.titulo === b.titulo));
  return [
    O_QUE_EXISTE,
    `- Time (${e.bots.length}): ${outros.length < e.bots.length ? 'ver contatos. Também: ' : ''}${outros.map((b) => `${b.nome} (${curto(b.titulo, 60)})`).join('; ')}.`,
    `- Trabalhando: ${e.trabalhando.length ? e.trabalhando.map((x) => `${x.bot} em "${curto(x.pedido, 80)}"`).join('; ') : 'ninguém'}.`,
    `- Ligação de voz: ${e.ligacao ? `aberta, com ${e.ligacao.join(', ')}${tempoDeLigacao(e.inicioLigacao)}` : 'nenhuma aberta'}.`,
    `- Esperando o sim do Joel: ${e.esperandoSim || 'nada'}. Rotinas ligadas: ${e.rotinasLigadas || 'nenhuma'}. Contas ligadas: ${e.contas.join(', ') || 'só a deste computador'}.`,
    ...(e.limites ?? []).map(({ ia, ate }) => {
      const nome = ia === 'claude' ? 'Claude' : 'ChatGPT';
      const estado = ate ? `no limite até ${new Date(ate).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : e.contas.some((c) => c.startsWith(nome)) ? 'com limite' : 'desligada';
      return `- ${nome}: ${estado}.`;
    }),
    e.esperando?.length ? `- Esperando limite: ${e.esperando.join(', ')}. Não repasse esses pedidos.` : '',
    e.codigo ? '- O código do DarkLune está ao seu alcance (obra_comecar na conversa, codigo_copiar na via manual): o que o programa ainda não faz, você pode fazer passar a existir.' : '',
  ].filter(Boolean).join('\n');
}
