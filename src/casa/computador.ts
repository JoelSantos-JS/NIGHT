// Usar o computador: o bot vê a tela de verdade, clica e escreve nela, quando não há outro jeito (um programa sem site e
// sem app conectado). Só com a pessoa na conversa e depois do sim dela, que vale para aquele pedido. O que compra,
// publica, manda para fora ou apaga pergunta de novo, um por um. Mexeu no mouse? O bot para e olha a tela outra vez.
//
// Windows: PowerShell com as funções do próprio sistema, nada para instalar. Linux: xdotool e ImageMagick, se houver.

import { spawn } from 'node:child_process';
import { existsSync as existe } from 'node:fs';
import { agentEnv } from '../agents/env.ts';
import { PERIGO } from './navegador.ts';

const LARGURA = 1280;
export type Acao = 'clicar' | 'duplo' | 'direito' | 'arrastar' | 'escrever' | 'tecla' | 'rolar';
export interface Gesto { acao: Acao; x?: number; y?: number; ate_x?: number; ate_y?: number; texto?: string; tecla?: string; para?: 'baixo' | 'cima'; oque: string; muda_fora?: boolean }
export interface Tela { png: Buffer; largura: number; altura: number; janela: string; monitor: number; monitores: number; mudouAntesDoGesto?: boolean }
/** x e y são do mouse, na área inteira; x0 e y0, onde o monitor começa nela. */
export interface Medida { largura: number; altura: number; x: number; y: number; janela: string; idJanela?: string; monitorAtivo?: number; x0?: number; y0?: number; monitor?: number; monitores?: number }
/** A mão: o que muda de um sistema para outro. */
export interface Mao { disponivel(): boolean; medir(monitor?: number): Promise<Medida>; foto(largura: number, monitor?: number): Promise<Buffer>; fazer(g: Gesto, vista?: Medida): Promise<void | false> }

const SEM_SINAIS = /^[a-z0-9]+$/;
const TECLAS: Record<string, [linux: string, windows: number]> = { enter: ['Return', 13], tab: ['Tab', 9], esc: ['Escape', 27], espaco: ['space', 32], apagar: ['BackSpace', 8], delete: ['Delete', 46], cima: ['Up', 38], baixo: ['Down', 40], esquerda: ['Left', 37], direita: ['Right', 39], home: ['Home', 36], end: ['End', 35], pageup: ['Prior', 33], pagedown: ['Next', 34], ctrl: ['ctrl', 17], shift: ['shift', 16], alt: ['alt', 18], win: ['super', 91] };
/** "ctrl+s" vira as teclas do sistema. */
export function lerTecla(t: string): [string, number][] {
  return t.toLowerCase().split('+').map((p) => p.trim()).map((p): [string, number] => {
    const c = TECLAS[p]; if (c) return c;
    const f = /^f([1-9]|1[0-2])$/.exec(p); if (f) return [p.toUpperCase(), 111 + Number(f[1])];
    if (p.length === 1 && SEM_SINAIS.test(p)) return [p, p.toUpperCase().charCodeAt(0)];
    throw new Error(`não conheço a tecla "${p}". Use letras, números, f1 a f12 e: ${Object.keys(TECLAS).join(', ')}`);
  });
}

