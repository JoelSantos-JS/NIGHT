import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ContaChatGpt } from '../src/app/conta-chatgpt.ts';
import { GravadorDeVoz, MAX_FALADO, type Ligar } from '../src/casa/gravar-voz.ts';

const pronta = { dados: Buffer.from('ogg'), segundos: 3, onda: new Uint8Array(64) };
function montar(respostas: { disse?: string; erro?: string }[], juiz?: (p: string) => Promise<string>, reserva = false) {
  const pedidos: { voz: string; regra: string }[] = [], canal: string[][] = [], recusas: (string | null)[] = [];
  const ligar: Ligar = async (abrir, recados) => {
    assert.equal(await abrir('v=0 oferta'), 'v=0 volta');
    canal.push(recados);
    const r = respostas.shift()!;
    return { som: Buffer.from('som').toString('base64'), disse: r.disse ?? '', erro: r.erro };
  };
  const g = new GravadorDeVoz({ ligar, juiz, converter: async som => { assert.equal(som.toString(), 'som'); return pronta; }, conta: {
    entrou: true, versaoDaConta: 0, recusouNaAbertura: m => { recusas.push(m); },
    abrirVoz: async (_, regra, voz) => { pedidos.push({ voz, regra }); return { sdp: 'v=0 volta', voz: reserva ? 'cove' : voz, modelo: 'm1' }; },
  } });
  return { g, pedidos, canal, recusas };
}
const sinal = new AbortController().signal;

test('grava na voz do bot, com o jeito pedido e o recado inteiro mesmo em pedaços', async () => {
  const texto = 'Até o silêncio vai baixar a cabeça. '.repeat(20).trim();
  const f = montar([{ disse: texto }]);
  assert.equal(await f.g.gravar({ texto, tom: 'grave', voz: 'arbor', nome: 'Dr. Lune' }, sinal), pronta);
  assert.equal(f.pedidos[0]!.voz, 'arbor');
  assert.match(f.pedidos[0]!.regra, /Dr\. Lune[\s\S]*grave/);
  assert.ok(f.canal[0]!.length > 1);
  const lido = f.canal[0]!.map(x => JSON.parse(x).content[0].text).join('');
  assert.ok(lido.endsWith(texto) && lido.startsWith('Fale agora'));
});

test('voz que muda o recado grava de novo uma vez. Se insistir, nada sai', async () => {
  const f = montar([{ disse: 'Claro! Como posso ajudar?' }, { disse: 'Chego às oito.' }]);
  assert.equal(await f.g.gravar({ texto: 'Chego às oito.', nome: 'Lune' }, sinal), pronta);
  assert.equal(f.pedidos.length, 2);
  assert.equal(f.pedidos[0]!.voz, 'cove');
  const ruim = montar([{ disse: 'Oi' }, { disse: '' }]);
  await assert.rejects(ruim.g.gravar({ texto: 'Chego às oito.', nome: 'Lune' }, sinal), /não leu/);
});

test('modelo recusado depois de abrir troca de modelo. Um erro não trava a gravação seguinte', async () => {
  const f = montar([{ erro: 'invalid_model' }, { erro: 'caiu' }, { disse: 'Oi' }]);
  const a = f.g.gravar({ texto: 'Oi', nome: 'Lune' }, sinal), b = f.g.gravar({ texto: 'Oi', nome: 'Lune' }, sinal);
  await assert.rejects(a, /caiu/);
  assert.equal(await b, pronta);
  assert.deepEqual(f.recusas, ['m1']);
  assert.throws(() => f.g.gravar({ texto: 'a'.repeat(MAX_FALADO + 1), nome: 'Lune' }, sinal), /até 1200/);
});

test('negação perdida e fim cortado exigem nova gravação. Na dúvida informa o que saiu', async () => {
  for (const [texto, disse] of [['Eu não autorizo a entrega', 'Eu autorizo a entrega'],
    ['A reunião foi marcada para amanhã de manhã sem falta', 'A reunião foi marcada para amanhã de manhã']] as const) {
    for (const juiz of [async () => '{"igual":false}', async () => 'talvez', async () => { throw Error('offline'); }]) {
      const f = montar([{ disse }, { disse }], juiz);
      await assert.rejects(f.g.gravar({ texto, nome: 'Lune' }, sinal), new RegExp(disse));
      assert.equal(f.canal.length, 2);
    }
  }
});

test('só a segunda divergência vai ao juiz e somente ela pode ser aprovada', async () => {
  const texto = 'Para amanhã às 8', nome = 'Lune', disse = 'Pra amanhã às oito';
  const consultas: string[] = [];
  const f = montar([{ disse: 'PARA amanha, as 8!' }, { disse: 'Hoje' }, { disse }], async p => {
    consultas.push(p);
    return '{"igual":true}';
  });
  assert.equal(await f.g.gravar({ texto, nome }, sinal), pronta);
  assert.equal(consultas.length, 0);
  assert.equal(await f.g.gravar({ texto, nome }, sinal), pronta);
  assert.equal(consultas.length, 1);
  assert.ok(consultas[0]!.includes(texto) && consultas[0]!.includes(disse) && !consultas[0]!.includes('Hoje'));
});

test('a voz de reserva não pode se passar pela voz do bot', async () => {
  const f = montar([{ disse: 'Oi' }], undefined, true);
  await assert.rejects(f.g.gravar({ texto: 'Oi', voz: 'arbor', nome: 'Lune' }, sinal), /voz.*arbor/i);
  assert.equal(f.pedidos.length, 1);
});

test('sair interrompe a captura, invalida a fila anterior e libera a nova', async () => {
  const conta = new ContaChatGpt({ guarda: { ler: () => null, guardar() {}, tirar() {} } });
  const abriu = Promise.withResolvers<AbortSignal>(), fim = Promise.withResolvers<void>();
  let chamadas = 0;
  const g = new GravadorDeVoz({ conta, converter: async () => pronta, ligar: async (_, __, ___, sinal) => {
    chamadas++;
    abriu.resolve(sinal);
    await fim.promise;
    return { som: 'YQ==', disse: 'Oi' };
  } });
  const gravar = () => g.gravar({ texto: 'Oi', nome: 'Lune' }, sinal);
  const antes = Promise.allSettled([gravar(), gravar()]);
  const ativo = await abriu.promise;
  conta.sair();
  fim.resolve();
  assert.deepEqual((await antes).map(x => x.status), ['rejected', 'rejected']);
  assert.ok(ativo.aborted);
  assert.equal(chamadas, 1);
  assert.equal(await gravar(), pronta);
});
