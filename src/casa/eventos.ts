// O que mudou na casa, para a tela aberta se atualizar na hora (vai por /api/casa/eventos, SSE).
/** Trabalho que um bot passou a outro, visto na resposta de quem pediu. */
export interface Ajuda { id: string; de: string; bot: string; objetivo: string; pesquisa?: boolean; estado: 'trabalhando' | 'feito' | 'parou'; desde: string; ferramenta?: string | null; texto?: string }

/** O que o bot já mostrou no meio de um trabalho longo: um recado e os arquivos que dá para abrir. */
export interface Mostra { print?: boolean; bot: string; texto: string; arquivos: string[]; em: string }

export type Evento =
  | { tipo: 'mensagem'; canal: string; id: string }
  | { tipo: 'vivo'; rascunho?: string; canal: string; id: string; bot: string; ferramenta: string | null; texto: string | null; desde: string; chamadas: number; falas?: string[]; ajuda?: Ajuda[]; mostras?: Mostra[] }
  /** O bot principal chama a pessoa para uma ligação: a tela toca e ela atende. */
  | { tipo: 'ligar'; lead: string; com: string[] }
  | { tipo: 'mudou'; o: 'canais' | 'avisos' | 'tarefas' | 'aprovacoes' | 'bots' | 'docs' | 'arquivos' | 'conectores' | 'rotinas' | 'memorias' | 'navegador' | 'garimpo' | 'sugestoes' | 'celular'; bot?: string };

export class Eventos {
  private readonly ouvintes = new Set<(e: Evento) => void>();
  ouvir(fn: (e: Evento) => void): () => void { this.ouvintes.add(fn); return () => { this.ouvintes.delete(fn); }; }
  emitir(e: Evento): void { for (const fn of this.ouvintes) { try { fn(e); } catch { /* quem ouve não derruba quem fala */ } } }
}
