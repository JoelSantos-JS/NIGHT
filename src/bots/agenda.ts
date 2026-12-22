// Agenda das rotinas do Dr. Eclipse (fase 4 do guia). Lê bots/agenda.json (o Dr. Eclipse pode propor mudar, com
// aprovação) e roda cada rotina uma vez no horário, na hora local do PC. Só roda na janela do EcliBot que tem a trava de
// execução. Se o EcliBot estava fechado no horário, roda quando abrir (uma vez, não uma por dia perdido).
// O src/agents/scheduler.ts é outra coisa: roda tarefas de código.

import { existsSync, readFileSync } from 'node:fs';
import { validarAgenda } from './dr/aplicar.ts';
import type { DrNight } from './dr/dr.ts';
import type { DrStore } from './dr/store.ts';

export interface ItemDaAgenda {
  rotina: 'dr-leitura' | 'dr-auditoria' | 'dr-semana';
  /** 0 = domingo ... 6 = sábado. */
  dias: number[];
  hora: string;
}

const NOME_NA_TABELA = { 'dr-leitura': 'leitura', 'dr-auditoria': 'auditoria', 'dr-semana': 'semana' } as const;

export function lerAgenda(arquivo: string): ItemDaAgenda[] {
  if (!existsSync(arquivo)) return [];
  const v = JSON.parse(readFileSync(arquivo, 'utf8')) as unknown;
  validarAgenda(v);
  return v as ItemDaAgenda[];
}

/** O último horário marcado da rotina até `agora` (hoje ou um dia anterior da lista), na hora local. */
export function ultimoHorario(item: ItemDaAgenda, agora: Date): Date | null {
  const [h, m] = item.hora.split(':').map(Number) as [number, number];
  for (let volta = 0; volta < 8; volta++) {
    const d = new Date(agora);
    d.setDate(d.getDate() - volta);
    d.setHours(h, m, 0, 0);
    if (d <= agora && item.dias.includes(d.getDay())) return d;
  }
  return null;
}

/** Quais rotinas estão devendo: o último horário marcado já passou e não houve execução depois dele. */
export async function devidas(itens: ItemDaAgenda[], store: DrStore, agora: Date): Promise<ItemDaAgenda[]> {
  const out: ItemDaAgenda[] = [];
  for (const item of itens) {
    const marcado = ultimoHorario(item, agora);
    if (!marcado) continue;
    const ultima = await store.ultimaLeitura(NOME_NA_TABELA[item.rotina]);
    if (!ultima || new Date(ultima.ate) < marcado) out.push(item);
  }
  return out;
}

export class Agenda {
  private timer: NodeJS.Timeout | null = null;
  private rodando = false;

  constructor(private readonly dr: DrNight, private readonly store: DrStore, private readonly arquivo: string, private readonly agora: () => Date = () => new Date()) {}

  /** Uma volta: roda as rotinas devidas, uma de cada vez. Erro numa não impede as outras. */
  async tick(): Promise<string[]> {
    if (this.rodando) return [];
    this.rodando = true;
    const feitas: string[] = [];
    try {
      let itens: ItemDaAgenda[];
      try { itens = lerAgenda(this.arquivo); } catch { return []; }
      for (const item of await devidas(itens, this.store, this.agora())) {
        try {
          if (item.rotina === 'dr-leitura') await this.dr.leitura();
          else if (item.rotina === 'dr-auditoria') await this.dr.auditoria();
          else await this.dr.semana();
          feitas.push(item.rotina);
        } catch { /* a próxima volta tenta de novo */ }
      }
    } finally {
      this.rodando = false;
    }
    return feitas;
  }

  iniciar(intervaloMs = 60_000): void {
    if (this.timer) return;
    this.timer = setInterval(() => { void this.tick(); }, intervaloMs);
    this.timer.unref();
    void this.tick();
  }

  parar(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
