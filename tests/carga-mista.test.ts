import { colherOperacao } from '../src/app/operacao.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as esperar } from 'node:timers/promises';
import { Orquestra } from '../src/bots/orquestra.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { BotRunner } from '../src/bots/runner.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';
import { Acervo } from '../src/casa/acervo.ts';
import { Arquivos } from '../src/casa/arquivos.ts';
import { Conversas } from '../src/casa/conversas.ts';
import { Eventos } from '../src/casa/eventos.ts';
import { CasaStore, type MensagemCasa } from '../src/casa/store.ts';
import { GarimpoDaCasa } from '../src/garimpo/fundo.ts';
import { doJson } from '../src/garimpo/ler.ts';
import { PADRAO } from '../src/garimpo/nota.ts';
import { respostaDaBiblioteca } from './garimpo-ajuda.ts';

test('garimpo, histórico, ferramentas e 50 pedidos com seis telas', { timeout: 60_000 }, async t => {
  const pasta = mkdtempSync(join(process.cwd(), '.carga-'));
  const store = await CasaStore.open('pglite:' + join(pasta, 'casa_test'));
  t.after(() => store.close());
  const arquivo = join(pasta, 'garimpo.json');
  const anuncio = doJson(respostaDaBiblioteca('oficina')).anuncios[0]!;
  const anuncios = Array.from({ length: 6000 }, (_, i) => ({ ...anuncio, paginaId: String(i), dominio: i + '.example', id: String(i) }));
  writeFileSync(arquivo, JSON.stringify({ anuncios, perfil: PADRAO, palavras: {}, vistas: [], lidos: {}, paginas: {} }));
  const g = new GarimpoDaCasa({ arquivo, disponivel: () => false, permitido: async () => 'offline', usar: async () => { throw Error('sem rede'); } });
  t.after(() => g.fechar());
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const registro = carregarBots('bots');
  const nomes = ['chefe', 'design', 'marketing', 'produto', 'trafego'];
  for (const [n, b] of registro.bots) {
    if (!nomes.includes(n)) registro.bots.delete(n);
    else registro.bots.set(n, { ...b, skills: [], motor: 'codex', auto: false, modelo: null });
  }
  assert.equal(registro.bots.size, 5);
  const eventos = new Eventos(), bots = new MemoriaBotStore(), respostas: MensagemCasa[] = [];
  const telas = Array.from({ length: 6 }, () => {
    const ids: string[] = [];
    eventos.ouvir(e => { const recebido = JSON.parse(JSON.stringify(e)); if (recebido.tipo === 'mensagem') ids.push(recebido.id); });
    return ids;
  });
  const item = (v: object) => JSON.stringify({ type: 'item.completed', item: v }) + '\n';
  const grande = item({ type: 'command_execution', command: 'teste', exit_code: 1, aggregated_output: 'linha 123 de 456\n'.repeat(350_000) });
  let chamadas = 0;
  const runner = new BotRunner({ registro, store: bots, pastaTrabalho: pasta, pastaSkills: [], codexBin: 'simulado', juiz: () => null,
    executar: async cmd => {
      const n = ++chamadas;
      await esperar(5);
      const stdout = (n % 10 === 1 ? grande : '') + item({ type: 'agent_message', text: 'Resposta ' + n });
      for (let i = 0; i < stdout.length; i += 32768) cmd.aoSair?.(stdout.slice(i, i + 32768));
      return { code: 0, stdout, stderr: '', morto: false };
    } });
  await runner.registrarTodos();
  const time = new Orquestra(runner, bots);
  const c = new Conversas({ store, time, eventos, juntarMs: 0, aoResponder: (_, m) => respostas.push(m) });
  await c.abrir();
  t.after(() => c.parar());
  const falas = anuncios.map(({ id }) => ({ id, autor: 'bot', canalNome: 'Grupo', criadoEm: '2026-01-01', texto: 'Materiais digitais para imprimir em cores e organizar o projeto. '.repeat(12) + id }));
  t.mock.method(store, 'falasParaBusca', async () => falas);
  const acervo = new Acervo({ store, arquivos: new Arquivos(pasta, () => null), bots: () => nomes });
  const base = process.memoryUsage.rss();
  colherOperacao();
  let anterior = performance.now(), pico = 0, rss = base;
  const pulso = () => {
    const agora = performance.now();
    const op = colherOperacao();
    if (agora - anterior > 110) t.diagnostic('lento ' + Math.round(agora - anterior) + ' ms ' + chamadas + ' ' + JSON.stringify(op));
    pico = Math.max(pico, agora - anterior - 10);
    anterior = agora;
    rss = Math.max(rss, process.memoryUsage.rss());
  };
  const relogio = setInterval(pulso, 10);
  t.after(() => clearInterval(relogio));
  const pedidos = new Set<string>();
  const prazo = Date.now() + 48_000;
  await Promise.all([
    g.mural().then(v => assert.equal(v.ofertas.length, 6000)),
    acervo.procurar('projeto digital').then(v => assert.ok(v.length)),
    ...nomes.map(async bot => {
      for (let i = 0; i < 10; i++) {
        const { mensagem } = await c.enviar('bot:' + bot, { texto: 'Pedido ' + i, digitou: true });
        pedidos.add(mensagem.id);
        while (!respostas.some(m => m.meta.pedido === mensagem.id)) {
          assert.ok(Date.now() < prazo, 'resposta pendente em ' + bot);
          await esperar(10);
        }
      }
    }),
  ]);
  await esperar(30);
  pulso();
  clearInterval(relogio);
  const aumento = Math.round((rss - base) / 2 ** 20);
  t.diagnostic(`pico ${Math.round(pico)} ms, RSS ${Math.round(rss / 2 ** 20)} MiB (+${aumento}), ${chamadas} chamadas, ${respostas.length} respostas`);
  assert.ok(chamadas >= 50 && chamadas <= 56, 'até uma correção por falha simulada');
  const gravadas = (await Promise.all(nomes.map(n => store.mensagens('bot:' + n, { limite: 100 })))).flat().filter(m => pedidos.has(String(m.meta.pedido)));
  assert.equal(gravadas.length, 50);
  assert.deepEqual(new Set(gravadas.map(m => m.id)), new Set(respostas.map(m => m.id)));
  assert.equal(respostas.length, 50);
  assert.deepEqual(new Set(respostas.map(m => m.meta.pedido)), pedidos);
  assert.equal(new Set(respostas.map(m => m.texto)).size, 50);
  for (const ids of telas) { assert.ok(ids.length >= 100); assert.deepEqual(ids, telas[0]); }
  assert.ok(pico < 425, 'processo principal parado por ' + pico + ' ms');
  assert.ok(aumento < 768, 'aumento de memória em MiB ' + aumento);
});
