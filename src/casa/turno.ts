import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import path from 'node:path';
import { lerLimite, SemConta } from '../agents/contas.ts';
import { capacidade } from '../bots/capacidade.ts';
import type { Orquestra, RelatorioDoPedido } from '../bots/orquestra.ts';
import { soATexto } from '../bots/runner.ts';
import type { BotStore } from '../bots/store.ts';
import { lerBlocoFinal } from '../bots/transcricao.ts';
import { Acordado, desligarPc } from './acordado.ts';
import type { Decisao } from './aprovacoes.ts';
import { Guarda } from './guarda.ts';
import { escolhaDoJuiz, pedidoDoJuiz } from './julgar-versoes.ts';
import { melhorDe } from './melhor-de.ts';

export interface Item {
  id: string; titulo: string; bot: string; pronto: string; limites?: string; prova?: string;
  minutos: number; tentativas: 1 | 3;
  estado: 'fila' | 'fazendo' | 'pronto' | 'esperando' | 'travou' | 'faltou tempo';
  desde?: string; terminou?: string; resumo?: string; decisao?: string; cartao?: boolean; pasta?: string;
  arquivos?: { bot: string; caminho: string }[]; tarefaId?: string;
}
export interface Turno {
  id: string; inicio: string; ate: string; estado: 'marcado' | 'andando' | 'terminou' | 'parado';
  desligar: boolean; itens: Item[]; relatorio?: string;
}
interface Origem { bot: string; canal: string; fio: string | null }
interface Versao { tarefaId: string; resultado: string }
interface Progresso {
  cartaoVencido?: boolean; limiteAte?: number;
  repetirEm?: number; resposta?: string; versoes?: Record<number, Versao>;
  opcao?: number; escolhida?: number; pausa?: number; pausadoMs?: number;
}
interface Dados {
  turno: Turno | null; anteriores: Turno[]; origem?: Origem;
  progresso: Record<string, Progresso>;
  entregar?: { turno: Turno; origem: Origem; aviso: string }[];
}
interface Opcoes {
  arquivo: string; agora?(): number; lider(): string; existe(bot: string): boolean;
  ocupado(bot: string): boolean; emUso(): boolean; raiz(bot: string): string;
  ocioso?(): Promise<number>;
  quadro: Pick<BotStore, 'criarTarefa' | 'rodadas'>;
  orquestra: Pick<Orquestra, 'executar' | 'julgarVersoes'>;
  entregar(t: Turno, origem: Origem, aviso: string): Promise<void>;
  aoMudar?(): void;
  acordado?: Pick<Acordado, 'ligar' | 'soltar'>; desligarPc?: typeof desligarPc;
}
interface Execucao {
  item: Item; controle: AbortController; fim?: Promise<void>;
  cartoes?: { autorizou?: boolean; perguntas: Map<Promise<Decisao>, string>; vez: ReturnType<typeof Promise.withResolvers<void>> };
  voltar?: () => void;
}
type Entrada = Partial<Item> & { resposta?: string };
type Horario = { inicio?: string; ate?: string; desligar?: boolean };
const MIN = 60_000;
const SEM_TEMPO_CONTA = 'A conta de IA chegou ao limite e não sobrou tempo para tentar de novo.';
const iso = (ms: number) => new Date(ms).toISOString();
const ativo = (t: Turno | null): t is Turno & { estado: 'marcado' | 'andando' } => t?.estado === 'marcado' || t?.estado === 'andando';
// O endereço de um arquivo da pasta do bot não abre fora dela: no resumo fica só o nome, e o botão do item abre.
const linha = (s: string, n = 180) => s.replace(/\[([^\]\n]+)\]\((?!https?:)[^)\n]*\)/g, '$1').replaceAll('\n', ' ').replaceAll('\r', ' ').trim().slice(0, n);
const texto = (s: unknown) => typeof s === 'string' ? s.trim() : '';

function hora(h: string, base: number, inicio = false) {
  const [hh, mm] = String(h).split(':').map(Number);
  if (hh === undefined || mm === undefined || !Number.isInteger(hh) || !Number.isInteger(mm) || hh > 23 || mm > 59 || hh < 0 || mm < 0 ||
    [hh, mm].map(n => String(n).padStart(2, '0')).join(':') !== h) throw Error('Use a hora de 00:00 a 23:59.');
  const d = new Date(base);
  d.setHours(hh, mm, 0, 0);
  if (inicio && +d <= base && base - +d < MIN) return base;
  if (+d <= base) d.setDate(d.getDate() + 1);
  return +d;
}
function horario(t: Turno, h: Horario, agora: number) {
  if (h.desligar !== undefined && typeof h.desligar !== 'boolean') throw Error('Escolha se o computador deve desligar.');
  const inicio = h.inicio && t.estado === 'marcado' ? hora(h.inicio, agora, true) : Date.parse(t.inicio);
  const ate = h.ate !== undefined ? hora(h.ate, Math.max(inicio, agora)) : Date.parse(t.ate);
  if (ate <= inicio) throw Error('Ajuste também a hora de terminar.');
  return { inicio: iso(inicio), ate: iso(ate), desligar: h.desligar ?? t.desligar };
}

