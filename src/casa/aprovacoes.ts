// Aprovação de ferramenta: o bot quer mudar algo fora do computador (mandar, criar, apagar, clicar em "publicar") e a
// chamada fica parada até o Joel decidir no painel. O pedido mostrado é exatamente o que vai rodar, uma vez só.
// Texto de bot, mensagem ou página nunca aprova: só o cartão ou a fala do dono na ligação.

import type { Eventos } from './eventos.ts';
import type { Aprovacao, CasaStore } from './store.ts';

export const ESPERA_MS = 12 * 3_600_000;

/** `{ nao }` = o Joel disse não e escreveu o que quer. */
export type Decisao = 'sim' | 'nao' | 'venceu' | { nao: string };
/** O texto que o Joel pode corrigir antes de aprovar (nunca o destinatário). */
export interface Origem { pedido: string; alvo: string }
export interface Rascunho { texto: string; assunto?: string }

/** O que o bot lê quando a resposta não foi sim. */
export function respostaDoNao(r: Exclude<Decisao, 'sim'>, semNota = 'Não tente por outro caminho; siga sem isso ou pergunte a ele'): string {
  if (typeof r === 'object') return `o Joel ainda não aprovou e escreveu: "${r.nao}". Atenda isso; se ainda fizer sentido, peça de novo do jeito que ele quer. Se o motivo vale para as próximas vezes, guarde com lembrar`;
  return r === 'nao' ? `o Joel disse não. ${semNota}` : 'o Joel não respondeu a tempo. Pare e diga o que falta (Status: perguntar)';
}

export class Aprovacoes {
  esperarTurno?: (tarefaId: string, resumo: string, espera: Promise<Decisao>) => Promise<Decisao>;
  aoDecidir?: (a: Aprovacao, nota: string) => void;
  private readonly esperando = new Map<string, (sim: boolean, nota: string) => void>();
  private readonly pedidos = new Map<string, Aprovacao>();
  private readonly rascunhos = new Map<string, Rascunho>();
  /** Cartões do turno da noite: não param o relógio da conversa que o mesmo bot tem com o dono. */
  private readonly doTurno = new Map<string, string>();
  /** Ferramentas que o Joel liberou até o fim de uma resposta, pelo sinal daquela rodada. */
  private readonly liberadas = new WeakMap<AbortSignal, Set<string>>();
  private readonly sinais = new Map<string, AbortSignal>();
  constructor(private readonly store: CasaStore, private readonly eventos: Eventos, private readonly aoPedir?: (a: Aprovacao) => void, private readonly esperaMs = ESPERA_MS) {}

  /** Ao abrir: quem pediu antes de o DarkLune fechar não está mais esperando. */
  async abrir(): Promise<void> {
    for (;;) {
      const lote = await this.store.aprovacoes('esperando', 500);
      for (const a of lote) await this.expirar(a);
      if (lote.length < 500) break;
    }
  }

  // Reabre o mesmo aviso só no painel. Nunca repassa detalhes ou reenvia pelo celular.
  private async lembrar(a: Aprovacao, venceu: boolean) {
    await this.store.avisar({ id: 'aprovar:' + a.id, tipo: venceu ? 'aprovacao-vencida' : 'aprovar', onde: 'inicio', titulo: a.bot,
      texto: venceu ? 'A aprovação venceu. A ação não foi autorizada.' : 'A aprovação ainda espera sua resposta.' });
    this.eventos.emitir({ tipo: 'mudou', o: 'avisos' });
  }

  private async expirar(a: Aprovacao) {
    if (await this.store.decidirAprovacao(a.id, 'venceu')) await this.lembrar(a, true);
    this.eventos.emitir({ tipo: 'mudou', o: 'aprovacoes' });
  }

