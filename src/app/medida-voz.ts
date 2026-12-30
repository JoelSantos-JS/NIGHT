import type { ConsumoDaConta } from '../agents/consumo.ts';

type Leitura = Pick<ConsumoDaConta, 'janelas' | 'em'>;

/** Somente intervalos observados dentro da ligação e da mesma janela de 5 h. */
export class MedidaVoz {
  private volta = '';
  private anterior?: { em: number; usado: number };
  private tempo = 0;
  private gasto = 0;

  pausar() { this.anterior = undefined; }

  medir(d: Leitura, compartilhada: boolean) {
    const j = d.janelas.find(j => j.nome === 'sessao');
    if (!j?.volta || compartilhada) {
      this.pausar();
      this.volta = '';
      return;
    }
    const em = Date.parse(d.em), antes = this.anterior;
    if (j.volta !== this.volta || (antes && j.usado < antes.usado)) {
      this.volta = j.volta;
      this.tempo = this.gasto = 0;
    } else if (antes && em > antes.em && em - antes.em < 90_000) {
      this.tempo += em - antes.em;
      this.gasto += j.usado - antes.usado;
    }
    this.anterior = { em, usado: j.usado };
  }

  minutos(d: Leitura) {
    const j = d.janelas.find(j => j.nome === 'sessao');
    if (!j?.volta || j.volta !== this.volta || !this.gasto || this.tempo < 60_000 || d.janelas.some(x => x.usado >= 100)) return;
    const ms = (100 - j.usado) * this.tempo / this.gasto;
    if (ms >= 60_000 && ms <= Date.parse(j.volta) - Date.parse(d.em)) return Math.floor(ms / 60_000);
  }
}
