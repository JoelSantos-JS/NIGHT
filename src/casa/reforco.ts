// Uma segunda IA, com a chave da pessoa, escreve a copy mais direta e mais forte. O texto chega a ela do jeito que a IA
// escreveu; ao lado vai a lista do que não tem fonte, só para informar. Quem decide é a pessoa, e cada decisão dela
// entra no próximo pedido: é assim que a copy vai pegando o jeito dela.
import { randomUUID } from 'node:crypto';
import { Guarda } from './guarda.ts';

export interface Peca { id: string; em: string; bot: string; paraQuem: string; copy: string; versoes: string; semFonte: string[]; decisao: 'aprovou' | 'corrigiu' | 'recusou' | null; final: string; porque: string }
const MAX = 200; const EXEMPLOS = 5;
const curto = (t: string, n: number) => t.replace(/\s+/g, ' ').trim().slice(0, n);

export class Reforcos {
  private readonly g: Guarda<{ pecas: Peca[] }>;
  constructor(arquivo: string) { this.g = new Guarda(arquivo, () => ({ pecas: [] })); }
  listar(): Peca[] { return this.g.ler().pecas; }
  anotar(p: Pick<Peca, 'bot' | 'paraQuem' | 'copy' | 'versoes' | 'semFonte'>): Peca {
    const n: Peca = { ...p, id: randomUUID().slice(0, 6), em: new Date().toISOString(), decisao: null, final: '', porque: '' };
    this.g.mudar((x) => { x.pecas = [...x.pecas, n].slice(-MAX); }); return n;
  }
  decidir(id: string, decisao: 'aprovou' | 'corrigiu' | 'recusou', final: string, porque: string): Peca {
    if (!this.listar().some((p) => p.id === id)) throw new Error('não achei essa copy; use o número que copy_reforcar deu');
    if (decisao !== 'recusou' && final.trim().length < 5) throw new Error('mande o texto que valeu, como ficou'); if (decisao === 'recusou' && !porque.trim()) throw new Error('diga por que ele recusou, com as palavras dele');
    this.g.mudar((x) => { const p = x.pecas.find((y) => y.id === id)!; p.decisao = decisao; p.final = final.trim().slice(0, 3000); p.porque = curto(porque, 400); }); return this.listar().find((p) => p.id === id)!;
  }
  /** O jeito dele, pelas últimas decisões. */
  jeito(): string {
    const l = this.listar().filter((p) => p.decisao).reverse(); const sim = l.filter((p) => p.decisao !== 'recusou').slice(0, EXEMPLOS); const nao = l.filter((p) => p.decisao === 'recusou').slice(0, EXEMPLOS);
    if (!l.length) return '';
    return `\nO DONO JÁ ESCOLHEU ANTES. Siga o tom e o jeito destas; os fatos são só os de hoje.\n${sim.map((p) => `- ${p.decisao === 'corrigiu' ? 'corrigiu e ficou' : 'aprovou'}: "${curto(p.final, 500)}"${p.porque ? ` (${p.porque})` : ''}`).join('\n')}${nao.length ? `\n${nao.map((p) => `- recusou: "${curto(p.versoes, 200)}" porque ${p.porque}`).join('\n')}` : ''}\n`;
  }
}

export const pedidoDeReforco = (copy: string, paraQuem: string, fatos: string, jeito = ''): string => `Você é redator de resposta direta, sem papas na língua. Reescreva a copy abaixo em 3 versões mais fortes, na mesma língua dela.
Pode ser agressiva: provocar, incomodar, xingar, cutucar o medo e a vergonha, prometer forte, dar pressa. Nada de tom educado de empresa.
Mais forte é: a dor na primeira frase, cena concreta no lugar de adjetivo, frase curta, uma ideia por frase, chamada que manda fazer.
FATOS é o que existe de verdade no produto. Onde uma prova ajudaria e não está ali, escreva [PROVA] no lugar.
Mude o ângulo de uma versão para a outra, não só as palavras. Responda só com as versões, numeradas.

PARA QUEM: ${paraQuem}

FATOS:
${fatos}
${jeito}
COPY:
${copy}`;

/** O arquivo que ele abre: o texto como veio, e embaixo o que não tem fonte. */
export const folha = (p: Peca, ia: string): string => `${p.versoes}\n\n---\n\nEscrito por ${ia}, sem mexer em nada.\n\n${p.semFonte.length ? `Sem fonte no que o bot sabe do produto (é só informação, a decisão é sua):\n\n${p.semFonte.map((x) => `- ${x}`).join('\n')}\n` : 'Não achei número nem prova sem fonte.\n'}`;

const simples = (t: string) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const PROVA: [RegExp, string][] = [
  [/\b(aprovad|usad|testad|recomendad)[oa]s? por\b/, 'diz que gente ou alguém aprova'],
  [/\b(clientes|alunos|alunas|pessoas|familias|maes|empresas|profissionais) (ja )?(usam|usaram|compraram|aprovaram|conseguiram|mudaram)\b/, 'diz que outros já usam'],
  [/\b(ganhei|faturei|emagreci|perdi|aprendi|consegui) \b/, 'fala como quem teve o resultado'],
  [/\b(garantid[oa]|100%|comprovad[oa]|cientificamente|sem falhar)\b/, 'promete certeza'],
  [/\bgarantia\b/, 'fala de garantia'],
  [/\b(ultimas (vagas|unidades|horas)|so hoje|acaba hoje|vagas limitadas)\b/, 'cria escassez'],
];
/** O que apareceu na versão nova e não estava no que o bot mandou. */
export function conferirReforco(novo: string, sabido: string): string[] {
  const s = simples(sabido); const fora: string[] = [];
  const numeros = (t: string) => t.match(/\d+(?:[.,]\d+)*/g)?.map((n) => n.replace(/[.,]00$/, '')) ?? [];
  const tem = new Set(numeros(sabido));
  // O número da versão ("1.", "Versão 2:") não é promessa.
  const corpo = novo.replace(/^[\s#*]*(?:vers[ãa]o\s*)?\d{1,2}\s*[.):\-*]+(?=\s|\*|$)/gim, '').replace(/^[\s#*]*vers[ãa]o\s*\d{1,2}\b/gim, '');
  for (const n of new Set(numeros(corpo))) if (!tem.has(n)) fora.push(`o número ${n}`);
  const c = simples(corpo); for (const [r, porque] of PROVA) { const m = r.exec(c); if (m && !r.test(s)) fora.push(`"${m[0].trim()}": ${porque}`); }
  return fora;
}
