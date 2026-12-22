// Quem classifica a frase com cara de comando que nenhuma regra pegou (D-034). Era o modelo local; agora é um modelo
// pequeno da assinatura: Claude haiku e, se ele falhar, o Codex. Prazo curto: se demorar, a frase vira conversa.

import type { Classificador } from '../core/interfaces.ts';
import { JuizClaude, JuizCodex } from '../bots/checagem.ts';

const PRAZO_MS = 20_000;

export class ClassificadorEmOrdem implements Classificador {
  id: string;
  constructor(private readonly opcoes: { id: string; perguntar(prompt: string): Promise<string> }[]) {
    this.id = opcoes[0]?.id ?? 'none';
  }
  async perguntar(prompt: string): Promise<string> {
    let erro: unknown = new Error('nenhum classificador ligado');
    for (const o of this.opcoes) {
      try {
        const r = await o.perguntar(prompt);
        this.id = o.id;
        return r;
      } catch (e) { erro = e; }
    }
    throw erro;
  }
}

/** NIGHT_CLASSIFICADOR=off desliga (só as regras; frase ambígua vira conversa). */
export function classificadorDaAssinatura(): Classificador | null {
  if (process.env.NIGHT_CLASSIFICADOR === 'off') return null;
  const modelo = process.env.NIGHT_CLASSIFICADOR_MODEL ?? 'haiku';
  const claude = new JuizClaude(modelo, undefined, PRAZO_MS, 'classificador');
  const codex = new JuizCodex(undefined, undefined, PRAZO_MS, 'classificador');
  return new ClassificadorEmOrdem([
    { id: `claude:${modelo}`, perguntar: (p) => claude.perguntar(p) },
    { id: codex.id.replace(/^juiz:/, ''), perguntar: (p) => codex.perguntar(p) },
  ]);
}
