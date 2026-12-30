import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as esperar } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';
import { idDoPedido, lerPedidos } from '../src/bots/mensagens.ts';
import { Orquestra } from '../src/bots/orquestra.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { BotRunner } from '../src/bots/runner.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';
import { anotarPasso, semDetalhesDaAjuda } from '../src/casa/ajudantes.ts';
import { Conversas } from '../src/casa/conversas.ts';
import { Eventos, type Ajuda } from '../src/casa/eventos.ts';
import { CasaStore } from '../src/casa/store.ts';

const bloco = (...itens: object[]) => '```night_mandar\n' + JSON.stringify(itens) + '\n```';
const item = (item: object) => JSON.stringify({ type: 'item.completed', item });
const resposta = (text: string) => item({ type: 'agent_message', text });
function temporaria(t: TestContext) {
  const pasta = mkdtempSync(join(tmpdir(), 'ajudantes-'));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  return pasta;
}

test('equivalências, duplicatas e recusas não transformam leitura em escrita', () => {
  const chefe = carregarBots('bots').bots.get('dr-night')!;
  const parte = { para: 'marketing', objetivo: 'Página' };
  const ler = (...l: object[]) => lerPedidos(bloco(...l), chefe, () => true);
  const { pedidos, recusados } = ler(parte, { ...parte, papel: 'fazer' }, { ...parte, papel: 'testar' },
    { ...parte, papel: 'revisar' }, { ...parte, papel: 'outro' }, { ...parte, papel: 'fazer', tipo: 'pesquisa' });
  assert.equal(pedidos.length, 3);
  assert.equal(recusados.length, 2);
  assert.match(recusados[0]!, /papel desconhecido/);
  const ids = pedidos.map(p => idDoPedido('pai', chefe.nome, p));
  assert.equal(new Set(ids).size, 3);
  const antiga = { objetivo: 'Fontes', tipo: 'pesquisa' }, nova = { objetivo: 'Fontes', papel: 'pesquisar' };
  assert.deepEqual(ler(antiga), ler(nova));
  assert.equal(ler(antiga, nova).pedidos.length, 1);
  assert.equal(ler(nova).pedidos[0]!.para, chefe.nome);
});

for (const motor of ['codex', 'claude'] as const) test(`revisão no ${motor} recebe os arquivos, sem escrita nem delegação, inclusive na retomada`, async t => {
  const pasta = temporaria(t);
  const registro = carregarBots('bots');
  for (const b of registro.bots.values()) b.skills = [];
  Object.assign(registro.bots.get('marketing')!, { motor, auto: false, autonomia: 'rascunho', web: true });
  const store = new MemoriaBotStore();
  const revisoes: string[][] = [], portas: string[] = [];
  const runner = new BotRunner({ registro, store, pastaTrabalho: pasta, pastaSkills: [], juiz: () => null, maxVoltas: 0,
    claudeBin: 'claude', codexBin: 'codex', mcpConfig: 'nao-usar',
    casa: { porta: async b => { portas.push(b.nome); return null; } },
    executar: async cmd => {
      const pedido = cmd.bin === 'claude' ? cmd.args[1]! : cmd.args.at(-1)!;
      let stdout: string;
      if (pedido.includes('Respostas dos bots')) stdout = resposta('Recebi a revisão.');
      else if (pedido.includes('Revise a página')) {
        revisoes.push(cmd.args);
        const result = 'Status: bloqueado\nResultado: Falta um título.\nProva: pagina.md, linha 1\n' +
          bloco({ papel: 'pesquisar', objetivo: 'Abrir mais uma frente' }, { para: 'design', objetivo: 'Altere' });
        stdout = cmd.bin === 'claude' ? JSON.stringify({ type: 'result', subtype: 'success', result }) : resposta(result);
      } else {
        const p = { para: 'marketing', objetivo: 'Revise a página', papel: 'revisar' };
        stdout = item({ type: 'file_change', changes: [{ path: 'pagina.md' }] }) + '\n' + resposta(bloco(p, p));
      }
      return { code: 0, stdout, stderr: '', morto: false };
    },
  });
  const time = new Orquestra(runner, store, { esperaMs: 5 });
  const { raiz } = await time.executar('dr-night', 'Prepare o material', undefined, undefined, undefined, { modo: 'conversa' });
  assert.equal(raiz.filhos.length, 1);
  const filho = raiz.filhos[0]!;
  assert.equal(filho.filhos.length, 0);
  assert.equal(filho.recusados.length, 2);
  assert.equal(revisoes.length, 1);
  const volta = await time.comecar(filho.tarefa.id);
  await volta.depois;
  assert.equal(revisoes.length, 2);
  assert.ok(!portas.includes('marketing'));
  for (const args of revisoes) {
    assert.match(args.join(' '), /pagina\.md/);
    assert.match(args.join(' '), /arquivo, trecho/);
    assert.ok(!args.includes('nao-usar'));
    if (motor === 'claude') {
      assert.ok(args.includes('--strict-mcp-config'));
      const tools = args[args.indexOf('--tools') + 1]!;
      assert.match(tools, /Read/);
      assert.doesNotMatch(tools, /Bash|Write|Edit|Agent/);
    } else assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only');
  }
});

