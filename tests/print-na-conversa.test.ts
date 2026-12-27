import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ficha, fim, montarCasa } from './casa-ajuda.ts';

test('print na resposta de voz ou no privado, foto nova sem repetir o envio, com confirmação do destino', async () => {
  const bot = 'dr-night';
  const direto = 'bot:dr-night';
  const tela = Buffer.from('png falso');
  let fotos = 0;
  let privado = false;
  let autorizou = true;
  let retorno = '';
  let tempo = '';
  let mapa = '';
  const pedido = 'tira um print';
  const c = await montarCasa(async ({ porta, sistema }) => {
    mapa = sistema;
    tempo = (await porta.usar('ligacao', { acao: 'ver' })).texto;
    const args = { para: 'mostrar o aviso', pedido_dele: pedido, mandar: true, privado };
    retorno = (await porta.usar('tela_ver', args)).texto;
    if (autorizou) await porta.usar('tela_ver', args);
    return fim('pronto');
  }, [ficha(bot, { comanda: true })], {
    perguntar: async () => JSON.stringify({ pediu: autorizou }),
    tela: {
      disponivel: () => true, medir: async () => ({ x: 0, y: 0, largura: 800, altura: 600, janela: 'Teste' }),
      foto: async () => { fotos++; return fotos === 6 ? Buffer.from('mudou') : tela; }, fazer: async () => {},
    },
  });
  try {
    const canal = (await c.fazer('grupo-novo', { nome: 'Ligação', bots: [bot] })).id;
    const inicio = Date.now() - 125000;
    const mexer = async () => 'Na ligação: Dr. Lune.';
    c.casa.ligacao = { inicio, aberta: () => [bot], mexer };
    const falar = () => c.casa.falarNaCall(canal, pedido + (privado ? ' no privado' : ' no chat'), [bot], () => {}, {
      aberta: () => true, presentes: () => [bot], sinal: new AbortController().signal, mexer,
    });
    const ultima = async (id: string) => (await c.ler('mensagens', { canal: id })).mensagens.at(-1);
    await falar();
    const horario = 'começou às ' + new Date(inicio).toLocaleTimeString('pt-BR') + ', há 2 min';
    assert.ok(tempo.includes(horario), tempo);
    assert.match(mapa, /tela_ver.*mandar=true.*privado=true/);
    assert.ok(retorno.includes(canal), retorno);
    const resposta = await ultima(canal);
    assert.equal(resposta.autor, bot);
    assert.equal(resposta.meta.mostras.length, 1);
    const caminho = resposta.meta.mostras[0].arquivos[0];
    assert.match(caminho, /^fotos\/tela-.*\.png$/);
    const { url } = await c.ler('arquivo', { bot, caminho });
    assert.deepEqual(Buffer.from(await (await fetch(c.base + url)).arrayBuffer()), tela);
    assert.equal(fotos, 2);
    privado = true;
    await falar();
    assert.ok(retorno.includes(direto), retorno);
    assert.equal((await ultima(canal)).meta.mostras, undefined);
    const mensagem = await ultima(direto);
    assert.equal(mensagem.autor, bot);
    assert.equal(mensagem.meta.mostras.length, 1);
    assert.equal(fotos, 4);

    privado = false;
    const [normal] = await c.conversar(direto, pedido);
    assert.ok(mapa.includes(horario), 'o chat recebe o horário no mapa da ligação');
    assert.equal(normal.meta.mostras.length, 2);
    assert.equal(fotos, 6);
    autorizou = false;
    const vai = c.conversar(direto, 'bom dia');
    const a = await c.ate(async () => (await c.ler('inicio')).aprovacoes[0]);
    await c.fazer('aprovar', { id: a.id, sim: false });
    assert.equal((await vai)[0].meta.mostras, undefined);
    assert.equal(fotos, 6);
  } finally { await c.fechar(); }
});
