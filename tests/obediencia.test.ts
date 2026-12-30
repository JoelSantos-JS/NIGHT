import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Conversas, VOCE } from '../src/casa/conversas.ts';
import { Reunioes } from '../src/casa/reunioes.ts';
import { PortaDeFerramentas } from '../src/casa/porta-de-ferramentas.ts';
import { Arquivos } from '../src/casa/arquivos.ts';
import type { Bot } from '../src/bots/registry.ts';

const pasta = () => mkdtempSync(join(tmpdir(), 'lune-teste-'));
const bot = { nome: 'dr-night', comanda: true, autonomia: 'rascunho' } as Bot;
const time = { botsCompletos: () => [bot, { nome: 'produto' }, { nome: 'radar' }], rodando: () => [] };
const vazio = { esperas: async () => [], emEstado: async () => [] };
function ligacao(decisao: object, data = pasta()) {
  const feitos: string[] = [];
  const mensagens = [VOCE, 'produto', 'produto', 'produto', VOCE].map((autor, seq) => ({
    autor, seq, texto: seq === 0 ? 'Faça as receitas' : autor === VOCE ? 'Para os trabalhos dela' : 'Vou fazer',
    estado: 'feita', criadoEm: new Date(1000 + seq).toISOString(), meta: autor === VOCE ? { voz: true } : { combinado: 'receitas ' + seq },
  }));
  const store = { ...vazio, mensagens: async () => mensagens };
  const conversas = new Conversas({ store, time, data } as any);
  conversas.dizer = async (_c, _b, t) => { feitos.push(t); return {} as any; };
  conversas.vez = async () => ({} as any);
  const r = new Reunioes({ store, conversas, principal: () => bot, bot: (n: string) => time.botsCompletos().find(b => b.nome === n),
    perguntar: async () => JSON.stringify(decisao) } as any);
  return { conversas, feitos, mensagens, fim: async () => { const x = await r.depoisDaCall('call', ['dr-night'], 0); await x.fim; return x.trabalhos; } };
}

test('a última pausa vale mesmo depois de sair da ligação e reabrir', async () => {
  const data = pasta();
  const c = ligacao({ pausar: ['produto'], manter: [] }, data);
  assert.deepEqual(await c.fim(), []);
  assert.deepEqual(c.feitos, []);
  const outra = ligacao({}, data).conversas;
  assert.ok(outra.pausado('produto'));
  assert.equal(outra.pausado('radar'), false);
  outra.retomarBots(['produto']);
  assert.equal(ligacao({}, data).conversas.pausado('produto'), false);
});

test('o fim de uma ligação não leva o combinado de outra no mesmo canal', async () => {
  const c = ligacao({ manter: [2, 3] });
  Object.assign(c.mensagens[3]!.meta, { desdeCall: 3 });
  assert.deepEqual(await c.fim(), ['produto: receitas 2']);
});

test('três versões do mesmo combinado viram só a versão escolhida', async () => {
  const c = ligacao({ manter: [3, 3] });
  c.mensagens[4]!.texto = 'Isso, faça a última versão';
  assert.deepEqual(await c.fim(), ['produto: receitas 3']);
  assert.equal(c.feitos.length, 1);
});

test('ideia sem pedido ou decisão ilegível não dispara trabalho', async () => {
  for (const d of [{ manter: [] }, {}]) {
    const c = ligacao(d);
    c.mensagens[0]!.texto = 'Seria legal ter receitas';
    assert.deepEqual(await c.fim(), []);
  }
});

async function porta(voz: boolean, extras = {}) {
  const data = pasta();
  const vistos: string[][] = [];
  const p = new PortaDeFerramentas({ base: () => 'local', pastaDoBot: () => data, arquivos: new Arquivos(data, () => data),
    eventos: { emitir() {} }, conectores: { listar() { return []; }, achar() { return null; } },
    aoMostrar: async (_: string, _t: string, l: string[]) => { vistos.push(l); return 'chat'; }, ...extras } as any);
  const s = (await p.abrir({ ...bot, conectores: [] }, 'teste', { voz }))!;
  const usar = async (name: string, args: object) => (await p.atender(s.token, { id: 1, method: 'tools/call', params: { name, arguments: args } }) as any).result;
  return { data, vistos, usar, s, p };
}

for (const voz of [true, false]) test('grava, confere e mostra o arquivo na ' + (voz ? 'voz' : 'conversa'), async () => {
  const { data, vistos, usar } = await porta(voz);
  const nome = 'tarefas-para-codex.txt';
  for (const arquivo of ['../fora.txt', 'D:fora.txt', '.privado.txt', 'x.cmd']) assert.ok((await usar('arquivo_escrever', { arquivo, texto: 'x' })).isError);
  assert.ok(!(await usar('arquivo_escrever', { arquivo: nome, texto: 'Ajustar a voz' })).isError);
  assert.equal(readFileSync(join(data, nome), 'utf8'), 'Ajustar a voz');
  assert.ok(!(await usar('mostrar', { arquivos: [nome], texto: 'As tarefas' })).isError);
  assert.deepEqual(vistos, [[nome]]);
  unlinkSync(join(data, nome));
  assert.ok((await usar('mostrar', { arquivos: [nome], texto: 'As tarefas' })).isError);
});

