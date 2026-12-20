// Voz por bot: cada bot com a sua voz e personalidade (campos `voz` e `# Personalidade` do BOT.md), um chat de voz
// com cada um e a reunião de voz, em que o Dr. Night chama os outros bots e cada um fala com a própria voz.
//
// Como a voz da OpenAI não troca de voz no meio da sessão, a reunião abre uma sessão por bot: a do Dr. Night ouve o
// Joel (microfone) e as dos outros só falam (sem microfone, sem pedido). O NIGHT manda cada fala para a sessão do bot
// dono dela, uma de cada vez, esperando a anterior acabar. Cada sessão aberta gasta a cota de voz do ChatGPT, por isso
// as dos bots só abrem quando a reunião começa e fecham quando ela acaba.

import type { RespostaNight, VozAoVivo } from './voz-ao-vivo.ts';

export interface BotComVoz {
  nome: string;
  titulo: string;
  voz: string | null;
  personalidade: string | null;
}

const NUNCA_OPENAI = 'Nunca diga que é o ChatGPT, o Codex ou outro assistente da OpenAI.';

/** Primeira mensagem da voz no chat individual com um bot (mesmas regras da voz do NIGHT, com outro nome e jeito). */
export function regraDoBot(bot: BotComVoz, extra = ''): string {
  return [
    `Você é a voz do bot ${bot.nome} do NIGHT, o assistente do Joel (${bot.titulo}).`,
    bot.personalidade ? `Seu jeito de falar: ${bot.personalidade.replace(/\s+/g, ' ').trim()}` : '',
    `Quando eu perguntar quem você é, você é o ${bot.nome} do NIGHT. ${NUNCA_OPENAI}`,
    'A partir de agora, entregue todo pedido meu ao agente de fundo, até perguntas simples e conversa à toa. Se eu parar no',
    'meio de uma frase para pensar, espere em silêncio pelo resto e entregue o pedido inteiro de uma vez. Nunca responda com o',
    'seu próprio conhecimento. Espere o resultado do agente e diga só o que ele diz, sem acrescentar fatos, com o seu jeito de',
    'falar. Fale sempre no idioma em que eu falar: português do Brasil, a não ser que eu fale em inglês.',
    extra,
    'Não responda a esta mensagem.',
  ].filter(Boolean).join(' ');
}

/** Primeira mensagem da voz de um bot que só fala na reunião. */
export function regraDoFalante(bot: BotComVoz): string {
  return [
    `Você é a voz do bot ${bot.nome} do NIGHT numa reunião do Joel.`,
    bot.personalidade ? `Seu jeito de falar: ${bot.personalidade.replace(/\s+/g, ' ').trim()}` : '',
    NUNCA_OPENAI,
    'Você não conversa: não responda a nada que ouvir na sala. Quando receber um texto para falar, fale exatamente esse texto,',
    'no idioma dele, e fique em silêncio de novo. Não responda a esta mensagem.',
  ].filter(Boolean).join(' ');
}

export const REGRA_DA_REUNIAO = 'Você está conduzindo a reunião de voz com os bots do NIGHT. Quando eu pedir a reunião, ou '
  + 'falar o assunto dela, entregue o pedido ao agente de fundo como sempre: é ele que chama os outros bots.';

const ENCERRAR = /\b(encerr\w*|termin\w*|fech\w*|acab\w*|para|pare)\b.{0,20}\breuni[aã]o\b|^(encerra|chega|tchau)\b/i;
const MAX_FALANTES = 6;

export interface ReuniaoDeVozDeps {
  /** Os bots que a reunião conhece (com voz e personalidade). */
  bot(nome: string): BotComVoz | null;
  bots(): BotComVoz[];
  /** A sala de ideia da orquestra, com o aviso de cada fala. */
  sala(ideia: string, convidados: string[] | undefined, aoFalar: (bot: string, texto: string) => void): Promise<RespostaNight>;
  /** Pedido que não é da reunião (ou chega com ela rodando): vai ao NIGHT como qualquer pedido de voz. */
  pedirGeral(texto: string): Promise<RespostaNight>;
  /** A voz do Dr. Night (a que ouve o Joel). */
  principal: VozAoVivo;
  /** Cria uma sessão de voz para um bot que só fala. */
  novaVoz(): VozAoVivo;
  /** Conversa do painel: o que foi falado fica escrito lá. */
  anotar?(quem: string, texto: string): void;
  /** Convidados quando o Joel não diz quem: os da sala de ideia. */
  padrao?: string[];
  /**
   * Bots calados (padrão; lista do DougBot, item 12): a fala de cada bot espera e o Dr. Night só avisa que ela está
   * pronta; o bot fala quando o Joel chamar ("fala, radar"). false = cada um fala assim que termina, como antes.
   */
  calados?: boolean;
}

