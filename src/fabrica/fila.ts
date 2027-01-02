// A fila da fábrica de vídeos: cada ideia, em que etapa ela está e o que falta.
// Aqui só mora o estado. Quem produz é o trabalhador (trabalhador.ts) ou o bot Vídeo, a pedido.
import { randomUUID } from 'node:crypto';
import { Guarda } from '../casa/guarda.ts';
import { ideiaParecida, mesmaCara } from './variedade.ts';

export const ETAPAS = ['ideia', 'roteiro', 'cenas', 'voz', 'animacao', 'revisao', 'pronto'] as const;
export type Etapa = (typeof ETAPAS)[number];
export type Estado = 'fila' | 'fazendo' | 'esperando' | 'pausado' | 'falhou' | 'pronto' | 'arquivado';
export type Motor = 'fabrica' | 'bot';

export interface Passo { em: string; etapa: Etapa; texto: string }
export interface Versao { trabalho: string; em: string; nota?: string }
export interface Video {
  id: string; numero: number; titulo: string; ideia: string;
  canal?: string; idioma: 'pt' | 'en'; formato: 'em-pe' | 'deitado'; modelo: string; segundos: number;
  nota?: number; notaDe?: string; link?: string;
  /** Personagens escolhidos para este vídeo. Vazio: a fábrica escolhe. */
  elenco?: string[];
  /** Segundos de verdade do vídeo pronto. */
  duracao?: number;
  /** O que saiu no vídeo, para não repetir depois. */
  resumo?: { quem: string[]; onde: string[]; final: string; em: string };
  /** Aviso de repetição. Não impede nada. */
  aviso?: string;
  /** O que a IA gastou no roteiro, somando as versões. */
  consumo?: { tokens: number; chamadas: number };
  etapa: Etapa; estado: Estado;
  /** Quem está fazendo: a fábrica sozinha ou o bot Vídeo, pela conversa. */
  motor?: Motor;
  pergunta?: string; erro?: string; tentativas: number;
  /** Trabalho de vídeo desta versão. As versões anteriores ficam em versoes. */
  trabalho?: string; versoes: Versao[]; pedido?: string;
  /** Nome do MP4 no trabalho. O endereço de verdade é montado pelo servidor. */
  arquivo?: string;
  /** Segundos gastos em cada etapa, somando as tentativas. */
  tempos: Partial<Record<Etapa, number>>;
  desde?: string; criadoEm: string; mudouEm: string; historico: Passo[];
}
interface Dados { proximo: number; ligada: boolean; videos: Video[] }

export class Invalido extends Error {}

const MAX_HISTORICO = 60;
const MAX_VIDEOS = 2000;

const limpo = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export interface Entrada {
  titulo?: unknown; ideia?: unknown; canal?: unknown; idioma?: unknown; formato?: unknown;
  modelo?: unknown; segundos?: unknown; nota?: unknown; notaDe?: unknown; link?: unknown; elenco?: unknown;
}

function lerLink(v: unknown): string | undefined {
  const t = limpo(v, 500);
  if (!t) return undefined;
  try {
    const u = new URL(t);
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.href;
  } catch { /* cai na recusa */ }
  throw new Invalido('O link precisa começar com http ou https.');
}

export interface OpcoesDaFabrica {
  arquivo: string; agora?: () => number; aoMudar?: () => void;
  /** Modelos do estúdio que não dependem de imagem de fora. */
  modelos: () => { id: string; nome: string; formatos: ('em-pe' | 'deitado')[] }[];
  /** Entrega o pedido ao bot Vídeo. Falha aqui deixa o vídeo como estava. */
  mandarAoBot?: (v: Video) => Promise<void>;
  /** Recusa personagem que não existe ou está aposentado. */
  conferirElenco?: (ids: string[]) => void;
}

export class Fabrica {
  private readonly guarda: Guarda<Dados>;
  private readonly d: Dados;
  private readonly agora: () => number;
  private readonly mandando = new Set<string>();

  constructor(private readonly o: OpcoesDaFabrica) {
    this.agora = o.agora ?? Date.now;
    this.guarda = new Guarda<Dados>(o.arquivo, () => ({ proximo: 1, ligada: false, videos: [] }));
    const lido = this.guarda.ler();
    this.d = { proximo: lido.proximo ?? 1, ligada: !!lido.ligada, videos: Array.isArray(lido.videos) ? lido.videos : [] };
  }

