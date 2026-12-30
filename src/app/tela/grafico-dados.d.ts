type Serie = { nome: string; valores: (number | null)[] };
type Dados = { titulo: string; fonte: string; formato: string } & (
  | { tipo: 'numeros'; itens: { nome: string; valor: number | null; antes: number | null; formato: string }[] }
  | { tipo: 'barra' | 'linha' | 'rosca'; categorias: string[]; series: Serie[] }
);
export function lerGrafico(json: string, parcial?: boolean): Dados | null;
export function valor(n: number | null, formato?: string): string;
export function graficosEmTexto(texto: string): string;
export function separarGraficos(texto: string): { corpo: string; blocos: string[] };
export function graficoAberto(texto: string): boolean;