test('a segunda parte já conta enquanto espera pelo mesmo bot e pode ser parada sozinha', async t => {
  const pasta = temporaria(t), store = new MemoriaBotStore(), registro = carregarBots('bots');
  for (const b of registro.bots.values()) b.skills = [];
  const pedidos = ['revisar', 'testar'].map(papel => ({ para: 'marketing', objetivo: 'Página', papel }));
  const fila: string[] = [], concluidas: string[] = [];
  let executou = 0;
  const runner = new BotRunner({ registro, store, pastaTrabalho: pasta, pastaSkills: [], juiz: () => null, maxVoltas: 0,
    claudeBin: 'claude', codexBin: 'codex',
    executar: async cmd => {
      const pedido = cmd.args.at(-1)!;
      let texto = bloco(...pedidos);
      if (pedido.includes('Respostas dos bots')) texto = 'Recebi.';
      else if (pedido.includes('Objetivo: Página')) {
        executou++;
        assert.equal(fila.length, 1);
        time.pararFrente('marketing', fila[0]!);
        texto = 'Status: pronto\nResultado: Conferi.\nProva: li.';
      }
      return { code: 0, stdout: resposta(texto), stderr: '', morto: false };
    },
  });
  const time = new Orquestra(runner, store);
  await time.executar('dr-night', 'Confira', undefined, undefined, undefined, {
    modo: 'conversa', aoPassar: a => {
      if (a.fim) concluidas.push(a.papel + ' ' + a.fim.status);
      else if (a.fila) fila.push(a.id);
    },
  });
  assert.equal(executou, 1);
  assert.deepEqual(concluidas, ['revisar pronto', 'testar bloqueado']);
});

test('passos conservam a ordem, descartam argumentos privados e repetição seguida', () => {
  const a: Ajuda = { id: 'a', de: 'um', bot: 'dois', estado: 'trabalhando', objetivo: 'teste', desde: new Date().toISOString() };
  for (let i = 0; i < 41; i++) {
    assert.ok(anotarPasso(a, 'Read: pasta/' + i + '.md'));
    assert.ok(!anotarPasso(a, 'Read: pasta/' + i + '.md'));
  }
  for (const f of ['mcp:night/painel_ver: {"senha":"segredo"}', 'Bash: echo segredo', 'WebFetch: https://site.test/p?token=segredo', 'Read: sk-abcdefghijsegredo']) anotarPasso(a, f);
  assert.equal(a.passos?.length, 40);
  assert.equal(a.passos?.[0], 'Read: 5.md');
  assert.equal(a.passos?.at(-2), 'WebFetch: site.test');
  assert.doesNotMatch(JSON.stringify(a), /segredo/);
});

