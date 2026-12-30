// Leitura das conversas (fase 4 do guia): junta os sinais de atrito de cada rodada em classes. Um problema só vira
// classe quando aconteceu em 2 pedidos diferentes (regra do pstack): um caso isolado não gera proposta.

import type { Rodada } from '../store.ts';

export type TipoSinal = 'correcao' | 'skill_ignorada' | 'sem_prova' | 'volta' | 'bloqueado';

export interface Sinal {
  tipo: TipoSinal;
  bot: string;
  /** Chave da classe: tipo + bot + o que se repete. */
  classe: string;
  rodada: string;
  /** O pedido (ou tarefa) a que a rodada pertence: voltas do mesmo pedido contam uma vez. */
  pedido: string;
  detalhe: string;
}

export interface Classe {
  classe: string;
  tipo: TipoSinal;
  bot: string;
  /** Ids das rodadas. */
  casos: string[];
  /** Quantos pedidos diferentes (é isso que tem que ser 2 ou mais). */
  pedidos: number;
  detalhes: string[];
}

/** Texto curto e estável para juntar casos: sem acento, sem número, sem caminho, primeiras palavras. */
export function chave(texto: string, palavras = 8): string {
  return texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    .replace(/[a-z]:[\\/][^\s]+|\/[^\s]+\/[^\s]*|[\w.-]+\.(md|json|html|png|ts|mjs)\b/g, ' ')
    .replace(/\d+/g, '#').replace(/[^a-z#\s-]/g, ' ').split(/\s+/).filter(Boolean).slice(0, palavras).join(' ');
}

/** Os sinais de uma rodada. Só usa o que o DarkLune gravou (conferência, correção do Joel), nunca texto de página. */
export function sinaisDaRodada(r: Rodada): Sinal[] {
  if (r.conferencia?.por === 'interrompida') return [];
  // Obra tem conferência própria (testes e outro modelo). As antigas ficaram "bloqueadas" só pelo formato da resposta.
  if (r.conferencia?.por === 'obra' || r.pedido.includes('.pedido-da-obra.txt')) return [];
  const pedido = r.tarefaId ?? r.id;
  const base = { bot: r.bot, rodada: r.id, pedido };
  const out: Sinal[] = [];
  if (r.correcaoDoDono?.trim()) out.push({ ...base, tipo: 'correcao', classe: `correcao:${r.bot}`, detalhe: r.correcaoDoDono.trim().slice(0, 400) });
  const c = r.conferencia;
  if (!c) return out;
  if (c.skillIgnorada) out.push({ ...base, tipo: 'skill_ignorada', classe: `skill_ignorada:${r.bot}:${c.skillIgnorada}`, detalhe: c.skillIgnorada });
  if (c.semProva) out.push({ ...base, tipo: 'sem_prova', classe: `sem_prova:${r.bot}`, detalhe: c.falta.join('; ') });
  const primeira = c.falta[0];
  if (primeira && (c.veredito === 'continuar' || c.veredito === 'bloqueado')) {
    const tipo = c.veredito === 'bloqueado' ? 'bloqueado' : 'volta';
    out.push({ ...base, tipo, classe: `${tipo}:${r.bot}:${chave(primeira)}`, detalhe: primeira.slice(0, 300) });
  }
  return out;
}

/** Junta os sinais em classes e devolve só as que aconteceram em 2+ pedidos, a mais frequente primeiro. */
export function classesComDoisCasos(rodadas: Rodada[], minimo = 2): Classe[] {
  const mapa = new Map<string, { s: Sinal[] }>();
  for (const r of rodadas) {
    for (const s of sinaisDaRodada(r)) {
      const item = mapa.get(s.classe) ?? { s: [] };
      item.s.push(s);
      mapa.set(s.classe, item);
    }
  }
  const classes: Classe[] = [];
  for (const [classe, { s }] of mapa) {
    const pedidos = new Set(s.map((x) => x.pedido)).size;
    if (pedidos < minimo) continue;
    classes.push({
      classe, tipo: s[0]!.tipo, bot: s[0]!.bot, casos: [...new Set(s.map((x) => x.rodada))], pedidos,
      detalhes: [...new Set(s.map((x) => x.detalhe))].slice(0, 5),
    });
  }
  return classes.sort((a, b) => b.pedidos - a.pedidos || a.classe.localeCompare(b.classe));
}
