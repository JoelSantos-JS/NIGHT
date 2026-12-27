// O Serve termina o HTTPS e encaminha para uma entrada de loopback que sempre exige login.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { Porta } from '../app/porta.ts';
import { qr } from './qr.ts';

export type Tailscale = string | readonly [string, ...string[]];
type Falha = 'instalar' | 'entrar' | 'https' | 'ocupado' | 'serve' | 'desligar';
type Regra = { host: string; alvo: string };
type Entrada = { numero: number; fechar: () => Promise<void> };
type Estado = { ligado: boolean; regra?: Regra };
type Status = { BackendState?: string; Self?: { DNSName?: string }; CurrentTailnet?: { MagicDNSEnabled?: boolean }; CertDomains?: string[] };
type Serve = {
  TCP?: Record<string, { HTTPS?: boolean }>;
  Web?: Record<string, { Handlers?: Record<string, { Proxy?: string }> }>;
  AllowFunnel?: Record<string, boolean>;
  Foreground?: Record<string, Serve>;
};
const executar = promisify(execFile);

function instalado(): string | undefined {
  const win = process.platform === 'win32';
  const nome = win ? 'tailscale.exe' : 'tailscale';
  const pastas = win
    ? [process.env.ProgramW6432, process.env.ProgramFiles, 'C:\\Program Files'].filter(Boolean).map(p => path.join(p!, 'Tailscale'))
    : ['/usr/bin', '/usr/local/bin', '/usr/sbin', '/opt/homebrew/bin'];
  const locais = [...pastas, ...(process.env.PATH ?? '').split(path.delimiter).map(p => p.replace(/^"|"$/g, ''))]
    .filter(p => path.isAbsolute(p)).map(p => path.join(p, nome));
  if (process.platform === 'darwin') locais.push('/Applications/Tailscale.app/Contents/MacOS/Tailscale');
  return locais.find(p => { try { return statSync(p).isFile(); } catch { return false; } });
}

async function comando(cli: Tailscale, ...args: string[]): Promise<string> {
  const [arquivo, ...antes] = typeof cli === 'string' ? [cli] : cli;
  const { stdout } = await executar(arquivo!, [...antes, ...args], {
    windowsHide: true, timeout: args.includes('--bg') ? 20_000 : 5_000,
    env: process.platform === 'darwin' ? { ...process.env, TAILSCALE_BE_CLI: '1', TERM: process.env.TERM || 'dumb' } : process.env,
  });
  return stdout;
}

async function configuracao(cli: Tailscale): Promise<Serve> {
  const atual = JSON.parse(await comando(cli, 'serve', 'status', '--json'));
  if (!atual || typeof atual !== 'object' || Array.isArray(atual)) throw new Error('serve');
  return atual;
}

function ocupado(s: Serve): boolean {
  return !!s.TCP?.['443'] || Object.keys(s.Web ?? {}).some(k => k.endsWith(':443'))
    || Object.entries(s.AllowFunnel ?? {}).some(([k, aberto]) => aberto && k.endsWith(':443'))
    || Object.values(s.Foreground ?? {}).some(ocupado);
}

function nossa(s: Serve, r: Regra): boolean {
  return s.Web?.[r.host + ':443']?.Handlers?.['/']?.Proxy?.replace(/\/$/, '') === r.alvo;
}

function pronta(s: Serve, r: Regra): boolean {
  return nossa(s, r) && s.TCP?.['443']?.HTTPS === true && !s.AllowFunnel?.[r.host + ':443'];
}

export class Celular {
  readonly porta: Porta;
  private readonly arquivo: string;
  private salvo: Estado;
  private aberto: Entrada | null = null;
  private fila = Promise.resolve();
  private erro: Falha | null = null;

  constructor(pasta: string, private readonly subir: (endereco: URL, porta: Porta) => Promise<Entrada>, private readonly executavel?: Tailscale) {
    this.arquivo = path.join(pasta, 'celular.json');
    this.porta = new Porta(path.join(pasta, 'dono.json'));
    this.salvo = existsSync(this.arquivo) ? JSON.parse(readFileSync(this.arquivo, 'utf8')) : { ligado: false };
  }

  private salvar(estado: Estado): void {
    mkdirSync(path.dirname(this.arquivo), { recursive: true });
    writeFileSync(this.arquivo, JSON.stringify(estado));
    this.salvo = estado;
  }

