import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Bot } from './registry.ts';
import type { UsoDeHabilidades } from './store.ts';
import type { Nota } from './avaliar.ts';

type Medida = { casos: number; nome: string; em: string; notas: Nota[] };
type Observacao = { nome: string; desde?: string; rodadas: number; empate?: Medida };

/** Só conta oportunidades na ficha atual. Uma abertura em qualquer bot no histórico já desfaz o zero. */
export function observarHabilidades(bots: Pick<Bot, 'nome' | 'skills' | 'hash'>[], rodadas: UsoDeHabilidades[], pasta?: string) {
  const ultimas = new Map<string, Medida>();
  const arquivo = pasta && join(pasta, 'comparacoes.jsonl');
  if (arquivo && existsSync(arquivo)) for (const linha of readFileSync(arquivo, 'utf8').split('\n')) {
    if (!linha) continue;
    try {
      const m: Medida = JSON.parse(linha);
      if (Array.isArray(m.notas)) ultimas.set(m.nome, m);
    } catch { /* linha incompleta */ }
  }
  const abertas = new Set(rodadas.flatMap(r => r.skillsLidas));
  const lista = new Map<string, Observacao>();
  for (const bot of bots) {
    const feitas = rodadas.filter(r => r.bot === bot.nome && r.botHash === bot.hash && r.rodadas);
    for (const nome of bot.skills) {
      const item: Observacao = lista.get(nome) ?? { nome, rodadas: 0 };
      // O runner injeta o texto de desenhar-tela diretamente no Design em modo página.
      if (!abertas.has(nome)) for (const r of feitas) {
        if (nome === 'desenhar-tela' && bot.nome === 'design' && r.motor === 'codex') continue;
        item.rodadas += r.rodadas;
        if (!item.desde || r.inicio < item.desde) item.desde = r.inicio;
      }
      const m = ultimas.get(nome);
      const atual = m?.notas.find(n => n.variante === 'A');
      const sem = m?.notas.find(n => n.variante === 'sem');
      if (m && m.casos >= 3 && atual && sem && atual.rodadas >= 3 && atual.rodadas === sem.rodadas && atual.passou === sem.passou) item.empate = m;
      if (item.rodadas || item.empate) lista.set(nome, item);
    }
  }
  return [...lista.values()];
}

export function relatoDeUso(lista: Observacao[]) {
  return lista.map(({ nome, desde, rodadas, empate }) => {
    const nota = empate?.notas.find(n => n.variante === 'A');
    return [nome, desde && `0 aberturas registradas em ${rodadas} rodadas desde ${desde.slice(0, 10)}`,
      nota && `empate com e sem em ${empate!.em.slice(0, 10)} (${nota.passou}/${nota.rodadas} por versão)`].filter(Boolean).join(' · ');
  }).join('\n');
}
