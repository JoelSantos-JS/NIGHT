import { AsyncLocalStorage } from 'node:async_hooks';
import { availableParallelism, cpus, freemem } from 'node:os';

/** 'pedido' é o trabalho em segundo plano que nasceu de uma conversa com o dono; 'fundo' é o que o programa começou sozinho. */
type Tipo = 'voz' | 'dono' | 'pedido' | 'fundo';
const ORDEM: Record<Tipo, number> = { voz: 0, dono: 0, pedido: 1, fundo: 2 };
const atras = (t: Tipo) => t === 'pedido' || t === 'fundo';
const MEMORIA_POR_PROCESSO = 384 * 1024 ** 2;
export class EmReserva extends Error {}
type Pedido = {
  conta: string; tipo: Tipo; sinal: AbortSignal; fila?: (motivo: string | null) => void;
  unica?: boolean; vence?: number;
  ocupada?: () => boolean;
  reserva?: () => Promise<{ ate: number; limite: number }>;
  tarefa?: { id: string; nome: string; liberada?: boolean };
};
type Espera = Pedido & { desde: number; ate?: number; limite?: number; entrar(erro?: Error): void; motivo?: string };

// Carga do PC inteiro, inclusive navegadores e filhos. No máximo uma amostra por segundo.
let leitura = { em: -Infinity, total: 0, ocioso: 0, livres: availableParallelism() };
function nucleosLivres() {
  const em = performance.now();
  if (em - leitura.em < 1000) return leitura.livres;
  let total = 0, ocioso = 0;
  for (const { times: t } of cpus()) {
    total += t.user + t.nice + t.sys + t.irq + t.idle;
    ocioso += t.idle;
  }
  const n = availableParallelism();
  const livres = leitura.total && total > leitura.total ? Math.floor(n * (ocioso - leitura.ocioso) / (total - leitura.total)) : n;
  leitura = { em, total, ocioso, livres };
  return livres;
}

// Além do fundo, uma vaga para a fala e outra para o chat, na máquina e em cada conta.
function cabe(ativos: Pedido[], tipo: Tipo, fundo: number) {
  // A memória pode ter diminuído desde a entrada dos trabalhos de fundo.
  if (!atras(tipo) && !ativos.some(a => a.tipo === tipo)) return true;
  const reserva = (t: Tipo) => Number(tipo !== t && !ativos.some(a => a.tipo === t));
  return ativos.length < fundo + 2 - reserva('voz') - reserva('dono');
}

export class Capacidade {
  private ativos = new Set<Pedido>();
  private fila = new Set<Espera>();
  private timer?: NodeJS.Timeout;
  private readonly chatsLivres = new Set<() => void>();
  private vigia?: NodeJS.Timeout;
  private atual = new AsyncLocalStorage<Tipo | { tipo: Tipo; soltar(): void; voltar(): Promise<void> }>();

  constructor(private livre = freemem, readonly porConta = 4, private total = 8, private cpu = nucleosLivres, private agora = () => Date.now()) {}

  /** Um processo a mais sem gastar as duas vagas reservadas para conversa e voz. */
  podeAquecer() { return this.livre() >= 3 * MEMORIA_POR_PROCESSO; }

  chatLivre(fechar: () => void) {
    // A ordem de inserção é a ordem em que ficaram livres.
    this.chatsLivres.delete(fechar);
    this.chatsLivres.add(fechar);
    this.vigia ??= setInterval(() => {
      if (!this.podeAquecer()) this.chatsLivres.values().next().value?.();
    }, 5000).unref();
  }

  retirarChatLivre(fechar: () => void) {
    if (this.chatsLivres.delete(fechar) && !this.chatsLivres.size) {
      clearInterval(this.vigia);
      this.vigia = undefined;
    }
  }

  esperas() {
    const grupos = new Map<string, { motivo: string; quantidade: number; desde: number; ate?: number; id?: string; nome?: string }>();
    for (const p of this.fila) if (p.motivo) {
      const tarefa = p.ate && p.ate > this.agora() && !p.limite ? p.tarefa : undefined;
      const chave = tarefa?.id ?? p.motivo;
      const g = grupos.get(chave);
      if (g) { g.quantidade++; g.desde = Math.min(g.desde, p.desde); }
      else grupos.set(chave, { motivo: p.motivo, quantidade: 1, desde: p.desde, ate: p.ate, id: tarefa?.id, nome: tarefa?.nome });
    }
    return [...grupos.values()];
  }

  liberar(id: string) {
    for (const p of this.fila) if (p.ate && p.ate > this.agora() && !p.limite && p.tarefa?.id === id) {
      p.tarefa.liberada = true;
      p.ate = 0;
      this.andar();
      return true;
    }
    return false;
  }

