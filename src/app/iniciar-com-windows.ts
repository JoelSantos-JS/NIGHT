import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';

export function podeIniciar(local: boolean, plataforma = process.platform, env = process.env) {
  return local && plataforma === 'win32' && env.NIGHT_SUPERVISOR === 'navegador' && !env.ELECTRON_RUN_AS_NODE;
}

// O Windows resolve a pasta do usuário, inclusive se redirecionada. Caminhos entram como dados.
const atalho = String.raw`
$ErrorActionPreference = 'Stop'
$pasta = $env:DL_PASTA
if (!$pasta) { $pasta = [Environment]::GetFolderPath('Startup') }
$nome = 'DarkLune - navegador.lnk'
$arquivo = Join-Path $pasta $nome
$shell = New-Object -ComObject WScript.Shell
$existe = Test-Path -LiteralPath $arquivo
$link = $shell.CreateShortcut($arquivo)
$meu = $link.Description -eq 'DarkLune (night:servidor)'
if ($env:DL_ACAO -eq 'ligar') {
  if ($existe -and !$meu) { throw 'ocupado' }
  # Banco definido só neste terminal: o atalho abriria outro banco. O endereço pode ter senha, então não vai no atalho.
  if ($env:NIGHT_DATABASE_URL -and $env:NIGHT_DATABASE_URL -notin @('User', 'Machine' | ForEach-Object { [Environment]::GetEnvironmentVariable('NIGHT_DATABASE_URL', $_) })) { return 'banco' }
  $link.TargetPath = $env:DL_NODE
  $link.Arguments = $env:DL_ARGS
  $link.WorkingDirectory = $env:DL_RAIZ
  $link.WindowStyle = 7
  $link.Description = 'DarkLune (night:servidor)'
  $link.Save()
} elseif ($env:DL_ACAO -eq 'desligar' -and $existe -and $meu) {
  Remove-Item -LiteralPath $arquivo
}
if (!(Test-Path -LiteralPath $arquivo)) { return 'off' }
$link = $shell.CreateShortcut($arquivo)
if ($link.TargetPath -ne $env:DL_NODE -or $link.Arguments -ne $env:DL_ARGS -or
    $link.WorkingDirectory -ne $env:DL_RAIZ -or $link.WindowStyle -ne 7) { return 'off' }
if (!$env:DL_PASTA) {
  $chave = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\StartupFolder'
  $estado = (Get-ItemProperty -LiteralPath $chave -ErrorAction SilentlyContinue).$nome
  if ($estado -and ($estado[0] -band 1)) { return 'bloqueado' }
}
'on'`;

export async function inicioWindows(ligar?: boolean, pasta = '', raiz = resolve(import.meta.dirname, '../..')) {
  const args = `"${resolve(raiz, 'src/app/sempre-aberto.mjs')}" --inicializar ${Number(process.env.NIGHT_PORT ?? 4517)} "${resolve(process.env.NIGHT_DATA ?? 'D:/NIGHT-data').replaceAll('\\', '/')}"`;
  const ps = resolve(process.env.SystemRoot ?? 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const { stdout } = await promisify(execFile)(ps, ['-NoProfile', '-NonInteractive', '-Command', atalho], {
    windowsHide: true, timeout: 10_000, env: { ...process.env, DL_NODE: process.execPath, DL_RAIZ: raiz,
      DL_ARGS: args, DL_PASTA: pasta, DL_ACAO: ligar === undefined ? 'ler' : ligar ? 'ligar' : 'desligar' },
  });
  const estado = stdout.trim();
  return ['on', 'off', 'bloqueado', 'banco'].includes(estado) ? estado : 'erro';
}