test('chat salva os passos em lote, deixa a lista leve e recupera a entrega inteira ao abrir', { timeout: 60000 }, async t => {
  const pasta = mkdtempSync(join(tmpdir(), 'ajudantes-chat-'));
  const store = await CasaStore.open('pglite:' + join(pasta, 'casa_test'));
  const registro = carregarBots('bots');
  for (const b of registro.bots.values()) b.skills = [];
  const eventos = new Eventos(), avisos: string[] = [];
  eventos.ouvir((e, dados) => { if (e.tipo === 'vivo' && e.frente) avisos.push(dados()); });
  const liberar = Promise.withResolvers<void>();
  const bots = new MemoriaBotStore();
  const runner = new BotRunner({ registro, store: bots, pastaTrabalho: pasta, pastaSkills: [], juiz: () => null, maxVoltas: 0,
    claudeBin: 'claude', codexBin: 'codex', casa: { aoMudar: v => c.aoVivo(v) },
    executar: async cmd => {
      const pedido = cmd.args.at(-1)!;
      let text = 'Conclusão';
      if (pedido === 'Procure fontes') {
        await liberar.promise;
        text = 'Status: pronto\nResultado: ' + 'dados '.repeat(130) + '\n\n**Fim da entrega**\nProva: site.test';
      } else if (!pedido.includes('Respostas dos bots')) text = bloco({ papel: 'pesquisar', objetivo: 'Procure fontes' });
      return { code: 0, stdout: resposta(text), stderr: '', morto: false };
    },
  });
  const time = new Orquestra(runner, bots, { esperaMs: 5 });
  const c = new Conversas({ store, time, eventos, juntarMs: 0 });
  t.after(async () => { liberar.resolve(); c.parar(); time.pararTudo(); await store.close(); });
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const canal = 'ajuda';
  await store.garantirCanal({ id: canal, tipo: 'direto', nome: canal, bots: ['dr-night'] });
  const m = await c.vez('dr-night', await c.dizer(canal, 'voce', 'Pergunta', { digitou: true }));
  while (!time.aoVivo().some(v => v.pedido === 'Procure fontes')) await esperar(10);
  const v = time.aoVivo().find(x => x.pedido === 'Procure fontes')!;
  const gravacoes = t.mock.method(store, 'mudarMensagem');
  for (let i = 0; i < 48; i++) c.aoVivo({ ...v, ferramenta: 'WebFetch: https://fonte' + i + '.test/?token=segredo' });
  const atual = await c.ajudante(m.id, v.tarefaId);
  assert.equal(atual?.papel, 'pesquisar');
  assert.equal(atual?.passos?.length, 40);
  assert.equal(avisos.length, 48);
  assert.doesNotMatch(avisos.join(''), /"passos"|segredo/);
  assert.equal(gravacoes.mock.callCount(), 0);
  for (let i = 0; i < 100 && !gravacoes.mock.callCount(); i++) await esperar(50);
  assert.equal(gravacoes.mock.callCount(), 1);
  const parcial = (await store.mensagem(m.id))!.meta.ajuda as Ajuda[];
  assert.equal(parcial[0]?.passos?.length, 40);
  c.aoVivo({ ...v, ferramenta: 'WebFetch: https://ultima.test' });
  liberar.resolve();
  while ((await store.mensagem(m.id))?.meta.ajudaPendente) await esperar(10);
  const final = await c.ajudante(m.id, v.tarefaId);
  assert.equal(final?.estado, 'feito');
  assert.ok(final?.fim);
  assert.deepEqual(final?.passos, atual?.passos);
  assert.equal(final?.passos?.at(-1), 'WebFetch: ultima.test');
  assert.match(final?.texto ?? '', /\*\*Fim da entrega\*\*/);
  const curta = semDetalhesDaAjuda((await store.mensagem(m.id))!);
  assert.doesNotMatch(JSON.stringify(curta.meta.ajuda), /"passos"|Fim da entrega/);
  const antes = await store.criarMensagem({ canal, autor: 'dr-night', texto: '', estado: 'feita', meta: { ajuda: parcial, ajudaPendente: true } });
  const reaberta = new Conversas({ store, time, eventos });
  await reaberta.abrir();
  const interrompida = await reaberta.ajudante(antes.id, v.tarefaId);
  reaberta.parar();
  assert.equal(interrompida?.estado, 'parou');
  assert.deepEqual(interrompida?.passos, parcial[0]?.passos);
});

