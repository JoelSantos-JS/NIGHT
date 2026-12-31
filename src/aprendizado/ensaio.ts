import { readFileSync } from 'node:fs';
import type { CasaStore, Doc } from '../casa/store.ts';
import type { PedidoDaTurma, Turma } from './turma-tipos.ts';
import { hash } from './registro.ts';

export type EsperaTurma = Pick<PedidoDaTurma, 'links' | 'objetivo' | 'assunto' | 'somenteLinks'> & { id: string };
export type FichaPronta = { estudo: NonNullable<Aprendizado['estudo']>; texto: string };
export type RetornoTurma = (p: EsperaTurma) => FichaPronta | 'lendo' | null;

export const apresentarTurma = 'Resuma em português simples o que cada um ensina, onde concordam e o que deu errado. Em “Para você decidir”, numere as opções e explique os motivos e o destino sugerido. Pare e aguarde a resposta do dono. Não peça códigos nem crie a habilidade agora.';

export function faltaEscolha(t: Turma) {
  const decididos = new Set(t.decisoes?.map(d => d.id));
  return t.regras.some(r => r.tipo !== 'consenso' && !r.apoio.some(id => decididos.has(id))) ||
    t.especialistas.some(s => s.nota.pontos.some(p => p.nota && !decididos.has(s.id + ':' + p.id))) ||
    t.destino.tipo === 'agente' && !decididos.has('destino');
}

export interface Aprendizado {
  pedidoDoTurno?(): string | undefined;
  anterior?: { rodada: string; pedido: string; vistas?: string[] };
  correcao?: NonNullable<Aprendizado['anterior']> & { texto: string; regra?: string };
  aoEstudar?(pedido: EsperaTurma): Promise<void>;
  aguardando?: string;
  fontes: Set<string>;
  leuDeFora?: boolean;
  /** O que o programa leu para o bot antes de ele começar. */
  lido?: string;
  pendente?: { pedido: EsperaTurma; estudo: string; esperar: boolean; mostrada?: string } | null;
  /** A origem acompanha a delegação, sem dar ao destinatário poderes de conversa direta. */
  doDono?: boolean;
  encaminhou?: boolean;
  entrega?: { links: string[]; metodo: boolean };
  estudo?: { trabalho?: import('./do-trabalho.ts').DoTrabalho; id: string; dados: import('./ficha.ts').Estudo; turma?: Turma };
  ensaio?: Ensaio;
  alvo?: string;
}

type Saida = { ref: string; versao?: number; hash: string };
type Prova = { id: string; versao: number; hash: string; lida: boolean; saida: Saida; falha?: string };
const hashDoc = (d: Doc) => hash(JSON.stringify([d.id, d.versao, d.titulo, d.corpo, d.arquivado]));

export class Ensaio {
  readonly versao: string;
  private saidas = new Map<string, Saida>();
  private prova?: Prova;

  constructor(readonly nome: string, readonly md: string, contexto: unknown) {
    this.versao = hash(JSON.stringify([md, contexto]));
  }

  instrucoes() {
    return `Rascunho de ${this.nome}. Versão ${this.versao}. Ainda sem instalação.
Teste com entrada real e salve a saída com documento_escrever ou arquivo_escrever.
Com documento_escrever, título "Prova de ${this.nome}", envie resultado="passou" ou "falhou" e texto com três linhas:
Entrada: origem ou amostra
Saída: ID do documento ou nome do arquivo
Critério: o que verificar
Releia pelo ID e repita a mesma chamada se passou. Em habilidade_criar, envie também prova=ID.
${this.md}`;
  }

  arquivo(ref: string, texto: string) { this.saidas.set(ref, { ref, hash: hash(texto) }); }

  escreveu(d: Doc, resultado: unknown) {
    if (d.titulo !== 'Prova de ' + this.nome) {
      if (!d.titulo.startsWith('Prova de ')) this.saidas.set(d.id, { ref: d.id, versao: d.versao, hash: hashDoc(d) });
      return;
    }
    this.prova = undefined;
    const campos = /^Entrada: *(.+)\r?\nSaída: *(.+)\r?\nCritério: *(.+)$/i.exec(d.corpo.trim());
    const saida = campos && this.saidas.get(campos[2]!.trim());
    if (!campos?.[1]?.trim() || !saida || d.id === saida.ref || (resultado !== 'passou' && resultado !== 'falhou')) {
      throw new Error('Use Entrada, Saída deste rascunho e Critério em três linhas e o campo resultado (passou ou falhou).');
    }
    this.prova = { id: d.id, versao: d.versao, hash: hashDoc(d), lida: false, saida,
      falha: resultado === 'falhou' ? 'O teste falhou. Corrija e repita para atender ao critério ' + campos[3] : undefined };
    return this.prova.falha;
  }

  releu(d: Doc) {
    if (this.prova && hashDoc(d) === this.prova.hash) this.prova.lida = true;
  }

  get idProva() { return this.prova?.id; }

  evidencia(id: unknown, store: Pick<CasaStore, 'documentosDoEnsaio'>, caminho: (ref: string) => string) {
    const { prova, versao } = this;
    if (prova?.falha) throw new Error(prova.falha);
    if (!prova?.lida || prova.id !== id) throw new Error('Falta a prova relida deste rascunho com Entrada, Saída, Critério e o campo resultado.');
    const { saida } = prova;
    const recibo = `Versão ${versao}. Prova ${prova.id} v${prova.versao} ${prova.hash}. Saída ${saida.ref}${saida.versao == null ? '' : ' v' + saida.versao} ${saida.hash}.`;
    const conferir = async (gravar?: () => void) => {
      const [relato, doc] = await store.documentosDoEnsaio(prova.id, saida.versao == null ? undefined : saida.ref);
      if (prova !== this.prova || saida !== this.saidas.get(saida.ref) || !relato || relato.arquivado || hashDoc(relato) !== prova.hash) {
        throw new Error('A prova mudou. Repita o ensaio.');
      }
      let conteudo: string;
      if (saida.versao == null) {
        const bytes = readFileSync(caminho(saida.ref));
        if (hash(bytes) !== saida.hash) throw new Error('O arquivo de saída mudou. Repita o ensaio.');
        conteudo = bytes.toString('utf8');
      } else {
        if (!doc || doc.arquivado || hashDoc(doc) !== saida.hash) throw new Error('A saída mudou. Repita o ensaio.');
        conteudo = doc.corpo;
      }
      gravar?.();
      return `${relato.corpo}\n\nSaída conferida (${saida.ref})\n${conteudo}\n\n${recibo}`;
    };
    return { recibo, conferir };
  }
}
