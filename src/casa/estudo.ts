// O estudo da semana: sem erro e sem pedido, cada bot que trabalhou olha o que fez, acha UM jeito melhor de fazer a função
// dele e melhora uma habilidade que já usa. Fica uma linha: o que vai ser diferente. Na semana seguinte ele diz se valeu; se
// não valeu, o programa volta como era. Quem não trabalhou não estuda, e semana sem novidade não muda nada.

import { randomUUID } from 'node:crypto';
import { Guarda } from './guarda.ts';

const DIA = 864e5; const TRABALHOS = 2; const TEXTO_MAX = 1200;
export interface Linha { id: string; em: string; bot: string; habilidade: string; linha: string; porque: string; mudanca: string; valeu: 'sim' | 'nao' | 'cedo' | null; motivo: string }
interface Guardado { ligado: boolean; semana: string | null; fila: string[]; abertos: Record<string, string>; linhas: Linha[]; semNovidade: Record<string, string> }
export interface Trabalho { quando: string; pedido: string; como: string; correcao: string | null; faltou: string[] }

export interface OpcoesDoEstudo {
  arquivo: string;
  /** Quem existe, com as habilidades que usa. */
  bots: () => { nome: string; skills: string[] }[];
  trabalhos: (bot: string, desde: string) => Promise<Trabalho[]>;
  pedir: (bot: string, titulo: string, pedido: string, dados: string) => Promise<void>;
  mudar: (bot: string, habilidade: string, de: string, para: string, porque: string, linha: string) => Promise<{ id: string }>;
  desfazer: (mudanca: string) => Promise<string>;
  impede: () => Promise<string | null>;
  ocupado?: (bot: string) => boolean;
  aoMudar?: () => void; agora?: () => Date;
}
export interface Resposta { nada_novo?: boolean; habilidade?: string; de?: string; para?: string; linha?: string; porque?: string; a_passada_valeu?: string; por_que_valeu?: string }

const PEDIDO = `Estudo da semana. É só sobre a sua função, e ninguém está esperando: não faça trabalho novo.
1. Se houve uma mudança sua da vez passada, veja nos trabalhos de depois se ela valeu.
2. Abra um ou dois trabalhos desta semana e ache UM jeito melhor de fazer a sua função: o que voltou para refazer, o que ele corrigiu, o que ficou fraco mesmo sem reclamação, algo que outro bot aprendeu e serve para você, ou uma pesquisa curta.
3. Leia a habilidade onde isso cabe (habilidade_ler) e melhore a que já existe, em poucas linhas, em vez de repetir o que está lá.
4. Feche com estudo_pronto, uma vez só. Nada que mude o seu trabalho da semana que vem? Mande nada_novo: inventar mudança piora.
Responda em uma linha: o que vai ser diferente, ou que não mudou nada.`;

export class Estudo {
  private readonly g: Guarda<Guardado>; private timer: NodeJS.Timeout | null = null; private andando = false;
  constructor(private readonly o: OpcoesDoEstudo) { this.g = new Guarda(o.arquivo, () => ({ ligado: true, semana: null, fila: [], abertos: {}, linhas: [], semNovidade: {} })); }
  private agora() { return this.o.agora?.() ?? new Date(); }
  ver(): { ligado: boolean; linhas: Linha[]; estudando: string[]; fila: string[] } { const x = this.g.ler(); return { ligado: x.ligado, linhas: [...x.linhas].reverse().slice(0, 60), estudando: Object.keys(x.abertos), fila: x.fila }; }
  ligar(sim: boolean): void { this.g.mudar((x) => { x.ligado = sim; if (!sim) x.fila = []; }); this.o.aoMudar?.(); }
  aberto(bot: string): boolean { const d = this.g.ler().abertos[bot]; return d !== undefined && this.agora().getTime() - Date.parse(d) < DIA; }

  /** Todos os que trabalharam entram na fila. Devolve quem. */
  async juntar(): Promise<string[]> {
    const desde = new Date(this.agora().getTime() - 7 * DIA).toISOString(); const quem: string[] = [];
    for (const b of this.o.bots()) if (b.skills.length && (await this.o.trabalhos(b.nome, desde)).length >= TRABALHOS) quem.push(b.nome);
    this.g.mudar((x) => { x.fila = [...new Set([...x.fila, ...quem])]; }); this.o.aoMudar?.();
    return quem;
  }
  async estudar(bot: string): Promise<void> {
    const b = this.o.bots().find((x) => x.nome === bot); if (!b) return;
    const t = await this.o.trabalhos(bot, new Date(this.agora().getTime() - 7 * DIA).toISOString()); const x = this.g.ler();
    const minha = this.ultima(bot); const dosOutros = [...x.linhas].reverse().filter((l) => l.bot !== bot && l.valeu !== 'nao').slice(0, 5);
    const corta = (s: string, n: number) => s.replace(/\s+/g, ' ').trim().slice(0, n);
    const dados = [`Suas habilidades: ${b.skills.join(', ')}`,
      `Seus trabalhos de 7 dias:\n${t.slice(0, 15).map((y) => `- ${y.quando.slice(0, 10)}, ${y.como}: ${corta(y.pedido, 200)}${y.faltou.length ? ` | voltou por: ${corta(y.faltou.join('; '), 200)}` : ''}${y.correcao ? ` | ele corrigiu: ${corta(y.correcao, 240)}` : ''}`).join('\n')}`,
      minha ? `Sua mudança da vez passada (${minha.em.slice(0, 10)}, em ${minha.habilidade}): ${minha.linha}` : 'Você ainda não mudou nada em estudo.',
      ...(dosOutros.length ? [`O que os outros aprenderam:\n${dosOutros.map((l) => `- ${l.bot}, em ${l.habilidade}: ${l.linha}`).join('\n')}`] : [])].join('\n\n');
    this.g.mudar((y) => { y.fila = y.fila.filter((n) => n !== bot); y.abertos[bot] = this.agora().toISOString(); }); this.o.aoMudar?.();
    try { await this.o.pedir(bot, 'Estudo da semana', PEDIDO, dados); } catch (e) { this.fechar(bot); throw e; }
  }
  private fechar(bot: string): void { this.g.mudar((x) => { delete x.abertos[bot]; }); this.o.aoMudar?.(); }
  /** A mudança dele que ainda não foi julgada. */
  private ultima(bot: string): Linha | undefined { return [...this.g.ler().linhas].reverse().find((l) => l.bot === bot && (l.valeu === null || l.valeu === 'cedo')); }

