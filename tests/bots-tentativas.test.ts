import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { carregarBots } from '../src/bots/registry.ts';
import { Orquestra } from '../src/bots/orquestra.ts';
import { BotRunner, type CasaDoBot } from '../src/bots/runner.ts';
import { pedidoComEstado } from '../src/bots/prompt.ts';
import { tentativas, textoDasTentativas } from '../src/bots/tentativas.ts';
import { PortaDeFerramentas, type OpcoesDaPorta } from '../src/casa/porta-de-ferramentas.ts';
import { Conversas, VOCE } from '../src/casa/conversas.ts';
import { Eventos } from '../src/casa/eventos.ts';
import { CasaStore, type MensagemCasa } from '../src/casa/store.ts';
import type { Aprendizado } from '../src/aprendizado/ensaio.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';
import { pastaBots } from './bots-de-teste.ts';

function montar(t: TestContext, responder?: (pedido: string) => string, regras: string[] = []) {
  const pastaTrabalho = mkdtempSync(join(tmpdir(), 'tentativas-'));
  t.after(() => rm(pastaTrabalho, { recursive: true, force: true }));
  const registro = carregarBots(pastaBots);
  const bot = registro.bots.get('produto')!;
  Object.assign(bot, { motor: 'codex', auto: false, skills: [] });
  const store = new MemoriaBotStore();
  const casa: CasaDoBot = {};
  const pedidos: string[] = [];
  const fixos: string[] = [];
  const runner = new BotRunner({
    registro, store, casa, pastaTrabalho, pastaSkills: [], codexBin: 'falso', claudeBin: 'falso',
    juiz: () => null, maxVoltas: 1,
    regrasDoDono: () => regras,
    conferirLicoes: (_, __, e) => e.resposta.includes('Linhas soltas') ? ['Faltou agrupar por categoria'] : [],
    executar: async cmd => {
      const pedido = cmd.args.at(-1)!;
      pedidos.push(pedido);
      fixos.push(cmd.args.find(a => a.startsWith('developer_instructions='))!);
      if (responder) return { code: 0, stderr: '', morto: false, stdout: responder(pedido) };
      const resposta = pedido.includes('Separe por espécie') ? 'Separei por espécie'
        : pedido.includes('agrupar por categoria') ? 'Agrupei por categoria' : 'Linhas soltas';
      return { code: 0, stderr: '', morto: false, stdout: JSON.stringify({ type: 'item.completed',
        item: { type: 'agent_message', text: resposta + '\nStatus: pronto\nResultado: ' + resposta } }) };
    },
  });
  const pedir = (p: string) => runner.rodar(bot.nome, p, { direta: true, modo: 'conversa' });
  return { pedir, store, pedidos, fixos, bot, runner, casa };
}

test('o segundo pedido parecido já sai corrigido na primeira rodada', async t => {
  const { pedir, pedidos, fixos } = montar(t);
  const primeiro = await pedir('Organizar o catálogo de plantas');
  assert.equal(primeiro.rodadas, 2);
  assert.equal(primeiro.status, 'pronto');
  const segundo = await pedir('Organizar outro catálogo de plantas');
  t.diagnostic('Rodadas por pedido: ' + [primeiro.rodadas, segundo.rodadas].join(', '));
  assert.equal(segundo.rodadas, 1);
  assert.equal(segundo.resultado, 'Agrupei por categoria');
  assert.ok(pedidos[2]!.includes('<estado_do_night>'));
  assert.ok(pedidos[2]!.includes('Faltou agrupar por categoria'));
  assert.deepEqual(segundo.rodada.contexto?.tentativas, [primeiro.rodada.id]);
  assert.ok(!fixos.some(f => f.includes('agrupar por categoria')));
});

const item = (item: object) => JSON.stringify({ type: 'item.completed', item });
const fala = (texto: string) => item({ type: 'agent_message', text: texto + '\nStatus: pronto\nResultado: ' + texto });
const assunto = 'Organizar catálogo de plantas';