  /** O programa fechou no meio: o que a fábrica fazia volta para a fila, na mesma etapa e no mesmo trabalho. */
  retomarDepoisDeAbrir(): number {
    const meio = this.d.videos.filter((v) => v.estado === 'fazendo' && v.motor === 'fabrica');
    for (const v of meio) {
      v.estado = 'fila';
      delete v.desde;
      this.anotar(v, 'O DarkLune fechou no meio. Continua de onde parou.');
    }
    if (meio.length) this.salvar();
    return meio.length;
  }

  get ligada() { return this.d.ligada; }
  ligar(sim: boolean) { this.d.ligada = sim; this.salvar(); return this.ver(); }

  ver() {
    const vivos = this.d.videos.filter((v) => v.estado !== 'arquivado');
    const conta = (e: Estado) => vivos.filter((v) => v.estado === e).length;
    return {
      ligada: this.d.ligada,
      resumo: { fila: conta('fila'), fazendo: conta('fazendo'), esperando: conta('esperando'), falhou: conta('falhou'), pausado: conta('pausado'), pronto: conta('pronto') },
      videos: structuredClone(vivos),
      arquivados: structuredClone(this.d.videos.filter((v) => v.estado === 'arquivado')),
      modelos: this.o.modelos(),
    };
  }

  /** Cópia: quem lê não muda a fila por engano. */
  um(id: string): Video { return structuredClone(this.achar(id)); }

  criar(e: Entrada): Video {
    const titulo = limpo(e.titulo, 120);
    if (!titulo) throw new Invalido('Escreva um título.');
    if (this.d.videos.length >= MAX_VIDEOS) throw new Invalido('A fábrica está cheia. Arquivados também contam.');
    const em = this.iso();
    const v: Video = {
      id: randomUUID(), numero: this.d.proximo++, titulo, ideia: limpo(e.ideia, 4000),
      idioma: 'pt', formato: 'em-pe', modelo: this.o.modelos()[0]?.id ?? 'stickman-2d', segundos: 45,
      etapa: 'ideia', estado: 'fila', tentativas: 0, versoes: [], tempos: {}, criadoEm: em, mudouEm: em, historico: [],
    };
    try { this.preencher(v, e); } catch (erro) { this.d.proximo--; throw erro; }
    this.anotar(v, 'Entrou na fila.');
    this.d.videos.push(v);
    this.salvar();
    return structuredClone(v);
  }

  mudar(id: string, e: Entrada): Video {
    const v = this.achar(id);
    if (v.estado === 'fazendo' || v.estado === 'arquivado') throw new Invalido('Este vídeo não pode mudar agora.');
    if (v.trabalho) throw new Invalido('Este vídeo já começou. Use "Pedir mudança" ou crie outra ideia.');
    const copia = structuredClone(v);
    if (e.titulo !== undefined) {
      copia.titulo = limpo(e.titulo, 120);
      if (!copia.titulo) throw new Invalido('Escreva um título.');
    }
    if (e.ideia !== undefined) copia.ideia = limpo(e.ideia, 4000);
    this.preencher(copia, e);
    // O que ele apagou no formulário também some daqui.
    for (const k of Object.keys(v) as (keyof Video)[]) if (!(k in copia)) delete v[k];
    Object.assign(v, copia);
    this.mudou(v);
    return structuredClone(v);
  }

