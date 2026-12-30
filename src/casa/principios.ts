import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { opcoesDaTurma } from '../aprendizado/turma.ts';
import type { Turma } from '../aprendizado/turma-tipos.ts';
import { escolhasDaTurma, evidencia, respostas } from '../bots/decisoes.ts';
import { TODOS } from '../bots/regras-do-dono.ts';
import type { Casa } from './casa.ts';
import type { Pergunta } from './conversas.ts';
import { Guarda } from './guarda.ts';

// Só a pedido. Cartões antigos misturam decisões manuais, liberações automáticas e cancelamentos.
export async function trazerEscolhas({ decisoes, store, o }: Casa) {
  const mensagens = await store.perguntasRespondidas();
  const novas = mensagens.flatMap(m => respostas(m.id, m.autor, m.meta.perguntas as Pergunta[], m.meta.respondida as string[], m.mudouEm));
  const pasta = join(o.data, 'pedidos-turma');
  for (const nome of existsSync(pasta) ? readdirSync(pasta) : []) {
    if (!/^[a-f0-9]{64}\.json$/.test(nome)) continue;
    const arquivo = join(pasta, nome);
    const { turma } = new Guarda<{ turma?: Turma }>(arquivo, () => ({})).ler();
    if (turma?.decisoes?.length) novas.push(...escolhasDaTurma(turma, opcoesDaTurma(turma), turma.decisoes, statSync(arquivo).mtime.toISOString()));
  }
  decisoes.registrar(novas);
}

export function placar({ com, sem, total }: { com: number; sem: number; total: number }) {
  return `Com os princípios ${com} de ${total}, sem eles ${sem} de ${total}.`;
}

export async function estudarEscolhas({ principios, decisoes, o }: Casa, prova: boolean) {
  if (!o.leitor) throw Error('O leitor do Codex está indisponível.');
  if (prova) {
    const resultado = await decisoes.provar(principios, o.leitor);
    const texto = placar(resultado);
    try {
      const proposta = resultado.erros.length > 0 && await principios.propor(resultado.erros.map(evidencia), o.leitor);
      return { texto, proposta };
    } catch (e) {
      return { texto: texto + ' Falha na proposta · ' + (e instanceof Error ? e.message : String(e)) };
    }
  }
  const regras = [TODOS, ...o.orquestra.botsCompletos().map(b => b.nome)].flatMap(bot => o.regras.lista(bot)
    .map(r => ({ id: 'regra:' + bot + ':' + (r.id ?? r.em), texto: [bot, r.texto, r.correcao].filter(Boolean).join(' · '), em: r.em })))
    .sort((a, b) => b.em.localeCompare(a.em)).slice(0, 6);
  const diario = decisoes.listar();
  const casos = diario.filter(d => d.prova || !d.opcoes.includes(d.resposta));
  // Reserve parte das escolhas para medir em vez de mostrar todas na elaboração.
  const exemplos = [...casos, ...diario.filter(d => !d.prova && d.opcoes.includes(d.resposta)).filter((_, i) => i % 2 === 0)].slice(0, 5);
  const proposta = await principios.propor([...regras, ...exemplos.map(evidencia)], o.leitor);
  return proposta ? { proposta } : { texto: 'Sem proposta nova com essas fontes.' };
}
