import type { Ia } from '../agents/contas.ts';
import type { Leitor } from '../transcricao/visao.ts';

export type Leitores = Partial<Record<Ia, Leitor>> & {
  // Horário de retorno em ms. Sem bloqueio, null. Sem previsão, Infinity.
  volta?: (ia: Ia) => number | null;
};

// O sinal pertence à coleta. Uma espera cancelada não significa que a CLI já fechou os arquivos.
const emUso = new WeakMap<AbortSignal, Map<Promise<string>, boolean>>();
export async function esperarLeitores(sinal: AbortSignal) {
  const ativos = emUso.get(sinal);
  if (!ativos?.size) return;
  const prazo = [...ativos.values()].some(Boolean) ? 5500 : 500;
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([Promise.allSettled(ativos.keys()), new Promise(ok => { timer = setTimeout(ok, prazo); })]);
  clearTimeout(timer);
}

export class SemLeitores extends Error {}
export const nomes = { codex: 'Codex', claude: 'Claude' };

// Só vale para este pedido. Cada chamada abre uma conversa nova, inclusive ao repetir uma amostra.
export class Rodada {
  private fora = new Set<Ia>();

  constructor(private leitores: Leitores, private sinal: AbortSignal) {}

  async tentar<T>(preferida: Ia, fazer: (leitor: Leitor, ia: Ia) => Promise<T>, reserva = true): Promise<T> {
    const ordem: Ia[] = [preferida, preferida === 'codex' ? 'claude' : 'codex'];
    for (const ia of ordem) {
      this.sinal.throwIfAborted();
      const leitor = this.leitores[ia];
      if (!leitor || this.fora.has(ia) || this.leitores.volta?.(ia)) continue;
      try {
        return await fazer(leitor, ia);
      } catch (e) {
        this.sinal.throwIfAborted();
        if (!reserva) throw e;
        this.fora.add(ia);
      }
    }
    const previsoes = ordem.map(ia => {
      const volta = this.leitores.volta?.(ia);
      return nomes[ia] + (volta && Number.isFinite(volta) ? ' volta em ' + new Date(volta).toISOString() : ' sem previsão');
    });
    throw new SemLeitores('Nenhuma leitura disponível. ' + previsoes.join('. ') + '.');
  }

  async ler(leitor: Leitor, prompt: string, pasta: string, imagens: string[] = []) {
    const ativos = emUso.get(this.sinal) ?? new Map<Promise<string>, boolean>();
    emUso.set(this.sinal, ativos);
    const leitura = leitor.ler(prompt, pasta, imagens, this.sinal);
    ativos.set(leitura, !!leitor.processo);
    const texto = await leitura.finally(() => ativos.delete(leitura));
    if (!texto.trim()) throw new Error('Leitura vazia.');
    return texto;
  }
}
