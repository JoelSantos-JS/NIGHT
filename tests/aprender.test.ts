import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { conferirRegra, pareceCorrecao } from '../src/bots/regras-do-dono.ts';
import { ficha, fim, linha, montarCasa, type Roteiro } from './casa-ajuda.ts';

describe('conferência de uma correção', () => {
  test('palavra inteira, sem acento e sem caixa; tamanho; o que falta; só no arquivo e no pedido certo', () => {
    const e = { resposta: 'Oferta GARANTIDA para você, parte 1.', arquivos: [{ nome: 'pagina.html', texto: '<style>.roxo{}</style><p>Compre já</p>' }] };
    assert.match(conferirRegra({ onde: 'tudo', naoPode: ['garantida'] }, '', e)!, /tem "garantida"/);
    assert.equal(conferirRegra({ onde: 'tudo', naoPode: ['arte'] }, '', e), null, '"arte" não é "parte"');
    assert.equal(conferirRegra({ onde: 'arquivo', final: '.html', naoPode: ['roxo'] }, '', e), null, 'estilo não é texto');
    assert.match(conferirRegra({ onde: 'resposta', maxPalavras: 3 }, '', e)!, /6 palavras/);
    assert.match(conferirRegra({ onde: 'resposta', maxPorLinha: 4, quando: ['gancho'] }, '3 ganchos', { resposta: 'Dois dedos só\nEste acorde usa só dois dedos hoje', arquivos: [] })!, /tem 7 palavras/);
    assert.match(conferirRegra({ onde: 'arquivo', temQueTer: ['R$'] }, '', e)!, /falta "R\$"/);
    assert.equal(conferirRegra({ onde: 'tudo', naoPode: ['garantida'], quando: ['anúncio'] }, 'faz um e-mail', e), null);
  });
  test('reconhece a correção e não o pedido comum', () => {
    for (const t of ['não usa mais a palavra garantido', 'já falei que é sem emoji', 'ficou muito longo', 'nunca coloque preço no gancho', 'daqui pra frente começa pelo resultado', 'errou de novo']) assert.ok(pareceCorrecao(t), t);
    for (const t of ['faz um jogo', 'quanto custa?', 'pesquisa 5 concorrentes', 'gostei, manda o próximo']) assert.ok(!pareceCorrecao(t), t);
  });
});

describe('o mesmo erro não volta', () => {
  let c: Awaited<ReturnType<typeof montarCasa>>; let roteiro: Roteiro = () => fim('oi');
  before(async () => { c = await montarCasa((x) => roteiro(x), [ficha('dr-night', { comanda: true, criaBots: true }), ficha('escritor')], {
    perguntar: async p => p.includes('mensagem direta atual') ? '{"pediu":true}' : '{}',
  }); mkdirSync(join(c.data, 'bots', 'escritor'), { recursive: true }); });
  after(() => c.fechar());

  test('7 a consulta final lê prova e saída juntas, inclusive com saída em arquivo', async () => {
    const db = c.casa.store;
    const saida = await db.criarDoc({ titulo: 'Grupos', corpo: 'verde', autor: 'escritor' });
    const prova = await db.criarDoc({ titulo: 'Prova', corpo: 'um grupo', autor: 'escritor' });
    assert.deepEqual(await db.documentosDoEnsaio(prova.id, saida.id), [prova, saida]);
    assert.deepEqual(await db.documentosDoEnsaio(prova.id), [prova, null]);
  });

  test('corrigiu: vira regra e conferência provada no erro; da próxima vez o erro é pego antes de ele ver', async () => {
    roteiro = () => fim('Emagreça com resultado garantido em 7 dias.');
    await c.conversar('bot:escritor', 'escreve um gancho');
    let torta: any; let certa: any;
    roteiro = async ({ pedido, porta }) => {
      assert.match(pedido, /parece uma correção/);
      torta = await porta.usar('guardar_correcao', { regra: 'Não prometer resultado certo no gancho.', correcao: 'não usa mais garantido', nao_pode_ter: ['promessa'] });
      certa = await porta.usar('guardar_correcao', { regra: 'Não prometer resultado certo no gancho.', correcao: 'não usa mais garantido', nao_pode_ter: ['garantido', 'garantida'] });
      return fim('Sete dias para sentir a calça folgar.');
    };
    const [m] = await c.conversar('bot:escritor', 'não usa mais garantido');
    assert.ok(torta.erro, 'conferência que não pega o erro não entra'); assert.match(certa.texto, /pegou o erro de agora/);
    assert.match(m.meta.aprendeu[0].texto, /Não prometer/);
    let n = 0;
    roteiro = ({ pedido, sistema }) => { if (n++ === 0) { assert.match(sistema, /Não prometer resultado certo/); return fim('Venda garantida em 3 passos.'); } assert.match(pedido, /já corrigiu isto/); return fim('Três passos até a primeira venda.'); };
    const [b] = await c.conversar('bot:escritor', 'outro gancho'); assert.equal(b.texto, 'Três passos até a primeira venda.'); assert.equal(n, 2);
    const regra = (await c.ler('bot', { nome: 'escritor' })).regras[0]; assert.equal(regra.pegou, 1); assert.equal(regra.correcao, 'não usa mais garantido');
    // O arquivo que ele escreve também passa pela conferência.
    n = 0; const alvo = join(c.data, 'bots', 'escritor', 'copy.md');
    roteiro = ({ sair }) => { writeFileSync(alvo, n++ === 0 ? 'Lucro garantido.' : 'Lucro no primeiro mês.'); sair(linha({ type: 'assistant', message: { content: [{ type: 'tool_use', id: `t${n}`, name: 'Write', input: { file_path: alvo } }] } })); return fim('Está no arquivo.\n\nStatus: pronto\nProva: abri.'); };
    await c.conversar('bot:escritor', 'grava a copy'); assert.equal(n, 2);
    // Desfazer: a regra e a conferência somem.
    assert.match((await c.fazer('licao-desfazer', { id: regra.id, original: regra.texto, versao: regra.em })).texto, /não vale mais/);
    n = 0; roteiro = () => { n++; return fim('Venda garantida.'); }; await c.conversar('bot:escritor', 'mais um'); assert.equal(n, 1);
  });
  test('só quem comanda ensina outro bot, e o Dr. Lune vê a correção na leitura', async () => {
    let r: any; roteiro = async ({ porta }) => { r = await porta.usar('guardar_correcao', { regra: 'Escrever sempre curto.', correcao: 'x', vale_para: 'dr-night' }); return fim('ok'); };
    await c.conversar('bot:escritor', 'vai'); assert.ok(r.erro);
    roteiro = async ({ porta }) => { r = await porta.usar('guardar_correcao', { regra: 'Escrever sempre curto.', correcao: 'o escritor fala demais', vale_para: 'escritor' }); return fim('ok'); };
    await c.conversar('bot:dr-night', 'o escritor fala demais'); assert.ok(!r.erro, r.texto);
    assert.equal((await c.ler('bot', { nome: 'escritor' })).regras.length, 1);
    assert.ok((await c.botStore.rodadas({ limite: 50 })).some((x) => x.correcaoDoDono === 'não usa mais garantido'));
  });
});