test('conferência não prende o bot nem perde o aviso quando a porta fecha', async () => {
  const fim = Promise.withResolvers<any>();
  const avisos: any[] = [];
  const { usar, s } = await porta(false, { melhorias: { impede: () => false, conferir: () => fim.promise }, avisar: async (a: any) => { avisos.push(a); } });
  const r = await usar('codigo_conferir', { id: '123' });
  assert.match(r.content[0].text, /em andamento/i);
  s.fechar();
  fim.resolve({ ok: true, testes: '4 testes' });
  await new Promise(ok => setImmediate(ok));
  assert.match(avisos[0].texto, /4 testes/);
});

test('só o nome exato é conferido no disco e a decisão fica com o modelo', async () => {
  const { conferirAcao } = await import('../src/casa/comprovantes.ts');
  const data = pasta();
  const arquivo = 'tarefas-para-codex.txt';
  const caminho = join(data, arquivo);
  const { writeFileSync } = await import('node:fs');
  writeFileSync(caminho, 'teste');
  const resposta = 'Salvei tarefas-para-codex.txt e outro.txt.';
  const resultado = resposta + '\nProva: {"acao":true,"arquivos":["tarefas-para-codex.txt","outro.txt","omitido.txt"]}';
  const localizar = (a: string) => new Arquivos(data, () => data).doBot(bot.nome, a);
  const provas = [{ nome: 'painel_ver' }, { nome: 'parar', bots: ['radar'] }];
  const dados: string[] = [];
  const conferir = () => conferirAcao(async p => { dados.push(p); return '{"falsa":false}'; },
    resposta, { resultado, ferramentas: [{ nome: 'Write', alvo: 'outro.txt', erro: true }], arquivosEscritos: [] }, provas, localizar);
  assert.equal(await conferir(), null);
  assert.ok(dados[0]!.includes('"arquivo":"tarefas-para-codex.txt","existe":true'));
  assert.ok(dados[0]!.includes('"arquivo":"outro.txt","existe":false'));
  assert.ok(!dados[0]!.includes('omitido.txt'));
  assert.ok(dados[0]!.includes('"bots":["radar"]'));
  unlinkSync(caminho);
  assert.equal(await conferir(), null);
  assert.ok(dados[1]!.includes('"arquivo":"tarefas-para-codex.txt","existe":false'));
});

test('a pausa alcança a fila, a espera e o garimpo do bot escolhido', async () => {
  const parados: string[] = [];
  const fila = [{ autor: 'radar', id: 'fila' }, { autor: 'produto', id: 'fica' }];
  const c = new Conversas({ data: pasta(), time, store: {
    esperas: async () => [{ autor: 'radar', id: 'espera' }], emEstado: async () => fila,
    mudarMensagem: async (id: string) => { parados.push(id); return { id }; },
  }, eventos: { emitir() {} }, pararOutros: async (bots: string[]) => { parados.push(...bots); return ['garimpo']; } } as any);
  const antes = Date.now();
  assert.match(await c.pararOutros('dr-night', ['radar']), /garimpo/);
  assert.deepEqual(parados, ['espera', 'fila', 'radar']);
  c.retomarBots(['radar']);
  assert.equal(c.podeSeguir('radar', antes), false);
  assert.ok(c.podeSeguir('radar', Date.now() + 1));
});

test('entrega não instala quando o teste falha depois do fim da conversa', async () => {
  const fim = Promise.withResolvers<any>();
  const avisos: any[] = [];
  let instalou = false;
  const { usar, s } = await porta(false, { melhorias: { impede: () => false, conferir: () => fim.promise, porNoLugar: () => { instalou = true; } }, avisar: async (a: any) => { avisos.push(a); } });
  const r = await usar('codigo_entregar', { id: '123', resumo: 'Ajustar a voz', motivo: 'travava' });
  assert.match(r.content[0].text, /em andamento/i);
  s.fechar();
  fim.resolve({ ok: false, problemas: ['falha na voz'] });
  await new Promise(ok => setImmediate(ok));
  assert.equal(instalou, false);
  assert.match(avisos[0].texto, /falha na voz/);
});