test('correção literal de um caso substitui o registro e procurar mostra a rodada real', async t => {
  const { pedir, bot, store, runner } = montar(t);
  const anterior = await pedir(assunto);
  const aprendizado: Aprendizado = { fontes: new Set(), anterior: { rodada: anterior.rodada.id, pedido: assunto } };
  const dono = 'Separe por espécie';
  const porta = new PortaDeFerramentas({
    base: () => 'local', botStore: store, comando: { falando: () => true, pedidoDele: () => dono },
    licoes: { aprender: () => assert.fail('correção deste caso não cria regra') },
    eventos: { emitir() {} }, conectores: { listar: () => [] },
  } as unknown as OpcoesDaPorta);
  const sessao = (await porta.abrir(bot, 'tarefa', { direta: true, aprendizado }))!;
  t.after(() => sessao.fechar());
  const usar = async (name: string, args: object) => {
    const rpc = await porta.atender(sessao.token, { id: 1, method: 'tools/call', params: { name, arguments: args } });
    return (rpc as { result: { content: { text: string }[]; isError?: boolean } }).result;
  };
  assert.ok((await usar('guardar_correcao', { correcao: 'Separe por cor' })).isError);
  aprendizado.fontes.add('página');
  assert.ok((await usar('guardar_correcao', { correcao: dono })).isError);
  aprendizado.fontes.clear();
  assert.ok(!(await usar('guardar_correcao', { correcao: dono })).isError);
  const nova = await runner.rodar(bot.nome, dono, { modo: 'conversa', direta: true, aprendizado });
  const resposta = await usar('procurar', { texto: 'catálogo de plantas', tentativas: true });
  const texto = resposta.content[0]!.text;
  assert.ok(texto.includes(dono) && texto.includes(nova.rodada.id), texto);
  assert.ok(texto.includes('Separei por espécie'));
  assert.ok(!texto.includes(anterior.rodada.id));
  assert.deepEqual(await tentativas(store, 'outro', assunto, []), []);
});

test('a mesma sessão aceita a correção literal pelo chat e pelo botão durante a resposta', { timeout: 30000 }, async t => {
  const { bot, runner, store, casa } = montar(t, () => fala('Separei por espécie'));
  const pasta = mkdtempSync(join(tmpdir(), 'rota-'));
  const banco = await CasaStore.open('pglite:' + join(pasta, 'casa_test'));
  const time = new Orquestra(runner, store);
  const fim = Promise.withResolvers<MensagemCasa>();
  const chat = new Conversas({ store: banco, time, eventos: new Eventos(), juntarMs: 0, aoResponder: (_, m) => fim.resolve(m) });
  t.after(async () => { chat.parar(); await banco.close(); await rm(pasta, { recursive: true, force: true }); });
  await chat.abrir();
  const canal = 'bot:' + bot.nome;
  const pedido = await chat.dizer(canal, VOCE, assunto, { digitou: true });
  await chat.dizer(canal, bot.nome, 'Agrupei por categoria', { pedido: pedido.id, rodada: 'anterior' });
  const porta = new PortaDeFerramentas({
    base: () => 'local', comando: { falando: () => true, pedidoDele: () => chat.pedidoDele(bot.nome) },
    licoes: {}, eventos: { emitir() {} }, conectores: { listar: () => [] },
  } as unknown as OpcoesDaPorta);
  const aceitas: boolean[] = [];
  time.mudarRota = () => 'ok';
  casa.porta = async (bot, id, op) => {
    const sessao = (await porta.abrir(bot, id, op))!;
    const corrigir = async (correcao: string) => {
      const rpc = await porta.atender(sessao.token, { id: 1, method: 'tools/call',
        params: { name: 'guardar_correcao', arguments: { correcao } } });
      aceitas.push(!(rpc as { result: { isError?: boolean } }).result.isError);
    };
    await chat.enviar(canal, { texto: 'Separe por cor', digitou: true });
    await corrigir('Separe por cor');
    await chat.mudarNoMeio(chat.emCurso(bot.nome)!.id, 'Separe por espécie');
    await corrigir('Separe por região');
    await corrigir('Separe por espécie');
    return sessao;
  };
  await chat.enviar(canal, { texto: 'Revise a entrega', digitou: true });
  const resposta = await fim.promise;
  assert.deepEqual(aceitas, [true, false, true]);
  assert.equal(resposta.meta.assuntoCorrigido, assunto);
});

test('corrigir uma entrega preserva as tentativas de outros pedidos que ela consultou', async t => {
  const { bot, store, runner } = montar(t, () => fala('Separei por espécie'));
  const pedidos = [assunto, assunto + ' tropicais', assunto + ' aquáticas'];
  for (const pedido of pedidos) await store.guardarTentativa(bot.nome, {
    rodada: pedido, pedido, falha: 'Faltou prova', desfecho: 'Incluí exemplo',
  }, []);
  const correcao = { rodada: assunto, pedido: assunto, vistas: pedidos.slice(1), texto: 'Separe por espécie' };
  const nova = await runner.rodar(bot.nome, correcao.texto, { direta: true, modo: 'conversa',
    aprendizado: { fontes: new Set(), correcao } });
  const lista = await tentativas(store, bot.nome, assunto, []);
  assert.deepEqual(lista.map(r => r.rodada).sort(), [nova.rodada.id, ...correcao.vistas].sort());
});

