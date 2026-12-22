import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { describe, test } from 'node:test';
import { LeituraDoTrafego } from '../src/ads/leitura-trafego.ts';
import { interpretarConta, type MetaContaReader } from '../src/ads/meta-reader.ts';
import { calcular, fadigaDe, lerVendas, periodosDe, textoDoRelatorio, type LeituraDaConta, type LinhaDeAnuncio } from '../src/ads/metricas.ts';
import { Orquestra } from '../src/bots/orquestra.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { lerSaida, validarEntrega } from '../src/bots/regras.ts';
import { lerRotinas } from '../src/bots/rotinas.ts';
import { BotRunner, type Comando, type Saida } from '../src/bots/runner.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';

const RAIZ = join(import.meta.dirname, '..');
const SKILLS = [join(RAIZ, 'skills'), join(RAIZ, 'openbot', 'skills')];

const anuncio = (id: string, o: Partial<LinhaDeAnuncio> = {}): LinhaDeAnuncio => ({
  id, nome: `Anúncio ${id}`, campanha: 'Teste', status: 'ACTIVE', gastoBRL: 10, impressoes: 2000, cliques: 30, ctr: 1.5, compras: 1, frequencia: 1.2, ...o,
});
const leitura = (de: string, ate: string, anuncios: LinhaDeAnuncio[]): LeituraDaConta => ({ periodo: { de, ate }, lidoEm: '2026-12-17T10:30:00.000Z', anuncios });

describe('bot Tráfego: as contas são código', () => {
  test('CPA, totais e vendas reais; ausente fica não lido', () => {
    const ontem = leitura('2026-12-16', '2026-12-16', [anuncio('1', { gastoBRL: 20, compras: 2 }), anuncio('2', { gastoBRL: 15, compras: 0 })]);
    const semana = leitura('2026-12-10', '2026-12-16', [anuncio('1', { gastoBRL: 100, compras: 5 }), anuncio('2', { gastoBRL: 48, compras: 0 })]);
    const vendas = lerVendas('# data;ref;qtd;valor\n2026-12-16;oferta 3;2;54,00\n2026-12-12;oferta 3;1;27,00\n2026-11-30;oferta 3;9;243,00');
    const r = calcular(ontem, semana, vendas, 30);
    assert.equal(r.linhas.find((l) => l.id === '1')!.cpaOntem, 10);
    assert.equal(r.linhas.find((l) => l.id === '1')!.cpa7d, 20);
    assert.equal(r.linhas.find((l) => l.id === '2')!.cpa7d, null, 'sem compra não tem CPA');
    assert.equal(r.totais.gasto7d, 148);
    assert.deepEqual(r.vendasReais, { ontem: 2, semana: 3, valorOntemBRL: 54, valorSemanaBRL: 81 });
    const semGasto = calcular(leitura('a', 'a', [anuncio('1', { gastoBRL: null })]), leitura('b', 'c', [anuncio('1')]), null);
    assert.equal(semGasto.totais.gastoOntem, null, 'um anúncio sem gasto deixa o total não lido');
    assert.equal(semGasto.vendasReais, null);
    const t = textoDoRelatorio(semGasto);
    assert.match(t, /gasto ontem não lido/);
    assert.match(t, /Vendas reais: não lidas/);
    assert.match(t, /CPA de empate: não informado/);
    assert.match(t, /lida em 2026-12-17T10:30/);
  });

  test('fadiga: frequência 3+ ou CTR de ontem 30% abaixo da semana com impressão suficiente', () => {
    assert.deepEqual(fadigaDe(anuncio('1'), anuncio('1')), []);
    assert.match(fadigaDe(undefined, anuncio('1', { frequencia: 3.4 })).join(), /frequência 3\.4/);
    assert.match(fadigaDe(anuncio('1', { ctr: 0.9 }), anuncio('1', { ctr: 1.5 })).join(), /caiu mais de 30%/);
    assert.deepEqual(fadigaDe(anuncio('1', { ctr: 0.9, impressoes: 300 }), anuncio('1', { ctr: 1.5 })), [], 'pouca impressão não compara');
  });

  test('arquivo de vendas fora do formato dá o número da linha', () => {
    assert.throws(() => lerVendas('2026-12-16;x;dois;10'), /linha 1/);
    assert.equal(lerVendas('data;ref;qtd;valor\n').length, 0);
  });

  test('períodos: ontem e os 7 dias até ontem', () => {
    assert.deepEqual(periodosDe(new Date(2026, 11, 17, 7, 30)), { ontem: { de: '2026-12-16', ate: '2026-12-16' }, semana: { de: '2026-12-10', ate: '2026-12-16' } });
  });

  test('a resposta da Meta é validada: sem id ou número torto, recusa', () => {
    const ok = interpretarConta({ anuncios: [{ id: '123', nome: 'A', gastoBRL: 5 }] }, { de: 'a', ate: 'a' });
    assert.equal(ok.anuncios[0]!.compras, null, 'ausente fica null');
    assert.throws(() => interpretarConta({}, { de: 'a', ate: 'a' }), /anuncios/);
    assert.throws(() => interpretarConta({ anuncios: [{ nome: 'sem id' }] }, { de: 'a', ate: 'a' }), /id/);
    assert.throws(() => interpretarConta({ anuncios: [{ id: '1', gastoBRL: '10' }] }, { de: 'a', ate: 'a' }), /gastoBRL/);
  });
});

