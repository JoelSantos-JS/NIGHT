import { redactKeyLike } from '../agents/research.ts';
import { passoDaFerramenta } from './comprovantes.ts';
import type { Ajuda } from './eventos.ts';
import type { MensagemCasa } from './store.ts';

// Comandos, argumentos de ferramentas e consultas livres podem conter credenciais.
export function passoDoAjudante(ferramenta: string): string {
  const [nome, ...partes] = ferramenta.split(': ');
  const uso = passoDaFerramenta({ nome: nome!, alvo: partes.join(': ') });
  let alvo = '';
  if (['Read', 'Write', 'Edit', 'arquivo'].includes(uso.nome)) {
    alvo = uso.alvo.split(/[?#]/, 1)[0]!.split(/[\\/]/).at(-1) ?? '';
    if (!/^[\p{L}\d ._()-]+$/u.test(alvo)) alvo = '';
  } else if (['WebSearch', 'WebFetch', 'web_search'].includes(uso.nome)) {
    const site = URL.parse(uso.alvo)?.hostname ?? uso.alvo;
    if (/^[\w.-]+\.[a-z]{2,}$/i.test(site)) alvo = site;
  }
  const acao = /^[\w:/.-]+$/.test(uso.nome) ? uso.nome : 'Preparando sua resposta';
  return redactKeyLike(alvo ? `${acao}: ${alvo}` : acao).slice(0, 120);
}

export function anotarPasso(a: Ajuda, ferramenta: string | null): boolean {
  if (!ferramenta || a.estado !== 'trabalhando') return false;
  const passo = passoDoAjudante(ferramenta);
  if (a.ferramenta === passo) return false;
  a.ferramenta = passo;
  const passos = a.passos ??= [];
  passos.push(passo);
  if (passos.length > 40) passos.shift();
  a.totalPassos = (a.totalPassos ?? 0) + 1;
  return true;
}

export function resumoDaAjuda({ passos, texto, motivo, ...linha }: Ajuda): Ajuda {
  // O wait do Codex pode completar uma ficha já encerrada e aberta na tela.
  if (linha.nomeNativo && texto) linha.temResposta = true;
  return linha;
}

export function semDetalhesDaAjuda(m: MensagemCasa) {
  const { ajuda } = m.meta;
  return Array.isArray(ajuda) ? { ...m, meta: { ...m.meta, ajuda: ajuda.map(resumoDaAjuda) } } : m;
}
