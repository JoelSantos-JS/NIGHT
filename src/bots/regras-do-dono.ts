// Regra que o Joel dá na conversa (lista do DougBot, item 14): "regra pro bot design: nunca use roxo". Guarda as
// palavras dele, sem reescrever, e o runner põe no prompt do bot a partir da próxima rodada.
//
// Fica na pasta de dados (NIGHT_DATA/bots-regras.json), fora do repositório e fora das pastas em que os bots
// escrevem. Só a conversa do Joel (origem 'dono') cria ou tira: tela, voz ao vivo e texto de bot não.

import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { termos } from '../casa/busca.ts';

export interface RegraDoDono {
  texto: string; em: string; canal?: string; editadaEm?: string;
  /** Veio de uma correção na conversa: o que ele disse, e a conferência que impede o erro de voltar. */
  id?: string; correcao?: string; confere?: Confere;
  /** Quantas vezes a conferência pegou o erro antes de o Joel ver, e a última. */
  pegou?: number; ultima?: string;
}

/** Conferência feita pelo programa, sem modelo: palavras exatas ou tamanho. Nada de expressão regular vinda de bot. */
export interface Confere {
  onde: 'resposta' | 'arquivo' | 'tudo';
  /** Só arquivos com este final (".html"); vazio = qualquer texto. */
  final?: string;
  /** Só quando o pedido fala disto. Vazio = sempre. */
  quando?: string[];
  naoPode?: string[]; temQueTer?: string[]; maxPalavras?: number;
  /** Cada linha com texto, para listas de ganchos e títulos. */
  maxPorLinha?: number;
}
export interface Entregue { resposta: string; arquivos: { nome: string; texto: string }[] }

