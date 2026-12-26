// O modelo entende o pedido. A ligação cuida das vozes e dos participantes.
// Só o atalho de parar passa antes do modelo.

import { FALA_PRINCIPAL, ID_PRINCIPAL, nomeDoBot } from '../core/nome.ts';
import type { RespostaNight, VozAoVivo } from './voz-ao-vivo.ts';
import { regraDoFalante, type BotComVoz } from './voz-bots.ts';

export const MAX_NA_CALL = 6;

export interface AcaoDaLigacao {
  acao: 'ver' | 'trazer' | 'tirar' | 'encerrar';
  bots?: string[];
}

export interface ControleDaLigacao {
  mexer(pedido: AcaoDaLigacao): Promise<string>;
  presentes(): string[];
  aberta(): boolean;
}

export interface DepsDaCall {
  bot(nome: string): BotComVoz | null;
  bots(): BotComVoz[];
  principal: VozAoVivo;
  novaVoz(): VozAoVivo;
  lead: string;
  comecaCom?: string[];
  abrir(presentes: string[]): Promise<{ canal: string; desde: number }>;
  responder(
    canal: string,
    texto: string,
    bots: string[],
    presentes: string[],
    aoFalar: (bot: string, texto: string) => void,
    controle: ControleDaLigacao,
  ): Promise<void>;
  parar?(texto: string, canal: string | null): Promise<{ texto: string; resto: string } | null>;
  acabou(canal: string, presentes: string[], desde: number): void;
  /** Evita desligar outra chamada que já tomou o lugar desta. */
  aindaAtual?(): boolean;
}

const normalizar = (s: string): string =>
  s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function lista(ns: string[]): string {
  const x = ns.map((n) => nomeDoBot(n));
  return x.length <= 1 ? (x[0] ?? '') : `${x.slice(0, -1).join(', ')} e ${x.at(-1)}`;
}

/** Só localiza nomes inteiros entre os presentes. Não interpreta pedidos. */
function citados(texto: string, presentes: string[]): string[] {
  const fala = ` ${normalizar(texto)} `;
  const achados: { nome: string; pos: number; tamanho: number }[] = [];

  for (const nome of presentes) {
    const formas = new Set([nome, nomeDoBot(nome)]);
    if (nome === ID_PRINCIPAL) formas.add(FALA_PRINCIPAL);

    for (const forma of formas) {
      const chave = normalizar(forma);
      if (!chave) continue;
      const pos = fala.indexOf(` ${chave} `);
      if (pos >= 0) achados.push({ nome, pos, tamanho: chave.length });
    }
  }

  achados.sort((a, b) => a.pos - b.pos || b.tamanho - a.tamanho);
  const nomes: string[] = [];
  let fim = -1;

  for (const a of achados) {
    if (a.pos < fim || nomes.includes(a.nome)) continue;
    nomes.push(a.nome);
    fim = a.pos + a.tamanho;
  }

  return nomes;
}

export class CallComBots {
  private dentro: string[] = [];
  private readonly vozes = new Map<string, VozAoVivo>();
  private readonly passaram = new Set<string>();
  private readonly entradas = new Map<string, number>();
  private fila: Promise<void> = Promise.resolve();
  private conversa: Promise<{ canal: string; desde: number }> | null = null;
  private aberta = true;
  private calado = 0;
  private sequencia = 0;
  private fechando: Promise<void> | null = null;
  private desligarPrincipal = false;
  private respostasEmCurso = 0;
  private fimAvisado = false;
  /** Com quem ele está falando: segue com esse até dizer outro nome. */
  private com: string;

  constructor(private readonly o: DepsDaCall) {
    this.passaram.add(o.lead);
    this.com = o.lead;
  }

  get convidados(): string[] { return [...this.dentro]; }
  get emAndamento(): boolean { return this.aberta; }

  private presentes(): string[] {
    return [this.o.lead, ...this.dentro];
  }

  comecar(): void {
    if (this.aberta && this.o.comecaCom?.length) {
      this.entrar(this.o.comecaCom);
    }
  }

  private anunciar(): void {
    this.o.principal.anunciar({ tipo: 'chamar', bots: [...this.dentro] });
  }

  private entrar(nomes: string[]): string[] {
    const novos: string[] = [];

    for (const n of new Set(nomes)) {
      if (this.dentro.length >= MAX_NA_CALL) break;
      if (n === this.o.lead || this.dentro.includes(n) || !this.o.bot(n)) continue;
      this.dentro.push(n);
      this.passaram.add(n);
      this.entradas.set(n, ++this.sequencia);
      novos.push(n);
    }

    if (novos.length) this.anunciar();
    return novos;
  }

  private async sair(nomes: string[]): Promise<void> {
    const tirar = new Set(nomes);
    const fechar: Promise<void>[] = [];

    this.dentro = this.dentro.filter((n) => !tirar.has(n));

    for (const n of tirar) {
      this.entradas.delete(n);
      const voz = this.vozes.get(n);
      this.vozes.delete(n);
      if (voz) fechar.push(voz.pararTudo().catch(() => {}));
    }

    this.anunciar();
    await Promise.all(fechar);
  }

