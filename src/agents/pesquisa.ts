import type { Contas, Ia } from './contas.ts';
import { ClaudeResearch, CodexResearch, QuotaError, type ResearchAgent } from './research.ts';

type Lista = Pick<Contas, 'escolher' | 'ambiente' | 'limite' | 'lerLimite' | 'listar'>;
export interface OpcoesDaPesquisa {
  contas: Lista;
  usado?: (id: string) => number | undefined;
  criar?: (ia: Ia, env: Record<string, string>) => Pick<ResearchAgent, 'ask'>;
}

const NOME: Record<Ia, string> = { claude: 'Claude', codex: 'ChatGPT' };
const limpo = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
// A pesquisa pode seguir em segundo plano. Use o prazo dos próprios pesquisadores.
const criarPadrao = (ia: Ia, env: Record<string, string>) => ia === 'claude'
  ? new ClaudeResearch(undefined, undefined, undefined, env) : new CodexResearch(undefined, undefined, undefined, env);

/** Pesquisa na internet com as contas ligadas no painel. No limite ou na demora, passa para a próxima e diz qual usou. */
export async function pesquisar(pedido: string, o: OpcoesDaPesquisa, escolha?: string): Promise<{ texto: string; ia: Ia }> {
  const criar = o.criar ?? criarPadrao;
  const avisos: string[] = [];
  let ias: Ia[] = ['claude', 'codex'];
  let dona: { id: string; nome: string } | undefined;
  if (escolha) {
    const q = limpo(escolha);
    if (q === 'claude') ias = ['claude', 'codex'];
    else if (q === 'codex' || q === 'chatgpt') ias = ['codex', 'claude'];
    else {
      const lista = await o.contas.listar();
      const c = lista.find(x => x.id === q || limpo(x.nome) === q);
      if (!c) throw new Error(`Não achei a conta "${escolha}". Conectadas: ${lista.map(x => `${x.nome} (${NOME[x.ia]})`).join(', ')}.`);
      const livre = c.ligada && c.estado === 'pronto' && !(c.limiteAte && Date.parse(c.limiteAte) > Date.now());
      if (livre) dona = c;
      else avisos.push(`${c.nome} ${c.limiteAte ? 'no limite' : 'indisponível'}`);
      ias = [c.ia, c.ia === 'claude' ? 'codex' : 'claude'];
    }
  }
  for (const ia of ias) {
    const usadas = new Set<string>();
    for (;;) {
      const c = dona && ia === ias[0] && !usadas.has(dona.id) ? dona : o.contas.escolher(ia, null, o.usado);
      if (!c || usadas.has(c.id)) { if (!usadas.size) avisos.push(`${NOME[ia]} sem conta livre`); break; }
      usadas.add(c.id);
      try {
        const { answer } = await criar(ia, o.contas.ambiente(c.id)).ask(pedido, 'pt-BR');
        return { ia, texto: `${answer}\n(Pesquisa feita na conta ${c.nome}, ${NOME[ia]}.${avisos.length ? ` Antes: ${avisos.join('; ')}.` : ''})` };
      } catch (e) {
        if (e instanceof QuotaError) {
          o.contas.limite(c.id, o.contas.lerLimite(e.message) ?? undefined);
          avisos.push(`${c.nome} no limite`);
          continue;
        }
        avisos.push(`${c.nome} não respondeu`);
        break;
      }
    }
  }
  throw new Error(`Não consegui pesquisar agora: ${avisos.join('; ')}.`);
}
