import { execFile, spawn, type SpawnOptions } from 'node:child_process';
import { promisify } from 'node:util';
import { Socket } from 'node:net';
import type { Writable } from 'node:stream';

interface Filho {
  stdin?: Writable | null;
  on(evento: 'error', ouvir: () => void): void;
  once(evento: 'exit', ouvir: (codigo: number | null) => void): void;
  kill(): void;
  unref?(): void;
}
interface Opcoes {
  spawn?: (bin: string, args: string[], opcoes: SpawnOptions) => Filho;
  plataforma?: NodeJS.Platform;
}

// ES_CONTINUOUS | ES_SYSTEM_REQUIRED. O fim do pipe (inclusive se o pai cair)
// encerra a thread que mantém a solicitação. A tela segue o ajuste do sistema.
const WINDOWS = `
Add-Type -Namespace Turno -Name Energia -MemberDefinition '
[System.Runtime.InteropServices.DllImport("kernel32.dll")]
public static extern uint SetThreadExecutionState(uint flags);'
if ([Turno.Energia]::SetThreadExecutionState(2147483649)) {
  [void][Console]::In.ReadToEnd()
}`;

const powershell = (script: string) => ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];

const OCIOSO = `
$ErrorActionPreference = 'Stop'
Add-Type -Namespace Turno -Name Entrada -MemberDefinition '
[System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)]
struct LASTINPUTINFO { public uint cbSize, dwTime; }
[System.Runtime.InteropServices.DllImport("user32.dll")]
static extern bool GetLastInputInfo(ref LASTINPUTINFO info);
public static uint Segundos() {
  var info = new LASTINPUTINFO { cbSize = 8 };
  if (!GetLastInputInfo(ref info)) throw new System.InvalidOperationException();
  return unchecked((uint)System.Environment.TickCount - info.dwTime) / 1000;
}'
[Turno.Entrada]::Segundos()`;

export async function segundosOciosos(o: { plataforma?: NodeJS.Platform; executar?(bin: string, args: string[]): Promise<string> } = {}): Promise<number> {
  if ((o.plataforma ?? process.platform) !== 'win32') throw Error('Medição de ociosidade indisponível.');
  const executar = o.executar ?? (async (bin, args) => (await promisify(execFile)(bin, args, { windowsHide: true, timeout: 20_000 })).stdout);
  const saida = (await executar('powershell.exe', powershell(OCIOSO))).trim();
  const segundos = Number(saida);
  if (!saida || !Number.isSafeInteger(segundos) || segundos < 0) throw Error('Ociosidade inválida.');
  return segundos;
}

function iniciar(o: Opcoes, bin: string, args: string[], entrada = false) {
  try {
    const filho = (o.spawn ?? spawn)(bin, args, {
      windowsHide: true, stdio: entrada ? ['pipe', 'ignore', 'ignore'] : 'ignore',
    });
    filho.on('error', () => {});
    filho.stdin?.on('error', () => {});
    if (filho.stdin instanceof Socket) filho.stdin.unref();
    filho.unref?.();
    return filho;
  } catch { return null; }
}

export class Acordado {
  private filho: Filho | null = null;
  constructor(private readonly o: Opcoes = {}) {}

  ligar(): void {
    if (this.filho) return;
    const plataforma = this.o.plataforma ?? process.platform;
    const filho = plataforma === 'win32'
      ? iniciar(this.o, 'powershell.exe', powershell(WINDOWS), true)
      : plataforma === 'darwin' ? iniciar(this.o, 'caffeinate', ['-i', '-w', String(process.pid)])
      : plataforma === 'linux' ? iniciar(this.o, 'systemd-inhibit', ['--what=sleep:idle', '--mode=block', 'cat'], true)
      : null;
    if (!filho) return;
    this.filho = filho;
    const saiu = () => { if (this.filho === filho) this.filho = null; };
    filho.on('error', saiu);
    filho.once('exit', saiu);
  }

  soltar(): void {
    const filho = this.filho;
    this.filho = null;
    if (!filho) return;
    try {
      if (filho.stdin) filho.stdin.end();
      else filho.kill();
    } catch { /* Já terminou. */ }
  }
}

export function desligarPc(segundos: number, o: Opcoes = {}): { cancelar(): void } {
  const plataforma = o.plataforma ?? process.platform;
  const prazo = Math.ceil(segundos);
  if (!Number.isFinite(prazo) || segundos < 0) return { cancelar() {} };
  if (plataforma === 'win32') {
    const filho = iniciar(o, 'shutdown.exe', ['/s', '/t', String(prazo)]);
    // /a é global. Só cancele se este agendamento tiver sido aceito.
    let aceito = false, cancelado = false;
    const cancelar = () => {
      cancelado = true;
      if (!aceito) return;
      aceito = false;
      iniciar(o, 'shutdown.exe', ['/a']);
    };
    filho?.once('exit', codigo => {
      aceito = codigo === 0;
      if (cancelado) cancelar();
    });
    return { cancelar };
  }
  // O shutdown desses sistemas agenda em minutos. Conte os segundos no programa.
  if ((plataforma !== 'linux' && plataforma !== 'darwin') || prazo * 1000 > 2_147_483_647) return { cancelar() {} };
  const timer = setTimeout(() => iniciar(o, 'shutdown', ['-h', 'now']), prazo * 1000);
  return { cancelar() { clearTimeout(timer); } };
}