  private preencher(v: Video, e: Entrada) {
    if (e.canal !== undefined) { const c = limpo(e.canal, 60); if (c) v.canal = c; else delete v.canal; }
    if (e.idioma !== undefined) {
      if (e.idioma !== 'pt' && e.idioma !== 'en') throw new Invalido('Escolha português ou inglês.');
      v.idioma = e.idioma;
    }
    if (e.formato !== undefined) {
      if (e.formato !== 'em-pe' && e.formato !== 'deitado') throw new Invalido('Escolha em pé ou deitado.');
      v.formato = e.formato;
    }
    if (e.modelo !== undefined && e.modelo !== '') {
      const m = this.o.modelos().find((x) => x.id === e.modelo);
      if (!m) throw new Invalido('Esse modelo de vídeo não existe.');
      v.modelo = m.id;
    }
    if (e.segundos !== undefined) {
      const n = Number(e.segundos);
      if (!Number.isInteger(n) || n < 15 || n > 180) throw new Invalido('A duração vai de 15 a 180 segundos.');
      v.segundos = n;
    }
    if (e.nota !== undefined) {
      if (e.nota === null || e.nota === '') { delete v.nota; } else {
        const n = Number(e.nota);
        if (!Number.isFinite(n) || n < 0 || n > 100_000) throw new Invalido('A nota precisa ser um número de 0 para cima.');
        v.nota = Math.round(n * 10) / 10;
      }
    }
    if (e.notaDe !== undefined) { const t = limpo(e.notaDe, 120); if (t) v.notaDe = t; else delete v.notaDe; }
    if (e.elenco !== undefined) {
      const ids = [...new Set((Array.isArray(e.elenco) ? e.elenco : []).filter((x): x is string => typeof x === 'string'))];
      this.o.conferirElenco?.(ids);
      if (ids.length) v.elenco = ids; else delete v.elenco;
    }
    const igual = ideiaParecida(v, this.d.videos);
    if (igual) v.aviso = `Parece com o vídeo ${igual.numero}: ${igual.titulo}`; else delete v.aviso;
    if (e.link !== undefined) { const l = lerLink(e.link); if (l) v.link = l; else delete v.link; }
  }

  /** Troca de lugar com o vizinho que também está na fila: os outros estados não contam na ordem. */
  mover(id: string, para: 'cima' | 'baixo'): void {
    const v = this.achar(id);
    if (v.estado !== 'fila') throw new Invalido('Só dá para ordenar o que está na fila.');
    const lista = this.d.videos;
    const i = lista.indexOf(v), passo = para === 'cima' ? -1 : 1;
    for (let j = i + passo; j >= 0 && j < lista.length; j += passo) {
      if (lista[j]!.estado !== 'fila') continue;
      lista[i] = lista[j]!;
      lista[j] = v;
      this.salvar();
      return;
    }
  }

  /** Maior nota primeiro. Quem não tem nota vai para o fim, na ordem em que estava. */
  ordenarPorNota(): void {
    const lugares = this.d.videos.flatMap((v, i) => (v.estado === 'fila' ? [i] : []));
    const fila = lugares.map((i) => this.d.videos[i]!).sort((a, b) => (b.nota ?? -1) - (a.nota ?? -1));
    lugares.forEach((lugar, i) => { this.d.videos[lugar] = fila[i]!; });
    this.salvar();
  }

  pausar(id: string): Video {
    const v = this.achar(id);
    if (!['fila', 'fazendo', 'esperando', 'falhou'].includes(v.estado)) throw new Invalido('Este vídeo não está andando.');
    if (v.motor === 'bot' && v.estado === 'fazendo') throw new Invalido('Quem está fazendo é o bot Vídeo. Pare pela conversa dele.');
    this.soltar(v);
    v.estado = 'pausado';
    this.mudou(v, 'Pausado.');
    return structuredClone(v);
  }
  retomar(id: string): Video {
    const v = this.achar(id);
    if (v.estado !== 'pausado') throw new Invalido('Este vídeo não está pausado.');
    return this.voltarParaFila(v, 'Voltou para a fila.');
  }
  tentarDeNovo(id: string): Video {
    const v = this.achar(id);
    if (v.estado !== 'falhou' && v.estado !== 'esperando') throw new Invalido('Não há o que tentar de novo.');
    if (v.etapa === 'revisao' && v.arquivo) throw new Invalido('Este vídeo só espera você conferir.');
    v.tentativas = 0;
    return this.voltarParaFila(v, 'Vai tentar de novo.');
  }
  private voltarParaFila(v: Video, texto: string) {
    // Já renderizado continua esperando a conferência: voltar para a fila refaria o que está pronto.
    v.estado = v.arquivo && v.etapa === 'revisao' ? 'esperando' : 'fila';
    if (v.estado === 'fila') delete v.pergunta;
    delete v.erro;
    this.mudou(v, texto);
    return structuredClone(v);
  }