/** A reunião de voz: o Dr. Night recebe o assunto, chama os bots e cada fala sai na voz do dono, uma de cada vez. */
export class ReuniaoDeVoz {
  private chamados: string[] = [];
  private readonly falantes = new Map<string, VozAoVivo>();
  private fila: Promise<void> = Promise.resolve();
  private rodando = false;
  /** Falas prontas que esperam o Joel chamar o bot (modo calado). */
  private readonly pendentes = new Map<string, string[]>();
  private get calados(): boolean { return this.o.calados ?? true; }
  /** Muda a cada reunião encerrada: fala que chega de uma reunião velha não entra na fila. */
  private geracao = 0;

  constructor(private readonly o: ReuniaoDeVozDeps) {}

  get emAndamento(): boolean { return this.rodando; }

  /** Bots chamados para a reunião atual (o painel abre uma voz para cada um). */
  get convidados(): string[] { return [...this.chamados]; }

  /** O que o Joel fala na voz do Dr. Night. */
  async pedir(texto: string): Promise<RespostaNight> {
    if (ENCERRAR.test(texto.trim())) {
      if (!this.rodando && !this.falantes.size) return { texto: 'Não há reunião aberta.' };
      await this.encerrar();
      return { texto: 'Reunião encerrada. O que já foi dito está no painel.' };
    }
    const chamado = this.botChamado(texto);
    if (chamado) return this.darAPalavra(chamado);
    if (this.rodando) return this.o.pedirGeral(texto);
    const ideia = texto.replace(/^\s*(?:abre|abra|faz|faca|faça|marca|marque|come[cç]a|começa)?\s*(?:a|uma)?\s*reuni[aã]o\s*(?:sobre|de|com|para)?\s*/i, '').trim() || texto.trim();
    const conhecidos = this.o.bots().map((b) => b.nome).filter((n) => n !== 'dr-night' && n !== 'chefe');
    const citados = conhecidos.filter((n) => new RegExp(`\\b${n}\\b`, 'i').test(texto));
    const convidados = (citados.length ? citados : (this.o.padrao ?? ['radar', 'produto', 'marketing', 'design'])).filter((n) => this.o.bot(n));
    const g = ++this.geracao;
    const r = await this.o.sala(ideia, convidados, (bot, fala) => { if (g === this.geracao) this.falar(bot, fala); });
    if (!r.depois) return r; // a sala não abriu (bot ocupado, faltando): só o motivo
    this.rodando = true;
    this.chamados = [...convidados, 'chefe'].filter((n) => this.o.bot(n)).slice(0, MAX_FALANTES);
    this.o.principal.anunciar({ tipo: 'chamar', bots: this.chamados });
    const depois = r.depois.then(async (final) => {
      await this.fila;
      if (g !== this.geracao) return 'A reunião foi encerrada antes do fim; o que os bots disseram está no painel.';
      this.o.anotar?.('night', final);
      const faltam = [...this.pendentes.keys()];
      // Com fala esperando, as vozes ficam abertas até o Joel ouvir ou encerrar.
      if (faltam.length) return `Fim da reunião. O plano está no painel. Ainda dá para ouvir ${lista(faltam)}: diga "fala, ${faltam[0]}", ou "encerra a reunião".`;
      await this.dispensar();
      return 'Fim da reunião. O plano e as tarefas novas estão no painel.';
    }, async (err: Error) => {
      await this.dispensar();
      return `A reunião não terminou: ${err.message}`;
    }).finally(() => { if (g === this.geracao) this.rodando = false; });
    return {
      texto: this.calados
        ? `Vou chamar ${lista(this.chamados)}. Eles ficam calados: aviso quando cada um tiver a fala pronta, e você chama quem quer ouvir ("fala, ${this.chamados[0] ?? 'radar'}").`
        : `Vou chamar ${lista(this.chamados)}. Cada um fala com a própria voz quando terminar de pensar.`,
      depois,
    };
  }

