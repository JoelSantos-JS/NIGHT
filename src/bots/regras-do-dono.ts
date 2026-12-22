// Regra que o Joel dá na conversa (lista do DougBot, item 14): "regra pro bot design: nunca use roxo". Guarda as
// palavras dele, sem reescrever, e o runner põe no prompt do bot a partir da próxima rodada.
//
// Fica na pasta de dados (NIGHT_DATA/bots-regras.json), fora do repositório e fora das pastas em que os bots
// escrevem. Só a conversa do Joel (origem 'dono') cria ou tira: tela, voz ao vivo e texto de bot não.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export interface RegraDoDono { texto: string; em: string }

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
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  }

  private gravar(v: Record<string, RegraDoDono[]>): void {
    mkdirSync(path.dirname(this.arquivo), { recursive: true });
    const temp = `${this.arquivo}.novo`;
    writeFileSync(temp, `${JSON.stringify(v, null, 2)}\n`);
    renameSync(temp, this.arquivo);
  }

  /** As que valem para este bot no prompt: primeiro as de todos, depois as dele. */
  doBot(bot: string): string[] {
    const v = this.ler();
    return [...(v[TODOS] ?? []), ...(v[bot] ?? [])].map((r) => r.texto);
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
    this.gravar({ ...v, [bot]: [...lista, { texto: limpo, em: this.agora().toISOString() }] });
    return `Anotei para ${quem(bot).replace(/^O /, 'o ').replace(/^T/, 't')}: "${limpo}". Vale a partir do próximo pedido.`;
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
