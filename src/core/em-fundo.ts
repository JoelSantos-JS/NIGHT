import { parentPort, Worker, workerData } from 'node:worker_threads';

export const INTERROMPIDO = 'O trabalho em segundo plano foi interrompido.';
const PRAZO = 10 * 60_000;

// Uma fila por módulo. Só manda o próximo trabalho depois da resposta, inclusive em caso de erro.
export function emFundo<T extends Record<string, (...args: any[]) => unknown>>(url: string, tarefas: T, manter?: () => boolean) {
  if (parentPort && workerData?.fila === url) parentPort.on('message', async ({ nome, args }) => {
    try { parentPort!.postMessage({ valor: await tarefas[nome]!(...args) }); }
    catch (erro) { parentPort!.postMessage({ erro, campos: erro instanceof Error ? { ...erro } : undefined }); }
  });

  let worker: Worker | undefined, fim: NodeJS.Timeout | undefined;
  let fila = Promise.resolve();
  const abrir = () => {
    const w = new Worker(new URL(url), {
      workerData: { fila: url }, execArgv: url.endsWith('.ts') ? ['--experimental-transform-types', '--no-warnings'] : [],
    });
    // Se morrer sem ninguém esperando, não derruba o programa, e o próximo pedido abre outro.
    const morreu = () => { if (worker === w) worker = undefined; };
    return w.on('error', morreu).on('exit', morreu);
  };
  return function executar<K extends keyof T>(nome: K, ...args: Parameters<T[K]>) {
    const vez = fila.then(() => new Promise<Awaited<ReturnType<T[K]>>>((ok, falha) => {
      clearTimeout(fim);
      const w = worker ??= abrir();
      // Trabalho preso não segura a fila para sempre: encerrar o worker cai no 'exit' abaixo.
      const prazo = setTimeout(() => void w.terminate(), PRAZO).unref();
      const saiu = () => erro(Error(INTERROMPIDO));
      const erro = (e: unknown) => { clearTimeout(prazo); if (worker === w) worker = undefined; falha(e); };
      w.once('exit', saiu).once('error', erro).once('message', r => {
        clearTimeout(prazo);
        w.off('exit', saiu).off('error', erro);
        if (!manter?.()) fim = setTimeout(() => { worker = undefined; void w.terminate(); }, 30_000).unref();
        w.unref();
        if ('erro' in r) falha(r.campos ? Object.assign(r.erro, r.campos) : r.erro); else ok(r.valor);
      });
      w.ref();
      try { w.postMessage({ nome, args }); } catch (e) { erro(e); void w.terminate(); }
    }));
    fila = vez.then(() => {}, () => {});
    return vez;
  };
}
