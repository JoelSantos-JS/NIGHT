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
export interface Tela { png: Buffer; largura: number; altura: number; janela: string; monitor: number; monitores: number }
/** x e y são do mouse, na área inteira; x0 e y0, onde o monitor começa nela. */
interface Medida { largura: number; altura: number; x: number; y: number; janela: string; x0?: number; y0?: number; monitor?: number; monitores?: number }
/** A mão: o que muda de um sistema para outro. */
export interface Mao { disponivel(): boolean; medir(monitor?: number): Promise<Medida>; foto(largura: number, monitor?: number): Promise<Buffer>; fazer(g: Gesto): Promise<void> }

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
    const janela = await rodar('xdotool', ['getwindowfocus', 'getwindowname']).then((b) => String(b).trim(), () => '');
    return { largura: n(/^(\d+) \d+/m), altura: n(/^\d+ (\d+)/m), x: n(/X=(\d+)/), y: n(/Y=(\d+)/), janela };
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
const WINDOWS = `$ErrorActionPreference='Stop'; $u=New-Object Text.UTF8Encoding $false; $g=(New-Object IO.StreamReader ([Console]::OpenStandardInput()),$u).ReadToEnd() | ConvertFrom-Json
function Sai($t) { $o=[Console]::OpenStandardOutput(); $q=$u.GetBytes($t); $o.Write($q,0,$q.Length); $o.Flush() }
Add-Type -AssemblyName System.Drawing,System.Windows.Forms
Add-Type @'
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
 [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
 [DllImport("user32.dll", SetLastError=true)] static extern uint SendInput(uint n, I[] i, int size);
 static void Manda(I i) { if (SendInput(1, new I[] { i }, Marshal.SizeOf(typeof(I))) != 1) throw new Exception("o Windows nao deixou mexer nesta janela"); }
 public static string Janela() { var s = new StringBuilder(300); GetWindowText(GetForegroundWindow(), s, 300); return s.ToString(); }
 public static void Mouse(uint flags, int data) { var i = new I(); i.type = 0; i.u.m.flags = flags; i.u.m.data = unchecked((uint)data); Manda(i); }
 public static void Tecla(ushort vk, bool solta) { var i = new I(); i.type = 1; i.u.k.vk = vk; i.u.k.flags = (solta ? 2u : 0u) | ((vk >= 33 && vk <= 46) || vk == 91 ? 1u : 0u); Manda(i); }
 public static void Letra(char c) { foreach (uint f in new uint[] { 4, 6 }) { var i = new I(); i.type = 1; i.u.k.scan = c; i.u.k.flags = f; Manda(i); } }
}
'@
[void][M]::SetProcessDPIAware(); $p=New-Object M+P; [void][M]::GetCursorPos([ref]$p); $ts=@([Windows.Forms.Screen]::AllScreens | Sort-Object {$_.Bounds.X},{$_.Bounds.Y})
$q=[int]$g.monitor; if ($q -lt 1 -or $q -gt $ts.Count) { $f=[Windows.Forms.Screen]::FromPoint((New-Object Drawing.Point $p.X,$p.Y)).DeviceName; $q=1; for ($k=0; $k -lt $ts.Count; $k++) { if ($ts[$k].DeviceName -eq $f) { $q=$k+1 } } }; $b=$ts[$q-1].Bounds
switch ($g.acao) {
 'medir' { Sai (@{x0=$b.X;y0=$b.Y;monitor=$q;monitores=$ts.Count;largura=$b.Width;altura=$b.Height;x=$p.X;y=$p.Y;janela=[M]::Janela()} | ConvertTo-Json -Compress) }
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
export class MaoWindows implements Mao {
  disponivel(): boolean { return process.platform === 'win32'; }
  private ps(g: object): Promise<Buffer> { return rodar('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(WINDOWS, 'utf16le').toString('base64')], JSON.stringify(g)); }
  async medir(monitor = 0): Promise<Medida> { return JSON.parse(String(await this.ps({ acao: 'medir', monitor }))) as Medida; }
  async foto(max: number, monitor = 0): Promise<Buffer> { return Buffer.from(String(await this.ps({ acao: 'foto', max, monitor })).trim(), 'base64'); }
  async fazer(g: Gesto): Promise<void> { await this.ps({ ...g, ...(g.acao === 'tecla' ? { codigos: lerTecla(g.tecla!).map((t) => t[1]) } : {}) }); }
}

/** O que este gesto faz pode custar, sair daqui ou não ter volta? */
export const arriscado = (g: Gesto): boolean => g.muda_fora === true || PERIGO.test(g.oque) || (g.acao === 'tecla' && /delete|alt\+f4/.test(g.tecla ?? ''));

/** Um pedido usando a tela. Nasce com o sim da pessoa e morre no fim da resposta. */
export class Computador {
  private escala = 1; private onde: { x: number; y: number } | null = null; private limite = { l: 0, a: 0, x0: 0, y0: 0 }; private monitor = 0;
  constructor(private readonly mao: Mao, private readonly espera = 700) {}
  /** Sem `monitor`, segue no de antes; na primeira vez, o que está com o mouse. */
  async ver(monitor?: number): Promise<Tela> {
    const m = await this.mao.medir(monitor ?? this.monitor); this.monitor = m.monitor ?? 1; this.escala = Math.max(1, m.largura / LARGURA); this.limite = { l: Math.min(m.largura, LARGURA), a: Math.round(m.altura / this.escala), x0: m.x0 ?? 0, y0: m.y0 ?? 0 }; this.onde = { x: m.x, y: m.y };
    return { png: await this.mao.foto(LARGURA, this.monitor), largura: this.limite.l, altura: this.limite.a, janela: m.janela, monitor: this.monitor, monitores: m.monitores ?? 1 };
  }
  /** x e y vêm na medida da foto; na tela, voltam ao tamanho de verdade. */
  private ponto(x: unknown, y: unknown): { x: number; y: number } {
    if (typeof x !== 'number' || typeof y !== 'number' || !(x >= 0 && y >= 0 && x < this.limite.l && y < this.limite.a)) throw new Error(`diga x (0 a ${this.limite.l - 1}) e y (0 a ${this.limite.a - 1}), na medida da última foto`);
    return { x: this.limite.x0 + Math.round(x * this.escala), y: this.limite.y0 + Math.round(y * this.escala) };
  }
  /** `permitir` pergunta à pessoa o que é arriscado; null = pode. */
  async usar(g: Gesto, permitir: () => Promise<string | null>): Promise<Tela | { recusa: string }> {
    if (!this.onde) throw new Error('veja a tela antes (tela_ver)');
    if (!g.oque?.trim()) throw new Error('diga em oque, em palavras simples, o que isso vai fazer');
    const real: Gesto = { ...g };
    if (['clicar', 'duplo', 'direito', 'arrastar'].includes(g.acao) || (g.acao === 'rolar' && g.x !== undefined)) Object.assign(real, this.ponto(g.x, g.y));
    if (g.acao === 'arrastar') { const f = this.ponto(g.ate_x, g.ate_y); real.ate_x = f.x; real.ate_y = f.y; }
    if (g.acao === 'escrever' && !g.texto) throw new Error('falta o texto'); if (g.acao === 'tecla') lerTecla(g.tecla ?? '');
    if (arriscado(g)) { const r = await permitir(); if (r) return { recusa: r }; }
    const m = await this.mao.medir(this.monitor);
    if (Math.abs(m.x - this.onde.x) > 6 || Math.abs(m.y - this.onde.y) > 6) { this.onde = null; return { recusa: 'a pessoa mexeu no mouse, e nada foi feito. Veja a tela de novo (tela_ver) antes de continuar; se ela estiver usando o computador, pare e pergunte' }; }
    await this.mao.fazer(real); await new Promise((ok) => setTimeout(ok, this.espera));
    return this.ver();
  }
}
export const maoDaqui = (): Mao => (process.platform === 'win32' ? new MaoWindows() : new MaoLinux());
