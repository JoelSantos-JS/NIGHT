// O que o coordenador usa dos bots (o BotRunner implementa; os testes passam um falso).

export interface BotsLike {
  bots(): { nome: string; titulo: string }[];
  rodando(): string[];
  /** BOT.md recusados, com o motivo. */
  erros(): string[];
  /** Responde na hora; a mensagem do fim chega em `depois`. */
  pedir(nome: string, pedido: string): Promise<{ texto: string; depois?: Promise<string> }>;
  /** Sala de ideia: os bots dão a visão do seu papel e o Chefe junta o plano. */
  sala?(ideia: string, convidados?: string[], aoFalar?: (bot: string, texto: string) => void): Promise<{ texto: string; depois?: Promise<string> }>;
  /** Resumo das tarefas abertas no quadro. */
  quadro?(): Promise<string>;
  /** Para o bot; muda o pedido no meio, sem perder os arquivos. */
  cancelar?(nome: string): string;
  mudarRota?(nome: string, nota: string): string;
  /** Regras que o Joel dá na conversa (regras-do-dono.ts). */
  regras?: { adicionar(bot: string, texto: string): string; tirar(bot: string, numero: number): string; listar(bot?: string): string };
}

/** O que o coordenador usa do Dr. Eclipse (fase 4). */
export interface DrLike {
  resumo(): Promise<string>;
  leitura(): Promise<{ propostas: { numero: number; estado: string; proposta: { problema: string } }[]; rodadas: number; pulou: boolean }>;
  auditoria(): Promise<unknown[]>;
  semana(): Promise<string | null>;
  criarBot(descricao: string): Promise<string>;
  decidir(numero: number, acao: 'aprovar' | 'rejeitar' | 'depois' | 'desfazer', por?: 'joel'): Promise<string>;
}
