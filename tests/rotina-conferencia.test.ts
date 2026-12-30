import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validarScript } from '../src/bots/coleta-rotina.ts';
import { Orquestra } from '../src/bots/orquestra.ts';
import { escreverRelatorio } from '../src/bots/relatorio-rotina.ts';

const bot = { nome: 'trafego', secoes: { Saída: 'Relatório', 'Pronto quando': 'Lido' } } as any;
const meta = { id: 'm1', canal: '', bot: 'trafego', indicador: 'Vendas', leitura: 'conta', inicial: 1, alvo: 9, prazo: '2030-01-01' };
const pedir = (resposta: unknown, dados: string | string[]) =>
  escreverRelatorio(async () => JSON.stringify(resposta), bot, 'Leia os últimos 7 dias', dados, async () => {}, undefined, [meta]);

test('a resposta curta só passa id e valor da meta, nunca outra ordem', async () => {
  const r = await pedir({ resultado: 'Vendas: 8', metas: [{ id: 'm1', valor: 8, arquivar: true, fonte: 'x' }, { id: 'outra', valor: 8 }, { id: 'm1', valor: 99 }] }, 'Vendas: 8');
  assert.deepEqual(r.medidas, [{ id: 'm1', valor: 8 }]);
});

test('número que não está na página nem no pedido derruba a resposta curta', async () => {
  await assert.rejects(pedir({ resultado: 'Preço R$ 84,50' }, ['Preço R$ 48,50']), /conferência/);
  assert.equal((await pedir({ resultado: 'Em 7 dias, R$ 48,50' }, ['Preço R$ 48,50'])).texto, 'Em 7 dias, R$ 48,50');
});

test('script com número fixo no texto não é aceito', () => {
  assert.ok(validarScript({ prefixos: ['Preço: '], formato: 'Preço {1}' }, 1));
  assert.ok(!validarScript({ prefixos: ['Preço: '], formato: 'Preço {1}, estoque 8' }, 1));
});

test('o código de um erro de leitura não vira número lido', () => {
  const semErro = (t: string) => (Orquestra.prototype as any).semErro(t);
  assert.equal(semErro('NÃO LIDO: HTTP 429\nTente em 60'), '');
  assert.equal(semErro('Vendas 8\nTermo "a": NÃO LIDO (HTTP 429).\nGasto 5'), 'Vendas 8\nGasto 5');
});
