import { AsyncLocalStorage } from 'node:async_hooks';

const relogio = new AsyncLocalStorage<{ pedido: string; inicio: number }>();

export function medirChat<T>(pedido: string, inicio: number, executar: () => T): T {
  return process.env.NIGHT_MEDIR_CHAT === '1' ? relogio.run({ pedido, inicio }, executar) : executar();
}

// Só durações, contagens e o id local. Etapas paralelas se sobrepõem.
export function marca(etapa: string, desde?: number, dados?: Record<string, number | boolean>) {
  const chat = relogio.getStore();
  if (!chat) return;
  const agora = performance.now();
  console.info('[chat]', JSON.stringify({ pedido: chat.pedido, etapa, ms: Math.round(agora - chat.inicio),
    ...(desde === undefined ? {} : { duracao: +(agora - desde).toFixed(1) }), ...dados }));
}
