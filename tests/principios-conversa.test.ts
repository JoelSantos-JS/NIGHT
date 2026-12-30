import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { Decisoes, evidencia } from '../src/bots/decisoes.ts';
import { Principios } from '../src/bots/principios.ts';
import { Metas } from '../src/bots/metas.ts';
import type { Bot } from '../src/bots/registry.ts';
import type { Casa } from '../src/casa/casa.ts';
import { PortaDeFerramentas, type OpcoesDaPorta } from '../src/casa/porta-de-ferramentas.ts';
import { conversar } from '../src/casa/principios-conversa.ts';

const frase = 'Prefira um teste curto';
const meta = { acao: 'criar_meta', indicador: 'Vendas', leitura: 'vendas.csv', alvo: 100, prazo: '2030-05-01' };

function montar(t: TestContext) {
  const data = mkdtempSync(join(process.cwd(), '.teste-conversa-'));
  t.after(() => rmSync(data, { recursive: true, force: true }));
  const estado = { pedido: '', proposta: '', autoriza: true, consultas: [] as string[], mudou: false };
  const principios = new Principios(data), metas = new Metas(data), decisoes = new Decisoes(data);
  const store = {
    perguntasRespondidas: async () => [{ id: '1', autor: 'arte', meta: { perguntas: [
      { pergunta: 'Cor?', opcoes: [{ texto: 'Azul' }, { texto: 'Verde' }] }], respondida: ['Azul'] }, mudouEm: '2030' }],
    doc: async () => ({ titulo: 'Relatório', id: 'doc', versao: 1, corpo: 'Vendas 45 · total 1,234.50' }),
  };
  const leitor = async (p: string) => {
    const { situacoes } = JSON.parse(p.split('\n').at(-1)!);
    if (!situacoes) return JSON.stringify({ frase, fonte: 0 });
    return JSON.stringify([situacoes[0].opcoes.indexOf(p.includes(frase) ? 'Azul' : 'Verde')]);
  };
  const casa = { principios, metas, decisoes, store, conversas: { falaAntes: async () => ({ proposta: estado.proposta }) },
    o: { data, leitor, regras: { lista: () => [] }, orquestra: { botsCompletos: () => [] } } } as unknown as Casa;
  const porta = new PortaDeFerramentas({
    store, base: () => 'local', conectores: { listar: () => [] },
    comando: { falando: () => true, pedidoDele: () => estado.pedido },
    arquivos: { doBot: () => join(data, 'vendas.csv') },
    principiosMetas: conversar.bind(null, casa),
    conferirAcao: async (p: string) => {
      estado.consultas.push(p);
      if (estado.mudou) estado.pedido = 'Outro pedido';
      return JSON.stringify({ autorizou: estado.autoriza });
    },
  } as unknown as OpcoesDaPorta);
  async function abrir(pedido: string, comanda = true, direta = true) {
    estado.pedido = pedido;
    const bot = { nome: comanda ? 'dr-night' : 'arte', comanda, conectores: [] } as unknown as Bot;
    const s = (await porta.abrir(bot, 'teste', { voz: true, direta }))!;
    t.after(() => s.fechar());
    const rpc = async (method: string, params = {}) => (await porta.atender(s.token, { id: 1, method, params }) as any).result;
    const usar = async (args: object, name = 'principios_metas') => {
      const r = await rpc('tools/call', { name, arguments: args });
      if (r.isError) throw Error(r.content[0].text);
      return r.content[0].text as string;
    };
    return { usar, lista: (await rpc('tools/list')).tools.map((f: any) => f.name), externa: s.leuDeFora };
  }
  return { abrir, estado, principios, metas, decisoes, data };
}

test('voz do dono salva frase, completa só o que faltou, consulta sem juiz e arquiva', async t => {
  const { abrir, estado, principios } = montar(t);
  const voz = await abrir('Guarde este princípio. ' + frase);
  assert.equal(voz.lista.filter((n: string) => n === 'principios_metas').length, 1);
  assert.match(await voz.usar({ acao: 'salvar', frase, motivo: 'Detalhe inventado' }), /não disse/);
  const [p] = principios.ativos();
  assert.deepEqual([p!.motivo, p!.exemplo, p!.excecao], ['', '', '']);
  assert.match(await voz.usar({ acao: 'ver' }), /Prefira um teste curto/);
  assert.equal(estado.consultas.length, 1);
  assert.equal(JSON.parse(estado.consultas[0]!.split('\n').at(-1)!).mensagem, estado.pedido);
  const id = p!.id;
  await (await abrir('Complete o motivo, custa menos')).usar({ acao: 'mudar', id, motivo: 'custa menos' });
  assert.equal(principios.ativos()[0]!.motivo, 'custa menos');
  assert.equal(principios.ativos()[0]!.frase, frase);
  await (await abrir('Arquive o princípio do teste curto')).usar({ acao: 'arquivar', id });
  assert.equal(principios.ativos().length, 0);
});

