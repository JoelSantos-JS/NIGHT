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
    // Demorou: derruba ao menos o processo principal. O taskkill segue atrás dos filhos.
    const t = setTimeout(() => ok(so()), esperaMs);
    t.unref();
    spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
      .on('error', () => { clearTimeout(t); ok(so()); })
      .on('exit', (c) => { clearTimeout(t); ok(c === 0); });
  });
}
