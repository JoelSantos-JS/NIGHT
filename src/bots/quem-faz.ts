import type { Bot, Motor } from './registry.ts';

export const TIPOS_DE_TRABALHO = ['pagina', 'imagem', 'pdf', 'produto', 'pesquisa', 'oferta'] as const;
export type TipoDeTrabalho = (typeof TIPOS_DE_TRABALHO)[number];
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