  /** O que o bot decidiu. Só mexe em habilidade que ele usa, uma por estudo, em poucas linhas. */
  async pronto(bot: string, r: Resposta): Promise<string> {
    if (!this.aberto(bot)) throw new Error('não há estudo aberto para você');
    const b = this.o.bots().find((x) => x.nome === bot)!; const velha = this.ultima(bot); const v = r.a_passada_valeu; let nota = '';
    if (!r.nada_novo) {
      if (!r.habilidade || !b.skills.includes(r.habilidade)) throw new Error(`mude uma habilidade sua: ${b.skills.join(', ')}`);
      if (!r.para?.trim() || !r.linha?.trim() || !r.porque?.trim()) throw new Error('faltou o texto novo (para), a linha do que vai ser diferente, ou o porquê com o trabalho que mostrou isso');
      if (r.para.length - (r.de?.length ?? 0) > TEXTO_MAX) throw new Error(`cresceu demais: no máximo ${TEXTO_MAX} letras a mais por estudo`);
    }
    if (velha && (v === 'sim' || v === 'nao' || v === 'cedo')) {
      if (!r.por_que_valeu?.trim()) throw new Error('diga por que valeu ou não, com o trabalho que mostrou');
      if (v === 'nao') nota = await this.o.desfazer(velha.mudanca).then(() => ' A da vez passada voltou como era.', (e: Error) => ` A da vez passada não voltou sozinha: ${e.message}.`);
      this.g.mudar((x) => { const l = x.linhas.find((y) => y.id === velha.id); if (l) Object.assign(l, { valeu: v, motivo: r.por_que_valeu!.trim().slice(0, 300) }); });
    }
    if (r.nada_novo) { this.g.mudar((x) => { x.semNovidade[bot] = this.agora().toISOString(); }); this.fechar(bot); return `Anotado: nada muda esta semana.${nota}`; }
    const linha = r.linha!.replace(/\s+/g, ' ').trim().slice(0, 200); const porque = r.porque!.replace(/\s+/g, ' ').trim().slice(0, 300);
    const m = await this.o.mudar(bot, r.habilidade!, r.de ?? '', r.para!, porque, linha);
    this.g.mudar((x) => { x.linhas = [...x.linhas, { id: randomUUID().slice(0, 8), em: this.agora().toISOString(), bot, habilidade: r.habilidade!, linha, porque, mudanca: m.id, valeu: null, motivo: '' }].slice(-300); });
    this.fechar(bot); return `Mudou, e já vale para quem usa ${r.habilidade}. Semana que vem você diz se valeu.${nota}`;
  }
  async voltar(id: string): Promise<string> {
    const l = this.g.ler().linhas.find((x) => x.id === id); if (!l) return 'Essa linha não existe mais.'; if (l.valeu === 'nao') return 'Isso já voltou como era.';
    const t = await this.o.desfazer(l.mudanca); this.g.mudar((x) => { const y = x.linhas.find((z) => z.id === id); if (y) Object.assign(y, { valeu: 'nao', motivo: 'O dono desfez.' }); }); this.o.aoMudar?.(); return t;
  }

  /** A sexta-feira que abriu esta semana, às 6h. Computador desligado nela? Vale assim que abrir. */
  private semana(): string { const d = this.agora(); const s = new Date(d); s.setDate(d.getDate() - ((d.getDay() + 2) % 7)); s.setHours(6, 0, 0, 0); if (s > d) s.setDate(s.getDate() - 7); return s.toLocaleDateString('sv'); }
  /** Um bot por vez, para não disputar com o trabalho do dono. */
  async tick(): Promise<string | null> {
    if (this.andando) return null; this.andando = true;
    try {
      const x = this.g.ler(); if (!x.ligado) return null; const s = this.semana();
      // Primeira vez: não estuda no dia em que instalou; espera a próxima sexta.
      if (x.semana === null) { this.g.mudar((y) => { y.semana = s; }); return null; }
      if (x.semana !== s) { this.g.mudar((y) => { y.semana = s; }); await this.juntar(); }
      // Terminou sem fechar o estudo (caiu, esqueceu): não segura a fila.
      for (const [n, d] of Object.entries(this.g.ler().abertos)) if (this.agora().getTime() - Date.parse(d) > 10 * 60_000 && !this.o.ocupado?.(n)) this.fechar(n);
      const bot = this.g.ler().fila.find((n) => !this.o.ocupado?.(n)); if (!bot || this.o.bots().some((b) => this.aberto(b.nome)) || await this.o.impede()) return null;
      await this.estudar(bot); return bot;
    } finally { this.andando = false; }
  }
  iniciar(ms = 300_000): void { if (this.timer) return; this.timer = setInterval(() => { void this.tick().catch((e: Error) => console.error(`[estudo] ${e.message}`)); }, ms); this.timer.unref(); }
  parar(): void { if (this.timer) clearInterval(this.timer); this.timer = null; }
}
