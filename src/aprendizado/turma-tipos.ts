import type { Estudo } from './ficha.ts';

/** Uma voz por canal, independentemente do tamanho da turma. */
export type Grau = 'mostrado' | 'dito' | 'folclore';

export interface Fracasso {
  feito: string; custo?: string; resultado: string; causa?: string; testada: boolean;
  mudou?: string; melhora?: string; passo?: string;
}

export interface Canal {
  nome: string; url: string; forte: string[]; origem: 'dono' | 'busca';
}
export interface CanalEstudado extends Canal {
  estudados: number; mostrado: number; dito: number; folclore: number; citacoesInvalidas: number;
  vende: string[]; videos: { titulo: string; link: string; lidaEm: string }[];
  ultimo?: CanalEstudado['videos'][number];
}

export interface Ponto {
  id: string; // P1, P2…
  tipo: 'passo' | 'regra' | 'numero' | 'erro' | 'exemplo' | 'conferencia' | 'ideia';
  texto: string;
  nota?: string;
  /** Trecho literal da fonte, até 40 palavras, conferido pelo programa. */
  citacao: string;
  /** Minuto do vídeo (4:12) ou parte do texto. */
  onde: string;
  grau: Grau;
  tema?: string;
  fracasso?: Fracasso;
}

/** O que um especialista ensinou. Fica na biblioteca para sempre. */
export interface NotaDeEspecialista {
  id: string;
  link: string; titulo: string; canal: string; data?: string;
  objetivo: string; assunto: string;
  /** O que ele vende e pode pesar no conselho. */
  interesse?: string;
  papel: 'professor' | 'exemplo';
  encaixe: string;
  pontos: Ponto[];
  naoConfirmados?: { texto: string; onde: string; citacao?: string; motivo: string }[];
  avisos: string[];
  lidaEm: string;
  canalUrl?: string;
  citacoesInvalidas?: number;
}

export interface RegraDaTurma {
  id: string; // L1, L2… o mesmo número citado na habilidade
  parte: 'passos' | 'requisitos' | 'verificacao' | 'avisos';
  texto: string;
  /** consenso: duas vozes ou mais. divergencia: lados com o caso de cada um. unica: atribuída a quem disse. */
  tipo: 'consenso' | 'divergencia' | 'unica';
  /** Referências S2:P4. Quem conta as vozes é o programa, nunca a IA. */
  apoio: string[];
  vozes: number;
  lados?: { texto: string; quando: string; apoio: string[] }[];
  sugestao?: string;
}

export type DecisaoDaTurma = { id: string; usar: boolean; observacao?: string };

export interface Turma {
  id: string; objetivo: string; assunto: string;
  especialistas: { id: string; nota: NotaDeEspecialista }[];
  vozes?: number;
  ondas?: { fontes: string[]; novos: number }[];
  falhas: { link: string; motivo: string }[];
  regras: RegraDaTurma[];
  foraDaSintese?: string[];
  decisoes?: DecisaoDaTurma[];
  lacunas: string[];
  destino: { tipo: 'habilidade' | 'agente'; porque: string; bot?: string };
  avisos: string[];
  /** A mesma ficha que habilidade_criar já sabe usar. */
  estudo: Estudo;
}

export interface PedidoDaTurma {
  links: string[]; objetivo: string; assunto: string;
  decisoes?: DecisaoDaTurma[];
  /** Entrega automática já validada pela porta. Não ampliar pelo objetivo. */
  somenteLinks?: boolean;
  sinal: AbortSignal;
  aoAndar?: (feitos: number, total: number, texto: string) => void;
}

export interface AchadoDaBiblioteca { nota: string; canal: string; titulo: string; link: string; data?: string; interesse?: string; ponto: Ponto }

export interface ServicoDaTurma {
  linksDaTurma?(objetivo: string): string[];
  decisoesDaTurma?(objetivo: string): DecisaoDaTurma[];
  canais?(assunto?: string): CanalEstudado[];
  importarCanais?(dados: unknown): void;
  estudar(p: PedidoDaTurma): Promise<Turma>;
  procurar?(busca: string, limite: number, sinal: AbortSignal): Promise<{
    link: string; titulo: string; canal: string; canal_url?: string; data?: string;
    duracao: number | null; visualizacoes: number | null; estudado: boolean;
  }[]>;
  buscar(consulta: string, limite?: number): AchadoDaBiblioteca[];
  resumo(): { assunto: string; especialistas: number; pontos: number }[];
}
