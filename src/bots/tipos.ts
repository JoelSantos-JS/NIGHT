// O que o coordenador usa dos bots (o BotRunner implementa; os testes passam um falso).

export interface BotsLike {
  bots(): { nome: string; titulo: string }[];
  rodando(): string[];
  /** BOT.md recusados, com o motivo. */
  erros(): string[];
  /** Responde na hora; a mensagem do fim chega em `depois`. */
  pedir(nome: string, pedido: string): Promise<{ texto: string; depois?: Promise<string> }>;
}