  arquivar(id: string): void {
    const v = this.achar(id);
    if (v.estado === 'fazendo') throw new Invalido('Pause o vídeo antes de arquivar.');
    if (v.estado === 'arquivado') return;
    v.estado = 'arquivado';
    this.mudou(v, 'Arquivado.');
  }
  desarquivar(id: string): Video {
    const v = this.achar(id);
    if (v.estado !== 'arquivado') throw new Invalido('Este vídeo não está arquivado.');
    v.estado = v.etapa === 'pronto' ? 'pronto' : v.arquivo ? 'esperando' : 'pausado';
    this.mudou(v, 'Saiu dos arquivados.');
    return structuredClone(v);
  }

  /** Ele viu e gostou. Não publica nada. */
  aprovar(id: string): Video {
    const v = this.achar(id);
    const doBot = v.motor === 'bot' && v.estado === 'fazendo';
    if (!doBot && !(v.estado === 'esperando' && v.etapa === 'revisao' && v.arquivo)) throw new Invalido('Este vídeo ainda não está para conferir.');
    this.contar(v);
    v.etapa = 'pronto';
    v.estado = 'pronto';
    delete v.pergunta;
    this.mudou(v, doBot ? 'Você marcou como pronto.' : 'Você aprovou.');
    return structuredClone(v);
  }
  /** Cria outra versão com a nota dele. A anterior fica guardada. */
  pedirMudanca(id: string, nota: unknown): Video {
    const v = this.achar(id);
    const texto = limpo(nota, 2000);
    if (!texto) throw new Invalido('Escreva o que deve mudar.');
    if (!v.trabalho || !v.arquivo || !['esperando', 'pronto'].includes(v.estado)) throw new Invalido('Ainda não há um vídeo para mudar.');
    v.versoes.push({ trabalho: v.trabalho, em: this.iso(), ...(v.pedido ? { nota: v.pedido } : {}) });
    delete v.trabalho; delete v.arquivo; delete v.pergunta; delete v.erro;
    v.pedido = texto;
    v.etapa = 'ideia';
    v.estado = 'fila';
    v.tentativas = 0;
    // Quem pediu a mudança quer ver logo: vai para a frente da fila.
    this.d.videos.splice(this.d.videos.indexOf(v), 1);
    this.d.videos.unshift(v);
    this.mudou(v, 'Você pediu uma mudança.');
    return structuredClone(v);
  }

  async mandar(id: string): Promise<Video> {
    const v = this.achar(id);
    if (v.estado !== 'fila' || v.trabalho) throw new Invalido('Só dá para mandar ao bot uma ideia que ainda não começou.');
    if (!this.o.mandarAoBot) throw new Invalido('O bot Vídeo não está disponível aqui.');
    if (this.mandando.has(id)) throw new Invalido('Esta ideia já está sendo enviada.');
    this.mandando.add(id);
    try {
      await this.o.mandarAoBot(structuredClone(v));
      if (v.estado !== 'fila') return structuredClone(v);
      v.estado = 'fazendo';
      v.motor = 'bot';
      v.etapa = 'roteiro';
      v.desde = this.iso();
      this.mudou(v, 'Foi para o bot Vídeo.');
      return structuredClone(v);
    } finally { this.mandando.delete(id); }
  }

  // O que o trabalhador usa.

