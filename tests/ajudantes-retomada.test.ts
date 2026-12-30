import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { Capacidade, capacidade } from '../src/bots/capacidade.ts';
import { idDoPedido } from '../src/bots/mensagens.ts';
import { Orquestra } from '../src/bots/orquestra.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { BotRunner, type Comando } from '../src/bots/runner.ts';
import { MemoriaBotStore, PgBotStore } from '../src/bots/store.ts';

function temporaria(t: TestContext) {
  const pasta = mkdtempSync(join(tmpdir(), 'retomada-'));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  return pasta;
}

test('uma falha ao inserir a mensagem desfaz a tarefa, e repetir um pedido não troca seu papel', { timeout: 120_000 }, async t => {
  const store = await PgBotStore.open('pglite:' + join(temporaria(t), 'banco'));
  try {
    const pedido = { de: 'chefe', corpo: { papel: 'revisar' } };
    const tarefa = { id: 'parte', dono: 'marketing', titulo: 'Confira', pedido };
    await store.criarMensagem({ id: 'ocupado', tarefaId: null, para: tarefa.dono, ...pedido });
    await assert.rejects(store.criarTarefa({ ...tarefa, id: 'ocupado' }), /bots_mensagens/);
    assert.equal(await store.tarefa('ocupado'), null);
    assert.ok((await store.criarTarefa(tarefa)).criada);
    assert.equal((await store.criarTarefa({ ...tarefa, pedido: { ...pedido, corpo: {} } })).criada, false);
    assert.deepEqual((await store.mensagens({ tarefaId: tarefa.id })).map(m => m.corpo), [pedido.corpo]);
  } finally { await store.close(); }
});

const bloco = (...pedidos: object[]) => '```night_mandar\n' + JSON.stringify(pedidos) + '\n```';
const pronto = 'Status: pronto\nResultado: Conferi.\nProva: dados';
const grafico = '```grafico\n{"tipo":"linha","categorias":["A","B","C"],"series":[{"nome":"Total","valores":[1,2,3]}]}\n```';

function equipe(pasta: string, responder: (pedido: string, cmd: Comando, sinal: AbortSignal) => string | Promise<string>, motor: 'codex' | 'claude' = 'codex') {
  const registro = carregarBots('bots'), store = new MemoriaBotStore();
  for (const b of registro.bots.values()) b.skills = [];
  Object.assign(registro.bots.get('marketing')!, { motor, auto: false, autonomia: 'rascunho', semTerminal: false, web: true, podeFalarCom: ['design'] });
  const runner = new BotRunner({ registro, store, pastaTrabalho: pasta, pastaSkills: [], juiz: () => null, maxVoltas: 0,
    claudeBin: 'claude', codexBin: 'codex', mcpConfig: 'fora',
    executar: async (cmd, sinal) => {
      const claude = cmd.bin === 'claude';
      const pedido = claude ? cmd.args[1]! : cmd.args.at(-1)!;
      const text = await responder(pedido.replace(/^Pedido do Joel:\n/, ''), cmd, sinal);
      const stdout = JSON.stringify(claude ? { type: 'result', subtype: 'success', result: text }
        : { type: 'item.completed', item: { type: 'agent_message', text } });
      return { code: 0, stdout, stderr: '', morto: sinal.aborted };
    },
  });
  return { time: new Orquestra(runner, store), store };
}

