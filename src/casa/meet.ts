// Entrar numa reunião do Google Meet e anotar: abre o link no navegador do DarkLune, entra como convidado com um nome que
// diz o que ele faz ("DarkLune (anotando)"), liga as legendas do próprio Meet e guarda quem falou o quê. Não grava som nem
// imagem, não fala e não escreve no chat. Pediram conta, verificação ou negaram a entrada? Para e avisa, sem contornar.

import type { Page } from 'playwright-core';

export const JANELA_MEET = 'reuniao';
export const NOME_NA_REUNIAO = 'DarkLune (anotando)';
export interface Fala { quem: string; texto: string }
export type FaseMeet = 'nada' | 'entrando' | 'esperando' | 'dentro' | 'fim' | 'barrado';
export interface EstadoMeet { fase: FaseMeet; texto: string; link: string; para: string; falas: number; desde: string | null }
export interface OpcoesDoMeet {
  usar: <T>(f: (p: Page) => Promise<T>, sinal: AbortSignal) => Promise<T>;
  fechar: () => Promise<void>; disponivel: () => boolean;
  aoMudar?: () => void; aoTerminar: (e: EstadoMeet, falas: Fala[]) => void;
  /** Só o teste troca. */
  endereco?: RegExp; ritmoMs?: number; esperaMs?: number; sozinhoMs?: number;
}
const LINK = /^https:\/\/meet\.google\.com\/[a-z]{3,4}-[a-z]{4}-[a-z]{3,4}$/;

/** A legenda cresce enquanto a pessoa fala: a mesma fala é trocada, a nova entra embaixo. */
export function juntar(falas: Fala[], agora: Fala[]): Fala[] {
  const r = [...falas];
  for (const f of agora) {
    const quem = f.quem.trim().slice(0, 80) || 'Alguém'; const texto = f.texto.replace(/\s+/g, ' ').trim(); if (!texto) continue;
    const i = r.findLastIndex((x) => x.quem === quem); const velha = i >= r.length - 6 ? r[i] : undefined; const inicio = velha?.texto.slice(0, 24).toLowerCase();
    if (velha && (texto.toLowerCase().startsWith(inicio!) || velha.texto.includes(texto))) { if (texto.length >= velha.texto.length) r[i] = { quem, texto }; continue; }
    // O Meet corta o começo de uma fala comprida: emenda no ponto em que as duas se encontram.
    if (velha) { const cauda = velha.texto.slice(-40); const j = texto.indexOf(cauda); if (cauda.length === 40 && j >= 0) { r[i] = { quem, texto: velha.texto + texto.slice(j + 40) }; continue; } }
    r.push({ quem, texto });
  }
  return r;
}
export const transcricao = (falas: Fala[]): string => falas.map((f) => `**${f.quem}:** ${f.texto}`).join('\n\n');

/** Em que ponto a página está, pelas palavras que aparecem (português e inglês). */
const OLHAR = `(() => {
  const bot = (re) => [...document.querySelectorAll('button,[role=button]')].find((b) => re.test(((b.getAttribute('aria-label') || '') + ' ' + (b.innerText || '')).replace(/\\s+/g, ' ')) && b.getBoundingClientRect().width > 1);
  const t = document.body ? document.body.innerText : ''; const sair = bot(/sair da (chamada|reunião)|leave call/i);
  const reg = [...document.querySelectorAll('[role=region],[aria-live]')].find((r) => /legenda|caption/i.test(r.getAttribute('aria-label') || ''));
  const falas = reg ? [...reg.children].map((b) => { const l = b.innerText.split('\\n').map((x) => x.trim()).filter(Boolean); return l.length > 1 ? { quem: l[0], texto: l.slice(1).join(' ') } : null; }).filter(Boolean) : [];
  const n = /(\\d+)/.exec((bot(/pessoas|people|participantes/i)?.getAttribute('aria-label') || '') + ' ' + (bot(/pessoas|people|participantes/i)?.innerText || ''));
  return { dentro: !!sair, legenda: !!reg, falas, pessoas: n ? Number(n[1]) : null, nome: !!document.querySelector('input[aria-label="Seu nome"],input[aria-label="Your name"],input[placeholder="Seu nome"],input[placeholder="Your name"]'),
    barrado: /não é possível participar|você não pode participar|you can.t join|recusou o seu pedido|negou o seu pedido|denied your request|não sou um robô|not a robot/i.test(t), conta: /accounts\\.google\\./.test(location.host) || /faça login para participar|sign in to join/i.test(t),
    acabou: /você saiu da reunião|a reunião foi encerrada|você foi removido|you left the meeting|meeting has ended|removed from the meeting|voltar à tela inicial|return to home screen/i.test(t) };
})()`;
interface Olhada { dentro: boolean; legenda: boolean; falas: Fala[]; pessoas: number | null; nome: boolean; barrado: boolean; conta: boolean; acabou: boolean }
const clicar = async (p: Page, re: RegExp) => { const b = p.getByRole('button', { name: re }).first(); if (await b.isVisible().catch(() => false)) { await b.click({ timeout: 4000 }).catch(() => undefined); return true; } return false; };

