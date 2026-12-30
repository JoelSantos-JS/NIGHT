import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { avisoDeLotacao, esquecerLotacao, livre, lotou } from '../src/agents/lotacao.ts';
import { semDormir, type Comando, type Executar } from '../src/bots/runner.ts';
import { PartesDaTarefa } from '../src/bots/quem-faz.ts';

beforeEach(esquecerLotacao);

const comando = { bin: 'codex', args: ['exec'], cwd: '.', env: {} } as unknown as Comando;
const AVISO = '{"type":"error","message":"Reconnecting... 1/5"}\n', ITEM = '{"type":"item.completed","item":{"type":"agent_message","text":"oi"}}\n';
/** Cada vez escreve o que mandarem. Sem item no fim, dorme até alguém parar. */
function codex(...vezes: string[][]) {
  let n = 0;
  const modelos: string[] = [];
  const executar: Executar = (cmd, sinal) => new Promise(ok => {
    modelos.push(cmd.args[2]!);
    const falas = vezes[Math.min(n++, vezes.length - 1)]!;
    for (const f of falas) cmd.aoSair?.(f);
    const fim = (morto: boolean) => ok({ code: morto ? null : 0, stdout: falas.join(''), stderr: '', morto });
    if (falas.at(-1) === ITEM) return fim(false);
    sinal.addEventListener('abort', () => fim(true), { once: true });
  });
  return { executar: semDormir(executar, 20), vezes: () => n, modelos };
}

test('lotado antes de fazer qualquer coisa: começa de novo', async () => {
  const c = codex([AVISO], [ITEM]);
  const r = await c.executar(comando, new AbortController().signal);
  assert.equal(r.stdout, ITEM);
  assert.equal(c.vezes(), 2);
});

test('na retomada, uma chamada cancelada não consome a entrega da parte', async () => {
  const partes = new PartesDaTarefa(new AbortController().signal);
  let vezes = 0;
  const chamar = () => partes.pedir('pagina', 'Faça a página', async () => ({ ok: true, texto: String(++vezes) }));
  const item = { type: 'mcp_tool_call', server: 'night', tool: 'parte_com', arguments: { tipo: 'pagina', pedido: 'Faça a página' } };
  await chamar();
  partes.registrar({ type: 'item.completed', item: { ...item, status: 'cancelled' } });
  const pedidos: string[] = [];
  const executar = semDormir(async (cmd, sinal) => {
    pedidos.push(cmd.args.at(-1)!);
    if (pedidos.length === 1) {
      cmd.aoSair!(AVISO);
      await new Promise(ok => sinal.addEventListener('abort', ok));
    }
    return { code: 0, stdout: '', stderr: '', morto: sinal.aborted };
  }, 10);
  await executar({ ...comando, args: ['exec', 'Faça a página'], recadoDaParte: () => partes.recado() }, partes.sinal);
  assert.match(pedidos[1]!, /tipo pagina, pedido "parte 1": Faça a página/);
  assert.equal((await chamar()).texto, '1');
  partes.registrar({ type: 'item.completed', item: { ...item, result: { content: [] } } });
  assert.equal(partes.recado(), '');
  assert.equal((await chamar()).texto, '2');
});

test('depois de agir não repete, e quem para o bot continua mandando', async () => {
  for (const falas of [[ITEM, AVISO, ''], [AVISO]]) {
    const c = codex(falas), parar = new AbortController();
    const r = c.executar(comando, parar.signal);
    if (falas[0] === ITEM) await new Promise(ok => setTimeout(ok, 60));
    parar.abort();
    assert.equal((await r).morto, true);
    assert.equal(c.vezes(), 1);
  }
});

test('trabalho que chega em dois pedaços também conta, e só o Codex pode recomeçar', async () => {
  for (const [args, falas] of [[['exec'], [ITEM.slice(0, 20), ITEM.slice(20), AVISO, '']], [['exec'], [AVISO + ITEM.slice(0, 25)]], [['-p'], [AVISO]]] as const) {
    const c = codex([...falas]), parar = new AbortController();
    const r = c.executar({ ...comando, args: [...args] }, parar.signal);
    await new Promise(ok => setTimeout(ok, 60));
    parar.abort();
    await r;
    assert.equal(c.vezes(), 1);
  }
});

