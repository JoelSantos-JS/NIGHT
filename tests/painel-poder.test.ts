import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { nomeDoBot } from '../src/core/nome.ts';
import { regraDoFalante } from '../src/app/voz-bots.ts';
import { PainelDoLider, CATALOGO, EXCECOES_DO_PAINEL } from '../src/casa/painel-do-lider.ts';
import { rotasDoLider } from '../src/casa/http.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';
import { ficha, fim, montarCasa, usou } from './casa-ajuda.ts';

const montar = () => montarCasa(() => fim('Certo.'), [ficha('dr-night', { comanda: true }), ficha('chefe'), ficha('chefe-2')]);

test('nome de exibição separado do id, do título e das permissões, também no @ e na voz', async () => {
  const c = await montar();
  try {
    const p = new PainelDoLider(rotasDoLider(c.casa));
    const antes = c.casa.bot('chefe')!;
    const r = await p.fazer({ acao: 'bot-renomear', dados: { bot: 'chefe', nome: 'Doutor Pinguim' } });
    assert.match(r, /Doutor Pinguim/);
    assert.equal(c.casa.bot('chefe')!.hash, antes.hash);
    assert.equal(nomeDoBot('chefe'), 'Doutor Pinguim');
    assert.match(regraDoFalante({ nome: 'chefe', titulo: antes.titulo, voz: null, personalidade: null }), /Doutor Pinguim/);
    assert.equal((await c.ler('bot', { nome: 'chefe' })).ficha.nomeExibicao, 'Doutor Pinguim');
    assert.match((await c.casaDoBot.memorias!('chefe')).join(' '), /Doutor Pinguim/);
    await c.fazer('bot-renomear', { bot: 'dr-night', nome: 'Dra. Lua' });
    assert.match((await c.casaDoBot.memorias!('dr-night')).join(' '), /Dra\. Lua/);
    await c.casa.falarNaCall('bot:chefe', 'Como você se chama?', ['chefe'], () => {}, {
      aberta: () => true, sinal: new AbortController().signal, presentes: () => ['chefe', 'dr-night'], mexer: async () => '',
    });
    const pedido = c.chamadas.at(-1)!.pedido;
    assert.match(pedido, /Seu nome agora é Doutor Pinguim/);
    assert.match(pedido, /Dra\. Lua \(id dr-night\)/);
    assert.equal(nomeDoBot('dr-night'), 'Dra. Lua');
    await assert.rejects(c.fazer('bot-renomear', { bot: 'chefe', nome: 'Dra. Lua' }));
    const grupo = await c.fazer('grupo-novo', { nome: 'Teste', bots: ['chefe-2', 'chefe'] });
    assert.deepEqual((await c.fazer('enviar', { canal: grupo.id, texto: '@Doutor Pinguim, oi' })).quem, ['chefe']);
    await c.ate(async () => (await c.casa.store.mensagens(grupo.id, {})).some(m => m.autor === 'chefe' && m.estado === 'feita'));
  } finally { await c.fechar(); }
});

test('exclusão com um sim, inclusive arquivado, preserva os outros e não herda dados ao recriar', async () => {
  const c = await montar();
  const { casa } = c;
  try {
    const p = new PainelDoLider(rotasDoLider(casa));
    const bot = 'chefe';
    const pasta = join(c.data, 'bots', bot);
    mkdirSync(pasta, { recursive: true });
    writeFileSync(join(pasta, 'privado.txt'), 'privado');
    await c.fazer('memoria-por', { bot, texto: 'particular' });
    await c.fazer('tarefa-nova', { titulo: 'História', dono: bot });
    await c.fazer('regra-por', { bot, texto: 'uma regra' });
    const grupo = await c.fazer('grupo-novo', { nome: 'Ligação', bots: [bot, 'chefe-2'] });
    await casa.store.criarMensagem({ canal: grupo.id, autor: bot, texto: 'particular', meta: { fala: true } });
    await casa.store.criarMensagem({ canal: grupo.id, autor: 'chefe-2', texto: 'mantenha' });
    await casa.store.criarMensagem({ canal: 'bot:chefe', autor: 'voce', texto: 'minha fala', meta: { voz: true } });
    await casa.store.criarMensagem({ canal: 'bot:chefe', autor: bot, texto: 'apague', meta: { fala: true } });
    await casa.store.criarMensagem({ canal: 'bot:chefe', autor: 'chefe-2', texto: 'outra fala', meta: { fala: true } });
    await c.fazer('bot-guardar', { bot });
    let presentes = ['dr-night', bot];
    casa.ligacao = { aberta: () => presentes, mexer: async a => {
      if (a.acao === 'tirar') presentes = presentes.filter(b => !a.bots?.includes(b));
      return 'ok';
    } };
    const acao = { acao: 'bot-apagar', dados: { bot } };
    assert.equal(p.preparar(acao).trava, 'sim');
    await p.fazer(acao, async () => false);
    assert.ok(existsSync(pasta));
    let sims = 0;
    assert.match(await p.fazer(acao, async () => { sims++; return true; }), /Apaguei/);
    assert.equal(sims, 1);
    assert.deepEqual(presentes, ['dr-night']);
    assert.deepEqual(readdirSync(join(c.data, 'bots-guardados')), []);
    assert.ok(!existsSync(pasta));
    assert.equal(await casa.store.canal('bot:chefe'), null);
    assert.deepEqual((await casa.store.mensagens('grupo:voz:ligacoes')).map(m => m.texto), ['minha fala', 'outra fala']);
    assert.deepEqual((await casa.store.canal(grupo.id))!.bots, ['chefe-2']);
    assert.deepEqual((await casa.store.mensagens(grupo.id, {})).map(m => m.texto), ['mantenha']);
    assert.equal((await c.ler('tarefas')).tarefas.length, 0);
    await c.fazer('bot-salvar', { ficha: ficha(bot) });
    const fichaNova = await c.ler('bot', { nome: bot });
    assert.deepEqual(await c.ler('memorias', { bot }), []);
    assert.deepEqual(fichaNova.regras, []);
    await c.fazer('bot-apagar', { bot });
    assert.ok(!existsSync(join(c.pastaBots, bot)));
    assert.ok(casa.bot('chefe-2'));
  } finally { await c.fechar(); }
});

