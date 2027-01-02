// Roteiro pela assinatura do dono (Codex e, se ele falhar, Claude), sem chave de API.
import { GeradorIndisponivel, type ScriptGenerator, type ScriptMessage } from './script.ts';

export interface IaDoRoteiro {
  nome: string;
  /** Falso quando não há conta livre agora. */
  livre: () => boolean;
  /** Quando a conta volta, em milissegundos. null quando não dá para saber. */
  volta: () => number | null;
  perguntar: (texto: string) => Promise<string>;
}

const juntar = (m: readonly ScriptMessage[]) => m.map((x) => (x.role === 'system' ? x.content : `\n--- Pedido ---\n${x.content}`)).join('\n');

export function geradorDaAssinatura(ias: readonly IaDoRoteiro[]): ScriptGenerator {
  return async (mensagens) => {
    const texto = juntar(mensagens);
    const erros: string[] = [];
    for (const ia of ias) {
      if (!ia.livre()) continue;
      try { return await ia.perguntar(texto); } catch (e) { erros.push(`${ia.nome}: ${e instanceof Error ? e.message : String(e)}`); }
    }
    const voltas = ias.map((ia) => ia.volta()).filter((v): v is number => v !== null && Number.isFinite(v));
    // Uma conta que acabou de bater no limite deixa de estar livre: isso é espera. Livre e falhando é defeito de verdade.
    if (erros.length && ias.some((ia) => ia.livre())) throw new Error(`o roteiro não saiu: ${erros.join('; ').slice(0, 400)}`);
    throw new GeradorIndisponivel('Nenhuma conta de IA está livre para escrever o roteiro.', voltas.length ? Math.min(...voltas) : undefined);
  };
}