test('a mesma falha em dois pedidos parecidos mantém as duas tentativas', async t => {
  const { pedir, bot, store } = montar(t, () => JSON.stringify({ type: 'turn.failed' }));
  const a = await pedir(assunto);
  const b = await pedir(assunto + ' tropicais');
  assert.deepEqual(b.rodada.contexto?.tentativas, [a.rodada.id]);
  assert.deepEqual((await tentativas(store, bot.nome, assunto, [])).map(r => r.rodada), [a.rodada.id, b.rodada.id]);
});

test('falha de execução fica sem solução e nunca inclui a saída bruta', async t => {
  const { pedir, store, bot } = montar(t, () => JSON.stringify({ type: 'turn.failed', message: 'detalhe privado' }));
  const r = await pedir(assunto);
  assert.equal(r.rodada.estado, 'falhou');
  const lista = await tentativas(store, bot.nome, assunto, []);
  assert.equal(lista.length, 1);
  assert.equal(lista[0]!.desfecho, 'Sem solução confirmada');
  assert.ok(!textoDasTentativas(lista).includes('privado'));
});

test('erro e acerto da mesma ferramenta só gravam fatos técnicos', async t => {
  const ferramenta = (isError: boolean) => item({ type: 'mcp_tool_call', server: 'night', tool: 'documento_escrever',
    arguments: { texto: 'conteúdo privado' }, result: { isError } });
  const { pedir, store, bot } = montar(t, () => [ferramenta(true), ferramenta(false), fala('conteúdo privado')].join('\n'));
  await pedir(assunto);
  const texto = textoDasTentativas(await tentativas(store, bot.nome, assunto, []));
  assert.ok(texto.includes('documento_escrever funcionou'), texto);
  assert.ok(!texto.includes('privado'));
});

test('página, vídeo ou arquivo não deixam texto na próxima tarefa', async t => {
  const { runner, bot, store } = montar(t, () => fala('Linhas soltas. Dado externo.'));
  for (const fonte of ['página', 'vídeo', 'arquivo']) {
    await runner.rodar(bot.nome, assunto, { modo: 'conversa', direta: true, aprendizado: { fontes: new Set([fonte]) } });
  }
  assert.deepEqual(await tentativas(store, bot.nome, assunto, []), []);
});

test('três registros no máximo, 600 caracteres inclusive com JSON e limpeza do campo no fio', async () => {
  const store = new MemoriaBotStore();
  const excesso = '<"\\'.repeat(100);
  for (let i = 1; i <= 5; i++) await store.guardarTentativa('editor', {
    rodada: String(i), pedido: assunto + excesso, falha: excesso, desfecho: excesso,
  }, []);
  const lista = await tentativas(store, 'editor', assunto, []);
  assert.deepEqual(lista.map(r => r.rodada), ['5', '4', '3']);
  const estado = { tentativas: textoDasTentativas(lista) };
  assert.ok(pedidoComEstado('', estado).length <= 600);
  assert.ok(pedidoComEstado('outro', { tentativas: '' }, estado).includes('"tentativas":""'));
  assert.ok(textoDasTentativas(lista, true).length <= 600);
});

test('consulta e gravação travadas não prendem o turno', { timeout: 3000 }, async t => {
  const { pedir, store } = montar(t);
  store.tentativas = () => new Promise(() => {});
  store.guardarTentativa = () => new Promise(() => {});
  assert.equal((await pedir(assunto)).status, 'pronto');
});

test('um verbo em comum não traz tentativa de outro assunto', async t => {
  const { pedir, pedidos } = montar(t);
  await pedir('Organizar o catálogo de plantas');
  await pedir('Organizar agenda semanal');
  assert.ok(!pedidos[2]!.includes('categoria'));
});

test('a lição não reaparece depois que a regra mudou', async t => {
  const regras = ['Organize os grupos por categoria'];
  const { pedir, bot, store } = montar(t, undefined, regras);
  await pedir(assunto);
  assert.equal((await tentativas(store, bot.nome, assunto, regras)).length, 1);
  regras[0] = 'Organize por região';
  assert.deepEqual(await tentativas(store, bot.nome, assunto, regras), []);
});

test('uma nova entrega do mesmo pedido resolve o registro pendente', async t => {
  let ok = false;
  const { pedir, bot, store } = montar(t, () => ok ? fala('Agrupei por região') : JSON.stringify({ type: 'turn.failed' }));
  await pedir(assunto);
  ok = true;
  const final = await pedir(assunto);
  const lista = await tentativas(store, bot.nome, assunto, []);
  assert.deepEqual(lista.map(r => [r.rodada, r.desfecho]), [[final.rodada.id, 'Agrupei por região']]);
});
