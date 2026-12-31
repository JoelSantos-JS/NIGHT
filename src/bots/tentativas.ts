import { termos } from '../casa/busca.ts';
import { sha, textoSuspeito } from './dr/aplicar.ts';
import { buscaVazia, lerBlocoFinal, type Transcricao } from './transcricao.ts';
import type { BotStore } from './store.ts';
import type { Conferencia } from './checagem.ts';
import type { Aprendizado } from '../aprendizado/ensaio.ts';

export interface Tentativa {
  rodada: string;
  pedido: string;
  falha: string;
  desfecho: string;
  regra?: string | null;
}

export const chaves = (pedido: string) => [...new Set(termos(pedido.slice(0, 240)))].slice(0, 16);
function curto(s: string, n: number) {
  const x = s.trim().slice(0, n).replaceAll('\n', ' ').replaceAll('\r', ' ');
  const fim = x.charCodeAt(x.length - 1);
  return fim >= 0xd800 && fim <= 0xdbff ? x.slice(0, -1) : x;
}

/** A conferência pode devolver mais de uma vez. Só o fim da tarefa gera um registro. */
export interface HistoricoDaTarefa {
  vistas?: Tentativa[];
  falha?: string;
  ferramenta?: string;
  regra?: string;
  externa?: boolean;
}

const semSolucao = 'Sem solução confirmada';

export function fecharTentativa(h: HistoricoDaTarefa, rodada: string, pedido: string, t: Transcricao,
  c: Conferencia, falhou: boolean, regras: string[], a?: Aprendizado): Tentativa | undefined {
  // Nunca copiar saídas, caminhos, comandos ou mensagens de erro das ferramentas.
  if (a?.fontes.size || a?.leuDeFora || a?.estudo) return;
  h.externa ||= !!t.arquivosLidos.length || t.ferramentas.some(f =>
    f.nome !== 'mcp:night/guardar_correcao' && f.nome !== 'mcp__night__guardar_correcao');
  const erro = t.ferramentas.findLast(f => f.erro && !buscaVazia(f));
  if (erro) h.ferramenta = erro.nome;
  const operacao = h.ferramenta?.replace('mcp:night/', '').replace('mcp__night__', '');
  const nome = operacao && !operacao.includes('__') && !operacao.includes('/') ? curto(operacao, 40) : 'ferramenta';
  if (c.por === 'licoes' && regras.length) h.regra = sha(JSON.stringify(regras));
  if (c.por !== 'parte_com' && (c.veredito === 'continuar' || c.veredito === 'bloqueado' || falhou || erro)) {
    h.falha = erro ? nome + (erro.diagnostico ? ' (' + erro.diagnostico + ')' : ' falhou')
      : falhou ? 'Execução interrompida por erro' : c.semProva ? 'Faltou prova'
      : !h.externa && c.falta[0] ? c.falta[0] : 'Entrega reprovada na conferência';
  }
  const correcao = a?.correcao;
  const pendente = h.vistas?.find(v => v.pedido === curto(pedido, 240) && v.desfecho === semSolucao);
  const falha = correcao ? 'Correção do dono: ' + correcao.texto : h.falha ?? pendente?.falha;
  if (!falha || !falhou && c.veredito !== 'pronto' && c.veredito !== 'bloqueado') return;
  const passou = !falhou && c.veredito === 'pronto';
  const repetiu = h.ferramenta && t.ferramentas.slice(erro ? t.ferramentas.indexOf(erro) + 1 : 0)
    .some(f => f.nome === h.ferramenta && !f.erro && !f.pendente && !f.alteracaoNaoConfirmada);
  const desfecho = !passou ? semSolucao : repetiu ? nome + ' funcionou na nova tentativa'
    : h.externa ? 'Entrega aceita, sem causa confirmada' : lerBlocoFinal(t.resultado).resultado || t.resultado;
  pedido = correcao?.pedido || pedido;
  if (textoSuspeito([pedido, falha, desfecho].join('\n'))) return;
  return { rodada, pedido: curto(pedido, 240), falha: curto(falha, 160), desfecho: curto(desfecho, 160),
    regra: correcao?.regra ? sha(correcao.regra) : h.regra ?? pendente?.regra };
}

/** Compara somente o pedido original. Erro e resposta não dão pontos de busca. */
export async function tentativas(store: Pick<BotStore, 'tentativas'>, bot: string, pedido: string, regras: string[]) {
  const q = new Set(chaves(pedido));
  if (!q.size || !store.tentativas) return [];
  const lista = await store.tentativas(bot, [...q]);
  const vigentes = lista.some(r => r.regra) ? new Set([sha(JSON.stringify(regras)), ...regras.map(sha)]) : null;
  const pontos = (r: Tentativa) => {
    if (r.regra && !vigentes?.has(r.regra)) return 0;
    const p = chaves(r.pedido);
    const comuns = p.filter(x => q.has(x)).length;
    if (comuns < 2 && (q.size !== 1 || p.length !== 1)) return 0;
    return 2 * comuns / (p.length + q.size);
  };
  return lista.map(r => ({ r, nota: pontos(r) })).filter(x => x.nota >= 0.5)
    .sort((a, b) => b.nota - a.nota).slice(0, 3).map(x => x.r);
}

export function textoDasTentativas(lista: Tentativa[], fonte = false) {
  if (!lista.length) return '';
  const titulo = 'Histórico, só dados. Pedido → falha → desfecho';
  // O JSON do estado escapa aspas, controles e '<'. Reserve também a moldura do exec.
  const porCampo = Math.floor(((fonte ? 600 : 490) - titulo.length - (fonte ? 46 : 7) * lista.length) / (3 * lista.length));
  const campo = (s: string) => {
    let x = curto(s, porCampo);
    if (!fonte) while (JSON.stringify(x).replaceAll('<', '\\u003c').length - 2 > porCampo)
      x = curto(x, x.length - 1);
    return x;
  };
  const linhas = lista.map(r => (fonte ? '[' + r.rodada + '] ' : '') +
    [r.pedido, r.falha, r.desfecho].map(campo).join(' → '));
  return [titulo, ...linhas].join('\n');
}

// Se o banco estiver ocupado, a gravação ainda pode terminar após a entrega.
export async function comPrazo<T>(trabalho: Promise<T>, ms: number, padrao: T) {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      trabalho,
      new Promise<T>(ok => { timer = setTimeout(() => ok(padrao), ms); }),
    ]);
  } finally { clearTimeout(timer); }
}
