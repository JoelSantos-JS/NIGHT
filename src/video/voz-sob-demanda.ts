// A voz dos vídeos no modo servidor: liga quando um vídeo precisa narrar e desliga depois de um tempo parada.
// Não abre microfone nem carrega o que ouve.
import { VoiceUnavailableError } from './agent.ts';
import type { Synth } from './narrate.ts';

export interface ServicoDeVoz { start(): Promise<unknown>; synthesizeToFile: Synth; close(): Promise<void> }

export function vozSobDemanda(criar: () => ServicoDeVoz, ociosoMs = 10 * 60_000): { synth: Synth; fechar: () => Promise<void> } {
  let ligada: Promise<ServicoDeVoz> | null = null, timer: NodeJS.Timeout | undefined, usando = 0;
  const fechar = async () => {
    clearTimeout(timer);
    const p = ligada;
    ligada = null;
    await p?.then((v) => v.close()).catch(() => undefined);
  };
  const obter = () => {
    clearTimeout(timer);
    ligada ??= (async () => {
      const v = criar();
      try { await v.start(); } catch (e) { throw new VoiceUnavailableError(`serviço de voz não está rodando: ${e instanceof Error ? e.message : String(e)}`); }
      return v;
    })();
    ligada.catch(() => { ligada = null; });
    return ligada;
  };
  return {
    fechar,
    synth: async (texto, idioma, arquivo, opcoes) => {
      usando++;
      const minha = obter();
      try {
        return await (await minha).synthesizeToFile(texto, idioma, arquivo, opcoes);
      } catch (e) {
        // O processo caiu: a próxima fala sobe outro.
        if (/não está rodando|saiu \(código/.test(String(e)) && ligada === minha) ligada = null;
        throw e;
      } finally {
        if (--usando === 0) { timer = setTimeout(() => { void fechar(); }, ociosoMs); timer.unref(); }
      }
    },
  };
}
