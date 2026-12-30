import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { ficha, fim, montarCasa, type Roteiro } from './casa-ajuda.ts';

const feito = 'Status: pronto\nResultado: Feito.\nProva: conferido na conversa';

/** Com a cota da conta guardada para conversa e voz, só anda o que ele mesmo pediu e está esperando. */
describe('a vez de quem clicou', () => {
  let c: Awaited<ReturnType<typeof montarCasa>>;
  let roteiro: Roteiro = () => fim(feito), guardada = true;
  before(async () => {
    c = await montarCasa((x) => roteiro(x), [ficha('dr-night', { comanda: true }), ficha('marketing', { titulo: 'Escreve copy' }), ficha('radar')], { habilidadesProntas: ['skills'] });
    c.casaDoBot.unica = () => true;
    c.casaDoBot.conta = () => ({ id: 'conta', env: {}, reserva: async () => ({ limite: 0, ate: guardada ? Date.now() + 86_400_000 : 0 }) }) as never;
  });
  // Solta quem ficou na fila de fundo antes de fechar.
  after(async () => { guardada = false; c.casaDoBot.unica = undefined; await c.casa.conversas.pararTudo(); await c.fechar(); });

  const minha = async (canal: string, trecho: RegExp) => (await c.ler('mensagens', { canal })).mensagens.find((m: any) => m.autor === 'voce' && trecho.test(m.texto));
  const respondida = (canal: string, trecho: RegExp) => c.ate(async () => {
    const pedido = await minha(canal, trecho);
    return pedido && (await c.ler('mensagens', { canal })).mensagens.find((m: any) => m.meta.pedido === pedido.id && m.estado === 'feita');
  });

  test('criar bot pela tela é pedido escrito por ele', async () => {
    let recebeu = '';
    roteiro = ({ pedido }) => { recebeu ||= pedido; return fim(feito); };
    const { canal } = await c.fazer('bot-criar', { descricao: 'responde as dúvidas dos meus clientes' });
    await respondida(canal, /responde as dúvidas/);
    assert.equal((await minha(canal, /responde as dúvidas/)).meta.digitou, true);
    assert.match(recebeu, /habilidade criar-bot já está aberta[\s\S]*bot_criar/, 'os passos vão junto, sem gastar uma volta para abrir');
    assert.doesNotMatch((await minha(canal, /responde as dúvidas/)).texto, /habilidade/, 'na conversa fica só o que ele escreveu');
  });

  test('entrevistar e começar um projeto também não esperam na fila de fundo', async () => {
    const { canal } = await c.fazer('entrevistar', { bot: 'marketing', vaga: 'títulos de anúncio' });
    let { id } = await respondida(canal, /títulos de anúncio/);
    const pergunta = (await minha(canal, /títulos de anúncio/)).meta;
    assert.deepEqual([pergunta.clicou, pergunta.digitou], [true, undefined], 'clicar passa na frente, mas não é ordem escrita');
    for (const dele of [true, false]) {
      await c.casa.store.mudarMensagem(id, { estado: 'parada' });
      if (dele) await c.fazer('de-novo', { id }); else await c.casa.conversas.deNovo(id);
      const nova = await c.ate(async () => (await c.ler('mensagens', { canal })).mensagens.find((m: any) => m.meta.respostaOriginal && m.id !== id && (!dele || m.estado === 'feita')));
      id = nova.id;
      assert.equal(!!nova.meta.clicou, dele, 'a vez é de quem pediu para continuar, não de quem clicou antes');
    }
    const { trilhas } = await c.ler('comeco');
    const trilha = trilhas.find((t: any) => t.passos.length === 1) ?? trilhas[0];
    const p = await c.fazer('comecar', { trilha: trilha.id, respostas: Object.fromEntries(trilha.perguntas.map((q: any) => [q.id, 'doces de festa'])) });
    await respondida(p.canal, /doces de festa/);
    const meta = (await minha(p.canal, /doces de festa/)).meta;
    assert.equal(meta.clicou, true);
    assert.equal(meta.digitou, undefined, 'o texto do passo é do programa, não uma ordem escrita por ele');
  });

  test('o bot que comanda não ganha a vez do dono ao usar o mesmo botão', async () => {
    roteiro = async ({ porta, pedido }) => {
      if (/chama a entrevista/.test(pedido)) assert.equal((await porta.usar('painel_fazer', { acao: 'entrevistar', dados: { bot: 'radar', vaga: 'vaga do líder' } })).erro, false);
      return fim(feito);
    };
    await c.conversar('bot:dr-night', 'chama a entrevista do radar');
    const m = await minha('bot:dr-night', /vaga do líder/);
    assert.equal(m.meta.digitou, undefined);
    assert.equal(m.meta.clicou, undefined);
  });
});
