// O DarkLune fecha e abre sozinho depois de uma mudança no próprio código: espera ninguém estar trabalhando nem em ligação.
// Quem abre de novo é o sempre-aberto.mjs; sem ele (o app instalado), a mudança vale na próxima vez que o dono abrir.

export const REABRE = 75;

export interface OpcoesDeReabrir {
  /** Alguém trabalhando, numa ligação ou no meio de algo que não pode cair? */
  ocupado: () => boolean;
  fechar: (codigo: number) => void;
  avisar?: (texto: string) => void;
  /** Só com quem abra de novo. */
  pode: boolean;
  cadaMs?: number;
}

export class Reabrir {
  private timer: NodeJS.Timeout | null = null;
  private livre = 0;
  constructor(private readonly o: OpcoesDeReabrir) {}
  get marcado(): boolean { return this.timer !== null; }

  /** Marca para reabrir. Devolve se vai acontecer sozinho. */
  pedir(porque: string): boolean {
    if (!this.o.pode) return false;
    if (this.timer) return true;
    this.livre = 0;
    // Duas olhadas livres seguidas: entre uma resposta e a próxima da fila há um instante sem ninguém.
    this.timer = setInterval(() => {
      this.livre = this.o.ocupado() ? 0 : this.livre + 1;
      if (this.livre < 2) return;
      this.parar(); this.o.avisar?.(`Reabrindo para valer: ${porque}`); this.o.fechar(REABRE);
    }, this.o.cadaMs ?? 3000);
    this.timer.unref();
    return true;
  }
  parar(): void { if (this.timer) clearInterval(this.timer); this.timer = null; }
}
