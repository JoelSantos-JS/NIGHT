// Gatilhos: um bot começa quando outro programa chama um endereço (webhook) ou quando outro bot termina um trabalho.
// Nascem desligados; ligar é só pelo painel. O que chega de fora vai para o bot como dado, nunca como ordem.

import { randomBytes, timingSafeEqual } from 'node:crypto';
import { sha, type CasaStore, type Gatilho } from './store.ts';

const ESPACO_MS = 30_000;
const MAX_POR_HORA = 20;

export class Gatilhos {
  private readonly vezes = new Map<string, number[]>();
  constructor(
    private readonly store: CasaStore,
    /** Põe o pedido na conversa do bot. */
    private readonly pedir: (bot: string, titulo: string, pedido: string, dados: string) => Promise<void>,
    /** Motivo para não rodar agora (teto do dia, pausa geral), ou null. */
    private readonly impede: () => Promise<string | null> = async () => null,
    private readonly agora: () => number = Date.now,
  ) {}

  /** O segredo só aparece aqui, uma vez: no banco fica o hash. */
  async criar(g: { tipo: 'endereco' | 'bot'; bot: string; nome: string; pedido: string; depoisDe?: string }): Promise<{ gatilho: Gatilho; segredo: string | null }> {
    const nome = g.nome.trim().slice(0, 80);
    const pedido = g.pedido.trim().slice(0, 2000);
    if (!nome || !pedido) throw new Error('falta o nome ou o que o bot deve fazer');
    if (g.tipo === 'bot') {
      if (!g.depoisDe || g.depoisDe === g.bot) throw new Error('escolha outro bot para vir antes');
      // A → B → A rodaria para sempre.
      const todos = await this.store.gatilhos();
      const alcanca = (de: string, alvo: string, vistos = new Set<string>()): boolean => {
        if (de === alvo) return true;
        if (vistos.has(de)) return false;
        vistos.add(de);
        return todos.some((t) => t.tipo === 'bot' && t.chave === de && alcanca(t.bot, alvo, vistos));
      };
      if (alcanca(g.bot, g.depoisDe)) throw new Error('isso faria os bots rodarem em volta um do outro');
      return { gatilho: await this.store.criarGatilho({ tipo: 'bot', bot: g.bot, nome, pedido, chave: g.depoisDe }), segredo: null };
    }
    const segredo = randomBytes(24).toString('base64url');
    return { gatilho: await this.store.criarGatilho({ tipo: 'endereco', bot: g.bot, nome, pedido, chave: sha(segredo) }), segredo };
  }

  private async disparar(g: Gatilho, dados: string): Promise<string | null> {
    const t = this.agora();
    const antes = (this.vezes.get(g.id) ?? []).filter((x) => t - x < 3_600_000);
    if (antes.length && t - antes.at(-1)! < ESPACO_MS) return 'chamado de novo cedo demais';
    if (antes.length >= MAX_POR_HORA) return `passou de ${MAX_POR_HORA} vezes nesta hora`;
    const motivo = await this.impede();
    if (motivo) { await this.store.marcarGatilho(g.id, `não rodou: ${motivo}`); return motivo; }
    this.vezes.set(g.id, [...antes, t]);
    await this.store.marcarGatilho(g.id, 'começou');
    await this.pedir(g.bot, g.nome, g.pedido, dados);
    return null;
  }

  /** Chamada de fora. Devolve o que responder. */
  async chegou(id: string, segredo: string, corpo: string): Promise<{ status: number; texto: string }> {
    const g = (await this.store.gatilhos()).find((x) => x.id === id && x.tipo === 'endereco');
    const certo = g && timingSafeEqual(Buffer.from(g.chave), Buffer.from(sha(segredo)));
    if (!g || !certo) return { status: 404, texto: 'não encontrado' };
    if (!g.ligado) return { status: 409, texto: 'este gatilho está desligado no DarkLune' };
    const motivo = await this.disparar(g, corpo.slice(0, 20_000));
    return motivo ? { status: 429, texto: motivo } : { status: 202, texto: 'recebido' };
  }

  /** Um bot terminou um trabalho pronto: começa quem espera por ele. */
  async botTerminou(bot: string, resultado: string): Promise<void> {
    for (const g of await this.store.gatilhos()) {
      if (g.tipo === 'bot' && g.ligado && g.chave === bot) await this.disparar(g, `O que o bot ${bot} entregou:\n${resultado.slice(0, 8000)}`).catch(() => undefined);
    }
  }
}