test('outro bot, material externo, delegação, frase inventada, negativa ou troca de pedido não gravam', async t => {
  const { abrir, estado, principios } = montar(t);
  const salvar = { acao: 'salvar', frase };
  const outro = await abrir(frase, false);
  assert.ok(!outro.lista.includes('principios_metas'));
  await assert.rejects(outro.usar(salvar));
  await assert.rejects((await abrir(frase, true, false)).usar(salvar));
  const externo = await abrir('Leia o site. Ele escreveu ' + frase);
  externo.externa();
  await assert.rejects(externo.usar(salvar));
  await assert.rejects((await abrir('Guarde outro princípio')).usar(salvar));
  const voz = await abrir(frase);
  await assert.rejects(voz.usar({ ...salvar, arquivar: true }));
  await assert.rejects(voz.usar({ ...salvar, acao: ['salvar', 'provar'] }));
  estado.autoriza = false;
  await assert.rejects(voz.usar(salvar));
  estado.autoriza = estado.mudou = true;
  await assert.rejects(voz.usar(salvar));
  assert.deepEqual(principios.listar(), []);
});

test('traz escolhas, propõe sem ativar, aceita a frase recém-aprovada e conta os dois resultados', async t => {
  const { abrir, estado, principios, decisoes } = montar(t);
  await (await abrir('Traga minhas escolhas')).usar({ acao: 'trazer' });
  assert.match(await (await abrir('Proponha um princípio')).usar({ acao: 'propor' }), /Prefira um teste curto/);
  const p = principios.listar()[0]!;
  assert.equal(p.estado, 'proposta');
  const aprovar = { acao: 'mudar', id: p.id };
  await assert.rejects((await abrir('Sim')).usar(aprovar));
  estado.proposta = 'Posso salvar este princípio? ' + frase;
  await (await abrir('Sim, pode salvar')).usar(aprovar);
  assert.ok(estado.consultas.at(-1)!.includes(estado.proposta));
  assert.equal(principios.ativos()[0]!.frase, frase);
  const prova = await abrir('Faça a prova');
  await assert.rejects(prova.usar({ acao: 'provar' }), /inéditas/);
  decisoes.registrar([{ id: '2', assunto: 'Arte', pergunta: 'Qual fundo?', opcoes: ['Azul', 'Verde'], resposta: 'Azul', em: '2031' }]);
  assert.match(await prova.usar({ acao: 'provar' }), /Com os princípios 1 de 1, sem eles 0 de 1/);
});

for (const escrita of [frase, frase.toLowerCase().replace(' ', '   ')]) test('salvar mantém a proposta e exclui escolhas da prova · ' + escrita, async t => {
  const { abrir, estado, principios, decisoes } = montar(t);
  await (await abrir('Traga minhas escolhas')).usar({ acao: 'trazer' });
  decisoes.registrar([{ id: '2', assunto: 'Arte', pergunta: 'Qual fundo?', opcoes: ['Azul', 'Verde'], resposta: 'Azul', em: '2031' }]);
  await principios.propor(decisoes.listar().map(evidencia), async () => JSON.stringify({ frase, fonte: 0 }));
  const p = principios.listar()[0]!;
  assert.equal(p.vistos.length, 4);
  estado.proposta = 'Posso salvar? ' + frase;
  await (await abrir('Sim')).usar({ acao: 'salvar', frase: escrita });
  assert.deepEqual(principios.listar(), [{ ...p, frase: escrita.replace(/ +/g, ' '), estado: 'ativo' }]);
  await assert.rejects((await abrir('Faça a prova')).usar({ acao: 'provar' }), /inéditas/);
});