  /** `rascunho`: o que dá para corrigir no cartão. Se ele mudar, o próprio objeto fica com o texto novo. */
  async pedir(p: { bot: string; ferramenta: string; resumo: string; detalhe: string; origem?: Origem; tarefaId?: string }, sinal?: AbortSignal, rascunho?: Rascunho): Promise<Decisao> {
    // Nome, número e recado ficam só no cartão aberto.
    const privado = p.ferramenta === 'enviar WhatsApp';
    const a = await this.store.pedirAprovacao(privado ? { ...p, resumo: 'Mandar mensagem pelo WhatsApp', detalhe: '' } : p);
    if (privado) Object.assign(a, p);
    // Liberada para este pedido: roda já, e fica no histórico como as outras.
    if (sinal && !sinal.aborted && this.liberadas.get(sinal)?.has(p.ferramenta)) { await this.store.decidirAprovacao(a.id, 'sim'); return 'sim'; }
    this.eventos.emitir({ tipo: 'mudou', o: 'aprovacoes' });
    const espera = new Promise<Decisao>((ok) => {
      const fim = (r: Decisao) => {
        clearTimeout(t);
        clearTimeout(lembrete);
        sinal?.removeEventListener('abort', desistiu);
        this.esperando.delete(a.id);
        this.pedidos.delete(a.id); this.doTurno.delete(a.id); this.rascunhos.delete(a.id); this.sinais.delete(a.id);
        ok(r);
      };
      const vencer = () => { void this.expirar(a).catch(() => undefined); fim('venceu'); };
      const desistiu = () => vencer();
      const lembrete = setTimeout(() => { void this.lembrar(a, false).catch(() => undefined); }, 3_600_000).unref();
      const t = setTimeout(vencer, this.esperaMs);
      t.unref();
      this.esperando.set(a.id, (sim, nota) => fim(sim ? 'sim' : nota ? { nao: nota } : 'nao'));
      this.pedidos.set(a.id, a);
      if (sinal) this.sinais.set(a.id, sinal);
      if (rascunho) this.rascunhos.set(a.id, rascunho);
      if (sinal?.aborted) vencer();
      else { sinal?.addEventListener('abort', desistiu, { once: true }); this.aoPedir?.(a); }
    });
    if (!p.tarefaId || !this.esperarTurno) return espera;
    const noTurno = this.esperarTurno(p.tarefaId, privado ? 'Mandar mensagem pelo WhatsApp' : a.resumo, espera);
    if (noTurno !== espera && this.pedidos.has(a.id)) this.doTurno.set(a.id, p.tarefaId);
    return noTurno;
  }

  /** Uma versão nova do mesmo recado tira da tela o cartão que ficou de um pedido anterior. */
  async aposentar(bot: string, { alvo, pedido }: Origem): Promise<void> {
    for (const a of this.doBot(bot)) {
      const de = (a as { origem?: Origem }).origem;
      if (de?.alvo === alvo && de.pedido !== pedido) await this.decidir(a.id, false, 'O dono fez um pedido mais novo para esta pessoa e este cartão saiu da tela. Não mande este. Se era outro recado e ainda falta, diga a ele.', undefined, false, false);
    }
  }

  pedido(id: string): Aprovacao | null { return this.pedidos.get(id) ?? null; }
  /** O que este bot pediu e ainda espera. */
  doBot(bot: string): Aprovacao[] { return [...this.pedidos.values()].filter((a) => a.bot === bot); }

  /** O que dá para corrigir em cada pedido que espera. */
  rascunho(id: string): Rascunho | null { return this.rascunhos.get(id) ?? null; }
  esperandoDe(bot: string, tarefaId?: string): boolean {
    return this.doBot(bot).some(a => { const t = this.doTurno.get(a.id); return !t || t === tarefaId; });
  }

  /** `ateFim`: a mesma ferramenta não pergunta de novo até ele terminar esta resposta. `nota`: por que não, nas palavras do Joel; volta para o bot. */
  async decidir(id: string, sim: boolean, nota = '', corrigido?: Partial<Rascunho>, ateFim = false, peloDono = true): Promise<Aprovacao | null> {
    const espera = this.esperando.get(id);
    if (!espera) return null;
    const r = this.rascunhos.get(id);
    const texto = corrigido?.texto?.trim().slice(0, 50_000); const assunto = corrigido?.assunto?.replace(/\s+/g, ' ').trim().slice(0, 300);
    if (sim && corrigido && (!r || !texto)) throw new Error('esse pedido não dá para corrigir aqui');
    const a = await this.store.decidirAprovacao(id, sim ? 'sim' : 'nao');
    if (!a) return null;
    if (sim && r && texto) { r.texto = texto; if (r.assunto !== undefined && assunto) r.assunto = assunto; }
    const sinal = this.sinais.get(id);
    if (sim && ateFim && sinal && a.ferramenta.includes('/')) this.liberadas.set(sinal, (this.liberadas.get(sinal) ?? new Set()).add(a.ferramenta));
    espera(sim, nota.trim().slice(0, 2000));
    await this.store.lerAvisos({ id: 'aprovar:' + id });
    this.eventos.emitir({ tipo: 'mudou', o: 'avisos' });
    if (peloDono && a.ferramenta !== 'enviar WhatsApp') this.aoDecidir?.(a, nota.trim().slice(0, 2000));
    this.eventos.emitir({ tipo: 'mudou', o: 'aprovacoes' });
    return a;
  }
}