  /** A ferramenta recebe identificadores do catálogo, nunca a fala do dono. */
  async mexer(pedido: AcaoDaLigacao): Promise<string> {
    if (!this.aberta) return 'A ligação já acabou.';
    if (!pedido || typeof pedido !== 'object') return 'Pedido de ligação inválido.';

    const { acao, bots } = pedido;
    const disponiveis = [...new Set(this.o.bots().map((b) => b.nome))]
      .filter((n) => n !== this.o.lead && this.o.bot(n));

    if (acao === 'ver') {
      const fora = disponiveis.filter((n) => !this.dentro.includes(n));
      return [
        `Quem atende: ${nomeDoBot(this.o.lead)}.`,
        `Na ligação: ${lista(this.presentes())}.`,
        `Disponíveis para entrar: ${fora.join(', ') || 'ninguém'}.`,
        `Vagas: ${MAX_NA_CALL - this.dentro.length} de ${MAX_NA_CALL}.`,
      ].join(' ');
    }

    if (acao === 'encerrar') {
      this.desligarPrincipal = true;
      await this.encerrar();
      return 'Ligação encerrada.';
    }

    if (acao !== 'trazer' && acao !== 'tirar') return 'Ação de ligação inválida.';
    if (!Array.isArray(bots) || !bots.length ||
        bots.some((b) => typeof b !== 'string' || !b.trim())) {
      return 'Informe os nomes dos bots ou ["todos"].';
    }

    const catalogo = new Map<string, string>();
    for (const n of [...disponiveis, ...this.presentes()]) {
      catalogo.set(normalizar(n), n);
      catalogo.set(normalizar(nomeDoBot(n)), n);
    }

    const pedidos = [...new Set(bots.map((b) => b.trim()))];
    const nomes = new Set<string>();
    const desconhecidos: string[] = [];
    const resposta: string[] = [];

    for (const b of pedidos) {
      if (b === 'todos') {
        for (const n of acao === 'trazer' ? disponiveis : this.dentro) nomes.add(n);
        continue;
      }
      const n = catalogo.get(normalizar(b));
      if (n) nomes.add(n);
      else desconhecidos.push(b);
    }

    if (nomes.delete(this.o.lead)) {
      resposta.push(`${nomeDoBot(this.o.lead)} atende esta ligação e permanece nela.`);
    }

    const quais = [...nomes];

    if (acao === 'trazer') {
      const antigos = quais.filter((n) => this.dentro.includes(n));
      const novos = this.entrar(quais);
      const fora = quais.filter((n) => !this.dentro.includes(n));

      if (novos.length) resposta.push(`${lista(novos)} ${novos.length === 1 ? 'entrou' : 'entraram'}.`);
      if (antigos.length) resposta.push(`${lista(antigos)} já ${antigos.length === 1 ? 'está' : 'estão'} aqui.`);
      if (fora.length) resposta.push(`Cabem ${MAX_NA_CALL} convidados. Ficaram de fora: ${lista(fora)}.`);
    } else {
      const saem = quais.filter((n) => this.dentro.includes(n));
      const ausentes = quais.filter((n) => !this.dentro.includes(n));

      if (saem.length) {
        await this.sair(saem);
        resposta.push(`${lista(saem)} ${saem.length === 1 ? 'saiu' : 'saíram'}.`);
      }
      if (ausentes.length) resposta.push(`Já estavam fora: ${lista(ausentes)}.`);
    }

    if (desconhecidos.length) resposta.push(`Não encontrei: ${desconhecidos.join(', ')}.`);
    return resposta.join(' ') || 'Não há outros bots para essa ação.';
  }

  /** A capacidade só vale durante a resposta a esta fala. Ele completar a frase não cancela a primeira: só "para" ou desligar. */
  private controle(vez: number): ControleDaLigacao & { fechar(): void } {
    let ativo = true;
    const vale = () => ativo && this.aberta &&
      vez === this.calado && (this.o.aindaAtual?.() ?? true);

    return {
      mexer: (pedido) => vale()
        ? this.mexer(pedido)
        : Promise.resolve('Esta fala já terminou ou foi interrompida.'),
      presentes: () => vale() ? this.presentes() : [],
      aberta: vale,
      fechar: () => { ativo = false; },
    };
  }