function rodar(bin: string, args: string[], entrada = ''): Promise<Buffer> {
  return new Promise((ok, erro) => {
    const f = spawn(bin, args, { env: { ...agentEnv(), ...(process.platform === 'linux' ? { LC_ALL: 'C.UTF-8' } : {}), ...(process.env.DISPLAY ? { DISPLAY: process.env.DISPLAY } : {}), ...(process.env.XAUTHORITY ? { XAUTHORITY: process.env.XAUTHORITY } : {}) }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const saiu: Buffer[] = []; let err = ''; const t = setTimeout(() => f.kill('SIGKILL'), 20_000);
    f.stdout.on('data', (d: Buffer) => saiu.push(d)); f.stderr.on('data', (d: Buffer) => { err = (err + d).slice(-600); });
    f.on('error', (e) => { clearTimeout(t); erro(new Error(`não consegui usar a tela: ${e.message}`)); });
    f.on('close', (c) => { clearTimeout(t); c === 0 ? ok(Buffer.concat(saiu)) : erro(new Error(`não consegui usar a tela: ${err.trim().split('\n').at(-1) || `código ${c}`}`)); });
    f.stdin.on('error', () => undefined); f.stdin.end(entrada);
  });
}

export class MaoLinux implements Mao {
  private tem: boolean | null = null;
  disponivel(): boolean { return Boolean(process.env.DISPLAY) && (this.tem ??= (process.env.PATH ?? '').split(':').some((d) => d && existe(`${d}/xdotool`)) && (process.env.PATH ?? '').split(':').some((d) => d && existe(`${d}/import`))); }
  async medir(): Promise<Medida> {
    const g = String(await rodar('xdotool', ['getdisplaygeometry', 'getmouselocation', '--shell'])); const n = (k: RegExp) => Number(k.exec(g)?.[1] ?? 0);
    const idJanela = String(await rodar('xdotool', ['getwindowfocus'])).trim();
    const janela = await rodar('xdotool', ['getwindowname', idJanela]).then((b) => String(b).trim(), () => '');
    return { largura: n(/^(\d+) \d+/m), altura: n(/^\d+ (\d+)/m), x: n(/X=(\d+)/), y: n(/Y=(\d+)/), janela, idJanela };
  }
  foto(largura: number): Promise<Buffer> { return rodar('import', ['-silent', '-window', 'root', '-resize', `${largura}x>`, 'png:-']); }
  async fazer(g: Gesto): Promise<void> {
    const ir = ['mousemove', String(g.x), String(g.y)];
    if (g.acao === 'clicar') await rodar('xdotool', [...ir, 'click', '1']);
    else if (g.acao === 'duplo') await rodar('xdotool', [...ir, 'click', '--repeat', '2', '--delay', '80', '1']);
    else if (g.acao === 'direito') await rodar('xdotool', [...ir, 'click', '3']);
    else if (g.acao === 'arrastar') await rodar('xdotool', [...ir, 'mousedown', '1', 'sleep', '0.15', 'mousemove', String(g.ate_x), String(g.ate_y), 'sleep', '0.15', 'mouseup', '1']);
    else if (g.acao === 'rolar') await rodar('xdotool', [...(g.x === undefined ? [] : ir), 'click', '--repeat', '5', '--delay', '30', g.para === 'cima' ? '4' : '5']);
    else if (g.acao === 'escrever') { for (const [i, l] of g.texto!.replace(/\r/g, '').split('\n').entries()) { if (i) await rodar('xdotool', ['key', 'Return']); if (l) await rodar('xdotool', ['type', '--delay', '12', '--file', '-'], l); } }
    else await rodar('xdotool', ['key', lerTecla(g.tecla!).map((t) => t[0]).join('+')]);
  }
}

/** O que o PowerShell precisa saber do Windows. Os valores do gesto entram por JSON na entrada, nunca colados no código. */
const BASE_WINDOWS = `$ErrorActionPreference='Stop'; $u=New-Object Text.UTF8Encoding $false
function Sai($t) { $o=[Console]::OpenStandardOutput(); $q=$u.GetBytes($t); $o.Write($q,0,$q.Length); $o.Flush() }
Add-Type -AssemblyName System.Drawing,System.Windows.Forms
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class M {
 [StructLayout(LayoutKind.Sequential)] public struct P { public int X; public int Y; }
 [StructLayout(LayoutKind.Sequential)] struct K { public ushort vk; public ushort scan; public uint flags; public uint time; public IntPtr extra; }
 [StructLayout(LayoutKind.Sequential)] struct R { public int dx; public int dy; public uint data; public uint flags; public uint time; public IntPtr extra; }
 [StructLayout(LayoutKind.Explicit)] struct U { [FieldOffset(0)] public R m; [FieldOffset(0)] public K k; }
 [StructLayout(LayoutKind.Sequential)] struct I { public uint type; public U u; }
 [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
 [DllImport("user32.dll")] public static extern bool GetCursorPos(out P p);
 [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
 [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr desktop);
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern bool GetUserObjectInformation(IntPtr h, int i, StringBuilder name, int size, out int n);
 public static bool Aberta() {
   var d = OpenInputDesktop(0, false, 1);
   if (d == IntPtr.Zero) return false;
   var nome = new StringBuilder(256); int n;
   try { return GetUserObjectInformation(d, 2, nome, 512, out n) && nome.ToString() == "Default"; }
   finally { CloseDesktop(d); }
 }
 static int[] anterior = new int[64*36];
 public static bool MudouMuito(System.Drawing.Bitmap foto) {
   int mudou = 0;
   for (int i = 0; i < anterior.Length; i++) {
     int cor = foto.GetPixel((i%64)*foto.Width/64, (i/64)*foto.Height/36).ToArgb();
     if (cor != anterior[i]) mudou++;
     anterior[i] = cor;
   }
   return mudou > anterior.Length / 5;
 }
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
 [DllImport("user32.dll", SetLastError=true)] static extern uint SendInput(uint n, I[] i, int size);
 static void Manda(I i) { if (SendInput(1, new I[] { i }, Marshal.SizeOf(typeof(I))) != 1) throw new Exception("o Windows nao deixou mexer nesta janela"); }
 public static string Janela() { var s = new StringBuilder(300); GetWindowText(GetForegroundWindow(), s, 300); return s.ToString(); }
 public static void Mouse(uint flags, int data) { var i = new I(); i.type = 0; i.u.m.flags = flags; i.u.m.data = unchecked((uint)data); Manda(i); }
 public static void Tecla(ushort vk, bool solta) { var i = new I(); i.type = 1; i.u.k.vk = vk; i.u.k.flags = (solta ? 2u : 0u) | ((vk >= 33 && vk <= 46) || vk == 91 ? 1u : 0u); Manda(i); }
 public static void Letra(char c) { foreach (uint f in new uint[] { 4, 6 }) { var i = new I(); i.type = 1; i.u.k.scan = c; i.u.k.flags = f; Manda(i); } }
}
'@
[void][M]::SetProcessDPIAware()`;
const WINDOWS = BASE_WINDOWS + `
$g=(New-Object IO.StreamReader ([Console]::OpenStandardInput()),$u).ReadToEnd() | ConvertFrom-Json
$p=New-Object M+P; [void][M]::GetCursorPos([ref]$p); $ts=@([Windows.Forms.Screen]::AllScreens | Sort-Object {$_.Bounds.X},{$_.Bounds.Y})
$q=[int]$g.monitor; if ($q -lt 1 -or $q -gt $ts.Count) { $f=[Windows.Forms.Screen]::FromPoint((New-Object Drawing.Point $p.X,$p.Y)).DeviceName; $q=1; for ($k=0; $k -lt $ts.Count; $k++) { if ($ts[$k].DeviceName -eq $f) { $q=$k+1 } } }; $b=$ts[$q-1].Bounds
$h=[M]::GetForegroundWindow()
$ativo=[array]::IndexOf(@($ts.DeviceName),[Windows.Forms.Screen]::FromHandle($h).DeviceName)+1
if ($g.vista -and ($h.ToString() -ne $g.vista.idJanela -or $ativo -ne $g.vista.monitorAtivo -or [M]::Janela() -cne $g.vista.janela)) { Sai 'mudou'; return }
switch ($g.acao) {
 'medir' { Sai (@{x0=$b.X;y0=$b.Y;monitor=$q;monitores=$ts.Count;largura=$b.Width;altura=$b.Height;x=$p.X;y=$p.Y;janela=[M]::Janela();idJanela=$h.ToString();monitorAtivo=$ativo} | ConvertTo-Json -Compress) }
 'foto' { $i=New-Object Drawing.Bitmap $b.Width,$b.Height; $d=[Drawing.Graphics]::FromImage($i); $d.CopyFromScreen($b.Location,[Drawing.Point]::Empty,$b.Size); $l=[Math]::Min($g.max,$b.Width); $r=New-Object Drawing.Bitmap $l,([int]($b.Height*$l/$b.Width)); $e=[Drawing.Graphics]::FromImage($r); $e.InterpolationMode='HighQualityBicubic'; $e.DrawImage($i,0,0,$r.Width,$r.Height); $m=New-Object IO.MemoryStream; $r.Save($m,[Drawing.Imaging.ImageFormat]::Png); Sai ([Convert]::ToBase64String($m.ToArray())) }
 'escrever' { foreach ($c in $g.texto.ToCharArray()) { if ($c -eq [char]10) { [M]::Tecla(13,$false); [M]::Tecla(13,$true) } elseif ($c -ne [char]13) { [M]::Letra($c) }; Start-Sleep -Milliseconds 8 } }
 'tecla' { foreach ($k in $g.codigos) { [M]::Tecla($k,$false) }; $v=@($g.codigos); [Array]::Reverse($v); foreach ($k in $v) { [M]::Tecla($k,$true) } }
 default {
  if ($null -ne $g.x) { [void][M]::SetCursorPos($g.x,$g.y); Start-Sleep -Milliseconds 60 }
  switch ($g.acao) {
   'clicar' { [M]::Mouse(2,0); [M]::Mouse(4,0) }
   'duplo' { [M]::Mouse(2,0); [M]::Mouse(4,0); Start-Sleep -Milliseconds 80; [M]::Mouse(2,0); [M]::Mouse(4,0) }
   'direito' { [M]::Mouse(8,0); [M]::Mouse(16,0) }
   'arrastar' { [M]::Mouse(2,0); Start-Sleep -Milliseconds 150; [void][M]::SetCursorPos($g.ate_x,$g.ate_y); Start-Sleep -Milliseconds 150; [M]::Mouse(4,0) }
   'rolar' { [M]::Mouse(0x800,$(if ($g.para -eq 'cima') {600} else {-600})) }
  }
 }
}`;
// O processo bloqueia na entrada entre fotos. Se a casa sair, o pipe fecha e ele sai junto.
const AO_VIVO = BASE_WINDOWS + `
$entrada=New-Object IO.StreamReader ([Console]::OpenStandardInput()),$u
while ($null -ne ($linha=$entrada.ReadLine())) {
  if (![M]::Aberta()) { Sai "bloqueada\n"; break }
  $ts=@([Windows.Forms.Screen]::AllScreens | Sort-Object {$_.Bounds.X},{$_.Bounds.Y})
  $h=[M]::GetForegroundWindow()
  $f=[Windows.Forms.Screen]::FromHandle($h).DeviceName
  $q=1
  for ($k=0; $k -lt $ts.Count; $k++) { if ($ts[$k].DeviceName -eq $f) { $q=$k+1 } }
  $b=$ts[$q-1].Bounds
  $p=New-Object M+P
  [void][M]::GetCursorPos([ref]$p)
  $meta=@{x0=$b.X;y0=$b.Y;monitor=$q;monitores=$ts.Count;largura=$b.Width;altura=$b.Height;x=$p.X;y=$p.Y;janela=[M]::Janela();idJanela=$h.ToString();monitorAtivo=$q}
  $i=$d=$r=$e=$m=$null
  try {
    $i=New-Object Drawing.Bitmap $b.Width,$b.Height
    $d=[Drawing.Graphics]::FromImage($i)
    $d.CopyFromScreen($b.Location,[Drawing.Point]::Empty,$b.Size)
    $l=[Math]::Min(${LARGURA},$b.Width)
    $r=New-Object Drawing.Bitmap $l,([int]($b.Height*$l/$b.Width))
    $e=[Drawing.Graphics]::FromImage($r)
    $e.DrawImage($i,0,0,$r.Width,$r.Height)
    $meta.muito=[M]::MudouMuito($r)
    $m=New-Object IO.MemoryStream
    $r.Save($m,[Drawing.Imaging.ImageFormat]::Png)
    if (![M]::Aberta()) { Sai "bloqueada\n"; break }
    Sai (($meta | ConvertTo-Json -Compress) + ' ' + [Convert]::ToBase64String($m.ToArray()) + "\n")
  } finally { foreach ($obj in @($e,$r,$d,$i,$m)) { if ($obj) { $obj.Dispose() } } }
}`;

export function abrirCapturaWindows() {
  const filho = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(AO_VIVO, 'utf16le').toString('base64')], { windowsHide: true, env: agentEnv(), stdio: ['pipe', 'pipe', 'ignore'] });
  let saiu = false, dados = '';
  let espera: ReturnType<typeof Promise.withResolvers<string>> | undefined;
  function fechar() {
    if (saiu) return;
    saiu = true;
    dados = '';
    espera?.reject(new Error('Captura interrompida.'));
    filho.kill();
  }
  filho.on('error', fechar).on('close', fechar);
  filho.stdin.on('error', fechar);
  filho.stdout.setEncoding('utf8').on('data', (parte: string) => {
    if (saiu) return;
    dados += parte;
    if (dados.length > 12 * 1024 * 1024) fechar();
    else if (dados.endsWith('\n')) { espera?.resolve(dados.trimEnd()); dados = ''; }
  });
  return {
    pid: filho.pid, fechar,
    async foto() {
      if (saiu) throw new Error('Captura encerrada.');
      espera = Promise.withResolvers<string>();
      const prazo = setTimeout(fechar, 10_000);
      try {
        filho.stdin.write('\n');
        const linha = await espera.promise;
        if (linha === 'bloqueada') return null;
        const i = linha.lastIndexOf(' ');
        const medida = JSON.parse(linha.slice(0, i)) as Medida & { muito: boolean };
        return { medida, png: Buffer.from(linha.slice(i + 1), 'base64'), muito: medida.muito };
      } finally { clearTimeout(prazo); espera = undefined; }
    },
  };
}