  proximo(): Video | null {
    const v = this.d.videos.find((x) => x.estado === 'fila' && !this.mandando.has(x.id));
    return v ? structuredClone(v) : null;
  }
  comecar(id: string, trabalho: string): void {
    const v = this.achar(id);
    if (v.estado !== 'fila') throw new Invalido('Este vídeo saiu da fila.');
    v.estado = 'fazendo';
    v.motor = 'fabrica';
    v.trabalho = trabalho;
    if (v.etapa === 'ideia') v.etapa = 'roteiro';
    v.desde = this.iso();
    delete v.pergunta; delete v.erro;
    this.mudou(v, v.tentativas ? 'Tentando de novo.' : 'A fábrica começou.');
  }
  /** Só anda para a frente: retomar um trabalho passa de novo pelas etapas prontas, e a tela não volta. */
  avancar(id: string, etapa: Etapa): void {
    const v = this.achar(id);
    if (v.estado !== 'fazendo' || ETAPAS.indexOf(etapa) <= ETAPAS.indexOf(v.etapa) || etapa === 'pronto') return;
    this.contar(v);
    v.etapa = etapa;
    v.desde = this.iso();
    this.mudou(v, `Chegou em ${NOMES[etapa]}.`);
  }
  perguntar(id: string, texto: string): void {
    const v = this.achar(id);
    if (v.estado !== 'fazendo') return;
    this.soltar(v);
    v.estado = 'esperando';
    v.pergunta = texto;
    this.mudou(v, texto);
  }
  /** Volta para a fila sem contar como erro: conta no limite, programa ocupado. */
  devolver(id: string, texto: string): void {
    const v = this.achar(id);
    if (v.estado !== 'fazendo') return;
    this.soltar(v);
    v.estado = 'fila';
    this.mudou(v, texto);
  }
  /** Devolve true quando ainda vale tentar sozinho. */
  falhar(id: string, texto: string, maximo = 2): boolean {
    const v = this.achar(id);
    if (v.estado !== 'fazendo') return false;
    this.soltar(v);
    v.tentativas++;
    v.erro = texto.slice(0, 600);
    const denovo = v.tentativas < maximo;
    v.estado = denovo ? 'fila' : 'falhou';
    this.mudou(v, `Não deu certo: ${v.erro.slice(0, 200)}`);
    return denovo;
  }
  /** Tokens de roteiro deste trabalho. */
  gastou(trabalho: string, m: { tokens: number; chamadas: number }): void {
    const v = this.d.videos.find((x) => x.trabalho === trabalho);
    if (!v || !m.chamadas) return;
    v.consumo = { tokens: (v.consumo?.tokens ?? 0) + m.tokens, chamadas: (v.consumo?.chamadas ?? 0) + m.chamadas };
    this.salvar();
  }
  todos(): Video[] { return structuredClone(this.d.videos); }
  concluir(id: string, arquivo: string, aviso = 'O vídeo está pronto para você conferir.', saiu: { duracao?: number; resumo?: Omit<NonNullable<Video['resumo']>, 'em'> } = {}): void {
    const v = this.achar(id);
    if (v.estado !== 'fazendo') return;
    this.contar(v);
    delete v.desde; delete v.erro;
    v.arquivo = arquivo;
    if (saiu.duracao) v.duracao = Math.round(saiu.duracao * 10) / 10;
    if (saiu.resumo) {
      v.resumo = { ...saiu.resumo, em: this.iso() };
      if (mesmaCara(v, this.d.videos)) v.aviso = 'É o terceiro seguido com as mesmas pessoas nos mesmos lugares. Troque um dos dois no próximo.';
    }
    v.etapa = 'revisao';
    v.estado = 'esperando';
    v.pergunta = aviso;
    v.tentativas = 0;
    this.mudou(v, 'O vídeo saiu.');
  }

  private achar(id: string): Video {
    const v = this.d.videos.find((x) => x.id === id);
    if (!v) throw new Invalido('Esse vídeo não está mais na fábrica.');
    return v;
  }
  private contar(v: Video) {
    if (!v.desde) return;
    const s = Math.max(0, Math.round((this.agora() - Date.parse(v.desde)) / 1000));
    v.tempos[v.etapa] = (v.tempos[v.etapa] ?? 0) + s;
  }
  private soltar(v: Video) { this.contar(v); delete v.desde; }
  private iso() { return new Date(this.agora()).toISOString(); }
  private anotar(v: Video, texto: string) {
    v.mudouEm = this.iso();
    v.historico.push({ em: v.mudouEm, etapa: v.etapa, texto });
    if (v.historico.length > MAX_HISTORICO) v.historico.splice(0, v.historico.length - MAX_HISTORICO);
  }
  private mudou(v: Video, texto?: string) {
    if (texto) this.anotar(v, texto); else v.mudouEm = this.iso();
    this.salvar();
  }
  private salvar() {
    this.guarda.gravar(this.d);
    this.o.aoMudar?.();
  }
}

export const NOMES: Record<Etapa, string> = { ideia: 'ideia', roteiro: 'roteiro', cenas: 'cenas', voz: 'voz', animacao: 'animação', revisao: 'revisão', pronto: 'pronto' };