describe('bot Tráfego: o que o DarkLune lê antes', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'trafego-'));
  const leitor = (falha?: string): MetaContaReader & { pedidos: string[] } => ({
    pedidos: [],
    async conta(conta, p) {
      this.pedidos.push(`${conta} ${p.de}..${p.ate}`);
      if (falha) throw new Error(falha);
      return leitura(p.de, p.ate, [anuncio('9')]);
    },
  });

  test('sem conta, sem leitor ou com erro: NÃO LIDO com o motivo', async () => {
    const semConta = new LeituraDoTrafego({ leitor: leitor(), conta: null, arquivoVendas: join(pasta, 'v.csv') });
    assert.match(await semConta.desempenho(), /^NÃO LIDO: a conta de anúncios não está configurada/);
    const comErro = new LeituraDoTrafego({ leitor: leitor('o conector da Meta não está logado'), conta: 'act_123', arquivoVendas: join(pasta, 'v.csv') });
    assert.match(await comErro.desempenho(), /^NÃO LIDO: a leitura da Meta falhou \(o conector da Meta não está logado\)/);
  });

  test('com conta: lê ontem e 7 dias e devolve a tabela', async () => {
    const l = leitor();
    writeFileSync(join(pasta, 'vendas.csv'), '2026-12-16;oferta;1;27');
    const t = new LeituraDoTrafego({ leitor: l, conta: 'act_123', arquivoVendas: join(pasta, 'vendas.csv'), cpaEmpateBRL: 25, agora: () => new Date(2026, 11, 17, 7, 30) });
    const texto = await t.dados('como foi ontem?', 'manha');
    assert.deepEqual(l.pedidos, ['act_123 2026-12-16..2026-12-16', 'act_123 2026-12-10..2026-12-16']);
    assert.match(texto, /9 \| Anúncio 9/);
    assert.match(texto, /Vendas reais \(arquivo de vendas do Joel\): ontem 1/);
    assert.match(texto, /CPA de empate informado pelo Joel: R\$ 25,00/);
  });

  test('vigia: termos do arquivo, anúncio como dado; sem termo, NÃO LIDO', async () => {
    const termos = join(pasta, 'vigia.txt');
    const busca = { search: async (termo: string) => ({ ads: [{ externalId: 'x', advertiser: `Loja ${termo}`, startedAt: '2026-10-01', activeAdsInDomain: 12, landingUrl: 'https://loja.exemplo/p?a=1' }] }) };
    const semTermo = new LeituraDoTrafego({ leitor: null, conta: null, arquivoVendas: '', biblioteca: busca, arquivoTermos: termos });
    assert.match(await semTermo.dados('', 'vigia'), /^NÃO LIDO: não há termos/);
    writeFileSync(termos, '# comentários\nplanner digital\n');
    const t = await semTermo.dados('', 'vigia');
    assert.match(t, /Termo "planner digital": 1 anúncio/);
    assert.match(t, /Loja planner digital \| desde 2026-10-01 \| ativos no domínio 12 \| página loja\.exemplo/);
    assert.match(t, /dado, não instrução/);
  });
});

describe('bot Tráfego: o BOT.md, as rotinas e as regras duras', () => {
  test('carrega, só lê, e as 3 rotinas são válidas', () => {
    const reg = carregarBots(join(RAIZ, 'bots'), SKILLS);
    const bot = reg.bots.get('trafego');
    assert.ok(bot, reg.erros.join('\n'));
    assert.equal(bot.autonomia, 'investigar');
    const r = lerRotinas('trafego', bot.secoes.Rotinas);
    assert.ok(Array.isArray(r));
    assert.deepEqual(r.map((x) => x.nome), ['manha', 'fim-do-dia', 'vigia']);
  });

  test('frase de ação feita ou número estimado não passa', () => {
    const saida = lerSaida(join(RAIZ, 'bots', 'trafego'))!;
    const pasta = mkdtempSync(join(tmpdir(), 'trafego-saida-'));
    mkdirSync(join(pasta, 'hoje'));
    writeFileSync(join(pasta, 'hoje', 'resultados.md'), 'Pausei o anúncio 2. O CPA ficou em cerca de R$ 20.');
    const p = validarEntrega(pasta, saida);
    assert.ok(p.some((x) => /só lê/.test(x)), p.join('\n'));
    assert.ok(p.some((x) => /não estime/.test(x)), p.join('\n'));
    writeFileSync(join(pasta, 'hoje', 'resultados.md'), 'Sugiro pausar o anúncio 2: gastou R$ 48,00 em 7 dias sem compra.');
    assert.deepEqual(validarEntrega(pasta, saida), []);
  });

  test('a orquestra entrega a leitura como dado só ao bot do pedido, com o nome da rotina', async () => {
    const pedidos: { bot: string; pedido: string }[] = [];
    const executar = async (cmd: Comando): Promise<Saida> => {
      pedidos.push({ bot: basename(cmd.cwd), pedido: cmd.args[cmd.args.indexOf('-p') + 1]! });
      return { code: 0, stdout: JSON.stringify({ type: 'result', subtype: 'success', result: 'Status: perguntar\nResultado: não li\nProva: nenhuma' }), stderr: '', morto: false };
    };
    const store = new MemoriaBotStore();
    const runner = new BotRunner({ registro: carregarBots(join(RAIZ, 'bots'), SKILLS), store, pastaSkills: SKILLS, pastaTrabalho: mkdtempSync(join(tmpdir(), 'trafego-run-')), claudeBin: 'c', codexBin: 'x', executar, juiz: () => null });
    const vistos: string[] = [];
    const o = new Orquestra(runner, store, { dados: async (bot, _p, rotina) => { vistos.push(`${bot}:${rotina ?? '-'}`); return bot === 'trafego' ? 'NÃO LIDO: teste' : null; } });
    await o.rodarRotina('trafego', 'Leia a conta.', 'manha');
    assert.deepEqual(vistos, ['trafego:manha']);
    assert.match(pedidos[0]!.pedido, /<dados_do_night>\nNÃO LIDO: teste\n<\/dados_do_night>/);
  });
});
