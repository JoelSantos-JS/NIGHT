import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ficha, fim, montarCasa, type Roteiro } from './casa-ajuda.ts';

const bot = 'dr-night';
let c: Awaited<ReturnType<typeof montarCasa>>;
let roteiro: Roteiro = () => fim('oi');
let pediu = false;
const criar = async (nome: string): Promise<string> => (await c.fazer('grupo-novo', { nome, bots: [bot] })).id;
const apagar = (...ids: string[]) => c.fazer('grupo-apagar', { ids });

before(async () => {
  c = await montarCasa((x) => roteiro(x), [ficha(bot, { comanda: true })], { perguntar: async () => JSON.stringify({ pediu }) });
});
after(() => c.fechar());

test('confere o lote inteiro, apaga mensagens, fios e avisos, inclusive de grupo arquivado', async () => {
  const a = await criar('Vendas');
  const b = await criar('Ligação');
  const s = c.casa.store;
  const m = await s.criarMensagem({ canal: a, autor: bot, texto: 'um' });
  const fio = await s.criarMensagem({ canal: a, autor: bot, texto: 'dois', fio: m.id });
  await s.avisar({ titulo: 'novo', tipo: 'bot', onde: b });
  await c.fazer('grupo-mudar', { id: b, arquivado: true });
  assert.ok((await c.ler('resumo', { arquivados: '1' })).canais.some((x: any) => x.id === b && x.arquivado));
  const sistema = await criar('Reunião');
  await c.casa.conversas.dizer(sistema, bot, 'abertura', { reuniao: true });
  for (const id of ['bot:dr-night', 'night', sistema, 'grupo:ausente']) await assert.rejects(apagar(a, id));
  await assert.rejects(apagar());
  assert.ok(await s.mensagem(m.id));
  assert.deepEqual((await apagar(a, b, b)).apagados, [a, b]);
  for (const id of [a, b]) assert.equal(await s.canal(id), null);
  for (const id of [m.id, fio.id]) assert.equal(await s.mensagem(id), null);
  assert.ok(!(await s.avisos()).some((x) => x.onde === b));
  assert.ok(await s.canal(sistema));
});

test('para a resposta antes de apagar', async () => {
  const canal = await criar('Em curso');
  let sinal: AbortSignal | undefined;
  roteiro = async (x) => {
    sinal = x.sinal;
    await new Promise((ok) => x.sinal.addEventListener('abort', ok, { once: true }));
    return fim('fim');
  };
  await c.fazer('enviar', { canal, texto: 'faça a conta' });
  const ativo = await c.ate(() => sinal);
  await apagar(canal);
  assert.ok(ativo.aborted);
});

for (const lote of [true, false]) test(`quatro exclusões ${lote ? 'em lista' : 'simultâneas'} mostram um cartão com todos os grupos`, async () => {
  pediu = true;
  const ids = await Promise.all(['Um', 'Dois', 'Três', 'Quatro'].map(criar));
  const cartoes: string[] = [];
  roteiro = async ({ porta }) => {
    const listas = lote ? [ids] : ids.map(id => [id]);
    await Promise.all(listas.map(ids => porta.usar('painel_fazer', { acao: 'grupo-apagar', dados: { ids } })));
    return fim('Pronto.');
  };
  await c.casa.falarNaCall('bot:' + bot, 'Apague os quatro grupos', [bot], () => {}, {
    aberta: () => true, sinal: new AbortController().signal, presentes: () => [bot], mexer: async () => '',
    anunciar: a => {
      cartoes.push(c.casa.aprovacoes.pedido(a.id)!.detalhe);
      void c.casa.aprovacoes.decidir(a.id, true);
    },
  });
  pediu = false;
  assert.equal(cartoes.length, 1);
  for (const id of ids) {
    assert.ok(cartoes[0]!.includes(id));
    assert.equal(await c.casa.store.canal(id), null);
  }
});

test('painel pede o sim se o dono não mandou e aceita a ordem na ligação', async () => {
  const id = await criar('Antigo');
  let volta = '';
  roteiro = async ({ porta }) => {
    volta = (await porta.usar('painel_fazer', { acao: 'grupo-apagar', dados: { ids: [id] } })).texto;
    return fim('ok');
  };
  const vai = c.conversar('bot:dr-night', 'quais grupos tenho?');
  const a = await c.ate(async () => (await c.ler('inicio')).aprovacoes[0]);
  await c.fazer('aprovar', { id: a.id, sim: false });
  await vai;
  assert.ok(await c.casa.store.canal(id));
  pediu = true;
  await c.casa.falarNaCall('bot:dr-night', 'apague o grupo Antigo', [bot], () => {}, {
    aberta: () => true, sinal: new AbortController().signal, presentes: () => [bot], mexer: async () => '',
  });
  assert.ok(volta.includes(id), volta);
  assert.equal(await c.casa.store.canal(id), null);
});
