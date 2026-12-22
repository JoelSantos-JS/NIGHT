// Do Codex 0.174 em diante a voz ao vivo usa a voz escolhida na conta do ChatGPT, e não a de cada sessão. O próprio
// Codex sabe ler e trocar essa escolha (account/voiceSettings). Com a permissão do dono, o DarkLune põe a voz do bot,
// abre a sessão e devolve a dele logo em seguida. Uma abertura por vez: duas trocas juntas dariam a voz errada.
import type { RpcCliente } from './voz-ao-vivo.ts';
import { generoPelaDescricao, type Vozes } from '../bots/genero.ts';

let fila: Promise<unknown> = Promise.resolve();

export interface VozDaConta { voz: string; nome: string; descricao: string; amostra: string }

export async function lerDaConta(rpc: RpcCliente): Promise<{ escolhida: string; vozes: VozDaConta[] }> {
  const r = await rpc.pedir('account/voiceSettings/read', {}) as { selected?: unknown; voices?: unknown };
  if (typeof r.selected !== 'string' || !Array.isArray(r.voices)) throw new Error('o Codex não mostrou as vozes da conta');
  const t = (v: unknown) => (typeof v === 'string' ? v.slice(0, 500) : '');
  return {
    escolhida: r.selected,
    vozes: r.voices.filter((v): v is Record<string, unknown> => typeof v === 'object' && v !== null && typeof (v as { voice?: unknown }).voice === 'string')
      .map((v) => ({ voz: t(v.voice), nome: t(v.name), descricao: [t(v.description), t(v.accent)].filter(Boolean).join(', '), amostra: t(v.previewUrl) })),
  };
}

/** Abre com a voz pedida e devolve a da conta, dê certo ou não. Diz com que voz a sessão ficou. */
export function abrirComVozDaConta<T>(rpc: RpcCliente, vozes: Vozes, pedida: string | null, abrir: () => Promise<T>): Promise<{ saiu: T; voz: string | null; aviso: string | null }> {
  const vez = fila.then(async () => {
    const conta = await lerDaConta(rpc).catch(() => null);
    if (!conta) return { saiu: await abrir(), voz: null, aviso: 'Não consegui ler as vozes da sua conta: falei com a que está escolhida nela.' };
    for (const v of conta.vozes) { const genero = generoPelaDescricao(v.descricao); if (genero) vozes.anotar(v.voz, { genero, fonte: 'conta', descricao: v.descricao }); }
    // Sobrou troca de uma vez em que o programa caiu no meio: a voz dele é a guardada, não a que está lá.
    const dele = vozes.vozDaConta ?? conta.escolhida;
    const por = (voice: string) => rpc.pedir('account/voiceSettings/write', { voice });
    const pode = vozes.trocarNaConta && pedida !== null && conta.vozes.some((v) => v.voz === pedida);
    const quer = pode ? pedida : dele;
    let atual = conta.escolhida; let aviso: string | null = null;
    try {
      if (quer !== atual) { vozes.vozDaConta = dele; await por(quer); atual = quer; }
    } catch { aviso = 'O ChatGPT não deixou trocar a voz agora: falei com a da sua conta.'; }
    if (!aviso && pedida && atual !== pedida) {
      aviso = vozes.trocarNaConta ? `A sua conta não tem a voz ${pedida}: falei com a ${atual}.`
        : 'Este Codex usa uma voz só para todos os bots. Em Ajustes, Vozes do time, dá para ligar uma voz para cada um.';
    }
    try { return { saiu: await abrir(), voz: atual, aviso }; } finally {
      if (vozes.vozDaConta) {
        try { if (atual !== dele) await por(dele); vozes.vozDaConta = null; } catch { /* fica guardada: a próxima abertura devolve */ }
      }
    }
  });
  fila = vez.catch(() => {});
  return vez;
}