export class Meet {
  private e: EstadoMeet = { fase: 'nada', texto: '', link: '', para: '', falas: 0, desde: null };
  private falas: Fala[] = []; private fim: AbortController | null = null;
  constructor(private readonly o: OpcoesDoMeet) {}
  ver(): EstadoMeet { return { ...this.e, falas: this.falas.length }; }
  private anda(m: Partial<EstadoMeet>): void { this.e = { ...this.e, ...m }; this.o.aoMudar?.(); }

  entrar(link: string, para: string): EstadoMeet {
    const limpo = link.trim().split(/[?#]/)[0]!.replace(/\/$/, ''); if (!(this.o.endereco ?? LINK).test(limpo)) throw new Error('mande o link do Google Meet, como https://meet.google.com/abc-defg-hij');
    if (this.fim) throw new Error('já estou numa reunião; uma por vez'); if (!this.o.disponivel()) throw new Error('não achei Edge nem Chrome neste computador');
    this.falas = []; this.fim = new AbortController(); this.anda({ fase: 'entrando', texto: 'Abrindo a reunião.', link: limpo, para, desde: null });
    void this.rodar(limpo, this.fim.signal).catch((e: Error) => { this.anda({ fase: 'barrado', texto: this.fim?.signal.aborted ? 'Saí antes de entrar.' : `Não consegui: ${e.message.split('\n')[0]!.slice(0, 200)}` }); })
      .finally(async () => { this.fim = null; const e = this.ver(); await this.o.fechar().catch(() => undefined); this.o.aoTerminar(e, this.falas); });
    return this.ver();
  }
  get andando(): boolean { return this.fim !== null; }
  sair(): void { this.fim?.abort(); }

  private async rodar(link: string, sinal: AbortSignal): Promise<void> {
    const passo = this.o.ritmoMs ?? 1500; const dorme = (ms = passo) => new Promise<void>((ok) => { const t = setTimeout(ok, ms); sinal.addEventListener('abort', () => { clearTimeout(t); ok(); }, { once: true }); });
    await this.o.usar((p) => p.goto(link, { waitUntil: 'domcontentloaded', timeout: 45_000 }), sinal);
    const prazo = Date.now() + (this.o.esperaMs ?? 10 * 60_000); let pediu = false; let sozinho = 0;
    while (!sinal.aborted) {
      const seguir = await this.o.usar(async (p) => {
        const v = await p.evaluate(OLHAR).catch(() => null) as Olhada | null; if (!v) return Date.now() < prazo || this.e.fase === 'dentro';
        if (this.e.fase === 'dentro') {
          this.falas = juntar(this.falas, v.falas); if (!v.legenda) await clicar(p, /ativar legendas|turn on captions/i);
          sozinho = v.pessoas === 1 ? sozinho || Date.now() : 0;
          if (v.acabou || !v.dentro || (sozinho && Date.now() - sozinho > (this.o.sozinhoMs ?? 120_000))) { this.anda({ fase: 'fim', texto: 'A reunião acabou.' }); return false; }
          this.o.aoMudar?.(); return true;
        }
        if (v.dentro) { this.anda({ fase: 'dentro', texto: 'Dentro da reunião, anotando.', desde: new Date().toISOString() }); return true; }
        if (v.conta) { this.anda({ fase: 'barrado', texto: 'Esta reunião só deixa entrar com uma conta do Google. Não entrei.' }); return false; }
        if (v.barrado) { this.anda({ fase: 'barrado', texto: 'O Meet não deixou entrar, ou alguém recusou. Não tentei de outro jeito.' }); return false; }
        if (Date.now() > prazo) { this.anda({ fase: 'barrado', texto: pediu ? 'Ninguém me deixou entrar.' : 'A tela do Meet não abriu como eu esperava.' }); return false; }
        if (!pediu) {
          await clicar(p, /continuar sem (microfone|áudio)|continue without (microphone|audio)/i);
          if (v.nome) await p.locator('input[aria-label="Seu nome"],input[aria-label="Your name"],input[placeholder="Seu nome"],input[placeholder="Your name"]').first().fill(NOME_NA_REUNIAO, { timeout: 4000 }).catch(() => undefined);
          if (await clicar(p, /pedir para participar|participar agora|ask to join|join now/i)) { pediu = true; this.anda({ fase: 'esperando', texto: 'Pedi para entrar. Alguém precisa aceitar.' }); }
        }
        return true;
      }, sinal);
      if (!seguir) return; await dorme();
    }
    if (this.e.fase === 'dentro') { await this.o.usar((p) => clicar(p, /sair da (chamada|reunião)|leave call/i), new AbortController().signal).catch(() => undefined); this.anda({ fase: 'fim', texto: 'Saí da reunião.' }); } else this.anda({ fase: 'barrado', texto: 'Parei antes de entrar.' });
  }
}