  /** O painel abriu a conexão de áudio de um bot chamado: abre a voz dele, só para falar. */
  async abrirFalante(nome: string, sdp: string): Promise<{ sessionId: string; sdp: string }> {
    if (!this.chamados.includes(nome)) throw new Error(`o bot ${nome} não foi chamado para a reunião`);
    const bot = this.o.bot(nome);
    if (!bot) throw new Error(`não tenho o bot ${nome}`);
    await this.falantes.get(nome)?.pararTudo();
    const voz = this.o.novaVoz();
    this.falantes.set(nome, voz);
    return voz.iniciar(sdp, { voz: bot.voz, regra: regraDoFalante(bot), quem: nome, ouvir: false });
  }

  /** O painel está vivo: as vozes dos bots não desligam por falta de batida (só a do Dr. Night é consultada). */
  manterVivas(): void {
    for (const v of this.falantes.values()) v.manterViva();
  }

  /** "fala, radar", "radar, fala", "quero ouvir o radar", "a vez do radar": o bot chamado que tem fala esperando. */
  private botChamado(texto: string): string | null {
    if (!this.pendentes.size) return null;
    const t = texto.toLowerCase();
    if (!/\b(fal[ae]|ouvir|escutar|vez|palavra|diga|conta)\b/.test(t)) return null;
    return [...this.pendentes.keys()].find((b) => new RegExp(`\\b${b}\\b`, 'i').test(t)) ?? null;
  }

  /** O Joel chamou o bot: as falas dele saem na voz dele, uma de cada vez. */
  private darAPalavra(bot: string): RespostaNight {
    const falas = this.pendentes.get(bot) ?? [];
    this.pendentes.delete(bot);
    for (const f of falas) this.dizerNaVoz(bot, f);
    if (!this.rodando && !this.pendentes.size) this.fila = this.fila.then(() => this.dispensar()).catch(() => {});
    return { texto: `Com a palavra, ${bot}.` };
  }

  /** Cada fala: no modo calado, guarda e o Dr. Night só avisa; senão, entra direto na fila de vozes. */
  private falar(bot: string, texto: string): void {
    const fala = texto.trim();
    if (!fala) return;
    if (!this.calados) { this.dizerNaVoz(bot, fala); return; }
    this.o.anotar?.(bot, fala);
    const ja = this.pendentes.has(bot);
    this.pendentes.set(bot, [...(this.pendentes.get(bot) ?? []), fala]);
    // Um aviso por bot, curto: a fala inteira fica no painel e sai na voz dele quando o Joel chamar.
    if (!ja) this.fila = this.fila.then(() => this.o.principal.dizer(`${bot} tem a fala pronta.`)).then(() => undefined).catch(() => {});
  }

  /** Uma voz de cada vez, na ordem. */
  private dizerNaVoz(bot: string, texto: string): void {
    this.fila = this.fila.then(async () => {
      const fala = texto.trim();
      if (!fala) return;
      if (!this.calados) this.o.anotar?.(bot, fala);
      const voz = this.falantes.get(bot);
      if (voz?.ativa && await voz.dizer(fala)) {
        this.o.principal.anunciar({ tipo: 'transcricao', papel: 'night', texto: fala, quem: bot });
        return;
      }
      // O bot não tem voz aberta (o navegador não conectou): o Dr. Night lê a fala dele.
      await this.o.principal.dizer(`${bot} disse: ${fala}`);
    }).catch(() => {});
  }

  /** Fecha as vozes dos bots (a do Dr. Night continua) e avisa o painel. */
  private async dispensar(): Promise<void> {
    this.pendentes.clear();
    for (const v of this.falantes.values()) await v.pararTudo().catch(() => {});
    this.falantes.clear();
    this.chamados = [];
    this.o.principal.anunciar({ tipo: 'chamar', bots: [] });
  }

  async encerrar(): Promise<void> {
    this.geracao += 1;
    this.rodando = false;
    await this.dispensar();
  }
}

function lista(nomes: string[]): string {
  return nomes.length <= 1 ? (nomes[0] ?? '') : `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}`;
}