for (const motor of ['codex', 'claude'] as const) for (const papel of ['revisar', 'pesquisar']) {
  test(`${motor} só lê ao ${papel}, inclusive ao recomeçar no quadro`, async t => {
    const pasta = temporaria(t), chamadas: Comando[] = [];
    const extra = join(pasta, 'anexos'), fora = join(pasta, 'outra');
    const parte = { para: 'marketing', objetivo: 'Confira os dados', arquivos: ['dados.md', join(extra, 'a.csv'), join(fora, 'b.csv')] };
    const { time } = equipe(pasta, (pedido, cmd) => {
      if (pedido.includes('Respostas dos bots')) return 'Recebi.';
      if (pedido === 'Delegue') return bloco({ ...parte, tipo: papel === 'revisar' ? 'opiniao' : 'pesquisa' }, { ...parte, papel });
      chamadas.push(cmd);
      return 'Status: bloqueado\nResultado: Faltam dados.\nProva: li\n' + bloco({ para: 'design', objetivo: 'Crie uma página' });
    }, motor);
    const { raiz } = await time.executar('dr-night', 'Delegue', undefined, undefined, undefined, { modo: 'conversa', pastas: [extra] });
    assert.equal(raiz.filhos.length, 1);
    const filho = raiz.filhos[0]!;
    assert.equal(filho.filhos.length, 0);
    assert.equal(filho.recusados.length, 1);
    await (await time.comecar(filho.tarefa.id)).depois;
    assert.equal(chamadas.length, 2);
    for (const { bin, args } of chamadas) {
      assert.equal(bin, motor);
      assert.ok(!args.includes('fora'));
      if (motor === 'codex') {
        assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only');
        assert.ok(args.includes('approval_policy="never"'));
        assert.ok(!args.includes('features.shell_tool=false'));
      } else {
        assert.equal(args[args.indexOf('--permission-mode') + 1], 'dontAsk');
        assert.doesNotMatch(args[args.indexOf('--tools') + 1]!, /Bash|Edit|Write|Agent/);
        if (papel === 'revisar') {
          assert.ok(args.includes('--add-dir') && args.includes(join(pasta, 'dr-night')) && args.includes(extra));
          assert.ok(!args.includes(fora));
        }
      }
    }
  });
}

test('o quadro não dá escrita a um pedido antigo sem mensagem nem a uma opinião sem papel', async t => {
  const modos: string[] = [];
  const { time, store } = equipe(temporaria(t), (_, cmd) => {
    modos.push(cmd.args[cmd.args.indexOf('--sandbox') + 1]!);
    return pronto;
  });
  for (const bot of time.botsCompletos()) await store.registrar(bot);
  const pai = 'pai', de = 'dr-night', para = 'marketing', objetivo = 'Confira';
  await store.criarTarefa({ id: pai, dono: de, titulo: objetivo });
  const comum = idDoPedido(pai, de, { para, objetivo });
  const semMensagem = idDoPedido(pai, de, { para, objetivo, papel: 'revisar' });
  for (const id of [semMensagem, 'a'.repeat(32), comum]) {
    await store.criarTarefa({ id, pai, dono: para, titulo: objetivo });
    if (id !== semMensagem) await store.criarMensagem({ id, tarefaId: id, de, para, corpo: { objetivo, arquivos: [] } });
    await (await time.comecar(id)).depois;
  }
  assert.deepEqual(modos, ['read-only', 'read-only', 'workspace-write']);
});

test('reaproveitar uma revisão devolve os parágrafos e o gráfico sem outra execução', async t => {
  const entrega = pronto + '\n\nSegundo parágrafo.\n' + grafico;
  const entregas: string[] = [];
  let execucoes = 0;
  const { time, store } = equipe(temporaria(t), pedido => {
    if (pedido.includes('Respostas dos bots')) return 'Recebi.';
    if (pedido === 'Delegue') return bloco({ para: 'marketing', papel: 'revisar', objetivo: 'Confira' });
    execucoes++;
    return entrega;
  });
  for (let i = 0; i < 2; i++) {
    await time.executar('dr-night', 'Delegue', undefined, undefined, undefined, {
      modo: 'conversa', tarefaId: 'conversa-0', aoPassar: a => { if (a.fim) entregas.push(a.fim.entrega!); },
    });
    if (!i) await store.moverTarefa('conversa-0', 'todo', 'joel');
  }
  assert.equal(execucoes, 1);
  assert.deepEqual(entregas, [entrega, entrega]);
});