  async pedir(texto: string): Promise<RespostaNight> {
    if (!this.aberta) return { texto: 'A ligação já acabou.' };

    const vez = this.calado;
    const canalAtual = this.conversa ? (await this.conversa.catch(() => null))?.canal ?? null : null;
    const parou = await this.o.parar?.(texto, canalAtual);

    if (parou) {
      this.calado++;
      if (!parou.resto) return { texto: parou.texto };
      const r = await this.pedir(parou.resto);
      return { ...r, texto: `${parou.texto} ${r.texto}` };
    }

    if (!this.aberta || vez !== this.calado) return { texto: '' };

    const presentes = this.presentes();
    const chamados = citados(texto, presentes);
    const quem = chamados.length ? chamados : [presentes.includes(this.com) ? this.com : this.o.lead];
    this.com = quem.length === 1 ? quem[0]! : this.o.lead;

    this.conversa ??= this.o.abrir(presentes).catch((erro) => {
      this.conversa = null;
      throw erro;
    });

    const { canal } = await this.conversa;
    if (!this.aberta || vez !== this.calado) return { texto: '' };

    const controle = this.controle(vez);
    const entradas = new Map(this.entradas);
    let doLead = '';

    this.respostasEmCurso++;

    const pronto = (async () => {
      try {
        await this.o.responder(canal, texto, quem, presentes, (bot, fala) => {
          if (vez !== this.calado) return;
          if (bot === this.o.lead) {
            doLead = fala;
          } else {
            // Quem entrou no meio desta resposta também fala; quem saiu e voltou não herda a fala de antes.
            const entrada = this.entradas.get(bot);
            if (entrada !== undefined && (!entradas.has(bot) || entradas.get(bot) === entrada)) this.dizer(bot, fala, vez, entrada);
          }
        }, controle);
      } finally {
        controle.fechar();
        this.respostasEmCurso--;
        if (!this.aberta) await this.avisarFim();
      }
    })();

    if (quem.includes(this.o.lead)) {
      await pronto;
      if (vez !== this.calado) return { texto: '' };
      if (!this.aberta) return { texto: doLead || 'Até mais.' };
      return { texto: doLead || 'Não consegui responder agora.' };
    }

    return {
      texto: quem.length === 1 ? `${nomeDoBot(quem[0]!)}, é com você.` : 'Um de cada vez.',
      depois: pronto.then(async () => {
        await this.fila;
        if (vez !== this.calado) return '';
        return doLead;
      }).catch((erro: unknown) => {
        if (vez !== this.calado || !this.aberta) return '';
        return `Não deu: ${erro instanceof Error ? erro.message : String(erro)}`;
      }),
    };
  }

  private dizer(bot: string, texto: string, vez: number, entrada: number): void {
    const vale = () => this.aberta && vez === this.calado && this.entradas.get(bot) === entrada;

    this.fila = this.fila.then(async () => {
      if (!vale() || !texto.trim()) return;
      const voz = this.vozes.get(bot);

      if (voz?.ativa && await voz.dizer(texto)) {
        if (vale()) this.o.principal.anunciar({ tipo: 'transcricao', papel: 'night', texto, quem: bot });
        return;
      }

      if (vale()) await this.o.principal.dizer(`${nomeDoBot(bot)} disse: ${texto}`);
    }).catch(() => {});
  }

  async abrirFalante(bot: string, sdp: string): Promise<{ sessionId: string; sdp: string }> {
    const entrada = this.entradas.get(bot);
    const b = this.o.bot(bot);

    if (!this.aberta || entrada === undefined || !b) {
      throw new Error(`o bot ${bot} não está nesta ligação`);
    }

    const anterior = this.vozes.get(bot);
    const voz = this.o.novaVoz();
    this.vozes.set(bot, voz);

    const vale = () => this.aberta && this.entradas.get(bot) === entrada &&
      this.vozes.get(bot) === voz;

    try {
      await anterior?.pararTudo();
      if (!vale()) throw new Error(`o bot ${bot} saiu da ligação`);
      const sessao = await voz.iniciar(sdp, {
        voz: b.voz, regra: regraDoFalante(b), quem: bot, ouvir: false,
      });
      if (!vale()) throw new Error(`o bot ${bot} saiu da ligação`);
      return sessao;
    } catch (erro) {
      if (this.vozes.get(bot) === voz) this.vozes.delete(bot);
      await voz.pararTudo().catch(() => {});
      throw erro;
    }
  }

  vozDaSessao(id: string): string | null {
    for (const v of this.vozes.values()) {
      const x = v.vozDaSessao(id);
      if (x) return x;
    }
    return null;
  }

  canalDesde(n: number) {
    return [...this.vozes.values()].flatMap((v) => v.canalDesde(n));
  }

  receberCanal(id: string, eventos: Record<string, unknown>[]): boolean {
    return [...this.vozes.values()].some((v) => v.receberCanal(id, eventos));
  }

  manterVivas(): void {
    for (const v of this.vozes.values()) v.manterViva();
  }

  private async avisarFim(): Promise<void> {
    if (this.fimAvisado || this.respostasEmCurso) return;
    this.fimAvisado = true;

    const c = await this.conversa?.catch(() => null);
    if (c) this.o.acabou(c.canal, [...this.passaram], c.desde);
  }

  encerrar(): Promise<void> {
    if (this.fechando) return this.fechando;
    this.aberta = false;
    this.dentro = [];
    this.entradas.clear();
    this.anunciar();

    const vozes = [...this.vozes.values()];
    this.vozes.clear();

    this.fechando = (async () => {
      await Promise.all(vozes.map((v) => v.pararTudo().catch(() => {})));

      if (this.desligarPrincipal) {
        const timer = setTimeout(() => {
          if (this.o.aindaAtual?.() ?? true) {
            void this.o.principal.pararTudo().catch(() => {});
          }
        }, 3500);
        timer.unref();
      }

      await this.avisarFim();
    })();

    return this.fechando;
  }
}
