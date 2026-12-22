// Aprovação de ferramenta: o bot quer mudar algo fora do computador (mandar, criar, apagar, clicar em "publicar") e a
// chamada fica parada até o Joel decidir no painel. O pedido mostrado é exatamente o que vai rodar, uma vez só.
// Texto de bot, mensagem ou página nunca aprova: só o botão do painel, com o token dele.

import type { Eventos } from './eventos.ts';
import type { Aprovacao, CasaStore } from './store.ts';

export const ESPERA_MS = 12 * 3_600_000;

/** `{ nao }` = o Joel disse não e escreveu o que quer. */
export type Decisao = 'sim' | 'nao' | 'venceu' | { nao: string };
/** O texto que o Joel pode corrigir antes de aprovar (nunca o destinatário). */
export interface Rascunho { texto: string; assunto?: string }

/** O que o bot lê quando a resposta não foi sim. */
export function respostaDoNao(r: Exclude<Decisao, 'sim'>, semNota = 'Não tente por outro caminho; siga sem isso ou pergunte a ele'): string {
  if (typeof r === 'object') return `o Joel ainda não aprovou e escreveu: "${r.nao}". Atenda isso; se ainda fizer sentido, peça de novo do jeito que ele quer`;
  return r === 'nao' ? `o Joel disse não. ${semNota}` : 'o Joel não respondeu a tempo. Pare e diga o que falta (Status: perguntar)';
}

export class Aprovacoes {
  private readonly esperando = new Map<string, (sim: boolean, nota: string) => void>();
  private readonly pedidos = new Map<string, Aprovacao>();
  private readonly rascunhos = new Map<string, Rascunho>();
  constructor(private readonly store: CasaStore, private readonly eventos: Eventos, private readonly aoPedir?: (a: Aprovacao) => void, private readonly esperaMs = ESPERA_MS) {}

  /** Ao abrir: quem pediu antes de o NIGHT fechar não está mais esperando. */
  async abrir(): Promise<void> { for (const a of await this.store.aprovacoes('esperando', 500)) await this.store.decidirAprovacao(a.id, 'venceu'); }

  /** `rascunho`: o que dá para corrigir no cartão. Se ele mudar, o próprio objeto fica com o texto novo. */
  async pedir(p: { bot: string; ferramenta: string; resumo: string; detalhe: string }, sinal?: AbortSignal, rascunho?: Rascunho): Promise<Decisao> {
    const a = await this.store.pedirAprovacao(p);
    this.eventos.emitir({ tipo: 'mudou', o: 'aprovacoes' });
    this.aoPedir?.(a);
    return new Promise((ok) => {
      const fim = (r: Decisao) => {
        clearTimeout(t);
        sinal?.removeEventListener('abort', desistiu);
        this.esperando.delete(a.id);
        this.pedidos.delete(a.id); this.rascunhos.delete(a.id);
        ok(r);
      };
      const vencer = () => { void this.store.decidirAprovacao(a.id, 'venceu').then(() => this.eventos.emitir({ tipo: 'mudou', o: 'aprovacoes' }), () => undefined); fim('venceu'); };
      const desistiu = () => vencer();
      const t = setTimeout(vencer, this.esperaMs);
      t.unref();
      this.esperando.set(a.id, (sim, nota) => fim(sim ? 'sim' : nota ? { nao: nota } : 'nao'));
      this.pedidos.set(a.id, a);
      if (rascunho) this.rascunhos.set(a.id, rascunho);
      if (sinal?.aborted) vencer(); else sinal?.addEventListener('abort', desistiu, { once: true });
    });
  }

  /** O que este bot pediu e ainda espera. */
  doBot(bot: string): Aprovacao[] { return [...this.pedidos.values()].filter((a) => a.bot === bot); }

  /** O que dá para corrigir em cada pedido que espera. */
  rascunho(id: string): Rascunho | null { return this.rascunhos.get(id) ?? null; }
  esperandoDe(bot: string): boolean { return this.doBot(bot).length > 0; }

  /** `nota`: por que não, nas palavras do Joel; volta para o bot. */
  async decidir(id: string, sim: boolean, nota = '', corrigido?: Partial<Rascunho>): Promise<Aprovacao | null> {
    const espera = this.esperando.get(id);
    if (!espera) return null;
    const r = this.rascunhos.get(id);
    const texto = corrigido?.texto?.trim().slice(0, 50_000); const assunto = corrigido?.assunto?.replace(/\s+/g, ' ').trim().slice(0, 300);
    if (sim && corrigido && (!r || !texto)) throw new Error('esse pedido não dá para corrigir aqui');
    const a = await this.store.decidirAprovacao(id, sim ? 'sim' : 'nao');
    if (!a) return null;
    if (sim && r && texto) { r.texto = texto; if (r.assunto !== undefined && assunto) r.assunto = assunto; }
    espera(sim, nota.trim().slice(0, 2000));
    this.eventos.emitir({ tipo: 'mudou', o: 'aprovacoes' });
    return a;
  }
}