  async abrir(): Promise<void> {
    if (this.salvo.ligado || this.salvo.regra) await this.ligar(this.salvo.ligado);
  }

  ligar(sim: boolean): Promise<void> {
    this.salvar({ ...this.salvo, ligado: sim });
    return this.agendar(sim);
  }

  fechar(): Promise<void> { return this.salvo.ligado || this.salvo.regra || this.aberto ? this.agendar(false) : this.fila; }

  private agendar(sim: boolean): Promise<void> {
    this.porta.cancelarCodigo();
    this.fila = this.fila.catch(() => {}).then(async () => {
      this.erro = null;
      const cli = this.executavel ?? instalado();
      try {
        if (!sim) {
          if (this.aberto) await this.aberto.fechar();
          this.aberto = null;
          if (this.salvo.regra) await this.retirar(cli);
        } else if (!cli || (typeof cli === 'string' && path.isAbsolute(cli) && !existsSync(cli))) this.erro = 'instalar';
        else this.erro = await this.comecar(cli);
      } catch (e) {
        this.erro = !sim ? 'desligar' : (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'instalar' : 'serve';
      }
      if (sim && this.erro) {
        await this.aberto?.fechar();
        this.aberto = null;
        // Se o comando falhou depois de criar a regra, não deixe um proxy para uma porta livre.
        if (cli && this.salvo.regra) await this.retirar(cli).catch(() => { /* mantém a regra anotada para tentar de novo */ });
      }
    });
    return this.fila;
  }

  // Releia antes de retirar: alguém pode ter reaproveitado o endereço enquanto o painel estava aberto.
  private async retirar(cli?: Tailscale): Promise<void> {
    const regra = this.salvo.regra;
    if (!regra) return;
    if (!cli) throw new Error('desligar');
    const s = await configuracao(cli);
    if (nossa(s, regra)) {
      await comando(cli, 'serve', '--https=443', '--set-path=/', 'off');
      if (nossa(await configuracao(cli), regra)) throw new Error('desligar');
    }
    this.salvar({ ligado: this.salvo.ligado });
  }

  private async comecar(cli: Tailscale): Promise<Falha | null> {
    const t: Status = JSON.parse(await comando(cli, 'status', '--json'));
    if (t.BackendState !== 'Running') return 'entrar';
    const host = t.Self?.DNSName?.toLowerCase().replace(/\.$/, '');
    if (t.CurrentTailnet?.MagicDNSEnabled === false || !host || !/^[a-z0-9-]{1,63}\.[a-z0-9-]{1,63}\.ts\.net$/.test(host)
      || !t.CertDomains?.some(d => d.toLowerCase().replace(/\.$/, '') === host)) return 'https';

    const anterior = this.salvo.regra;
    if (this.aberto && anterior?.host === host) {
      const s = await configuracao(cli);
      if (pronta(s, anterior)) return null;
    }
    if (this.aberto) await this.aberto.fechar();
    this.aberto = null;
    // Também recupera o registro deixado por um encerramento inesperado.
    if (anterior) await this.retirar(cli);
    if (ocupado(await configuracao(cli))) return 'ocupado';
    if (!this.salvo.ligado) return null;
    const entrada = await this.subir(new URL('https://' + host), this.porta);
    try {
      if (!this.salvo.ligado) return null;
      const regra = { host, alvo: 'http://127.0.0.1:' + entrada.numero };
      this.salvar({ ...this.salvo, regra });
      await comando(cli, 'serve', '--bg', '--https=443', regra.alvo);
      if (!pronta(await configuracao(cli), regra)) return 'serve';
      this.aberto = entrada;
      return null;
    } finally {
      if (!this.aberto) await entrada.fechar();
    }
  }

  entrada(): { porta: Porta; endereco: string } | null {
    return this.salvo.ligado && this.aberto && this.salvo.regra && !this.erro
      ? { porta: this.porta, endereco: 'https://' + this.salvo.regra.host } : null;
  }

  estado() {
    const endereco = this.entrada()?.endereco ?? null;
    const abrir = endereco ? endereco + '/parear#' + this.porta.codigo() : null;
    const desenho = abrir ? qr(abrir).map(l => l.map(c => c ? '1' : '0').join('')) : null;
    return { ligado: this.salvo.ligado, endereco, temSenha: this.porta.temDono(), abrir, desenho, erro: this.erro, aparelhos: this.porta.aparelhos() };
  }
}