function limiteConta(dados: object, mensagem: string, agora: number) {
  const { volta, limiteAte, ate, voltaEm } = dados as { volta?: number; limiteAte?: string | number; ate?: number; voltaEm?: number };
  const valor = volta ?? limiteAte ?? ate ?? voltaEm;
  const hora = typeof valor === 'string' ? Date.parse(valor) : valor;
  const retorno = hora && Number.isFinite(hora) && hora > agora ? hora : lerLimite(mensagem, new Date(agora))?.getTime();
  return { estado: 'travou', repetir: true, limiteAte: retorno ?? agora + 10 * MIN, resumo: 'A conta de IA chegou ao limite.' } as const;
}

function resultado({ raiz: r, freio }: RelatorioDoPedido, agora: number) {
  const c = r.rodada?.conferencia;
  const espera = c?.itens?.find(i => i.estado === 'esperando');
  if (r.rodada?.limite) {
    const transcricao = r.rodada.transcricao;
    return limiteConta(r.rodada, [r.resultado, transcricao?.motivoFalha, transcricao?.outros?.join('\n')].join('\n'), agora);
  }
  if (r.rodada?.rodada.estado === 'falhou' || c?.por === 'interrompida')
    return { estado: 'travou', repetir: true, resumo: 'A IA interrompeu a resposta.' } as const;
  // Quem termina perguntando entregou os lados e espera o dono, mesmo que a conferência tenha mandado seguir antes.
  const fim = lerBlocoFinal(r.rodada?.transcricao?.resultado ?? '');
  if (r.status === 'perguntar' || c?.veredito === 'perguntar' || espera || (fim.status === 'perguntar' && fim.desbloqueia))
    return { estado: 'esperando', decisao: espera?.motivo || fim.desbloqueia || r.desbloqueia || r.resultado, resumo: fim.resultado || r.resultado } as const;
  if (freio || r.recusados.length || r.status !== 'pronto' || (c && c.veredito !== 'pronto'))
    return { estado: 'travou', resumo: freio || r.recusados[0] || r.desbloqueia || c?.falta[0] || r.resultado || 'A conferência não confirmou a entrega.' } as const;
  return { estado: 'pronto', resumo: r.resultado || r.prova } as const;
}

function relatar(t: Turno, fim: number, desligar: boolean) {
  const grupos = (estado: Item['estado']) => t.itens.filter(x => x.estado === estado);
  const espera = grupos('esperando'), feitas = grupos('pronto'), travadas = grupos('travou'), faltou = grupos('faltou tempo');
  const prontas = feitas.length + (feitas.length === 1 ? ' pronta' : ' prontas');
  const decisoes = espera.length + (espera.length === 1 ? ' espera você' : ' esperam você');
  const aviso = `Turno ${t.estado === 'parado' ? 'parado' : 'acabou'}: ${prontas}, ${decisoes}`;
  const linhas: string[] = [];
  for (const [titulo, itens] of [['Você decide', espera], ['Pronto', feitas], ['Ficou por fazer', [...travadas, ...faltou]]] as const) {
    if (!itens.length) continue;
    linhas.push(titulo);
    for (const i of itens) linhas.push(`• ${linha(i.titulo, 90)} — ${linha(i.decisao || i.resumo || i.estado, i.decisao ? 400 : 210)}`);
  }
  const limite = desligar ? 23 : 24;
  if (linhas.length > limite) linhas.splice(limite - 1, Infinity, 'Veja os demais itens no turno.');
  const minutos = Math.max(0, Math.round((Math.min(fim, Date.parse(t.ate)) - Date.parse(t.inicio)) / MIN));
  linhas.push(`${aviso}, ${travadas.length} com problema, ${faltou.length} sem tempo · ${minutos} min.`);
  if (desligar) linhas.push('O computador vai desligar em 2 minutos. Para cancelar, peça para parar o turno.');
  t.relatorio = linhas.join('\n');
  return aviso;
}

