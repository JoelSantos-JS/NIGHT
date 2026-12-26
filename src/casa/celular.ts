// O DarkLune no celular sem servidor: pelo Tailscale (grátis, liga os aparelhos do dono numa rede só dele, já cifrada).
// Só atende no endereço que o Tailscale deu a este computador, sempre com a senha do dono. Nasce desligado. Wi-Fi comum
// não entra: sem https, a senha passaria aberta pela rede.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { Porta } from '../app/porta.ts';
import { qr } from './qr.ts';

export interface EstadoDoCelular { rede: boolean; ligado: boolean; endereco: string | null; temSenha: boolean; abrir: string | null; desenho: string[] | null; erro: string | null }

/** 100.64.0.0/10: a faixa que o Tailscale usa. */
export const doTailscale = (ip: string): boolean => { const [a, b] = ip.split('.').map(Number); return a === 100 && b! >= 64 && b! < 128; };
const doTailscaleAqui = (): string[] => Object.values(networkInterfaces()).flatMap((l) => l ?? []).filter((e) => e.family === 'IPv4' && doTailscale(e.address)).map((e) => e.address);

export class Celular {
  private readonly arquivo: string;
  private readonly porta: Porta;
  private readonly donos: string;
  private aberto: { ip: string; fechar: () => Promise<void> } | null = null;
  private convite: string | null = null;
  private geracao = 0;
  private fila: Promise<void> = Promise.resolve();
  private erro: string | null = null;
  constructor(pasta: string, private readonly subir: (ip: string, porta: Porta) => Promise<() => Promise<void>>, private readonly numero: () => number, private readonly redes: () => string[] = doTailscaleAqui) {
    this.arquivo = path.join(pasta, 'celular.json');
    this.donos = path.join(pasta, 'dono.json');
    this.porta = new Porta(this.donos);
  }
  private ip(): string | null { return this.redes()[0] ?? null; }
  private querLigado(): boolean { return existsSync(this.arquivo) && (JSON.parse(readFileSync(this.arquivo, 'utf8')) as { ligado?: boolean }).ligado === true; }

  /** Ao abrir o DarkLune: volta como estava. O Tailscale desligado não impede o resto de abrir. */
  async abrir(): Promise<void> { if (this.querLigado()) await this.comecar(); }
  private async comecar(): Promise<void> {
    const geracao = ++this.geracao;
    const ip = this.ip();
    if (this.aberto && this.aberto.ip === ip) {
      this.erro = null;
      return;
    }
    if (this.aberto) {
      const anterior = this.aberto;
      this.aberto = null;
      await anterior.fechar();
      if (geracao !== this.geracao) return;
    }
    if (!ip) { this.erro = 'o Tailscale não está ligado neste computador'; return; }
    try {
      const fechar = await this.subir(ip, this.porta);
      if (geracao !== this.geracao || !this.querLigado()) {
        await fechar();
        return;
      }
      this.aberto = { ip, fechar };
      this.erro = null;
    } catch (e) {
      if (geracao === this.geracao) this.erro = `não consegui abrir em ${ip}: ${(e as Error).message}`;
    }
  }
  async ligar(sim: boolean): Promise<void> {
    mkdirSync(path.dirname(this.arquivo), { recursive: true });
    writeFileSync(this.arquivo, JSON.stringify({ ligado: sim }));
    // Uma abertura por vez: duas juntas brigam pela mesma porta e sobra desligado.
    if (sim) { this.fila = this.fila.catch(() => {}).then(() => (this.querLigado() ? this.comecar() : undefined)); await this.fila; return; }
    this.geracao++;
    this.erro = null;
    const a = this.aberto;
    this.aberto = null;
    // Quem desligou pode estar no próprio celular: responde antes de fechar a porta dele.
    if (a) this.fila = Promise.all([this.fila.catch(() => {}), new Promise((ok) => setTimeout(ok, 300)).then(() => a.fechar())]).then(() => {});
  }
  async fechar(): Promise<void> {
    this.geracao++;
    const a = this.aberto;
    this.aberto = null;
    await a?.fechar();
  }
  /** Esqueceu a senha: apaga a senha e tira todos os aparelhos; o próximo link cria outra. */
  esquecerSenha(): void { rmSync(this.donos, { force: true }); this.convite = null; }

  entrada(): { porta: Porta; endereco: string } | null { return this.aberto && this.aberto.ip === this.ip() ? { porta: this.porta, endereco: `http://${this.aberto.ip}:${this.numero()}` } : null; }

  estado(): EstadoDoCelular {
    const ip = this.ip();
    const endereco = this.aberto && this.aberto.ip === ip ? `http://${this.aberto.ip}:${this.numero()}` : null;
    const erroAtual = this.querLigado() && !endereco
      ? (!ip ? 'o Tailscale não está ligado neste computador' : this.erro || 'o endereço mudou. Tente de novo')
      : this.erro;
    const temSenha = this.porta.temDono();
    if (endereco && !temSenha && !(this.convite && this.porta.conviteVale(this.convite))) this.convite = this.porta.convidar();
    const abrir = endereco ? (temSenha ? `${endereco}/painel` : `${endereco}/entrar?convite=${this.convite}`) : null;
    return { rede: this.ip() !== null, ligado: this.querLigado(), endereco, temSenha, abrir, desenho: abrir ? qr(abrir).map((l) => l.map((c) => (c ? '1' : '0')).join('')) : null, erro: erroAtual };
  }
}
