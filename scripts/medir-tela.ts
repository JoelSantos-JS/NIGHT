// Windows, com a tela desbloqueada: npx tsx scripts/medir-tela.ts
// Só números saem daqui. As imagens e os títulos ficam em memória.
import { execFileSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { setTimeout as esperar } from 'node:timers/promises';
import { Computador, MaoWindows } from '../src/casa/computador.ts';
import { TelaAoVivo } from '../src/casa/tela-ao-vivo.ts';

function processo(pid: number) {
  const resultado = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `Get-Process -Id ${pid} | Select-Object CPU,WorkingSet64,PeakWorkingSet64 | ConvertTo-Json -Compress`],
    { windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  return JSON.parse(resultado) as { CPU: number; WorkingSet64: number; PeakWorkingSet64: number };
}

const vivo = new TelaAoVivo();
const pc = new Computador(new MaoWindows());
const mib = (n: number) => (n / 1048576).toFixed(2);
try {
  if (process.platform !== 'win32') throw Error();
  const inicio = performance.now();
  for (let i = 0; i < 3; i++) await pc.ver();
  console.log('Antes, média de 3 fotos em ms', ((performance.now() - inicio) / 3).toFixed(2));
  const abrir = performance.now();
  if (!await vivo.comecar('teste') || !vivo.pid) throw Error();
  console.log('Primeiro quadro ao vivo em ms', (performance.now() - abrir).toFixed(2));
  const pid = vivo.pid;
  const a = processo(pid);
  const desde = performance.now();
  await esperar(10_000);
  const b = processo(pid);
  const segundos = (performance.now() - desde) / 1000;
  if (!vivo.estado.ativa || vivo.pid !== pid) throw Error();
  const ler = performance.now();
  for (let i = 0; i < 1000; i++) vivo.ver('teste', pc);
  console.log('Depois, média de 1000 leituras em ms', ((performance.now() - ler) / 1000).toFixed(5));
  console.log('CPU do PowerShell em % da máquina', (100 * (b.CPU - a.CPU) / segundos / availableParallelism()).toFixed(2));
  console.log('Memória do PowerShell em MiB, atual e pico', mib(b.WorkingSet64), mib(b.PeakWorkingSet64));
  console.log('Imagens em memória no Node em MiB', mib(vivo.bytes));
} catch {
  console.error('Não consegui medir. Confira se está no Windows com a tela desbloqueada e o PowerShell disponível.');
  process.exitCode = 1;
} finally { vivo.parar(); }