for (const voz of [false, true]) test('resposta final da ' + (voz ? 'voz' : 'conversa') + ' mantém o texto mesmo sem juiz', async () => {
  const mensagens: any[] = [];
  const store = {
    canal: async () => ({ tipo: 'direto', id: 'bot:dr-night', bots: [bot.nome] }),
    criarMensagem: async (m: any) => {
      const em = new Date().toISOString();
      const nova = { id: String(mensagens.length), seq: mensagens.length, estado: 'feita', anexos: [], criadoEm: em, mudouEm: em, ...m };
      mensagens.push(nova);
      return nova;
    },
    mensagens: async () => [...mensagens],
    emEstado: async (estado: string) => mensagens.filter(m => m.estado === estado),
    pegarDaFila: async (id: string) => { mensagens[Number(id)].estado = 'trabalhando'; return true; },
    mensagem: async (id: string) => mensagens[Number(id)],
    mudarMensagem: async (id: string, dados: any) => Object.assign(mensagens[Number(id)], dados),
    esperas: async () => [],
  };
  let chamadas = 0;
  let contexto = '';
  const data = pasta();
  const c = new Conversas({ store, data, juntarMs: 0, eventos: { emitir() {} },
    arquivoDoBot: (_b: string, arquivo: string) => new Arquivos(data, () => data).doBot(bot.nome, arquivo),
    situacao: () => 'Radar: pesquisando receitas. Obras: 2.',
    time: { ...time, executar: async (_b: string, _p: string, _a: unknown, _d: unknown, _e: unknown, op: any) => {
      contexto = op.contexto;
      chamadas++;
      const { usar, s } = await porta(voz, { pastaDoBot: () => data, arquivos: new Arquivos(data, () => data),
        comprovante: (b: string, nome: string, a: any) => c.comprovante(b, nome, a.arquivo),
        comando: { pedidoDele: () => 'Joel pediu', falando: () => true, painel: { ver: () => 'sem tarefas' } },
      });
      if (chamadas === 1) await usar('arquivo_escrever', { arquivo: 'tarefas.txt', texto: 'Voz' });
      else await usar('painel_ver', {});
      s.fechar();
      const resultado = chamadas === 3 ? 'O histórico fica salvo.' : 'Juntei tudo em tarefas.txt.';
      return { raiz: { tarefa: {}, status: 'pronto', filhos: [], recusados: [], resultado,
        rodada: { rodada: { estado: 'terminou' }, conferencia: {}, transcricao: { resultado, ferramentas: [], arquivosEscritos: [] } } } };
    } },
  } as any);
  const pedir = async () => {
    const m = await c.dizer('bot:dr-night', VOCE, 'E as tarefas?', voz ? { voz } : { digitou: true });
    return (await c.vez(bot.nome, m)).texto;
  };
  assert.equal(await pedir(), 'Juntei tudo em tarefas.txt.');
  assert.match(contexto, /Radar: pesquisando receitas/);
  assert.match(contexto, /histórico/);
  assert.equal(await pedir(), 'Juntei tudo em tarefas.txt.');
  assert.equal(await pedir(), 'O histórico fica salvo.');
  assert.equal(chamadas, 3);
  c.parar();
});

test('só a retomada do dono libera o trabalho, inclusive na própria voz', async () => {
  const c = ligacao({}).conversas;
  let pedido = 'Pause o dr-night.';
  const { usar } = await porta(true, {
    conferirAcao: async (consulta: string) => JSON.stringify({ autorizou: consulta.includes('Retome o dr-night.') }),
    comando: { pedidoDele: () => pedido, falando: () => true, parar: (b: string, l: string[]) => c.pararOutros(b, l) },
    pausado: (b: string) => c.pausado(b), retomar: (l: string[]) => c.retomarBots(l),
  });
  const bots = [bot.nome];
  await usar('parar', { bots });
  assert.ok(c.pausado(bot.nome));
  const dados = { arquivo: 'nova.txt', texto: 'tarefa' };
  assert.ok((await usar('arquivo_escrever', dados)).isError);
  assert.ok((await usar('retomar', { bots })).isError);
  assert.ok(c.pausado(bot.nome));
  pedido = 'Retome o dr-night.';
  assert.ok(!(await usar('retomar', { bots })).isError);
  assert.ok(!c.pausado(bot.nome));
  assert.ok(!(await usar('arquivo_escrever', dados)).isError);
});

test('uma pausa já gravada vence até se a leitura final mantiver a tarefa', async () => {
  const c = ligacao({ manter: [1, 2, 3] });
  await c.conversas.pararOutros('dr-night', ['produto']);
  assert.deepEqual(await c.fim(), []);
  assert.deepEqual(c.feitos, []);
});

test('pausar durante a entrega impede instalar mesmo com testes verdes', async () => {
  const fim = Promise.withResolvers<any>();
  const avisos: any[] = [];
  let instalou = false;
  const { usar, p } = await porta(false, {
    melhorias: { impede: () => false, conferir: () => fim.promise, porNoLugar: () => { instalou = true; } },
    avisar: async (a: any) => { avisos.push(a); },
  });
  await usar('codigo_entregar', { id: '456', resumo: 'Voz', motivo: 'demora' });
  assert.deepEqual(p.pararCodigo([bot.nome]), ['cópia 456']);
  fim.resolve({ ok: true, atencao: [], testes: '4 testes' });
  await new Promise(ok => setImmediate(ok));
  assert.equal(instalou, false);
  assert.match(avisos[0].texto, /Parei/);
});
