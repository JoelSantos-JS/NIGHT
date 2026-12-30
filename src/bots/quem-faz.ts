import type { Bot, Motor } from './registry.ts';

export const TIPOS_DE_TRABALHO = ['pagina', 'imagem', 'pdf', 'produto', 'pesquisa', 'oferta'] as const;
export type TipoDeTrabalho = (typeof TIPOS_DE_TRABALHO)[number];

export type ResultadoDaParte = { texto: string; ok: boolean; pagina?: string };

interface Parte { numero: number; tipo: TipoDeTrabalho; pedidos: Set<string>; fim: Promise<ResultadoDaParte>; pronta: boolean; perdida: boolean; resumo: string }

const chave = (pedido: string, conta?: unknown) => JSON.stringify([pedido, typeof conta === 'string' ? conta.trim() : '']);

/**
 * As partes que o líder pediu nesta tarefa. Elas sobrevivem quando a vez dele é cortada e continua: a chamada morre, a
 * parte não. Pedidos diferentes ao mesmo tempo são partes diferentes. A que ficou perdida volta pelo mesmo pedido ou
 * pelo número do recado, nunca só pelo tipo: um pedido novo receberia a entrega antiga.
 */
export class PartesDaTarefa {
  private readonly lista = new Set<Parte>();
  private readonly chamadas = new Map<string, Record<string, unknown>>();
  private readonly fim = new AbortController();
  private numero = 0;
  readonly sinal: AbortSignal;

  constructor(lider: AbortSignal) { this.sinal = AbortSignal.any([lider, this.fim.signal]); }
  encerrar() { this.fim.abort(); }
  get trabalhando() { return [...this.lista].some(p => !p.pronta); }

  /** A parte deste pedido que já está andando. A mesma pergunta para outra conta é outra parte. */
  achar(tipo: TipoDeTrabalho, pedido: string, conta?: string) {
    const mesmas = [...this.lista].filter(p => p.tipo === tipo);
    return mesmas.find(p => p.pedidos.has(chave(pedido, conta))) ?? mesmas.find(p => pedido.trim() === `parte ${p.numero}`);
  }

  /** Entra no texto que faz o líder continuar, então toda chamada anterior já morreu. */
  recado() {
    if (!this.lista.size) return '';
    for (const p of this.lista) p.perdida = true;
    const partes = [...this.lista].map(p => `- tipo ${p.tipo}, pedido "parte ${p.numero}": ${p.resumo}`);
    return `\nO que você já pediu por parte_com continua. Para receber cada resultado, sem refazer, chame parte_com com este tipo e este pedido:\n${partes.join('\n')}`;
  }

  pedir(tipo: TipoDeTrabalho, pedido: string, iniciar: (sinal: AbortSignal) => Promise<ResultadoDaParte>, conta?: string) {
    this.sinal.throwIfAborted();
    const antes = this.achar(tipo, pedido, conta);
    if (antes) {
      antes.pedidos.add(chave(pedido, conta));
      antes.perdida = false;
      return antes.fim;
    }
    const parte: Parte = { numero: ++this.numero, tipo, pedidos: new Set([chave(pedido, conta)]), resumo: pedido.replace(/\s+/g, ' ').slice(0, 120), pronta: false, perdida: false, fim: iniciar(this.sinal).then(r => {
      parte.pronta = true;
      return r;
    }, erro => { this.lista.delete(parte); throw erro; }) };
    // Ninguém escuta a parte perdida até o líder voltar.
    parte.fim.catch(() => {});
    this.lista.add(parte);
    return parte.fim;
  }

  /** Só o recibo da ferramenta na saída da IA prova que o líder recebeu. */
  registrar(ev: Record<string, any>) {
    const entregar = (a: Record<string, unknown> | undefined) => {
      for (const p of this.lista) if (p.pronta && p.tipo === a?.tipo && p.pedidos.has(chave(String(a.pedido), a.conta))) this.lista.delete(p);
    };
    const i = ev.item;
    if (ev.type === 'item.completed' && i?.type === 'mcp_tool_call' && i.server === 'night' && i.tool === 'parte_com' &&
      !i.error && (i.status === 'completed' || (!i.status && i.result))) entregar(i.arguments);
    if (!Array.isArray(ev.message?.content)) return;
    for (const p of ev.message.content) {
      if (p?.type === 'tool_use' && p.name === 'mcp__night__parte_com' && p.input) this.chamadas.set(p.id, p.input);
      if (p?.type === 'tool_result' && this.chamadas.has(p.tool_use_id)) { entregar(this.chamadas.get(p.tool_use_id)); this.chamadas.delete(p.tool_use_id); }
    }
  }
}

export const DONO_DO_TIPO: Record<TipoDeTrabalho, Motor> = { pagina: 'codex', imagem: 'codex', pdf: 'codex', produto: 'codex', pesquisa: 'claude', oferta: 'claude' };
export const NOME_DA_IA: Record<Motor, string> = { claude: 'Claude', codex: 'ChatGPT' };
export const outra = (m: Motor): Motor => (m === 'claude' ? 'codex' : 'claude');

// A ferramenta recebe o tipo escolhido pelo modelo. Texto livre não determina o motor.
type Pedido = string | { tipo: TipoDeTrabalho };
export function tiposDoTrabalho(pedido: Pedido): TipoDeTrabalho[] {
  return typeof pedido === 'string' ? [] : [pedido.tipo];
}

export type Contas = Record<Motor, boolean>;
export interface Escolha {
  motor: Motor;
  tipos: TipoDeTrabalho[];
  /** O que vai junto do pedido, para o bot saber o que falta. */
  recado: string | null;
}

export function escolherIA(_bot: Pick<Bot, 'titulo' | 'motor'>, pedido: Pedido, contas: Contas, _daSessao?: Motor | null): Escolha {
  const tipos = tiposDoTrabalho(pedido);
  const tipo = tipos[0];
  const motor = tipo ? DONO_DO_TIPO[tipo] : 'codex';
  const recado = tipo === 'imagem' && !contas.codex ? 'Só o ChatGPT cria imagens. Conecte a conta em Ajustes.' : null;
  return { motor, tipos, recado };
}
