// O que o bot principal sabe do próprio DarkLune antes de começar: o que existe, onde fica e como está agora. Sem isto ele
// dizia que "não existe esse mecanismo" para coisas que o programa já fazia (26/12), e o dono tinha que explicar o básico.

import type { Bot } from '../bots/registry.ts';

export interface EstadoAgora {
  bots: Pick<Bot, 'nome' | 'titulo'>[];
  /** Quem trabalha agora, com o que faz. */
  trabalhando: { bot: string; pedido: string }[];
  /** Quem está na ligação de voz aberta; null = sem ligação. */
  ligacao: string[] | null;
  esperandoSim: number;
  rotinasLigadas: number;
  /** "Claude (pro)", "ChatGPT (team)"... */
  contas: string[];
  /** Mexe no próprio código neste computador? */
  codigo: boolean;
}

const O_QUE_EXISTE = `- Conversas: uma com cada bot, grupos com vários, fio em cada mensagem, anexos. Voz: ligação ao vivo com um ou vários bots, cada um com a voz dele.
- Trabalho: quadro de Tarefas, Rotinas no horário, vigias de página, prazos, Garimpo de ofertas que já vendem.
- Coisas prontas: Documentos, Arquivos dos bots, apps com endereço próprio, painéis que se atualizam.
- Time: ficha de cada bot, habilidades, ferramentas e apps conectados, navegador de cada bot, e-mail, anotador do Google Meet.
- Dono: Início, avisos, aprovações, Gasto, e Ajustes (contas do Claude e do ChatGPT, modelos, vozes, cofre, celular, pessoas).`;

export function mapaDoPrograma(e: EstadoAgora): string {
  const curto = (t: string, n: number) => { const x = t.replace(/\s+/g, ' ').trim(); return x.length > n ? `${x.slice(0, n - 1)}…` : x; };
  return [
    O_QUE_EXISTE,
    `Agora, ${new Date().toLocaleString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}:`,
    `- Time (${e.bots.length}): ${e.bots.map((b) => `${b.nome} (${curto(b.titulo, 60)})`).join('; ')}.`,
    `- Trabalhando: ${e.trabalhando.length ? e.trabalhando.map((x) => `${x.bot} em "${curto(x.pedido, 80)}"`).join('; ') : 'ninguém'}.`,
    `- Ligação de voz: ${e.ligacao ? `aberta, com ${e.ligacao.join(', ')}` : 'nenhuma aberta'}.`,
    `- Esperando o sim do Joel: ${e.esperandoSim || 'nada'}. Rotinas ligadas: ${e.rotinasLigadas || 'nenhuma'}. Contas ligadas: ${e.contas.join(', ') || 'só a deste computador'}.`,
    e.codigo ? '- O código do DarkLune está ao seu alcance (codigo_copiar): o que o programa ainda não faz, você pode fazer passar a existir.' : '',
  ].filter(Boolean).join('\n');
}