test('parar quem espera cancela o filho ativo e o da fila, preservando o irmão', { timeout: 10_000 }, async t => {
  const vagas = new Capacidade(() => 8 * 1024 ** 3, 4, 8, () => 12);
  t.mock.method(capacidade, 'usar', vagas.usar.bind(vagas));
  const filho = Promise.withResolvers<AbortSignal>(), irmao = Promise.withResolvers<AbortSignal>();
  const liberar = Promise.withResolvers<void>();
  let id = '', rodouFila = false;
  const { time } = equipe(temporaria(t), async (pedido, _, sinal) => {
    if (pedido.includes('Respostas dos bots')) return pronto;
    if (pedido === 'Delegue') return bloco({ para: 'marketing', objetivo: 'Divida' }, { para: 'radar', objetivo: 'Em paralelo', papel: 'revisar' });
    if (pedido.includes('Objetivo: Divida')) return pronto + '\n' + bloco(
      { para: 'design', objetivo: 'Primeiro', papel: 'revisar' }, { para: 'design', objetivo: 'Na fila', papel: 'revisar' });
    if (pedido.includes('Objetivo: Na fila')) rodouFila = true;
    else if (pedido.includes('Objetivo: Primeiro')) filho.resolve(sinal);
    else irmao.resolve(sinal);
    await liberar.promise;
    return pronto;
  });
  t.after(() => { liberar.resolve(); time.pararTudo(); });
  const resultado = time.executar('dr-night', 'Delegue', undefined, undefined, undefined, {
    modo: 'conversa', aoPassar: a => { if (a.para === 'marketing') id = a.id; },
  });
  const [um, outro] = await Promise.all([filho.promise, irmao.promise]);
  time.pararFrente('marketing', id);
  assert.ok(um.aborted);
  assert.ok(!outro.aborted);
  liberar.resolve();
  const { raiz } = await resultado;
  assert.equal(rodouFila, false);
  assert.deepEqual(raiz.filhos.map(f => f.status), ['bloqueado', 'pronto']);
});

test('a lista remontada devolve o foco ao mesmo gráfico ou botão e as setas seguem do ponto lido', async () => {
  let foco: Elemento;
  class Elemento {
    tag: string;
    filhos: Elemento[] = [];
    dataset: Record<string, string> = {};
    attrs: Record<string, string> = {};
    tabIndex = -1;
    style = { setProperty() {} };
    classList = { add() {}, remove() {} };
    pai?: Elemento;
    onkeydown?: (e: { key: string; preventDefault(): void }) => void;
    constructor(tag: string) { this.tag = tag; }
    addEventListener() {}
    setAttribute(k: string, v: string) {
      if (k === 'data-leitura') this.dataset.leitura = v;
      this.attrs[k] = String(v);
    }
    append(...itens: Elemento[]) {
      for (const el of itens) if (el instanceof Elemento) { el.pai = this; this.filhos.push(el); }
    }
    replaceChildren(...itens: Elemento[]) { this.filhos = []; this.append(...itens); }
    focus() { foco = this; }
    closest(seletor: string): Elemento | undefined {
      return seletor === '[data-leitura]' && this.dataset.leitura ? this : this.pai?.closest(seletor);
    }
    todos(): Elemento[] { return [this, ...this.filhos.flatMap(e => e.todos())]; }
    querySelectorAll(s: string) {
      return this.todos().filter(e => e.tag === 'button' ? s.includes('button') : e.tabIndex === 0 && s.includes('[tabindex'));
    }
    querySelector(s: string) { return this.todos().find(e => e.dataset.leitura && s === `[data-leitura="${e.dataset.leitura}"]`); }
    contains(el: Elemento) { return this.todos().includes(el); }
  }
  Object.assign(globalThis, { Node: Elemento, CSS: { escape: String }, localStorage: { getItem: () => 'pt' },
    document: { get activeElement() { return foco; }, querySelector: () => ({ content: '' }),
      createElement: (tag: string) => new Elemento(tag), createElementNS: (_: string, tag: string) => new Elemento(tag) } });
  // @ts-expect-error A tela é JS puro.
  const { markdown } = await import('../src/app/tela/nucleo.js');
  // @ts-expect-error A tela é JS puro.
  const { guardarLeitura } = await import('../src/app/tela/ajudantes.js');
  const lista = new Elemento('div'), rola = { scrollTop: 120 };
  const montar = () => {
    lista.replaceChildren(markdown(grafico, { id: 'outra' }), markdown(grafico + '\n' + grafico, { id: 'alvo' }));
    return lista.todos().filter(e => e.tag === 'figure').at(-1)!.querySelectorAll('button, [tabindex="0"]');
  };
  let alvos = montar();
  assert.equal(alvos.length, 4);
  const avancar = (e: Elemento) => e.onkeydown!({ key: 'ArrowRight', preventDefault() {} });
  avancar(alvos[0]!);
  for (let i = 0; i < alvos.length; i++) {
    alvos[i]!.focus();
    const restaurar = guardarLeitura(lista, rola);
    alvos = montar();
    rola.scrollTop = 500;
    restaurar();
    assert.equal(rola.scrollTop, 120);
    assert.equal(foco!, alvos[i]);
    if (!i) {
      avancar(foco!);
      assert.equal(foco!.attrs['aria-valuenow'], '3');
    }
  }
});
