import { emFundo } from '../src/core/em-fundo.ts';
export const fundo = emFundo(import.meta.url, {
  eco: (x: string) => x,
  morrer: () => { process.exit(1); },
  cair: () => { setTimeout(() => { throw new Error('caiu ocioso'); }, 20); return 'ok'; },
});