test('modelo lotado: troca na hora, e os próximos pedidos já nascem no que está livre', async () => {
  const aviso = '{"type":"error","message":"Reconnecting... 1/5 (Selected model is at capacity. Please try a different model.)"}\n';
  const c = codex([aviso], [ITEM]), pedido = { ...comando, args: ['exec', '--model', 'gpt-6.2-sol'] };
  await c.executar(pedido, new AbortController().signal);
  await c.executar(pedido, new AbortController().signal);
  assert.deepEqual(c.modelos, ['gpt-6.2-sol', 'gpt-6.3-astra', 'gpt-6.3-astra']);
  assert.equal(pedido.args[2], 'gpt-6.2-sol');
});

test('quem continua lotado descansa cada vez mais, e um dia calmo zera a conta', t => {
  let agora = Date.now();
  t.mock.method(Date, 'now', () => agora);
  const descansou = (min: number) => {
    agora += min * 60_000 - 1;
    assert.equal(livre('gpt-6.2-sol'), 'gpt-6.3-astra');
    agora += 1;
    assert.equal(livre('gpt-6.2-sol'), 'gpt-6.2-sol');
  };
  for (const min of [3, 6, 12, 24, 24]) { lotou('gpt-6.2-sol'); lotou('gpt-6.2-sol'); descansou(min); }
  agora += 60 * 60_000;
  lotou('gpt-6.2-sol');
  descansou(3);
});

test('com todos lotados fica no pedido, e queda de rede não é lotação', () => {
  assert.equal(livre('gpt-6.2-sol'), 'gpt-6.2-sol');
  assert.equal(livre(), undefined);
  lotou();
  assert.equal(livre(), 'gpt-6.3-astra', 'vazio é o padrão da conta');
  assert.equal(livre('gpt-6.2-sol'), 'gpt-6.3-astra');
  lotou('gpt-6.3-astra');
  assert.equal(livre('gpt-6.2-sol'), 'gpt-6.2-sol');
  assert.ok(avisoDeLotacao({ codexErrorInfo: 'serverOverloaded' }));
  assert.ok(!avisoDeLotacao({ message: 'stream disconnected' }) && !avisoDeLotacao(undefined));
});

test('pedidos diferentes ao mesmo tempo são partes diferentes; a que se perdeu volta pelo número', async () => {
  const partes = new PartesDaTarefa(new AbortController().signal);
  const feitos: string[] = [];
  const pedir = (pedido: string) => partes.pedir('imagem', pedido, async () => { feitos.push(pedido); return { ok: true, texto: pedido }; });
  const duas = await Promise.all([pedir('capa'), pedir('foto do prato'), pedir('capa')]);
  assert.deepEqual(duas.map(r => r.texto), ['capa', 'foto do prato', 'capa']);
  assert.deepEqual(feitos, ['capa', 'foto do prato']);
  const entrega = (pedido: string) => partes.registrar({ type: 'item.completed', item: { type: 'mcp_tool_call', server: 'night', tool: 'parte_com', status: 'completed', arguments: { tipo: 'imagem', pedido } } });
  entrega('foto do prato');
  assert.match(partes.recado(), /tipo imagem, pedido "parte 1": capa/);
  assert.equal((await pedir('parte 1')).texto, 'capa');
  assert.equal((await pedir('outra arte')).texto, 'outra arte');
  entrega('parte 1'); entrega('outra arte');
  assert.equal(partes.recado(), '');
});

test('duas partes perdidas do mesmo tipo não trocam de resultado, e cada conta tem a sua pesquisa', async () => {
  const partes = new PartesDaTarefa(new AbortController().signal);
  const pedir = (tipo: 'imagem' | 'pesquisa', pedido: string, conta?: string) => partes.pedir(tipo, pedido, async () => ({ ok: true, texto: pedido + (conta ?? '') }), conta);
  await Promise.all([pedir('imagem', 'capa'), pedir('imagem', 'foto do produto')]);
  partes.recado();
  assert.equal((await pedir('imagem', 'imagem do pote de vidro')).texto, 'imagem do pote de vidro', 'pedido novo nunca recebe a entrega antiga');
  assert.equal((await pedir('imagem', 'parte 2')).texto, 'foto do produto');
  assert.equal((await pedir('imagem', 'capa')).texto, 'capa');
  const duas = await Promise.all(['claude', 'codex'].map(c => pedir('pesquisa', 'preço', c)));
  assert.deepEqual(duas.map(r => r.texto), ['preçoclaude', 'preçocodex']);
});
