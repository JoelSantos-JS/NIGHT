// A biblioteca de personagens da fábrica. O vídeo leva uma cópia da ficha: mudar alguém aqui não mexe no que já saiu.
import { Guarda } from '../casa/guarda.ts';
import { ACESSORIOS, CABECAS, CABELOS, elencoPadrao, JEITOS, MAX_PERSONAGENS, VOZES, type Personagem, type Visual } from '../video/conversa.ts';
import { Invalido } from './fila.ts';

export interface Uso { video: string; em: string }
export interface PersonagemDaCasa {
  id: string; nome: string; jeito: string; vozes: { pt: string; en: string }; tom: number; visual: Visual;
  /** Vazio vale para qualquer canal. */
  canais: string[]; aposentado?: boolean; usos: Uso[]; total: number;
}
/** O que vai para o roteirista: a ficha do vídeo e o jeito de falar. */
export type PersonagemDoPedido = Personagem & { jeito: string };
interface Dados { personagens: PersonagemDaCasa[] }

const MAX = 60;
const limpo = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');
const igual = (a: string, b: string) => a.localeCompare(b, 'pt', { sensitivity: 'base' }) === 0;

function inicial(): Dados {
  const en = elencoPadrao('en');
  return { personagens: elencoPadrao('pt-BR').map((p, i) => ({
    id: p.id, nome: p.nome, jeito: JEITOS[p.id] ?? '', vozes: { pt: p.voz, en: en[i]!.voz }, tom: p.tom, visual: p.visual, canais: [], usos: [], total: 0,
  })) };
}
function um<T extends string>(v: unknown, lista: readonly T[], oque: string): T {
  if (!(lista as readonly unknown[]).includes(v)) throw new Invalido(`Escolha ${oque} da lista.`);
  return v as T;
}
function cor(v: unknown, oque: string): string {
  if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v)) throw new Invalido(`Escolha a cor ${oque}.`);
  return v.toUpperCase();
}

export const opcoesDoElenco = { cabecas: CABECAS, cabelos: CABELOS, acessorios: ACESSORIOS, vozes: { pt: VOZES['pt-BR'], en: VOZES.en } };

export class Elenco {
  private readonly guarda: Guarda<Dados>;
  private readonly d: Dados;
  private readonly agora: () => number;
  constructor(private readonly o: { arquivo: string; agora?: () => number; aoMudar?: () => void }) {
    this.agora = o.agora ?? Date.now;
    this.guarda = new Guarda<Dados>(o.arquivo, inicial);
    const lido = this.guarda.ler();
    this.d = Array.isArray(lido.personagens) ? lido : inicial();
  }

  ver() { return { personagens: structuredClone(this.d.personagens), opcoes: opcoesDoElenco }; }
  ativos(canal?: string): PersonagemDaCasa[] {
    return this.d.personagens.filter((p) => !p.aposentado && (!p.canais.length || (!!canal && p.canais.some((c) => igual(c, canal)))));
  }

