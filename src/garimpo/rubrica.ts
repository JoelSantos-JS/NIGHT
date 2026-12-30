import { CORTE_TRIAGEM, scoreCandidate } from '../radar/score.ts';
import { emReais } from './fora.ts';
import type { Tipo } from './ler.ts';

export interface Marca { serve: boolean; nicho?: string; pdf?: boolean; pagina?: string; angulo?: string; expert?: boolean; /** null: a IA leu e não há preço à vista. */ preco?: number | null }
export interface Dados {
  serve?: Record<string, boolean>; // garimpo.json antigo
  marcas?: Record<string, Marca>;
  totais?: Record<string, { em: number; total: number | null }>;
  novas?: string[];
}
export const digital = (tipo: Tipo, serve: boolean | null, moeda: string) =>
  serve ?? (['arquivo', 'curso', 'app'].includes(tipo) || moeda !== 'R$' && tipo === 'outro');

export const valor = (n: number, moeda: string) => `${moeda} ${n.toFixed(2).replace('.', ',').replace(',00', '')}`;
const nomes = ['anuncios', 'dias', 'nicho', 'preco', 'pdf'] as const;
export type Lista = 'principal' | 'nicho' | 'resto';

export function rubrica(ativos: number, ativosTotal: boolean, dias: number | null, noNicho: number, preco: number | null, moeda: string, pdf: boolean | null, serve: boolean) {
  const { nota, criterios } = scoreCandidate({ anunciosAtivos: ativos, diasNoAr: dias, anunciantesNoNicho: noNicho || null, precoOrigem: preco === null ? null : emReais(preco, moeda), entregavelEmPdf: pdf });
  const fatos = [
    `${ativosTotal ? '' : 'pelo menos '}${ativos} ${ativos === 1 ? 'anúncio ativo' : 'anúncios ativos'}`,
    `${dias} ${dias === 1 ? 'dia' : 'dias'} no ar`,
    `${noNicho} ${noNicho === 1 ? 'anunciante' : 'anunciantes'} no nicho`,
    preco === null ? '' : 'origem ' + valor(preco, moeda),
    pdf ? 'entregável em PDF' : 'não entregável em PDF',
  ];
  const conta = criterios.map(({ pontos, maximo }, i) => ({
    criterio: nomes[i]!, pontos: pontos ?? 0, de: maximo, texto: pontos === null ? 'não visível' : fatos[i]!,
  }));
  const rotulos = ['anúncios', 'dias no ar', 'nicho', 'preço de origem', 'PDF'];
  const detalhe = conta.map((c, i) => c.texto === 'não visível' ? `${rotulos[i]} não visível` : c.texto);
  const justificativa = `${conta.map(c => c.pontos).join('+')} = ${nota}. ${detalhe.join(', ')}.`;
  const lista: Lista = !serve ? 'resto' : nota >= CORTE_TRIAGEM ? 'principal' : (dias ?? 0) > 30 ? 'nicho' : 'resto';
  return { nota, conta, justificativa, lista, passou: lista !== 'resto' };
}
