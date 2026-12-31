// Cada bot tem uma voz, e o jeito de ele falar de si acompanha a voz: voz feminina, "eu fiquei preocupada"; masculina,
// "preocupado". O gênero de uma voz nunca sai do nome dela. Vale, nesta ordem: o que o dono disse, o que o painel mediu
// do som, a descrição oficial da conta e, até lá, o que já se sabe de ouvido das vozes antigas. Sem nada disso, fica
// sem gênero e o bot escreve neutro.
import { Guarda } from '../casa/guarda.ts';
import { nomeDoBot } from '../core/nome.ts';

export type Genero = 'feminino' | 'masculino';
export type Fonte = 'dono' | 'som' | 'conta' | 'ouvido';
export interface VozSabida { genero: Genero | null; fonte: Fonte; hz?: number; descricao?: string }

/** De ouvido, nas vozes que existem há mais tempo no ChatGPT. O som medido passa por cima. */
const OUVIDO: Record<string, Genero> = {
  juniper: 'feminino', maple: 'feminino', sol: 'feminino', vale: 'feminino', marin: 'feminino',
  cove: 'masculino', ember: 'masculino', spruce: 'masculino', arbor: 'masculino',
};
const PESO: Record<Fonte, number> = { dono: 3, som: 2, conta: 1, ouvido: 0 };

/** Tom médio da fala. Entre 145 e 160 Hz há dos dois: ali o tom sozinho não decide. */
export function generoPeloTom(hz: number): Genero | null {
  if (!Number.isFinite(hz) || hz < 60 || hz > 400) return null;
  return hz < 145 ? 'masculino' : hz > 160 ? 'feminino' : null;
}

/** "Bright female voice, British": só quando a descrição diz. */
export function generoPelaDescricao(t: string): Genero | null {
  const f = /\b(female|feminine|woman|feminina|mulher)\b/i.test(t);
  const m = /\b(male|masculine|man|masculina|homem)\b/i.test(t);
  return f === m ? null : f ? 'feminino' : 'masculino';
}

interface Caderno { vozes: Record<string, VozSabida>; trocarNaConta?: boolean; vozDaConta?: string }

export class Vozes {
  private readonly guarda: Guarda<Caderno>;
  constructor(arquivo: string) { this.guarda = new Guarda<Caderno>(arquivo, () => ({ vozes: {} })); }

  private ler(): Caderno { try { return this.guarda.ler(); } catch { return { vozes: {} }; } }

  de(voz: string | null | undefined): VozSabida | null {
    if (!voz) return null;
    const v = this.ler().vozes;
    return Object.hasOwn(v, voz) ? v[voz]! : Object.hasOwn(OUVIDO, voz) ? { genero: OUVIDO[voz]!, fonte: 'ouvido' } : null;
  }

  /** Guarda se a fonte vale pelo menos tanto quanto a que já estava. */
  anotar(voz: string, novo: VozSabida): boolean {
    if (!/^[a-z][a-z0-9_-]{1,30}$/.test(voz)) return false;
    if (novo.fonte === 'dono' && novo.genero === null) { this.guarda.mudar((c) => { delete c.vozes[voz]; }); return true; }
    const antes = this.de(voz);
    if (antes?.genero && (novo.genero === null || PESO[novo.fonte] < PESO[antes.fonte])) return false;
    this.guarda.mudar((c) => { c.vozes[voz] = novo; });
    return true;
  }

  /** Codex 0.174 em diante só fala com a voz da conta. Ligado, o DarkLune troca a da conta na hora de abrir e devolve. */
  get trocarNaConta(): boolean { return this.ler().trocarNaConta === true; }
  set trocarNaConta(sim: boolean) { this.guarda.mudar((c) => { c.trocarNaConta = sim; }); }
  /** A voz que era a dele, guardada enquanto a troca está no ar: se o programa cair, a próxima abertura devolve. */
  get vozDaConta(): string | null { return this.ler().vozDaConta ?? null; }
  set vozDaConta(v: string | null) { this.guarda.mudar((c) => { if (v) c.vozDaConta = v; else delete c.vozDaConta; }); }

  /**
   * Voz para um bot novo: uma livre, do gênero pedido quando pediram. Sem livre, repete a menos usada; `repetida` diz
   * com quantos bots ela é dividida, para contar a ele.
   */
  escolher(todas: string[], emUso: (string | null)[], genero?: Genero | null): { voz: string; repetida: number } {
    const usos = (v: string) => emUso.filter((x) => x === v).length;
    const servem = genero ? todas.filter((v) => this.de(v)?.genero === genero) : todas;
    const lista = servem.length ? servem : todas;
    const voz = [...lista].sort((a, b) => usos(a) - usos(b) || Number(!this.de(b)?.genero) * -1 + Number(!this.de(a)?.genero))[0] ?? '';
    return { voz, repetida: voz ? usos(voz) : 0 };
  }
}

/** "feminina", "masculino", "voz de mulher": o gênero que o pedido diz, ou null. */
export function pedeGenero(v: unknown): Genero | null { return typeof v === 'string' ? generoPelaDescricao(v.replace(/\bfeminino\b/i, 'feminina').replace(/\bmasculino\b/i, 'masculina')) : null; }

/** A linha do prompt: como o bot fala de si e dos colegas. */
export function linhaDoGenero(eu: { nome: string; genero: Genero | null }, colegas: { nome: string; genero: Genero | null }[] = []): string {
  const sei = colegas.filter((c) => c.genero && c.nome !== eu.nome).sort((a, b) => a.nome.localeCompare(b.nome));
  const lista = (g: Genero) => sei.filter((c) => c.genero === g).map((c) => nomeDoBot(c.nome)).join(', ');
  const linhas = [
    eu.genero === 'feminino' ? 'Sua voz é feminina. Fale de você no feminino, no texto e na voz ("eu mesma", "fiquei preocupada", "obrigada").'
      : eu.genero === 'masculino' ? 'Sua voz é masculina. Fale de você no masculino, no texto e na voz ("eu mesmo", "fiquei preocupado", "obrigado").' : '',
    sei.length ? `Colegas: ${[lista('feminino') && `no feminino (a, ela): ${lista('feminino')}`, lista('masculino') && `no masculino (o, ele): ${lista('masculino')}`].filter(Boolean).join('; ')}.` : '',
    eu.genero || sei.length ? 'Vale só para os bots. Do gênero de uma pessoa você não supõe nada.' : '',
  ];
  return linhas.filter(Boolean).join(' ');
}
