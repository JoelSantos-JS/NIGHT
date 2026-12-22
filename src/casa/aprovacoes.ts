// Aprovação de ferramenta: o bot quer mudar algo fora do computador (mandar, criar, apagar, clicar em "publicar") e a
// chamada fica parada até o Joel decidir no painel. O pedido mostrado é exatamente o que vai rodar, uma vez só.
// Texto de bot, mensagem ou página nunca aprova: só o botão do painel, com o token dele.

import type { Eventos } from './eventos.ts';
import type { Aprovacao, CasaStore } from './store.ts';

export const ESPERA_MS = 30 * 60_000;

export class Aprovacoes {
  private readonly esperando = new Map<string, (sim: boolean) => void>();
  constructor(private readonly store: CasaStore, private readonly eventos: Eventos, private readonly aoPedir?: (a: Aprovacao) => void, private readonly esperaMs = ESPERA_MS) {}

  /** Ao abrir: quem pediu antes de o NIGHT fechar não está mais esperando. */
  async abrir(): Promise<void> { for (const a of await this.store.aprovacoes('esperando', 500)) await this.store.decidirAprovacao(a.id, 'venceu'); }

  async pedir(p: { bot: string; ferramenta: string; resumo: string; detalhe: string }, sinal?: AbortSignal): Promise<'sim' | 'nao' | 'venceu'> {
    const a = await this.store.pedirAprovacao(p);
    this.eventos.emitir({ tipo: 'mudou', o: 'aprovacoes' });
    this.aoPedir?.(a);
    return new Promise((ok) => {
      const fim = (r: 'sim' | 'nao' | 'venceu') => {
        clearTimeout(t);
        sinal?.removeEventListener('abort', desistiu);
        this.esperando.delete(a.id);
        ok(r);
      };
      const vencer = () => { void this.store.decidirAprovacao(a.id, 'venceu').then(() => this.eventos.emitir({ tipo: 'mudou', o: 'aprovacoes' }), () => undefined); fim('venceu'); };
      const desistiu = () => vencer();
      const t = setTimeout(vencer, this.esperaMs);
      t.unref();
      this.esperando.set(a.id, (sim) => fim(sim ? 'sim' : 'nao'));
      if (sinal?.aborted) vencer(); else sinal?.addEventListener('abort', desistiu, { once: true });
    });
  }

  async decidir(id: string, sim: boolean): Promise<Aprovacao | null> {
    const espera = this.esperando.get(id);
    if (!espera) return null;
    const a = await this.store.decidirAprovacao(id, sim ? 'sim' : 'nao');
    if (!a) return null;
    espera(sim);
    this.eventos.emitir({ tipo: 'mudou', o: 'aprovacoes' });
    return a;
  }
}
