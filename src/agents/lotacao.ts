// "Selected model is at capacity. Please try a different model." O Codex dorme minutos antes de tentar o mesmo modelo de novo
// (visto em 30/12: 313 e 334 s), enquanto o outro modelo atende na hora. Quem recebe o aviso anota aqui e todos usam o outro.

import { OPCOES } from './modelos.ts';

const DESCANSO_MS = 3 * 60_000, MAXIMO_MS = 24 * 60_000;
const ate = new Map<string, number>(), descansos = new Map<string, number>();
const [padrao] = OPCOES.codex;
const cheio = (modelo: string) => (ate.get(modelo) ?? 0) > Date.now();

/** O servidor recusou por lotação? Queda de rede não conta: aí o mesmo modelo serve. */
export const avisoDeLotacao = (erro: unknown): boolean => /serverOverloaded|at capacity/.test(JSON.stringify(erro) ?? '');

/** Se ele volta a lotar logo depois do descanso, o próximo é o dobro: cada nova tentativa custa segundos de quem espera. */
export function lotou(modelo = padrao!.id): void {
  const agora = Date.now(), fim = ate.get(modelo) ?? 0, antes = descansos.get(modelo) ?? 0;
  if (fim > agora) return;
  const descanso = agora - fim < antes ? Math.min(antes * 2, MAXIMO_MS) : DESCANSO_MS;
  descansos.set(modelo, descanso);
  ate.set(modelo, agora + descanso);
}

/** O modelo pedido, ou outro se ele estiver lotado agora. Vazio é o padrão da conta. */
export function livre(modelo?: string): string | undefined {
  if (!cheio(modelo ?? padrao!.id)) return modelo;
  return OPCOES.codex.find(o => o.id !== (modelo ?? padrao!.id) && !cheio(o.id))?.id ?? modelo;
}

export const esquecerLotacao = (): void => { ate.clear(); descansos.clear(); };