  private andar() {
    clearTimeout(this.timer);
    if (!this.fila.size) return;
    // Estimativa de 384 MiB por processo. Releia mesmo sem nenhuma saída da fila.
    // Com o PC apertado passa um de cada vez: a fila anda devagar, mas não para.
    const memoria = Math.floor(this.livre() / MEMORIA_POR_PROCESSO);
    const pc = Math.min(this.total, Math.max(1, this.cpu() - 2));
    const limite = Math.min(pc, Math.max(1, memoria - 2));
    // Mantém a ordem entre pedidos da mesma prioridade, mesmo se a memória acabou de voltar.
    for (const p of [...this.fila].sort((a, b) => ORDEM[a.tipo] - ORDEM[b.tipo])) {
      if (p.sinal.aborted) continue;
      if (p.vence && p.vence <= this.agora()) {
        this.fila.delete(p);
        p.entrar(new Error('O prazo da rotina passou.'));
        continue;
      }
      const ativos = [...this.ativos];
      const motivo = p.ate && p.ate > this.agora() ? (p.limite ? 'Conta de IA no limite' : 'Saldo reservado para conversa e voz')
        : p.ocupada?.() ? 'Na fila pelo teto diário das rotinas'
        : !cabe(ativos.filter(a => a.conta === p.conta), p.tipo, p.unica && p.tipo === 'fundo' ? 1 : this.porConta) ? 'Na fila por vaga na conta de IA'
        : cabe(ativos, p.tipo, limite) ? null : limite < pc ? 'Na fila por memória livre' : 'Na fila por vaga no computador';
      if (!motivo) {
        this.fila.delete(p);
        this.ativos.add(p);
        p.entrar();
      }
      const anterior = p.motivo ?? null;
      p.motivo = motivo ?? undefined;
      if (motivo !== anterior) p.fila?.(motivo);
    }
    if (this.fila.size) this.timer = setTimeout(() => this.andar(), 1000);
  }

  private entrar(p: Pedido & { desde: number }, reentrada = false) {
    p.sinal.throwIfAborted();
    if (!reentrada && atras(p.tipo) && [...this.fila].filter(f => atras(f.tipo)).length >= 64)
      throw new Error('Fila de fundo cheia. Tente mais tarde.');
    return new Promise<void>((resolve, reject) => {
      const cancelar = () => {
        this.fila.delete(espera);
        reject(p.sinal.reason);
        this.andar();
      };
      const espera = Object.assign(p, { entrar(erro?: Error) { p.sinal.removeEventListener('abort', cancelar); erro ? reject(erro) : resolve(); } });
      p.sinal.addEventListener('abort', cancelar, { once: true });
      this.fila.add(espera);
      this.andar();
    });
  }

  async usar<T>(pedido: Pedido, executar: () => Promise<T>): Promise<T> {
    const fim = new AbortController();
    const p = { ...pedido, sinal: AbortSignal.any([pedido.sinal, fim.signal]), desde: this.agora(), ate: 0, limite: 0 };
    const cedida = this.atual.getStore();
    if (p.tipo === 'fundo' && typeof cedida === 'string') p.tipo = cedida;
    let vez: Promise<void> | undefined;
    const soltar = () => {
      if (this.ativos.delete(p)) { vez = undefined; this.andar(); }
    };
    const voltar = () => vez ??= this.entrar(p, true);
    try {
      await (vez = this.entrar(p));
      p.sinal.throwIfAborted();
      p.sinal.addEventListener('abort', soltar, { once: true });
      // Sem vaga ocupada durante a pausa. Ao acordar pode ter mudado a outra janela.
      for (;;) {
        if (p.tipo === 'fundo' && p.reserva) {
          const r = await p.reserva();
          p.sinal.throwIfAborted();
          p.limite = r.limite;
          p.ate = p.tarefa?.liberada ? r.limite : r.ate;
          // A ferramenta devolveu a vaga da máquina, mas a rodada ainda ocupa o bot.
          if (cedida === 'fundo' && p.ate > this.agora()) throw new EmReserva(p.limite ? 'Conta de IA no limite' : 'Saldo reservado para conversa e voz');
        }
        if (p.ate <= this.agora() && !p.ocupada?.()) break;
        soltar();
        await voltar();
      }
      if (p.vence && p.vence <= this.agora()) throw new Error('O prazo da rotina passou.');
      delete p.vence;
      delete p.ocupada;
      p.sinal.throwIfAborted();
      return await this.atual.run({ tipo: p.tipo, soltar, voltar }, executar);
    } finally {
      fim.abort(); // Cancela também a reentrada de uma ferramenta que ficou para trás.
      soltar();
    }
  }

  /** A porta restaura o contexto da rodada. O pai só volta a ocupar vaga ao receber a resposta. */
  async ceder<T>(trabalho: () => Promise<T>) {
    const pai = this.atual.getStore();
    if (!pai || typeof pai === 'string') return trabalho();
    pai.soltar();
    try { return await this.atual.run(pai.tipo, trabalho); }
    finally { await pai.voltar(); }
  }
}

export const capacidade = new Capacidade();
