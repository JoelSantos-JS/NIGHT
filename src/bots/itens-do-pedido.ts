import type { Conferencia } from './checagem.ts';
import type { Transcricao } from './transcricao.ts';

// Duas linhas separadas para a entrega não redefinir o que foi pedido.
export const INSTRUCAO_ITENS = `Só para vários itens no mesmo pedido, registre todos antes de executar, numa linha interna de JSON sem Markdown:
night_itens {"1":"primeiro pedido","2":"segundo pedido"}
Entenda o ditado pelo sentido e una repetições. Se chegar mais, acrescente com night_itens sem renumerar. No fim, mesmo sem Status, registre cada número:
night_fim {"1":"feito","2":{"faltou":"motivo"}}
Também valem {"esperando":"o que falta e por quê"}, "delegado" até o outro bot responder e "cancelado" só se o dono cancelou. Após o retorno confira e atualize. Entregue o resultado em linguagem simples, sem listar tarefas. O sistema acrescenta as pendências e motivos.`;

export interface ItemDoPedido {
  id: string;
  pedido: string;
  estado?: 'feito' | 'faltou' | 'esperando' | 'delegado';
  motivo?: string;
}

const abertura = 'night_itens ';
const marcas = [abertura, 'night_fim '];

/** Também esconde o começo de uma linha ainda chegando na prévia. */
export function semItens(texto: string, parcial = false): string {
  if (!texto.includes('night_')) {
    if (!parcial) return texto;
    const inicio = texto.lastIndexOf('\n') + 1;
    const linha = texto.slice(inicio).trimStart();
    return linha && 'night_'.startsWith(linha) ? texto.slice(0, inicio) : texto;
  }
  const linhas = texto.split('\n');
  return linhas.filter((l, i) => {
    const linha = l.trimStart();
    return !marcas.some(m => linha.startsWith(m) || (parcial && i === linhas.length - 1 && m.startsWith(linha)));
  }).join('\n').trim();
}

function campos(json: string) {
  try {
    const valor: unknown = JSON.parse(json);
    if (valor && typeof valor === 'object' && !Array.isArray(valor)) return Object.entries(valor as Record<string, unknown>);
  } catch { /* Uma linha cortada não apaga itens anteriores. */ }
  return [];
}

/** Só a IA interpreta o pedido. O programa lê exclusivamente os registros dela. */
export function registrarItens(t: Transcricao, anteriores: ItemDoPedido[] = [], acompanhar = true): ItemDoPedido[] {
  if (!t.resultado.includes('night_') && !t.mensagens.some(m => m.includes('night_'))) return acompanhar ? anteriores : [];
  const itens = acompanhar ? lerItens(t, anteriores) : [];
  t.resultado = semItens(t.resultado);
  t.mensagens = t.mensagens.map(m => semItens(m)).filter(Boolean);
  return itens;
}

function lerItens(t: Transcricao, anteriores: ItemDoPedido[]): ItemDoPedido[] {
  const itens = new Map(anteriores.map(i => [i.id, i]));
  const cancelados = new Set<string>();
  for (const mensagem of [...t.mensagens, t.resultado]) {
    if (!mensagem.includes('night_')) continue;
    for (const linha of mensagem.split('\n')) {
      const marca = marcas.find(m => linha.trimStart().startsWith(m));
      if (!marca) continue;
      for (const [id, valor] of campos(linha.trimStart().slice(marca.length))) {
        if (!Number.isSafeInteger(Number(id)) || Number(id) < 1 || cancelados.has(id)) continue;
        const item = itens.get(id);
        if (marca === abertura) {
          if (!item && typeof valor === 'string' && valor.trim()) itens.set(id, { id, pedido: valor.trim() });
        } else if (item) {
          if (valor === 'cancelado') { itens.delete(id); cancelados.add(id); }
          else if (valor === 'feito' || valor === 'delegado') itens.set(id, { ...item, estado: valor, motivo: undefined });
          else if (valor && typeof valor === 'object') {
            for (const estado of ['faltou', 'esperando'] as const) {
              const motivo = (valor as Record<string, unknown>)[estado];
              if (typeof motivo === 'string' && motivo.trim()) itens.set(id, { ...item, estado, motivo: motivo.trim() });
            }
          }
        }
      }
    }
  }
  return [...itens.values()];
}

export function conferirItens(c: Conferencia, itens: ItemDoPedido[], delegacao: boolean, noTurno = false): Conferencia {
  if (!itens.length) return c;
  c = { ...c, itens };
  if (c.veredito !== 'pronto' && c.veredito !== 'continuar') return c;
  if (c.por === 'parte_com') return c;
  // O que foi para o Turno da noite volta no relatório, não nesta resposta.
  const abertos = itens.filter(i => !i.estado || (i.estado === 'delegado' && (delegacao || !noTurno)));
  if (abertos.length) {
    // A orquestra só despacha depois que o runner sai. A volta confere a mesma lista.
    if (c.veredito === 'pronto' && delegacao) return { ...c, por: 'delegacao', veredito: null };
    const falta = abertos.map(i => `conclua o item ${i.id} e registre o estado sem refazer o que já saiu`);
    return { ...c, veredito: 'continuar', por: 'itens', falta: [...falta, ...c.falta] };
  }
  if (c.veredito === 'pronto' && itens.some(i => i.motivo)) return { ...c, veredito: 'bloqueado', por: 'itens' };
  return c;
}

/** A conversa lê a transcrição inteira. O painel e os outros bots também usam só o Resultado. */
export function incluirPendencias(c: Conferencia, t: Transcricao, resultado: string): string {
  const linhas = (c.itens ?? []).flatMap(i => {
    if (i.estado === 'feito') return [];
    const motivo = i.motivo || c.parada || 'Não consegui confirmar a conclusão.';
    return [`${i.estado === 'esperando' ? 'Em espera' : 'Ficou por fazer'} — ${i.pedido}. ${motivo}`];
  });
  if (!linhas.length) return resultado;
  if (c.por === 'itens') c.falta = linhas;
  const aviso = '\n\n' + linhas.join('\n');
  t.resultado += aviso;
  return resultado + aviso;
}