const liso = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ');
const palavras = (s: string) => liso(s).replace(/[^\p{L}\p{N}$%]+/gu, ' ').trim().split(' ').filter(Boolean);
/** Palavra ou frase inteira ("arte" não acha "parte"); sinal, como "!!" ou "—", acha onde estiver. */
const tem = (texto: string, x: string) => { const p = liso(x).trim(); if (!p) return false; if (!/^[\p{L}\p{N}]/u.test(p) || !/[\p{L}\p{N}]$/u.test(p)) return liso(texto).includes(p); return new RegExp(`(^|[^\\p{L}\\p{N}])${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u').test(liso(texto)); };
/** "ganchos" fala de "gancho". */
const falaDe = (pedido: string, x: string) => { const p = new Set(termos(pedido)); const q = termos(x); return q.length > 0 && q.every((y) => p.has(y)); };
const semMarca = (nome: string, t: string) => (/\.html?$/i.test(nome) ? t.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ') : t);

/** O que a conferência achou, em palavras; null = passou (ou não se aplica). */
export function conferirRegra(c: Confere, pedido: string, e: Entregue): string | null {
  if (c.quando?.length && !c.quando.some((x) => tem(pedido, x) || falaDe(pedido, x))) return null;
  const alvos = [
    ...(c.onde !== 'arquivo' ? [{ nome: 'a resposta', texto: e.resposta }] : []),
    ...(c.onde !== 'resposta' ? e.arquivos.filter((a) => !c.final || a.nome.toLowerCase().endsWith(c.final.toLowerCase())).map((a) => ({ nome: a.nome, texto: semMarca(a.nome, a.texto) })) : []),
  ];
  for (const a of alvos) {
    const achou = c.naoPode?.find((x) => tem(a.texto, x));
    if (achou) return `${a.nome} tem "${achou}"`;
    const n = palavras(a.texto).length;
    if (c.maxPalavras && n > c.maxPalavras) return `${a.nome} tem ${n} palavras, e o máximo é ${c.maxPalavras}`;
    const longa = c.maxPorLinha ? a.texto.split('\n').find((l) => palavras(l).length > c.maxPorLinha!) : undefined;
    if (longa) return `em ${a.nome}, a linha "${longa.trim().slice(0, 60)}" tem ${palavras(longa).length} palavras, e o máximo por linha é ${c.maxPorLinha}`;
    const falta = c.temQueTer?.find((x) => !tem(a.texto, x));
    if (falta) return `falta "${falta}" em ${a.nome}`;
  }
  return null;
}

/** A mensagem dele parece correção ou jeito de fazer que vale para sempre? Barato, sem modelo; na dúvida, sim. */
export function pareceCorrecao(t: string): boolean {
  const x = liso(t);
  return x.length < 1500 && /\b(nao e assim|nao era (isso|assim)|ta errado|esta errado|errou|de novo (isso|esse|essa|nao)|ja (te )?(falei|disse|pedi)|quantas vezes|para de\b|pare de\b|nunca (mais )?(use|usa|faca|faz|coloque|coloca|bota|escreva|escreve|mande|manda|fale|fala|ponha|poe)|sempre (use|usa|faca|faz|coloque|coloca|escreva|escreve|mande|manda|comece|comeca|termine)|nao (use|usa|faca|faz|coloque|coloca|bota|escreva|escreve|ponha|poe|fale|fala) (mais|isso|essa|esse|nunca)|da proxima vez|daqui pra frente|a partir de agora|prefiro (que|sem|com|mais|menos)|(muito|ta|ficou) (longo|grande|comprido|fraco|feio|generico|curto|formal|robotico)|nao gostei|(tira|corta|remove) (esse|essa|isso|o|a|os|as)\b.{0,40}\b(sempre|nunca|toda vez))\b/.test(x);
}

/** Chave das regras que valem para todos os bots. */
export const TODOS = 'todos';
const MAX_REGRAS = 20;
const MAX_LETRAS = 500;

export class RegrasDoDono {
  constructor(private readonly arquivo: string, private readonly agora: () => Date = () => new Date()) {}

  private ler(): Record<string, RegraDoDono[]> {
    if (!existsSync(this.arquivo)) return {};
    // Arquivo estragado não pode sumir com as regras em silêncio: quem chama vê o erro.
    const v = JSON.parse(readFileSync(this.arquivo, 'utf8')) as Record<string, RegraDoDono[]>;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    // Id estável também antes da primeira gravação de um arquivo antigo.
    for (const [bot, lista] of Object.entries(v)) for (const r of lista)
      r.id ??= createHash('sha256').update(JSON.stringify([bot, r.em, r.texto])).digest('hex').slice(0, 16);
    return v;
  }

  private gravar(v: Record<string, RegraDoDono[]>): void {
    mkdirSync(path.dirname(this.arquivo), { recursive: true });
    const temp = `${this.arquivo}.novo`;
    writeFileSync(temp, `${JSON.stringify(v, null, 2)}\n`);
    renameSync(temp, this.arquivo);
  }

  /** As que valem para este bot no prompt: primeiro as de todos, depois as dele. */
  doBot(bot: string, ids?: string[]): string[] {
    const v = this.ler();
    return [...(v[TODOS] ?? []), ...(v[bot] ?? [])].map((r) => { ids?.push(r.id!); return r.texto; });
  }

  /** Só as deste bot (ou de TODOS), para a tela. */
  lista(bot: string): RegraDoDono[] { return this.ler()[bot] ?? []; }

  adicionar(bot: string, texto: string): string {
    const limpo = texto.replace(/\s+/g, ' ').trim();
    if (!limpo) return 'A regra veio vazia.';
    if (limpo.length > MAX_LETRAS) return `A regra passou de ${MAX_LETRAS} letras. Diga em uma frase mais curta.`;
    const v = this.ler();
    const lista = v[bot] ?? [];
    if (lista.some((r) => r.texto.toLowerCase() === limpo.toLowerCase())) return `${quem(bot)} já tem essa regra.`;
    if (lista.length >= MAX_REGRAS) return `${quem(bot)} já tem ${MAX_REGRAS} regras. Tire uma antes.`;
    this.gravar({ ...v, [bot]: [...lista, { id: randomUUID().slice(0, 16), texto: limpo, em: this.agora().toISOString() }] });
    return `Anotei para ${quem(bot).replace(/^O /, 'o ').replace(/^T/, 't')}: "${limpo}". Vale a partir do próximo pedido.`;
  }

  /** Aprende com uma correção. Junta com a regra parecida em vez de empilhar. */
  aprender(bot: string, r: { canal?: string; texto: string; correcao: string; confere?: Confere; troca?: string }): { id: string; nova: boolean; versao: string; texto: string } {
    const texto = r.texto.replace(/\s+/g, ' ').trim();
    if (texto.length < 8) throw new Error('escreva a regra inteira, em uma frase');
    if (texto.length > MAX_LETRAS) throw new Error(`a regra passou de ${MAX_LETRAS} letras`);
    const v = this.ler(); const lista = v[bot] ?? [];
    const antes = lista.find((x) => (r.troca && x.id === r.troca) || liso(x.texto) === liso(texto));
    if (!antes && lista.length >= MAX_REGRAS) throw new Error(`já são ${MAX_REGRAS} regras: junte duas parecidas, mandando em "troca" o id da que esta substitui`);
    const nova: RegraDoDono = { ...(antes ?? {}), canal: r.canal, id: antes?.id ?? randomUUID().slice(0, 8), texto, em: this.agora().toISOString(), correcao: r.correcao.replace(/\s+/g, ' ').trim().slice(0, 300), ...(r.confere ? { confere: r.confere } : {}) };
    if (antes) nova.editadaEm = nova.em;
    this.gravar({ ...v, [bot]: antes ? lista.map((x) => (x === antes ? nova : x)) : [...lista, nova] });
    return { id: nova.id!, nova: !antes, versao: nova.em, texto };
  }

  corrigir(id: string, texto: string) {
    const v = this.ler();
    const lista = Object.values(v).find(l => l.some(r => r.id === id));
    const regra = lista?.find(r => r.id === id);
    if (!lista || !regra || !texto.trim() || texto.length > MAX_LETRAS) return false;
    if (texto.trim() === regra.texto) return true;
    if (lista.some(r => r !== regra && liso(r.texto) === liso(texto.trim()))) return false;
    // O teste automático conferia o texto antigo.
    lista[lista.indexOf(regra)] = { id, texto: texto.trim(), em: regra.em, canal: regra.canal, editadaEm: this.agora().toISOString() };
    this.gravar(v);
    return true;
  }

  /** Desfaz o que foi aprendido, onde estiver. */
  esquecer(id: string, original?: string, versao?: string): string {
    const v = this.ler();
    const b = Object.keys(v).find((k) => v[k]!.some((r) => r.id === id));
    if (!b) return 'Isso já não estava guardado.';
    const atual = v[b]!.find(r => r.id === id)!;
    if (original !== undefined && (atual.texto !== original || (versao ? (atual.editadaEm ?? atual.em) !== versao : atual.editadaEm))) {
      return 'A regra mudou depois desta mensagem. Mantive a versão atual.';
    }
    this.gravar({ ...v, [b]: v[b]!.filter((r) => r.id !== id) });
    return 'Desfiz: não vale mais.';
  }

  /** Confere a entrega com tudo que ele já corrigiu. Cada erro pego fica contado. */
  conferir(bot: string, pedido: string, e: Entregue): string[] {
    const v = this.ler(); const faltas: string[] = [];
    for (const k of [TODOS, bot]) for (const r of v[k] ?? []) {
      const achou = r.confere ? conferirRegra(r.confere, pedido, e) : null;
      if (!achou) continue;
      faltas.push(`o Joel já corrigiu isto ("${r.texto}"): ${achou}. Conserte antes de responder`);
      r.pegou = (r.pegou ?? 0) + 1; r.ultima = this.agora().toISOString();
    }
    if (faltas.length) this.gravar(v);
    return faltas;
  }

  tirar(bot: string, numero: number): string {
    const v = this.ler();
    const lista = v[bot] ?? [];
    const r = lista[numero - 1];
    if (!r) return `${quem(bot)} não tem a regra ${numero}.`;
    this.gravar({ ...v, [bot]: lista.filter((x) => x !== r) });
    return `Tirei a regra "${r.texto}".`;
  }

  /** Lista numerada (o número serve para tirar). Sem bot = todas. */
  listar(bot?: string): string {
    const v = this.ler();
    const partes = Object.entries(v).filter(([b, l]) => l.length && (!bot || b === bot || b === TODOS))
      .map(([b, l]) => `${quem(b)}: ${l.map((r, i) => `${i + 1}. ${r.texto}`).join('; ')}`);
    return partes.length ? partes.join('. ') : `Nenhuma regra sua ainda. Diga, por exemplo, "regra pro bot ${bot ?? 'design'}: nunca use roxo".`;
  }
}

const quem = (bot: string) => (bot === TODOS ? 'Todos os bots' : `O bot ${bot}`);
