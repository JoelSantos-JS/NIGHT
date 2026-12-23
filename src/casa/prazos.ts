// Prazo citado na conversa ("a entrega é sexta às 10"): o bot marca sozinho quando quer ser acordado, confere na hora
// como as coisas estão e só fala se ainda fizer falta. Uma vez só, sem virar rotina.
import { randomUUID } from 'node:crypto';
import { Guarda } from './guarda.ts';

export interface Prazo { id: string; bot: string; quando: string; oque: string; criadoEm: string }
const MAX_POR_BOT = 15; const ANO = 366 * 864e5; const VELHO = 3 * 864e5;
export interface OpcoesDosPrazos { arquivo: string; pedir: (bot: string, titulo: string, pedido: string, dados: string) => Promise<void>; impede: () => Promise<string | null>; aoMudar?: () => void; agora?: () => number }

/** "2026-12-25 09:30", na hora deste computador. */
export function lerQuando(t: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(t.trim()); if (!m) throw new Error('diga o dia e a hora assim: 2026-12-25 09:30');
  const [a, me, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number]; const x = new Date(a, me - 1, d, h, mi); if (x.getMonth() !== me - 1 || x.getDate() !== d || h > 23 || mi > 59) throw new Error('esse dia ou essa hora não existe'); return x.getTime();
}
export class Prazos {
  private readonly g: Guarda<{ prazos: Prazo[] }>; private timer: NodeJS.Timeout | null = null; private andando = false;
  constructor(private readonly o: OpcoesDosPrazos) { this.g = new Guarda(o.arquivo, () => ({ prazos: [] })); }
  private agora() { return this.o.agora?.() ?? Date.now(); }
  listar(): Prazo[] { return [...this.g.ler().prazos].sort((a, b) => a.quando.localeCompare(b.quando)); }
  marcar(bot: string, quando: string, oque: string): Prazo {
    const em = lerQuando(quando); const texto = oque.replace(/\s+/g, ' ').trim().slice(0, 900); if (texto.length < 5) throw new Error('diga o que conferir');
    if (em <= this.agora()) throw new Error(`essa hora já passou: agora são ${new Date(this.agora()).toLocaleString('sv').slice(0, 16)}`); if (em - this.agora() > ANO) throw new Error('no máximo um ano à frente');
    const iso = new Date(em).toISOString(); const meus = this.listar().filter((p) => p.bot === bot); const igual = meus.find((p) => p.quando === iso && p.oque === texto); if (igual) return igual;
    if (meus.length >= MAX_POR_BOT) throw new Error(`você já tem ${MAX_POR_BOT} prazos marcados`);
    const p: Prazo = { id: randomUUID().slice(0, 8), bot, quando: iso, oque: texto, criadoEm: new Date(this.agora()).toISOString() }; this.g.mudar((x) => { x.prazos.push(p); }); this.o.aoMudar?.(); return p;
  }
  tirar(id: string): void { this.g.mudar((x) => { x.prazos = x.prazos.filter((p) => p.id !== id); }); this.o.aoMudar?.(); }
  /** Computador desligado na hora: acorda ao abrir e diz que passou. Velho demais some calado. */
  async tick(): Promise<number> {
    if (this.andando) return 0; this.andando = true;
    try {
      const vencidos = this.listar().filter((p) => Date.parse(p.quando) <= this.agora()); if (!vencidos.length || await this.o.impede()) return 0; let n = 0;
      for (const p of vencidos) {
        this.tirar(p.id); const atraso = this.agora() - Date.parse(p.quando); if (atraso > VELHO) continue; n++;
        await this.o.pedir(p.bot, 'Prazo chegando', `Você marcou de conferir isto agora${atraso > 3_600_000 ? ', mas o computador estava desligado e a hora já passou: diga isso' : ''}. Olhe como está (conversa, tarefas, arquivos, apps). Já resolvido? Responda em uma linha que está certo, sem cobrar. Ainda falta? Diga o que falta e até quando, e já traga pronto o que der para adiantar. O que gasta, publica ou manda para fora continua esperando o sim dele.`, `Conferir: ${p.oque}\nMarcado em ${p.criadoEm.slice(0, 10)}.`);
      }
      return n;
    } finally { this.andando = false; }
  }
  iniciar(ms = 60_000): void { if (this.timer) return; this.timer = setInterval(() => { void this.tick().catch((e: Error) => console.error(`[prazos] ${e.message}`)); }, ms); this.timer.unref(); }
  parar(): void { if (this.timer) clearInterval(this.timer); this.timer = null; }
}
