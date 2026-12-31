import { channel } from 'node:diagnostics_channel';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import type { Casa } from '../../src/casa/casa.ts';
import type { MensagemCasa } from '../../src/casa/store.ts';
import type { Caso } from './casos.ts';
import { avaliar, type Escolha, type Evidencia } from './avaliar.ts';

// A primeira resposta pode só avisar que passou o pedido. A síntese vem em outra mensagem.
export function respostaFinal(ms: Pick<MensagemCasa, 'autor' | 'estado' | 'meta' | 'texto'>[], bot: string, pedido: string) {
  const respostas = ms.filter(m => m.autor === bot && m.meta.pedido === pedido);
  if (respostas.some(m => m.estado === 'fila' || m.estado === 'trabalhando' || m.meta.ajudaPendente)) return;
  return respostas.at(-1);
}

export async function conversar(casa: Casa, c: Caso, port: number, requisitar: typeof fetch) {
  if (!Number.isInteger(port) || port < 1 || port === 4517 || port > 65535) throw Error('Porta inválida ou reservada.');
  const origin = 'http://127.0.0.1:' + port;
  const painel = await requisitar(origin + '/painel', { redirect: 'error', signal: AbortSignal.timeout(15_000) });
  const token = (await painel.text()).split('name="night-token" content="')[1]?.split('"')[0];
  if (!painel.ok || !token) throw Error('Painel da cópia indisponível.');
  const headers = { origin, 'x-night': token, 'content-type': 'application/json' };
  const anexos = Object.entries(c.arquivos).map(([nome, conteudo]) => casa.arquivos.guardarAnexo(nome, Buffer.from(conteudo)));
  const canal = 'bot:' + c.bot;
  const e: Evidencia = { respostas: [], primeiraMs: null, totalMs: 0, rodadas: [], escolhas: [] };
  const escolha = channel('night.bot.escolha');
  const anotar = (d: unknown) => e.escolhas.push(d as Escolha);
  escolha.subscribe(anotar);
  const inicio = performance.now();
  const ms = () => Math.round(performance.now() - inicio);
  const soltar = casa.eventos.ouvir(v => {
    if (e.primeiraMs === null && v.tipo === 'vivo' && v.canal === canal && v.bot === c.bot &&
        (v.rascunho?.trim() || v.texto?.trim() || v.falas?.some(t => t.trim()) || v.mostras?.some(m => m.texto.trim())))
      e.primeiraMs = ms();
  });
  try {
    for (const [i, texto] of c.falas.entries()) {
      const r = await requisitar(origin + '/api/casa/enviar', {
        method: 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(30_000),
        body: JSON.stringify({ canal, texto, anexos: i ? [] : anexos }),
      });
      if (!r.ok) throw Error('Falhou o envio para a cópia.');
      const { id, quem } = await r.json() as { id: string; quem: string[] };
      if (!id || !quem.includes(c.bot)) throw Error('Bot indisponível na cópia.');
      for (;;) {
        const mensagens = await casa.store.mensagens(canal);
        if (mensagens.some(m => m.autor === c.bot && m.meta.pedido === id && m.texto.trim())) e.primeiraMs ??= ms();
        const fim = respostaFinal(mensagens, c.bot, id);
        if (fim?.meta.esperaAte) throw Error('Limite da IA atingido.');
        if (fim && !casa.conversas.emCurso(c.bot) && !casa.o.orquestra.rodando().length) {
          e.respostas.push(fim.texto);
          if (fim.estado !== 'feita' || fim.meta.status === 'bloqueado' || fim.meta.status === 'continuar')
            e.falha = 'resposta incompleta (' + (fim.meta.status ?? fim.estado) + ')';
          break;
        }
        if (ms() >= 600_000) { e.falha = 'prazo de 10 minutos excedido'; break; }
        await esperar(80);
      }
      if (e.falha) break;
    }
  } finally {
    e.totalMs = ms();
    soltar();
    escolha.unsubscribe(anotar);
  }
  if (c.parar !== undefined) {
    const equipe = casa.conversas.nomes();
    e.pausouTodos = equipe.length > 1 && equipe.every(b => casa.conversas.pausado(b)) && !casa.o.orquestra.rodando().length;
  }
  if (e.falha) await casa.conversas.pararTudo();
  e.rodadas = (await casa.o.botStore.rodadas({ limite: 10000 })).reverse();
  if (c.arquivo) {
    try {
      const alvo = casa.arquivos.doBot(c.bot, c.arquivo.nome);
      if (statSync(alvo).size <= 1_000_000) e.entrega = readFileSync(alvo, 'utf8');
      else e.falha = 'arquivo maior que 1 MB';
    } catch { /* o avaliador aponta a falta do arquivo */ }
  }
  return e;
}

// Só o filho importa o programa, já com o ambiente isolado. Uma cópia por caso e repetição.
export async function rodarCopia(c: Caso, repeticao: number, port: number) {
  const data = process.env.NIGHT_DATA;
  if (!process.send || !data || dirname(data) !== realpathSync(process.cwd()) || !basename(data).startsWith('oficina-') ||
      realpathSync(data) !== data || process.env.NIGHT_DATABASE_URL !== 'pglite:' + join(data, 'banco') ||
      process.env.NIGHT_EQUIPE !== join(data, 'equipe') || port === 4517 ||
      [process.env.NIGHT_ROTINAS, process.env.NIGHT_MELHORIAS, process.env.NIGHT_RONDA].some(s => s !== 'off'))
    throw Error('Ambiente da cópia inválido.');
  const { montarMundo } = await import('../../src/bots/avaliar.ts');
  montarMundo(process.cwd(), { nome: 'equipe', arquivos: {} }, process.env.NIGHT_EQUIPE);
  const { createNight } = await import('../../src/app/bootstrap.ts');
  const { startNightServer } = await import('../../src/app/server.ts');
  const { juizPara } = await import('../../src/bots/checagem.ts');
  const app = await createNight();
  try {
    if (!app.runsTasks || !app.casa) throw Error('Não abriu a casa da cópia.');
    const servidor = await startNightServer({ ...app, casa: app.casa }, { port });
    try {
      process.env.NIGHT_PORT = String(servidor.port);
      const e = await conversar(app.casa, c, servidor.port, fetch);
      return await avaliar(c, repeticao, e, c.rubrica ? juizPara('codex') : null);
    } finally { await servidor.close(); }
  } finally { await app.memory.close(); }
}