// Só percorre a pasta deste item. Não siga atalhos nem inclua os arquivos internos das ferramentas.
function arquivos(raiz: string, pasta: string) {
  const nomes: string[] = [];
  function visitar(rel: string, nivel: number) {
    const dir = path.join(raiz, rel);
    if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return;
    for (const f of readdirSync(dir, { withFileTypes: true })) {
      if (f.name.startsWith('.') || f.name === 'node_modules' || f.name === '__pycache__') continue;
      const nome = rel + '/' + f.name;
      if (f.isFile()) nomes.push(nome);
      else if (f.isDirectory() && nivel < 6) visitar(nome, nivel + 1);
    }
  }
  visitar(pasta, 0);
  return nomes.sort();
}
// Anúncio, lista de nomes e comparação vêm escritos na resposta: sem isto, só a linha de resumo sobrava de manhã.
function guardarTexto(raiz: string, pasta: string, resposta: string | undefined, resumo: string) {
  const inteiro = soATexto(resposta ?? '').trim();
  const conteudo = (inteiro.replace(/^\s*\**Resultado\**\s*:.*$/im, '').trim() || inteiro) + '\n';
  if (conteudo.length < 3 || (conteudo.trim() === resumo.trim() && conteudo.length <= 500)) return;
  // O que já está na pasta pode ser a entrega do bot ou um ajuste do dono: nunca grava por cima.
  for (let n = 1; ; n++) {
    const f = path.join(raiz, pasta, n === 1 ? 'resposta.md' : `resposta-${n}.md`);
    if (!existsSync(f)) return writeFileSync(f, conteudo, { flag: 'wx' });
    if (lstatSync(f).size === Buffer.byteLength(conteudo) && readFileSync(f, 'utf8') === conteudo) return;
  }
}
/** Na frente, o que ele abre: página ou documento citado e o texto completo. Dados internos e rascunho ficam no fim. */
function ordenar(nomes: string[], pasta: string, resposta: string) {
  const peso = (n: string) => {
    const rel = n.slice(pasta.length + 1).replace(/^(?:final|opcao-\d)\//, '');
    const texto = /^resposta(-\d+)?\.md$/.test(rel);
    const tipo = /\.(html?|pdf|docx|xlsx|pptx|mp4|mp3)$/i.test(rel) ? 0 : texto ? 20 : /\.(json|txt)$/i.test(rel) ? 60 : 40;
    return (texto || resposta.includes(rel) ? 0 : 100) + tipo + n.split('/').length;
  };
  return nomes.map(n => [peso(n), n] as const).sort((a, b) => a[0] - b[0]).map(x => x[1]);
}
const pastaItem = (i: Item) => 'turno-' + (i.pasta ?? i.id);
async function amostra(raiz: string, nome: string) {
  const f = await open(path.join(raiz, nome), 'r');
  try {
    const { buffer, bytesRead } = await f.read(Buffer.alloc(3000));
    const dados = buffer.subarray(0, bytesRead);
    return dados.includes(0) ? nome : nome + '\n' + dados.toString('utf8');
  } finally { await f.close(); }
}

export class Turnos {
  private readonly guarda: Guarda<Dados>;
  private readonly d: Dados;
  private readonly agora: () => number;
  private readonly pc: Pick<Acordado, 'ligar' | 'soltar'>;
  private readonly rodando = new Map<Item, Execucao>();
  private readonly respostas = new WeakMap<Item, string>();
  private timer?: NodeJS.Timeout;
  private acordado = false;
  private desligamento?: { ate: number; olhar: number; cancelar(): void };
  private entrega?: Promise<void>;
  private desligarDepois?: { id: string; fim: number };
  private fechado = false;

  constructor(private readonly o: Opcoes) {
    this.agora = o.agora ?? Date.now;
    this.pc = o.acordado ?? new Acordado();
    this.guarda = new Guarda<Dados>(o.arquivo, () => ({ turno: null, anteriores: [], progresso: {} }));
    this.d = this.guarda.ler();
    let t = this.d.turno;
    // O relatório pode ter saído cedo enquanto a ferramenta ainda aguardava o cartão.
    if (t?.estado === 'terminou' && t.itens.some(i => i.cartao)) {
      const pendentes = t.itens.filter(i => i.cartao);
      if (this.agora() < Date.parse(t.ate)) {
        this.d.anteriores = [t, ...this.d.anteriores].slice(0, 14);
        t = this.d.turno = { id: randomUUID(), inicio: iso(this.agora()), ate: t.ate,
          estado: 'marcado', desligar: false, itens: structuredClone(pendentes) };
      } else {
        for (const i of pendentes) {
          this.vencerCartao(i);
          this.pararItem(i, 'O cartão venceu e o turno terminou.');
        }
        this.salvar();
      }
    }
    if (ativo(t)) {
      if (this.agora() >= Date.parse(t.ate)) t.desligar = false;
      const voltar = t.itens.filter(i => i.estado === 'fazendo' || i.cartao);
      if (voltar.length) {
        t.itens = [...voltar, ...t.itens.filter(i => !voltar.includes(i))];
        for (const i of voltar) {
          if (i.cartao) this.vencerCartao(i);
          i.estado = 'fila';
          this.recolher(i);
        }
        this.salvar();
      }
    }
    this.vencerAnteriores();
  }

  // Reiniciar vence os cartões. O item antigo volta a ser uma pergunta comum, que o dono ainda pode responder.
  private vencerAnteriores() {
    let mudou = false;
    for (const i of this.d.anteriores.flatMap(t => t.itens)) {
      if (!i.cartao) continue;
      delete i.cartao;
      mudou = true;
      if (this.d.turno?.itens.some(x => x.id === i.id)) {
        delete i.decisao;
        i.estado = 'faltou tempo';
        i.resumo = 'Continuou no turno seguinte.';
      } else (this.d.progresso[i.id] ??= {}).cartaoVencido = true;
    }
    if (mudou) this.salvar();
  }
  ler() { return structuredClone({ turno: this.d.turno, anteriores: this.d.anteriores }); }
  private vencerCartao(i: Item) {
    (this.d.progresso[i.id] ??= {}).cartaoVencido = true;
    delete i.cartao; delete i.decisao;
    i.estado = 'fila';
  }
  private salvar() { this.guarda.gravar(this.d); this.o.aoMudar?.(); }
  private atual() {
    if (!ativo(this.d.turno)) throw Error('Não há turno em andamento.');
    return this.d.turno;
  }
  private novo(e: Entrada, base?: Item): Item {
    const titulo = texto(e.titulo ?? base?.titulo);
    const bot = texto(e.bot ?? base?.bot) || this.o.lider();
    const minutos = e.minutos ?? base?.minutos ?? 30;
    const tentativas = e.tentativas ?? base?.tentativas ?? 1;
    if (!titulo || !this.o.existe(bot)) throw Error('Dê um título e escolha um bot da equipe.');
    if (!Number.isSafeInteger(minutos) || minutos < 1 || (tentativas !== 1 && tentativas !== 3))
      throw Error('Use minutos inteiros positivos e 1 ou 3 tentativas.');
    return { id: base?.id ?? randomUUID(), titulo, bot, minutos, tentativas, estado: 'fila',
      pronto: texto(e.pronto ?? base?.pronto) || titulo,
      limites: texto(e.limites ?? base?.limites) || undefined, prova: texto(e.prova ?? base?.prova) || undefined };
  }

  marcar(h: Horario & { itens?: Entrada[] }, origem?: Origem) {
    if (!Array.isArray(h.itens) || !h.itens.length) throw Error('Inclua pelo menos um item.');
    const agora = this.agora(), anterior = this.d.turno;
    if (ativo(anterior) && agora >= Date.parse(anterior.ate)) this.encerrar(anterior);
    const t: Turno = ativo(anterior) ? anterior : {
      id: randomUUID(), inicio: iso(agora), ate: iso(agora), estado: 'marcado', desligar: false, itens: [],
    };
    if (h.ate === undefined) throw Error('Diga a hora de terminar.');
    const horas = horario(t, h, agora);
    const ids = new Set<string>();
    const novos = h.itens.map(e => {
      if (!e || typeof e !== 'object') throw Error('Item inválido.');
      if (!e.id) return { item: this.novo(e), resposta: undefined };
      if (ids.has(e.id)) throw Error('Pergunta repetida.');
      ids.add(e.id);
      return this.pergunta(e);
    });
    if (t !== anterior) {
      this.cancelarDesligamento();
      if (anterior) this.d.anteriores = [anterior, ...this.d.anteriores].slice(0, 14);
      this.limparProgresso();
      this.d.turno = t;
      const bot = this.o.lider();
      this.d.origem = origem ?? { bot, canal: 'bot:' + bot, fio: null };
    }
    Object.assign(t, horas);
    for (const { item, resposta } of novos) {
      if (resposta) {
        this.responder(item, resposta);
        t.itens = t.itens.filter(x => x.id !== item.id);
      }
      t.itens.push(item);
    }
    return this.mudou(t);
  }

  private pergunta(e: Entrada) {
    const i = [this.d.turno, ...this.d.anteriores].find(t => t?.itens.some(x => x.id === e.id))?.itens.find(x => x.id === e.id);
    if (i?.cartao) throw Error('Responda pelo cartão de aprovação.');
    const resposta = texto(e.resposta);
    if (!i || i.estado !== 'esperando' || !resposta || [...this.rodando.keys()].some(x => x.id === i.id))
      throw Error('Indique a pergunta e a resposta do dono.');
    return { item: structuredClone(i), resposta: [i.decisao, resposta].join('\n') };
  }
  private responder(i: Item, resposta: string) {
    this.repor(i);
    delete i.resumo;
    const p = this.d.progresso[i.id] ??= {};
    p.resposta = [p.resposta, resposta].filter(Boolean).join('\n');
  }
  private limparProgresso() {
    const guardados = new Set(this.d.anteriores.flatMap(t => t.itens.filter(i => i.estado === 'esperando').map(i => i.id)));
    for (const id of Object.keys(this.d.progresso)) if (!guardados.has(id)) delete this.d.progresso[id];
  }
  private repor(i: Item) {
    i.estado = 'fila';
    delete i.terminou; delete i.desde; delete i.decisao;
    const p = this.d.progresso[i.id];
    if (p) { delete p.repetirEm; delete p.limiteAte; delete p.pausa; delete p.pausadoMs; }
  }
  private mudou(t: Turno) {
    this.salvar();
    return structuredClone(t);
  }
  fazer(nome: string, d: Entrada & Horario & { itens?: Entrada[] } = {}, origem?: Origem) {
    if (nome === 'turno-marcar') return this.marcar(d, origem);
    const t = this.d.turno;
    if (!t) throw Error('Não há turno.');
    if (nome === 'turno-parar') {
      this.cancelarDesligamento();
      if (ativo(t)) this.encerrar(t, true);
      else if (t.desligar) { t.desligar = false; this.salvar(); }
      return structuredClone(t);
    }
    if (nome === 'turno-horario' && !ativo(t) && d.desligar === false) {
      this.cancelarDesligamento();
      t.desligar = false;
      return this.mudou(t);
    }
    if (nome === 'turno-responder') {
      const { item, resposta } = this.pergunta(d);
      if (ativo(t) && this.agora() >= Date.parse(t.ate)) this.encerrar(t);
      this.responder(item, resposta);
      if (!ativo(t)) return this.reabrir(t, item);
      t.itens = t.itens.filter(x => x.id !== item.id);
      t.itens.push(item);
      return this.mudou(t);
    }
    const i = t.itens.find(x => x.id === d.id);
    if (nome === 'turno-de-novo') {
      if (!i || (i.estado !== 'travou' && i.estado !== 'faltou tempo')) throw Error('Esse item não está parado.');
      if (!ativo(t)) {
        const copia = structuredClone(i);
        this.repor(copia);
        return this.reabrir(t, copia);
      }
      this.repor(i);
      t.itens.splice(t.itens.indexOf(i), 1);
      t.itens.push(i);
    } else {
      this.atual();
      if (nome === 'turno-horario') Object.assign(t, horario(t, d, this.agora()));
      else if (nome === 'turno-item' && !d.id) t.itens.push(this.novo(d));
      else {
        if (!i || i.estado !== 'fila' || this.rodando.has(i)) throw Error('Escolha um item da fila.');
        if (nome === 'turno-item') {
          const novo = this.novo(d, i);
          if (novo.bot !== i.bot || novo.tentativas !== i.tentativas || novo.titulo !== i.titulo ||
            novo.pronto !== i.pronto || novo.limites !== i.limites || novo.prova !== i.prova) {
            // Outra pasta evita misturar as opções sem apagar os arquivos já entregues.
            if (i.tarefaId) novo.pasta = randomUUID();
            delete i.tarefaId; delete i.arquivos; delete i.desde; delete i.resumo; delete this.d.progresso[i.id];
          }
          Object.assign(i, novo);
        } else if (nome === 'turno-tirar' || nome === 'turno-subir') {
          const pos = t.itens.indexOf(i);
          const acima = t.itens.findLastIndex((v, n) => n < pos && v.estado === 'fila');
          if (nome === 'turno-tirar') t.itens.splice(pos, 1);
          else if (acima >= 0) [t.itens[pos], t.itens[acima]] = [t.itens[acima]!, i];
        } else throw Error('Ação desconhecida.');
      }
    }
    return this.mudou(t);
  }
  private reabrir(anterior: Turno, i: Item) {
    this.cancelarDesligamento();
    const agora = this.agora();
    this.d.anteriores = [anterior, ...this.d.anteriores].slice(0, 14);
    const progresso = this.d.progresso[i.id];
    this.limparProgresso();
    if (progresso) this.d.progresso[i.id] = progresso;
    this.d.turno = { id: randomUUID(), inicio: iso(agora), desligar: false,
      ate: iso(agora + Math.max(6, i.minutos) * MIN), estado: 'marcado', itens: [i] };
    return this.mudou(this.d.turno);
  }

  iniciar() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), 1000).unref();
    this.tick();
  }
  async fechar() {
    clearInterval(this.timer);
    this.fechado = true;
    this.cancelarDesligamento();
    this.pc.soltar();
    const ativas = [...this.rodando.values()];
    for (const e of ativas) e.controle.abort();
    await Promise.allSettled([...ativas.map(e => e.fim), this.entrega]);
  }
  private cancelarDesligamento() {
    this.desligarDepois = undefined;
    this.desligamento?.cancelar();
    this.desligamento = undefined;
  }
  private recolher(i: Item) {
    try {
      const lista = ordenar(arquivos(this.o.raiz(i.bot), pastaItem(i)), pastaItem(i), this.respostas.get(i) ?? '');
      if (lista.length) i.arquivos = lista.map(caminho => ({ bot: i.bot, caminho }));
    } catch { /* O bot ou a pasta pode ter saído durante a execução. */ }
  }
  private prazo(i: Item) {
    return Date.parse(i.desde!) + i.minutos * MIN + (this.d.progresso[i.id]?.pausadoMs ?? 0);
  }
  private esgotou(i: Item) {
    return !!i.desde && this.prazo(i) <= (this.d.progresso[i.id]?.pausa ?? this.agora());
  }
  private pararItem(i: Item, motivo: string) {
    this.rodando.get(i)?.controle.abort();
    this.recolher(i);
    if (i.estado !== 'esperando') {
      i.estado = 'faltou tempo';
      i.resumo = motivo;
    }
    i.terminou = iso(this.agora());
  }
  private encerrar(t: Turno, parado = false) {
    t.estado = parado ? 'parado' : 'terminou';
    this.acordado = false;
    this.pc.soltar();
    for (const [pos, i] of t.itens.entries()) {
      const e = this.rodando.get(i);
      if (!parado && e?.cartoes?.perguntas.size) {
        // A espera não ocupa vaga. Congele o relatório sem invalidar o cartão.
        t.itens[pos] = structuredClone(i);
      } else if (i.estado === 'fazendo' || i.estado === 'fila' || (i.estado === 'esperando' && e)) {
        if (i.cartao) this.vencerCartao(i);
        this.pararItem(i, parado ? 'O turno foi interrompido.' : this.d.progresso[i.id]?.limiteAte ? SEM_TEMPO_CONTA : 'Chegou a hora de terminar.');
      }
    }
    const fim = this.agora();
    const aviso = relatar(t, fim, false);
    (this.d.entregar ??= []).push({ turno: t, origem: this.d.origem!, aviso });
    this.salvar();
    this.desligarDepois = t.desligar && !parado && !this.o.emUso() && this.o.ocioso ? { id: t.id, fim } : undefined;
    this.enviar();
  }
  private async ocioso() {
    try {
      const segundos = await this.o.ocioso?.();
      return segundos !== undefined && Number.isFinite(segundos) && segundos >= 600;
    } catch { return false; }
  }
  private enviar() {
    const p = this.d.entregar?.[0];
    if (!p || this.entrega || this.fechado) return;
    this.entrega = (async () => {
      const plano = this.desligarDepois;
      const podeDesligar = async () => await this.ocioso() && this.desligarDepois === plano && !this.fechado && !this.o.emUso();
      const desligar = plano?.id === p.turno.id && await podeDesligar();
      if (plano?.id === p.turno.id) relatar(p.turno, plano.fim, desligar);
      await this.o.entregar(p.turno, p.origem, p.aviso);
      this.d.entregar!.shift();
      this.salvar();
      if (desligar && await podeDesligar()) {
        this.desligamento = { ate: this.agora() + 120_000, olhar: this.agora() + 5_000, ...(this.o.desligarPc ?? desligarPc)(120) };
      }
      if (plano?.id === p.turno.id && this.desligarDepois === plano) this.desligarDepois = undefined;
    })().catch(() => console.error('[turno] Falhou a entrega do relatório.')).finally(() => { this.entrega = undefined; });
  }

  tick() {
    if (this.fechado) return;
    const agora = this.agora(), t = this.d.turno;
    if (this.desligamento) {
      if (this.desligamento.ate <= agora) this.desligamento = undefined;
      else if (this.o.emUso()) this.cancelarDesligamento();
      else if (agora >= this.desligamento.olhar) {
        // Ele voltou ao computador, mesmo que em outro programa: não desliga.
        const este = this.desligamento;
        este.olhar = agora + 5_000;
        void this.ocioso().then(sim => { if (!sim && this.desligamento === este) this.cancelarDesligamento(); });
      }
    }
    if (this.desligarDepois && this.o.emUso()) this.cancelarDesligamento();
    this.enviar();
    if (!ativo(t) || agora < Date.parse(t.inicio)) return;
    const restante = Date.parse(t.ate) - agora;
    if (restante <= 0) return this.encerrar(t);
    let mudou = false;
    if (t.estado === 'marcado') {
      t.estado = 'andando';
      mudou = true;
    }
    if (!this.acordado) { this.pc.ligar(); this.acordado = true; }
    const bots = new Set<string>();
    for (const e of this.rodando.values()) {
      const i = e.item;
      if (i.estado === 'esperando' || e.voltar) continue;
      bots.add(i.bot);
      if (i.estado !== 'fazendo') continue;
      if (this.esgotou(i)) {
        this.pararItem(i, 'Acabaram os ' + i.minutos + ' minutos.');
        mudou = true;
      } else if (this.o.ocupado(i.bot)) {
        e.controle.abort();
        this.d.progresso[i.id]!.pausa = agora;
        i.estado = 'fila';
        this.recolher(i);
        mudou = true;
      }
    }
    for (const i of t.itens) {
      const e = this.rodando.get(i);
      if (i.estado !== 'fila' && !e?.voltar) continue;
      const p = this.d.progresso[i.id];
      const espera = Math.max(0, (p?.limiteAte ?? agora) - agora);
      if (this.esgotou(i) || (!e && restante - espera < 5 * MIN)) {
        this.pararItem(i, this.esgotou(i) ? 'Acabou o tempo do item.' : p?.limiteAte ? SEM_TEMPO_CONTA : 'Restavam menos de 5 minutos.');
        mudou = true;
        continue;
      }
      if (bots.size >= 3 || bots.has(i.bot) || this.o.ocupado(i.bot) ||
        (p?.limiteAte ?? p?.repetirEm ?? 0) > agora || (e && !e.voltar)) continue;
      bots.add(i.bot);
      i.estado = 'fazendo';
      i.desde ??= iso(agora);
      if (p?.limiteAte) { delete p.limiteAte; delete i.resumo; }
      if (p?.pausa !== undefined) {
        p.pausadoMs = (p.pausadoMs ?? 0) + agora - p.pausa;
        delete p.pausa;
      }
      delete i.decisao;
      mudou = true;
      if (e) {
        e.voltar!();
        delete e.voltar;
      } else this.comecar(i);
    }
    // Sem nada na fila nem em andamento, o relatório sai já: o que espera o dono continua valendo depois dele.
    if (t.itens.every(i => i.estado !== 'fila' && i.estado !== 'fazendo')) return this.encerrar(t);
    if (mudou) this.salvar();
  }

  // A pilha da ferramenta permanece viva, mas nem a máquina nem a fila ficam reservadas.
  esperar(tarefaId: string, resumo: string, espera: Promise<Decisao>) {
    const e = [...this.rodando.values()].find(x => x.item.tarefaId === tarefaId && !x.controle.signal.aborted);
    if (!e) return espera;
    const i = e.item, sinal = e.controle.signal;
    const origem = this.d.origem, progresso = this.d.progresso[i.id]!;
    if (!e.cartoes) {
      this.d.progresso[i.id]!.pausa = this.agora();
      const vez = Promise.withResolvers<void>();
      e.cartoes = { perguntas: new Map(), vez };
      sinal.addEventListener('abort', () => vez.resolve(), { once: true });
    }
    const cartoes = e.cartoes;
    const { perguntas, vez } = cartoes;
    delete e.voltar;
    perguntas.set(espera, resumo);
    i.estado = 'esperando';
    i.cartao = true;
    const pergunta = () => 'Aprova? ' + [...perguntas.values()].join(' / ');
    i.decisao = pergunta();
    this.recolher(i);
    this.salvar();
    return capacidade.ceder(async () => {
      const decisao = await espera;
      if (sinal.aborted) return 'venceu' as const;
      const atual = this.d.turno!;
      if (ativo(atual) && this.agora() >= Date.parse(atual.ate)) this.encerrar(atual);
      perguntas.delete(espera);
      if (decisao === 'sim') cartoes.autorizou = true;
      if (!perguntas.size) {
        delete i.cartao; delete i.decisao;
        i.estado = 'fila';
        if (!atual.itens.includes(i)) {
          // Só o sim dado no cartão retoma uma tarefa depois da hora.
          if (!cartoes.autorizou) {
            const pendente = [atual, ...this.d.anteriores].flatMap(t => t.itens).find(x => x.id === i.id && x.cartao);
            if (pendente) {
              delete pendente.cartao; delete pendente.decisao;
              pendente.estado = 'travou';
              pendente.resumo = 'A ação não foi aprovada.';
              this.salvar();
            }
            e.controle.abort();
            return 'venceu' as const;
          }
          this.d.progresso[i.id] = progresso;
          this.repor(i);
          if (ativo(atual)) { atual.itens.push(i); this.salvar(); }
          else {
            this.d.origem = origem;
            this.reabrir(atual, i);
          }
        } else this.salvar();
        e.voltar = () => { delete e.cartoes; vez.resolve(); };
        this.tick();
      } else {
        i.decisao = pergunta();
        this.salvar();
      }
      await vez.promise;
      return sinal.aborted ? 'venceu' as const : decisao;
    });
  }

  private comecar(i: Item) {
    const e: Execucao = { item: i, controle: new AbortController() };
    this.rodando.set(i, e);
    const p = this.d.progresso[i.id] ??= {};
    e.fim = Promise.resolve().then(() => this.executar(i, p, e.controle.signal))
      .catch(erro => erro instanceof SemConta ? limiteConta(erro, erro.message, this.agora())
        : { estado: 'travou' as const, repetir: true, resumo: 'Não consegui concluir o trabalho.' })
      .then(r => {
        if (e.controle.signal.aborted) return;
        const t = this.atual();
        if (this.agora() >= Date.parse(t.ate)) return this.encerrar(t);
        if (this.esgotou(i)) this.pararItem(i, 'Acabou o tempo do item.');
        else {
          this.recolher(i);
          i.resumo = linha(r.resumo, 500);
          if ('limiteAte' in r) {
            i.estado = 'fila';
            p.limiteAte = r.limiteAte;
            p.pausa = this.agora();
          } else if ('repetir' in r && r.repetir && !p.repetirEm) {
            i.estado = 'fila';
            p.repetirEm = this.agora() + MIN;
          } else {
            i.estado = r.estado;
            i.terminou = iso(this.agora());
            if ('decisao' in r) i.decisao = r.decisao;
          }
        }
        this.salvar();
      }).finally(() => {
        this.rodando.delete(i);
        this.tick();
      });
  }

  private async executar(i: Item, p: Progresso, sinal: AbortSignal) {
    sinal.throwIfAborted();
    const raiz = this.o.raiz(i.bot), pasta = pastaItem(i);
    const preparar = (rel: string) => {
      const dir = path.join(raiz, rel);
      mkdirSync(dir, { recursive: true });
      if (!lstatSync(dir).isDirectory()) throw Error('Pasta inválida.');
      return dir;
    };
    preparar(pasta);
    const rodar = async (n: number, instrucao: string) => {
      sinal.throwIfAborted();
      const pastaTurno = n ? pasta + '/opcao-' + n : pasta;
      preparar(pastaTurno);
      const retomar = i.tarefaId && (p.opcao ?? n) === n;
      if (!retomar) i.tarefaId = randomUUID();
      p.opcao = n;
      this.salvar();
      const pedido = [i.titulo, 'Entrega: ' + i.pronto, i.limites && 'Limites: ' + i.limites,
        i.prova && 'Como conferir: ' + i.prova, instrucao,
        'Deixe a entrega inteira: em arquivo nesta pasta ou, se for só texto, completa na resposta. Em Resultado, diga a conclusão em si (a opção escolhida, a recomendação), não onde ela está.',
        'Tempo: ' + i.minutos + ' min, até ' + new Date(Math.min(Date.parse(this.atual().ate), this.prazo(i))).toLocaleTimeString('pt-BR') + '.',
        retomar && 'Continue do que já fez nesta pasta e tarefa. Confira antes de repetir ações.',
        p.cartaoVencido && 'O cartão venceu. Se ainda precisar da aprovação, peça de novo.',
        p.resposta && 'Decisão do dono sobre a pergunta: ' + p.resposta,
        'Se travar, registre o que tentou. Se a escolha final é do dono, entregue os lados e termine com Status: perguntar e, em Desbloqueia, a pergunta curta para ele.',
      ].filter(Boolean).join('\n');
      const criar = () => this.o.quadro.criarTarefa({ id: i.tarefaId, titulo: i.titulo + (n ? ' · opção ' + n : ''), dono: i.bot, detalhe: pedido });
      let { tarefa } = await criar();
      sinal.throwIfAborted();
      if (tarefa.estado === 'done') {
        const [ultima] = await this.o.quadro.rodadas({ tarefaId: tarefa.id, limite: 1 });
        sinal.throwIfAborted();
        if (ultima?.conferencia?.veredito === 'pronto') {
          const resumo = ultima.resultado || 'Já conferido no quadro.';
          guardarTexto(raiz, pastaTurno, ultima.transcricao?.resultado, resumo);
          return { estado: 'pronto', resumo } as const;
        }
        i.tarefaId = randomUUID();
        this.salvar();
        ({ tarefa } = await criar());
        sinal.throwIfAborted();
      }
      const aoEntrar = () => {
        sinal.throwIfAborted();
        const resto = Date.parse(this.atual().ate) - this.agora();
        if (this.esgotou(i) || resto <= 0 || (n <= 1 && resto < 5 * MIN)) {
          this.pararItem(i, this.esgotou(i) ? 'Acabou o tempo do item.' : 'Restavam menos de 5 minutos.');
          this.salvar();
          sinal.throwIfAborted();
        }
      };
      const r = await this.o.orquestra.executar(i.bot, pedido, undefined, undefined, tarefa,
        { sinal, turno: { pasta: pastaTurno, aoEntrar }, semPedidos: true, modo: 'entrega' });
      sinal.throwIfAborted();
      if (!r.raiz.rodada?.limite) delete p.cartaoVencido;
      const fim = resultado(r, this.agora()), resposta = r.raiz.rodada?.transcricao?.resultado ?? '';
      if (!('repetir' in fim)) guardarTexto(raiz, pastaTurno, resposta, fim.resumo);
      this.respostas.set(i, (n ? this.respostas.get(i) ?? '' : '') + resposta);
      return fim;
    };
    if (i.tentativas === 1) return rodar(0, '');

    // melhorDe dispara as promessas juntas. Cada opção precisa da vez exclusiva deste bot.
    const versoes = p.versoes ??= {};
    let erro: unknown;
    let vez = Promise.resolve();
    let pendente: ReturnType<typeof resultado> | undefined;
    const melhor = await melhorDe<Versao>({
      n: 3,
      tentar: (n, instrucao) => {
        const proxima = vez.then(async () => {
          if (versoes[n]) return versoes[n];
          if (erro) return null;
          if (pendente?.estado === 'esperando' || (pendente && 'repetir' in pendente)) return null;
          const r = await rodar(n, instrucao);
          if (r.estado !== 'pronto') { pendente = r; return null; }
          const dir = path.join(raiz, pasta, 'opcao-' + n);
          if (!arquivos(raiz, pasta + '/opcao-' + n).length)
            writeFileSync(path.join(dir, 'resultado.txt'), r.resumo, { flag: 'wx' });
          versoes[n] = { tarefaId: i.tarefaId!, resultado: r.resumo.slice(0, 5000) };
          this.salvar();
          return versoes[n];
        });
        vez = proxima.then(() => {}, e => { erro = e; });
        return proxima;
      },
      julgar: async feitas => {
        if (erro) return null;
        if (p.escolhida) return p.escolhida;
        if (pendente && (pendente.estado === 'esperando' || 'repetir' in pendente)) return null;
        const dados = await Promise.all(feitas.map(async ({ i: n, r }) => {
          const nomes = arquivos(raiz, pasta + '/opcao-' + n).slice(0, 3);
          const partes = await Promise.all(nomes.map(nome => amostra(raiz, nome)));
          return { i: n, texto: [r.resultado, ...partes].join('\n').slice(0, 6900) };
        }));
        sinal.throwIfAborted();
        try {
          const resposta = await this.o.orquestra.julgarVersoes(i.bot, pedidoDoJuiz(i, dados), sinal);
          return escolhaDoJuiz(resposta, feitas.map(v => v.i));
        } catch (e) {
          if (e instanceof SemConta) erro = e;
          return null;
        }
      },
    });
    sinal.throwIfAborted();
    if (erro) throw erro;
    if (pendente && (!melhor || pendente.estado === 'esperando' || 'repetir' in pendente)) return pendente;
    if (!melhor) throw Error('Sem versão concluída.');
    p.escolhida = melhor.i;
    i.tarefaId = melhor.r.tarefaId;
    this.salvar();
    const final = path.join(raiz, pasta, 'final');
    const origem = path.join(raiz, pasta, 'opcao-' + melhor.i);
    if (existsSync(origem)) {
      if (existsSync(final) || !lstatSync(origem).isDirectory()) throw Error('Não consegui guardar a melhor versão.');
      renameSync(origem, final);
    } else if (!lstatSync(final).isDirectory()) throw Error('A entrega não está na pasta final.');
    const outras = melhor.outras.map(v => 'opcao-' + v.i);
    return { estado: 'pronto' as const, resumo: `Opção ${melhor.i} em final. ${outras.length ? 'Também guardei ' + outras.join(' e ') + '. ' : ''}${melhor.r.resultado}` };
  }
}