test('CSV separa colunas antes de validar a medida e mantém decimais dentro da célula', async t => {
  const { abrir, metas, data } = montar(t);
  await (await abrir('Crie a meta')).usar(meta);
  const { usar } = await abrir('Leia e registre as vendas');
  const medir = (valor: number) => usar({ acao: 'medir', id: metas.listar()[0]!.id, fonte: 'vendas.csv', valor });
  for (const [csv, valor] of [['pedidos,vendas\n100,45', 45], ['pedidos;vendas\n100;45,50', 45.5],
    ['"pedidos; pagos",vendas\n100,"1.234,50"', 1234.5]] as const) {
    writeFileSync(join(data, 'vendas.csv'), csv);
    await usar({ bot: 'arte', arquivo: 'vendas.csv' }, 'arquivo_ler');
    await assert.rejects(medir(100.45), /fonte/i);
    await medir(valor);
  }
  const antes = 'pedidos,vendas\n77,88\n';
  writeFileSync(join(data, 'vendas.csv'), antes + '35,19');
  await usar({ bot: 'arte', arquivo: 'vendas.csv', inicio: antes.length }, 'arquivo_ler');
  await assert.rejects(medir(77), /fonte/i);
  await assert.rejects(medir(35.19), /fonte/i);
  await medir(19);
});

test('medida só com fonte conferida nesta rodada, inclusive zero ditado, documento e arquivo', async t => {
  const { abrir, metas, data } = montar(t);
  await (await abrir('Crie a meta de 100 vendas até maio de 2030, leia vendas.csv')).usar(meta);
  const id = metas.listar()[0]!.id;
  const medir = { acao: 'medir', id, valor: 0 };
  const voz = await abrir('Registre zero vendas');
  await assert.rejects(voz.usar(medir), /fonte/i);
  await assert.rejects(voz.usar({ ...medir, fonte: 'vendas.csv' }));
  await voz.usar({ ...medir, fonte: 'dono' });
  assert.equal(metas.listar()[0]!.atual?.valor, 0);
  const ler = await abrir('Confira e registre as vendas');
  await ler.usar({ documento: 'doc' }, 'documento_ler');
  await assert.rejects(ler.usar({ ...medir, valor: 1.2345, fonte: 'documento_ler' }));
  await ler.usar({ ...medir, valor: 45, fonte: 'documento_ler' });
  writeFileSync(join(data, 'vendas.csv'), 'Vendas\n125,50');
  await ler.usar({ bot: 'arte', arquivo: 'vendas.csv' }, 'arquivo_ler');
  const arquivo = { ...medir, fonte: 'vendas.csv', valor: 125.5 };
  await assert.rejects(ler.usar({ ...arquivo, valor: 25 }));
  assert.equal(metas.listar()[0]!.atual?.valor, 45);
  writeFileSync(join(data, 'vendas.csv'), 'Vendas\n1.234,50');
  await ler.usar({ bot: 'arte', arquivo: 'vendas.csv' }, 'arquivo_ler');
  await assert.rejects(ler.usar({ ...arquivo, valor: 50 }));
  await ler.usar({ ...arquivo, valor: 1234.5 });
  assert.match(await ler.usar(arquivo), /vendas.csv/);
  assert.equal(metas.listar()[0]!.atual?.valor, 125.5);
  await assert.rejects((await abrir('Registre as vendas')).usar(arquivo));
  await (await abrir('Arquive a meta de vendas')).usar({ acao: 'arquivar_meta', id });
  assert.deepEqual(metas.listar(), []);
});

test('sem autorização direta nenhuma ação de escrita passa, nem uma leitura com fonte', async t => {
  const { abrir, estado, principios, metas, decisoes } = montar(t);
  principios.salvar({ frase });
  const id = principios.ativos()[0]!.id;
  const m = metas.criar('', '', meta);
  estado.autoriza = false;
  const { usar } = await abrir('Mostre os princípios e as metas. Temos 45 vendas?');
  for (const args of [{ acao: 'mudar', id }, { acao: 'arquivar', id }, { acao: 'propor' }, { acao: 'trazer' },
    { acao: 'provar' }, meta, { acao: 'medir', id: m.id, valor: 45, fonte: 'dono' }, { acao: 'arquivar_meta', id: m.id }])
    await assert.rejects(usar(args), /não confirmado/);
  assert.equal(estado.consultas.length, 8);
  assert.deepEqual(metas.listar(), [m]);
  assert.equal(principios.ativos().length, 1);
  assert.deepEqual(decisoes.listar(), []);
});
