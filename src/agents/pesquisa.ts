import { capacidade, EmReserva } from '../bots/capacidade.ts';
import type { Conta, Contas, Ia } from './contas.ts';
import type { Consumo } from './consumo.ts';
import { ClaudeResearch, CodexResearch, QuotaError, type ResearchAgent } from './research.ts';

type Lista = Pick<Contas, 'escolher' | 'ambiente' | 'limite' | 'lerLimite' | 'listar' | 'unica'>;
export interface OpcoesDaPesquisa {
  contas: Lista;
  sinal?: AbortSignal;
  usado?: (id: string) => number | undefined;
  reserva?: Consumo['reserva'];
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
  const sinal = o.sinal ?? new AbortController().signal;
  const avisos: string[] = [];
  let ias: Ia[] = ['claude', 'codex'];
  let dona: Conta | undefined;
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
        const unica = o.contas.unica(ia);
        const reserva = unica && o.reserva;
        const modelo = ia === 'claude' ? process.env.NIGHT_RESEARCH_CLAUDE_MODEL : process.env.NIGHT_RESEARCH_CODEX_MODEL;
        const r = await capacidade.usar({ conta: c.id, tipo: 'fundo', sinal, unica,
          reserva: reserva ? () => reserva(c, modelo) : undefined }, async () => {
          const atual = (await o.contas.listar('consumo')).find(x => x.id === c.id);
          sinal.throwIfAborted();
          if (!atual?.ligada || atual.estado !== 'pronto' || atual.limiteAte) return null;
          return criar(ia, o.contas.ambiente(c.id)).ask(pedido, 'pt-BR', undefined, { sinal });
        });
        sinal.throwIfAborted();
        if (!r) { avisos.push(`${c.nome} indisponível`); continue; }
        return { ia, texto: `${r.answer}\n(Pesquisa feita na conta ${c.nome}, ${NOME[ia]}.${avisos.length ? ` Antes: ${avisos.join('; ')}.` : ''})` };
      } catch (e) {
        sinal.throwIfAborted();
        if (e instanceof EmReserva) {
          avisos.push(`${c.nome}: ${e.message}`);
          break;
        }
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
