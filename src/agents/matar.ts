import { spawn } from 'node:child_process';

/**
 * Encerra um processo e os filhos dele sem parar o servidor. O taskkill pode levar minutos com o Windows
 * sobrecarregado: esperar por ele de forma síncrona congelava a voz e a tela.
 */
export function matarArvore(pid: number, esperaMs = 5000): Promise<boolean> {
  if (process.platform !== 'win32') {
    try { process.kill(-pid, 'SIGKILL'); return Promise.resolve(true); } catch { return Promise.resolve(false); }
  }
  return new Promise((ok) => {
    const so = (): boolean => { try { process.kill(pid, 'SIGKILL'); return true; } catch { return false; } };
    try {
      const arvore = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      const t = setTimeout(() => {
        arvore.unref();
        try { arvore.kill(); } catch { /* O prazo também vale para o taskkill. */ }
        ok(so());
      }, esperaMs);
      arvore.once('error', () => { clearTimeout(t); ok(so()); });
      arvore.once('exit', c => { clearTimeout(t); ok(c === 0); });
    } catch { ok(so()); }
  });
}
