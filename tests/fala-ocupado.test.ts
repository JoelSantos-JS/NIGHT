import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fim, montarCasa, type Roteiro } from './casa-ajuda.ts';

let c: Awaited<ReturnType<typeof montarCasa>>;
let roteiro: Roteiro;
let canal: string;
const bot = 'leitor';
const direto = 'bot:leitor';
before(async () => {
  c = await montarCasa((x) => roteiro(x));
  canal = (await c.fazer('grupo-novo', { nome: 'Ligação', bots: [bot] })).id;
});
after(async () => { await c.fechar(); });

function ligar() {
  const fim = new AbortController();
  const ouvidas: string[] = [];
  const controle = { aberta: () => !fim.signal.aborted, sinal: fim.signal, presentes: () => [bot], mexer: async () => '' };
  return { ouvidas, desligar: () => fim.abort(), falar: (t: string) => c.casa.falarNaCall(canal, t, [bot], (_, x) => ouvidas.push(x), controle) };
}

test('responde enquanto trabalha, com pedido, sessão e memória próprios', async () => {
  const call = ligar();
  const pedidos: string[] = [];
  const portas: string[] = [];
  const pastas: string[] = [];
  let soltar!: () => void;
  const preso = new Promise<void>((ok) => { soltar = ok; });
  roteiro = async ({ cmd, porta }) => {
    const dele = c.casa.conversas.pedidoDele(bot);
    pedidos.push(dele);
    portas.push(porta.token);
    pastas.push(cmd.cwd);
    if (dele === 'Confira as vendas') await preso;
    await porta.usar('lembrar', { texto: dele });
    pedidos.push(c.casa.conversas.pedidoDele(bot));
    return fim(dele === 'Confira as vendas' ? 'Vendas conferidas.' : 'Estou conferindo.');
  };
  const trabalho = c.conversar(direto, 'Confira as vendas');
  try {
    await c.ate(() => pedidos.length);
    const vivo = c.orquestra.aoVivo();
    const fala = call.falar('Você me ouve?');
    await c.ate(() => call.ouvidas.length, 3000);
    await fala;
    assert.deepEqual(call.ouvidas, ['Estou conferindo.']);
    assert.deepEqual(c.orquestra.aoVivo(), vivo);
    assert.equal(c.casa.conversas.ondeEsta(bot), direto);
    assert.equal(c.casa.conversas.pedidoDele(bot), 'Confira as vendas');
    assert.notEqual(portas[0], portas[1]);
    assert.notEqual(pastas[0], pastas[1]);
    const voz = c.chamadas.at(-1)!;
    assert.equal(voz.cmd.bin, 'x');
    assert.ok(voz.fio);
    assert.notEqual(voz.fio, c.chamadas.at(-2)!.fio);
    assert.ok(!voz.cmd.args.includes('resume'));
    assert.match(c.chamadas.at(-1)!.pedido, /há \d+ segundos.*Confira as vendas/);
    const resposta = (await c.casa.store.mensagens(canal)).at(-1)!;
    assert.equal(resposta.texto, 'Estou conferindo.');
    assert.deepEqual((resposta.meta.guardou as { texto: string }[]).map((x) => x.texto), ['Você me ouve?']);
  } finally { soltar(); await trabalho; }
  const [r] = await trabalho;
  assert.equal(r.texto, 'Vendas conferidas.');
  assert.deepEqual(r.meta.guardou.map((x: { texto: string }) => x.texto), ['Confira as vendas']);
  assert.deepEqual(pedidos, ['Confira as vendas', 'Você me ouve?', 'Você me ouve?', 'Confira as vendas']);
});

test('duas falas saem na ordem sem ocupar a vaga de trabalho', async () => {
  const call = ligar();
  let liberar!: () => void;
  const preso = new Promise<void>((ok) => { liberar = ok; });
  const pedidos: string[] = [];
  roteiro = async () => {
    const pedido = c.casa.conversas.pedidoDele(bot);
    pedidos.push(pedido);
    if (pedido === 'Uma') await preso;
    return fim(pedido);
  };
  const primeira = call.falar('Uma');
  await c.ate(() => pedidos.length);
  const segunda = call.falar('Duas');
  try {
    await c.ate(async () => (await c.casa.store.emEstado('fila', bot)).length);
    assert.equal((await c.conversar(direto, 'Trabalho paralelo'))[0].texto, 'Trabalho paralelo');
    assert.deepEqual(pedidos, ['Uma', 'Trabalho paralelo']);
  } finally { liberar(); await Promise.all([primeira, segunda]); }
  assert.deepEqual(call.ouvidas, ['Uma', 'Duas']);
});

test('desligar cala a voz e termina por escrito o que o dono já tinha pedido', async () => {
  const call = ligar();
  const pedidos: string[] = [];
  let soltar!: () => void;
  const preso = new Promise<void>((ok) => { soltar = ok; });
  let trabalhoAtivo: AbortSignal | undefined;
  roteiro = async ({ sinal }) => {
    if (c.casa.conversas.ondeEsta(bot) === direto) {
      trabalhoAtivo = sinal;
      await preso;
      return fim('Terminei depois.');
    }
    const pedido = c.casa.conversas.pedidoDele(bot);
    pedidos.push(pedido);
    if (pedido === 'Primeira') await preso;
    return fim(pedido);
  };
  const trabalho = c.conversar(direto, 'Confira dezembro');
  await c.ate(() => trabalhoAtivo);
  const primeira = call.falar('Primeira');
  await c.ate(() => pedidos.length);
  const segunda = call.falar('Segunda');
  await c.ate(async () => (await c.casa.store.emEstado('fila', bot)).length);
  call.desligar();
  const nova = ligar();
  await nova.falar('Outra ligação');
  soltar();
  await Promise.all([primeira, segunda]);
  assert.equal((await trabalho)[0].texto, 'Terminei depois.');
  assert.equal(trabalhoAtivo!.aborted, false);
  assert.deepEqual([...pedidos].sort(), ['Outra ligação', 'Primeira', 'Segunda']);
  await c.ate(async () => { const textos = (await c.casa.store.mensagens(canal)).map((m) => m.texto); return pedidos.every((p) => textos.filter((t) => t === p).length === 2); });
  assert.deepEqual(call.ouvidas, []);
  assert.deepEqual(nova.ouvidas, ['Outra ligação']);
});

for (const ordem of ['bot-parar', 'parar-tudo']) test(ordem + ' interrompe voz e trabalho', async () => {
  const sinais: AbortSignal[] = [];
  roteiro = async ({ sinal }) => {
    sinais.push(sinal);
    await new Promise((ok) => sinal.addEventListener('abort', ok, { once: true }));
    return fim('Tarde demais.');
  };
  const trabalho = c.conversar(direto, 'Analise o mês');
  await c.ate(() => sinais.length);
  const call = ligar();
  const fala = call.falar('E agora?');
  await c.ate(() => sinais.length === 2);
  await c.fazer(ordem, ordem === 'bot-parar' ? { bot } : {});
  assert.ok(sinais.every((s) => s.aborted));
  await fala;
  assert.deepEqual(call.ouvidas, []);
  assert.equal((await trabalho)[0].estado, 'parada');
});