test('o cartão busca só ao abrir, mantém a leitura e encerra só a tarefa escolhida', async () => {
  const fonte = readFileSync('src/app/tela/ajudantes.js', 'utf8').replace(/^import .*$/gm, '').replaceAll('export ', '');
  const elementos: any[] = [], pedidos: object[] = [];
  const doc = { activeElement: null as any };
  const h = (tag: string, props: any, ...filhos: any[]) => {
    if (typeof props === 'string' || props?.tag) { filhos.unshift(props); props = {}; }
    const e = { tag, ...props, filhos, setAttribute(k: string, v: string) { this[k] = v; }, focus() { doc.activeElement = this; } };
    elementos.push(e);
    return e;
  };
  const a = { id: 'um', bot: 'arte', estado: 'trabalhando', objetivo: 'Examinar', papel: 'revisar', totalPassos: 1 };
  const m = { id: 'm', meta: { ajuda: [a, { ...a, id: 'dois', estado: 'parou' }] } };
  const app = { resumo: { pessoa: '' }, bot: String };
  let leituras = 0;
  const tela = runInNewContext(fonte + '\n({ ...criarAjudantes(app, String), juntarAtualizacao })', {
    app, h, document: doc, CSS: { escape: String }, semTraduzir: (fn: Function) => fn(),
    icone: String, avatar: String, duracao: String, hora: String, nomeDe: String, traduzir: String,
    markdown: (texto: string) => h('md', {}, texto),
    acao: (_: string, nome: string, fn: Function) => h('parar', { nome, fn }),
    fazer: (acao: string, dados: object) => pedidos.push({ acao, ...dados }),
    ler: async () => { leituras++; return { ...a, passos: ['Read'], texto: a.estado === 'feito' ? '**entrega**' : '' }; },
    trocar: (e: any, filhos: any[]) => { e.filhos = filhos; },
  });
  const achar = (tag: string) => elementos.find(e => e.tag === tag);
  tela.cartao(m);
  assert.equal(leituras, 0);
  assert.equal(achar('progress').value, 1);
  assert.equal(achar('progress').max, 2);
  const botao = achar('button.aj-abrir');
  botao.onclick();
  await esperar(0);
  assert.equal(leituras, 1);
  achar('parar').fn();
  assert.deepEqual(pedidos, [{ acao: 'bot-parar', bot: 'arte', tarefa: 'um' }]);

  const linha = { dataset: { ajudante: a.id }, querySelectorAll: () => [achar('button.aj-abrir')] };
  botao.closest = () => linha;
  botao.focus();
  const rola = { scrollTop: 120 };
  const restaurar = tela.guardarLeitura({ contains: () => true, querySelector: () => linha }, rola);
  elementos.length = 0;
  const evento = { frente: a.id, ajuda: [{ ...a, ferramenta: 'WebFetch', totalPassos: 2 }] };
  const vivo = tela.juntarAtualizacao({ ajuda: m.meta.ajuda, rascunho: 'Escrevendo' }, evento);
  assert.equal(vivo.rascunho, 'Escrevendo');
  assert.equal(vivo.ajuda.length, 2);
  tela.cartao(m, vivo);
  rola.scrollTop = 500;
  restaurar();
  assert.equal(rola.scrollTop, 120);
  assert.equal(doc.activeElement, achar('button.aj-abrir'));
  assert.equal(doc.activeElement['aria-expanded'], 'true');
  assert.equal(elementos.filter(e => e.tag === 'li').length, 2);
  assert.equal(leituras, 1);
  elementos.length = 0;
  a.estado = 'feito';
  tela.cartao(m);
  await esperar(0);
  assert.equal(achar('progress').value, 2);
  assert.equal(achar('md').filhos[0], '**entrega**');
  assert.equal(achar('parar'), undefined);
  elementos.length = 0;
  tela.cartao({ id: 'antiga', meta: { filhos: [{ bot: 'arte', status: 'pronto', texto: 'Entrega antiga' }] } });
  achar('button.aj-abrir').onclick();
  assert.equal(achar('md').filhos[0], 'Entrega antiga');
  elementos.length = 0;
  tela.cartao({ id: 'nativa', meta: { ajuda: [{ ...a, id: 'tres', estado: 'trabalhando', nomeNativo: 'Conferir preços', papel: undefined, desde: '16:04' }] } });
  assert.equal(achar('parar'), undefined);
  assert.equal(achar('span.aj-nome').filhos[0].filhos[0], 'Conferir preços');
  assert.equal(achar('span.aj-nome').filhos[1], null, 'sem papel inventado');
  achar('button.aj-abrir').onclick();
  await esperar(0);
  assert.match(JSON.stringify(achar('p.sub')), /Começou às 16:04/);
  app.resumo.pessoa = 'convidado';
  assert.equal(tela.cartao(m), null);
});
