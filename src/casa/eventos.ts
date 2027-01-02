// O que mudou na casa, para a tela aberta se atualizar na hora (vai por /api/casa/eventos, SSE).
import { medirOperacao } from '../app/operacao.ts';
import type { Papel } from '../bots/papeis.ts';
/** Trabalho que um bot passou a outro, visto na resposta de quem pediu. */
export interface Ajuda {
  nomeNativo?: string; temResposta?: boolean;
  id: string; de: string; bot: string; objetivo: string; pesquisa?: boolean; papel?: Papel;
  estado: 'trabalhando' | 'feito' | 'parou'; fila?: boolean; desde: string; fim?: string;
  ferramenta?: string | null; passos?: string[]; totalPassos?: number; texto?: string; motivo?: string;
}

/** O que o bot já mostrou no meio de um trabalho longo: um recado e os arquivos que dá para abrir. */
export interface Mostra { print?: boolean; bot: string; texto: string; arquivos: string[]; em: string }

export type Evento =
  | { tipo: 'mensagem'; canal: string; id: string }
  | { tipo: 'vivo'; frente?: string; rascunho?: string; revisao?: number; posicao?: number; canal: string; id: string; bot: string; ferramenta: string | null; texto: string | null; desde: string; chamadas: number; falas?: string[]; ajuda?: Ajuda[]; mostras?: Mostra[] }
  /** O bot principal chama a pessoa para uma ligação: a tela toca e ela atende. */
  | { tipo: 'ligar'; lead: string; com: string[] }
  | { tipo: 'mudou'; o: 'turno' | 'fabrica' | 'canais' | 'avisos' | 'tarefas' | 'aprovacoes' | 'bots' | 'docs' | 'arquivos' | 'clientes' | 'conectores' | 'rotinas' | 'memorias' | 'navegador' | 'garimpo' | 'sugestoes' | 'celular'; bot?: string };

type Ouvinte = (e: Evento, dados: () => string) => void;

// Só a transmissão é incremental. Ouvintes locais e filtros continuam vendo o evento original.
function paraTela(e: Evento) {
  if (e.tipo !== 'vivo' || e.revisao === undefined) return e;
  const { rascunho, ...estado } = e;
  if (e.posicao === undefined) return estado;
  const trecho = (rascunho ?? '').slice(e.posicao);
  if (!e.posicao) return { ...estado, trecho };
  return { tipo: e.tipo, canal: e.canal, id: e.id, bot: e.bot, revisao: e.revisao, posicao: e.posicao, trecho };
}
export class Eventos {
  private readonly ouvintes = new Set<Ouvinte>();
  ouvir(fn: Ouvinte): () => void { this.ouvintes.add(fn); return () => { this.ouvintes.delete(fn); }; }
  emitir(e: Evento): void {
    let linha: string | undefined;
    const dados = () => linha ??= `data: ${JSON.stringify(paraTela(e))}\n\n`;
    medirOperacao('eventos.emitir', () => {
      for (const fn of this.ouvintes) { try { fn(e, dados); } catch { /* quem ouve não derruba quem fala */ } }
    });
  }
}