  /** Cria sem id, muda com id. Tudo é conferido antes de gravar. */
  salvar(e: Record<string, unknown>): PersonagemDaCasa {
    const antes = e.id ? this.achar(String(e.id)) : null;
    if (!antes && this.d.personagens.length >= MAX) throw new Invalido('A biblioteca está cheia.');
    const nome = limpo(e.nome ?? antes?.nome, 30);
    if (!nome) throw new Invalido('Dê um nome ao personagem.');
    if (this.d.personagens.some((p) => p !== antes && igual(p.nome, nome))) throw new Invalido('Já existe alguém com esse nome.');
    const jeito = limpo(e.jeito ?? antes?.jeito, 600);
    if (!jeito) throw new Invalido('Conte como ele fala e o que o irrita.');
    const vz = { ...antes?.vozes, ...(e.vozes as object | undefined) } as Record<string, unknown>;
    const vozes = { pt: um(vz.pt, VOZES['pt-BR'], 'a voz em português'), en: um(vz.en, VOZES.en, 'a voz em inglês') };
    const tom = Number(e.tom ?? antes?.tom ?? 0);
    if (!Number.isFinite(tom) || tom < -3 || tom > 3) throw new Invalido('O tom vai de -3 a 3.');
    const v = { ...antes?.visual, ...(e.visual as object | undefined) } as Record<string, unknown>;
    const visual: Visual = {
      cabeca: um(v.cabeca, CABECAS, 'a cabeça'), cabelo: um(v.cabelo, CABELOS, 'o cabelo'), acessorio: um(v.acessorio, ACESSORIOS, 'o acessório'),
      pele: cor(v.pele, 'da pele'), corCabelo: cor(v.corCabelo, 'do cabelo'), roupa: cor(v.roupa, 'da roupa'),
    };
    const lista = e.canais ?? antes?.canais ?? [];
    const canais = [...new Set((Array.isArray(lista) ? lista : String(lista).split(',')).map((c) => limpo(c, 60)).filter(Boolean))].slice(0, 10);
    const p: PersonagemDaCasa = antes ?? { id: this.novoId(nome), nome, jeito, vozes, tom, visual, canais, usos: [], total: 0 };
    Object.assign(p, { nome, jeito, vozes, tom, visual, canais });
    if (!antes) this.d.personagens.push(p);
    this.gravar();
    return structuredClone(p);
  }
  /** Aposentar não apaga: vídeo antigo leva a própria cópia da ficha. */
  aposentar(id: string, sim: boolean) {
    const p = this.achar(id);
    if (sim && this.d.personagens.filter((x) => !x.aposentado && x !== p).length < 1) throw new Invalido('Deixe pelo menos um personagem no elenco.');
    if (sim) p.aposentado = true; else delete p.aposentado;
    this.gravar();
  }

  conferir(ids: readonly string[]) {
    if (ids.length > MAX_PERSONAGENS) throw new Invalido(`No máximo ${MAX_PERSONAGENS} personagens por vídeo.`);
    for (const id of ids) if (this.achar(id).aposentado) throw new Invalido('Um dos personagens está aposentado.');
  }

  /** Quem entra no vídeo: os escolhidos ou, sem escolha, quem apareceu menos nos últimos usos. */
  paraVideo(v: { idioma: 'pt' | 'en'; canal?: string; elenco?: readonly string[] }): PersonagemDoPedido[] {
    const escolhidos = (v.elenco ?? []).map((id) => this.d.personagens.find((p) => p.id === id)).filter((p): p is PersonagemDaCasa => !!p && !p.aposentado);
    const ordem = [...this.ativos(v.canal)].reverse().sort((a, b) => (a.usos.at(-1)?.em ?? '').localeCompare(b.usos.at(-1)?.em ?? ''));
    const vao = new Set(escolhidos.length ? escolhidos : ordem.slice(0, MAX_PERSONAGENS));
    // A ordem da biblioteca manda no lado de cada um na tela: ninguém troca de lado entre vídeos.
    return this.d.personagens.filter((p) => vao.has(p)).map((p) => ({ id: p.id, nome: p.nome, voz: p.vozes[v.idioma], tom: p.tom, visual: { ...p.visual }, jeito: p.jeito }));
  }
  usou(ids: readonly string[], video: string) {
    const em = new Date(this.agora()).toISOString();
    for (const p of this.d.personagens) {
      if (!ids.includes(p.id) || p.usos.some((u) => u.video === video)) continue;
      p.usos = [...p.usos, { video, em }].slice(-20);
      p.total++;
    }
    this.gravar();
  }

  private achar(id: string) {
    const p = this.d.personagens.find((x) => x.id === id);
    if (!p) throw new Invalido('Esse personagem não existe.');
    return p;
  }
  private novoId(nome: string) {
    const base = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'pessoa';
    for (let i = 1; ; i++) { const id = i === 1 ? base : `${base}-${i}`; if (!this.d.personagens.some((p) => p.id === id)) return id; }
  }
  private gravar() { this.guarda.gravar(this.d); this.o.aoMudar?.(); }
}