export class MaoWindows implements Mao {
  disponivel(): boolean { return process.platform === 'win32'; }
  private ps(g: object): Promise<Buffer> { return rodar('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(WINDOWS, 'utf16le').toString('base64')], JSON.stringify(g)); }
  async medir(monitor = 0): Promise<Medida> { return JSON.parse(String(await this.ps({ acao: 'medir', monitor }))) as Medida; }
  async foto(max: number, monitor = 0): Promise<Buffer> { return Buffer.from(String(await this.ps({ acao: 'foto', max, monitor })).trim(), 'base64'); }
  async fazer(g: Gesto, vista?: Medida): Promise<void | false> {
    // Abrir o PowerShell leva tempo. Confira outra vez dentro do processo que faz o gesto.
    const r = await this.ps({ ...g, vista, ...(g.acao === 'tecla' ? { codigos: lerTecla(g.tecla!).map((t) => t[1]) } : {}) });
    if (String(r) === 'mudou') return false;
  }
}

/** O que este gesto faz pode custar, sair daqui ou não ter volta? */
export const arriscado = (g: Gesto): boolean => g.muda_fora === true || PERIGO.test(g.oque) || (g.acao === 'tecla' && /delete|alt\+f4/.test(g.tecla ?? ''));

/** Um pedido usando a tela. Nasce com o sim da pessoa e morre no fim da resposta. */
export class Computador {
  private escala = 1; private onde: Medida | null = null; private limite = { l: 0, a: 0, x0: 0, y0: 0 }; private monitor = 0;
  constructor(private readonly mao: Mao, private readonly espera = 700) {}
  /** Sem `monitor`, segue no de antes; na primeira vez, o que está com o mouse. */
  async ver(monitor?: number): Promise<Tela> {
    const m = await this.mao.medir(monitor ?? this.monitor);
    return this.receber(m, await this.mao.foto(LARGURA, m.monitor ?? 1));
  }
  receber(m: Medida, png: Buffer, anterior = false): Tela {
    this.monitor = m.monitor ?? 1; this.escala = Math.max(1, m.largura / LARGURA);
    this.limite = { l: Math.min(m.largura, LARGURA), a: Math.round(m.altura / this.escala), x0: m.x0 ?? 0, y0: m.y0 ?? 0 };
    this.onde = anterior ? null : { ...m };
    return { png, largura: this.limite.l, altura: this.limite.a, janela: m.janela, monitor: this.monitor, monitores: m.monitores ?? 1 };
  }
  /** x e y vêm na medida da foto; na tela, voltam ao tamanho de verdade. */
  private ponto(x: unknown, y: unknown): { x: number; y: number } {
    if (typeof x !== 'number' || typeof y !== 'number' || !(x >= 0 && y >= 0 && x < this.limite.l && y < this.limite.a)) throw new Error(`diga x (0 a ${this.limite.l - 1}) e y (0 a ${this.limite.a - 1}), na medida da última foto`);
    return { x: this.limite.x0 + Math.round(x * this.escala), y: this.limite.y0 + Math.round(y * this.escala) };
  }
  /** `permitir` pergunta à pessoa o que é arriscado; null = pode. */
  async usar(g: Gesto, permitir: () => Promise<string | null>, depois?: () => Promise<Tela>, interrompido?: () => boolean, feito?: () => void): Promise<Tela | { recusa: string }> {
    const onde = this.onde;
    if (!onde) throw new Error('veja a tela antes (tela_ver)');
    if (!g.oque?.trim()) throw new Error('diga em oque, em palavras simples, o que isso vai fazer');
    const real: Gesto = { ...g };
    if (['clicar', 'duplo', 'direito', 'arrastar'].includes(g.acao) || (g.acao === 'rolar' && g.x !== undefined)) Object.assign(real, this.ponto(g.x, g.y));
    if (g.acao === 'arrastar') { const f = this.ponto(g.ate_x, g.ate_y); real.ate_x = f.x; real.ate_y = f.y; }
    if (g.acao === 'escrever' && !g.texto) throw new Error('falta o texto'); if (g.acao === 'tecla') lerTecla(g.tecla ?? '');
    if (arriscado(g)) { const r = await permitir(); if (r) return { recusa: r }; }
    if (onde !== this.onde || interrompido?.()) return { recusa: 'A ação na tela foi interrompida.' };
    const m = await this.mao.medir(this.monitor);
    if (interrompido?.() || onde !== this.onde) return { recusa: 'A ação na tela foi interrompida.' };
    const mudou = async (monitor?: number) => {
      this.onde = null;
      const atual = depois ? await depois() : await this.ver(monitor);
      return { ...atual, mudouAntesDoGesto: true };
    };
    if (m.janela !== onde.janela || m.idJanela !== onde.idJanela || m.monitor !== onde.monitor || m.monitorAtivo !== onde.monitorAtivo ||
      m.x0 !== onde.x0 || m.y0 !== onde.y0 || m.largura !== onde.largura || m.altura !== onde.altura) return mudou(m.monitorAtivo ?? m.monitor);
    if (Math.abs(m.x - onde.x) > 6 || Math.abs(m.y - onde.y) > 6) { this.onde = null; return { recusa: 'a pessoa mexeu no mouse, e nada foi feito. Veja a tela de novo (tela_ver) antes de continuar; se ela estiver usando o computador, pare e pergunte' }; }
    this.onde = null;
    if (await this.mao.fazer(real, onde) === false) return mudou(depois ? undefined : (await this.mao.medir()).monitorAtivo);
    feito?.();
    await new Promise((ok) => setTimeout(ok, this.espera));
    return depois ? depois() : this.ver();
  }
}
export const maoDaqui = (): Mao => (process.platform === 'win32' ? new MaoWindows() : new MaoLinux());