test('o líder pode exigir a coluna atual, sem fechar uma tarefa reaberta', async () => {
  const botStore = new MemoriaBotStore();
  botStore.bots.set('arte', { nome: 'arte', hash: '' });
  const { tarefa } = await botStore.criarTarefa({ titulo: 'Cartaz', dono: 'arte', estado: 'blocked' });
  const rotas = rotasDoLider({ o: { botStore }, eventos: { emitir() {} } } as any);
  const pedido = { acao: 'tarefa-mudar', dados: { id: tarefa.id, estadoEsperado: 'blocked', estado: 'done' } };
  const painel = new PainelDoLider(rotas);
  assert.deepEqual(painel.preparar(pedido).faltam, []);
  await painel.fazer(pedido);
  assert.equal((await botStore.tarefa(tarefa.id))?.estado, 'done');
  await rotas.fazer('tarefa-mudar', { id: tarefa.id, estado: 'todo' });
  await assert.rejects(rotas.fazer(pedido.acao, pedido.dados), { status: 409 });
  assert.equal((await botStore.tarefa(tarefa.id))?.estado, 'todo');
});

test('limites vêm do catálogo e cobrem também as ações fora dos switches e os botões', async () => {
  const p = new PainelDoLider({ ler: async () => null, fazer: async () => null });
  const lista = await p.ver({ oque: 'limites' });
  JSON.parse(lista);
  for (const e of CATALOGO.filter(e => e.trava)) {
    assert.ok(e.porque && lista.includes(e.porque) && lista.includes(e.nome), e.nome);
  }
  const ler = (arquivo: string) => readFileSync(join('src', arquivo), 'utf8');
  const api = ler('casa/http.ts');
  const server = ler('app/server.ts');
  const rotas = new Set<string>();
  const testar = (texto: string, re: RegExp) => { for (const m of texto.matchAll(re)) rotas.add(m[1]!); };
  testar(api.slice(api.indexOf('async function fazer('), api.indexOf('export function rotasDoLider')), /(?:case\s+|acao\s*===?\s*)['"]([^'"]+)['"]/g);
  testar(api.slice(api.indexOf("req.method !== 'POST'", api.indexOf('export async function rotaDaCasa'))), /oque\s*===?\s*['"]([^'"]+)['"]/g);
  testar(server, /['"](\/api\/[\w/-]*[\w-])['"]/g);
  for (const f of readdirSync('src/app/tela').filter(f => f.endsWith('.js'))) {
    testar(ler('app/tela/' + f), /\bfazer\(\s*['"]([\w-]+)['"]/g);
  }
  assert.ok(rotas.size > 100 && rotas.has('chrome') && rotas.has('anexo') && rotas.has('/api/decidir'));
  for (const rota of rotas) {
    const e = CATALOGO.find(x => x.tipo === 'fazer' && x.nome === rota);
    if (!e) assert.ok(EXCECOES_DO_PAINEL[rota]?.trim() && lista.includes('"' + rota + '"'), 'Falta ação ou justificativa para ' + rota);
  }
  for (const acao of ['bot-apagar', 'bot-apagar-historico']) assert.equal(p.preparar({ acao }).trava, 'sim', acao);
  // O dono quer controle total: o que se refaz na hora não pede cartão.
  for (const acao of ['memoria-tirar', 'licao-desfazer', 'regra-tirar', 'gatilho-tirar', 'vigia-tirar', 'prazo-tirar', 'painel-tirar', 'bot-voltar-versao', 'melhoria-desfazer']) {
    assert.equal(p.preparar({ acao }).trava, 'livre', acao);
  }
  assert.equal(p.preparar({ acao: 'idioma', dados: { idioma: 'en' } }).trava, 'livre');
  assert.equal(p.preparar({ acao: 'gatilho-novo', dados: { bot: 'chefe', tipo: 'bot', nome: 'novo', depoisDe: 'chefe-2', pedido: 'faça' } }).trava, 'livre');
});

test('após leitura externa só a mudança de poderes pede cartão', async () => {
  const avisos: string[] = [];
  let id = '';
  const bot = 'auxiliar';
  const c = await montarCasa(async ({ porta, sair }) => {
    sair(usou('WebSearch', { query: 'teste' }));
    await porta.usar('parar', { bots: [bot] });
    await porta.usar('retomar', { bots: [bot] });
    await porta.usar('painel_fazer', { acao: 'grupo-mudar', dados: { id, arquivado: true } });
    await porta.usar('painel_fazer', { acao: 'bot-renomear', dados: { bot, nome: 'Azul' } });
    const atual = c.casa.equipe.ficha(bot)!;
    await porta.usar('painel_fazer', { acao: 'bot-salvar', dados: { ficha: { ...atual, cor: '#123456', icone: '🌙' } } });
    await porta.usar('painel_fazer', { acao: 'bot-salvar', dados: { ficha: { ...atual, navegador: true } } });
    return fim('Pronto.');
  }, [ficha('dr-night', { comanda: true }), ficha(bot)]);
  try {
    id = (await c.fazer('grupo-novo', { nome: 'Arquivo', bots: [bot] })).id;
    await c.casa.falarNaCall('bot:dr-night', 'Organize o grupo e a equipe', ['dr-night'], () => {}, {
      aberta: () => true, sinal: new AbortController().signal, presentes: () => ['dr-night'], mexer: async () => '',
      anunciar: a => { avisos.push(a.aviso); void c.casa.aprovacoes.decidir(a.id, false); },
    });
    assert.equal(avisos.length, 1);
    assert.match(avisos[0]!, /bot-salvar/);
    assert.equal((await c.casa.store.canal(id))?.arquivado, true);
    assert.equal(c.casa.equipe.ficha(bot)?.cor, '#123456');
    assert.equal(c.casa.equipe.ficha(bot)?.navegador, false);
  } finally { await c.fechar(); }
});

test('um único sim pela ligação depois de ler conteúdo de fora', async () => {
  const avisos: string[] = [];
  let resultado = '';
  const c = await montarCasa(async ({ porta, sair }) => {
    sair(usou('WebSearch', { query: 'teste' }));
    resultado = (await porta.usar('painel_fazer', { acao: 'bot-apagar', dados: { bot: 'chefe' } })).texto;
    return fim('Pronto.');
  }, [ficha('dr-night', { comanda: true }), ficha('chefe')], {
    perguntar: async p => p.includes('"decisao"') ? '{"decisao":"sim"}' : '{}',
  });
  try {
    await c.casa.falarNaCall('bot:dr-night', 'Apague o chefe de vez.', ['dr-night'], () => {}, {
      aberta: () => true, sinal: new AbortController().signal, presentes: () => ['dr-night'], mexer: async () => '',
      anunciar: a => {
        avisos.push(a.aviso);
        if (a.decidir && avisos.length === 1) void a.decidir('sim');
        else void c.casa.aprovacoes.decidir(a.id, false);
      },
    });
    assert.equal(avisos.length, 1);
    assert.match(avisos[0]!, /chefe.*voz/);
    assert.match(resultado, /Apaguei/);
    assert.equal(c.casa.bot('chefe'), null);
  } finally { await c.fechar(); }
});

test('limpa histórico sem apagar o bot e conserva as respostas dos outros até nas cópias', async () => {
  const c = await montar();
  try {
    const { store } = c.casa;
    const bot = 'chefe';
    const ids = [];
    for (const nome of ['Grupo', 'Outro']) {
      const { id } = await c.fazer('grupo-novo', { nome, bots: [bot, 'chefe-2'] });
      ids.push(id);
      const m = await store.criarMensagem({ canal: id, autor: bot, texto: 'particular' });
      await store.criarMensagem({ canal: id, fio: m.id, autor: 'chefe-2', texto: 'preservar', meta: { filhos: [{ bot, texto: 'particular' }, { bot: 'outro', texto: 'bem' }] } });
    }
    await c.fazer('grupo-apagar', { ids: [ids[0]] });
    await store.criarMensagem({ canal: 'bot:chefe', autor: 'voce', texto: 'teste' });
    await c.fazer('memoria-por', { bot, texto: 'continuo' });
    await c.fazer('bot-apagar-historico', { bot });
    assert.equal((await store.mensagens('bot:chefe')).length, 0);
    assert.equal((await store.memorias(bot)).length, 1);
    assert.ok(c.casa.bot(bot));
    const [outra] = await store.mensagens(ids[1]);
    assert.equal(outra!.texto, 'preservar');
    assert.deepEqual(outra!.meta.filhos, [{ bot: 'outro', texto: 'bem' }]);
    const dir = join(c.data, 'grupos-apagados');
    const copia = readFileSync(join(dir, readdirSync(dir)[0]!), 'utf8');
    assert.ok(copia.includes('preservar') && !copia.includes('particular'));
    await assert.rejects(c.fazer('bot-apagar', { bot: '../chefe' }));
    assert.ok(c.casa.bot(bot));
  } finally { await c.fechar(); }
});
