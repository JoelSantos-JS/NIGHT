import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Mao } from '../src/casa/computador.ts';
import { ficha, fim, montarCasa, type Porta } from './casa-ajuda.ts';

const bot = 'dr-night', canal = 'bot:dr-night';
const time = [ficha(bot, { comanda: true })];
const tela: Mao = {
  disponivel: () => true,
  medir: async () => ({ largura: 800, altura: 600, x: 5, y: 5, janela: 'Notas' }),
  foto: async () => Buffer.from('falsa'),
  fazer: async () => {},
};

test('só o cartão libera os pedidos do dono, sem liberar gatilho nem envio, e dá para revogar', async () => {
  let porta: Porta, gestos = 0, enviar = false;
  const c = await montarCasa(async (r) => {
    porta = r.porta;
    const v = await porta.usar('tela_ver', { para: 'ver a nota' });
    if (!v.erro && enviar) {
      await porta.usar('tela_usar', { acao: 'escrever', texto: 'oi', oque: 'escrever na nota' });
      await porta.usar('tela_usar', { acao: 'clicar', x: 5, y: 5, oque: 'enviar a nota', muda_fora: true });
    }
    return fim('ok');
  }, time, {
    tela: { ...tela, fazer: async () => { gestos++; } },
    // Mesmo passando pela confirmação de conteúdo externo, o painel não pode aprovar.
    perguntar: async (p) => JSON.stringify({ pediu: p.includes('<acao>No painel: aprovar') }),
  });
  const cartao = () => c.ate(async () => (await c.ler('inicio')).aprovacoes[0]);
  const liberadas = async () => (await c.ler('conectores')).telasLiberadas;
  try {
    const primeiro = c.conversar(canal, 'confere');
    const a = await cartao();
    const dados = { id: a.id, sim: true, sempre: true };
    await porta!.usar('painel_fazer', { acao: 'aprovar', dados });
    assert.deepEqual(await liberadas(), []);
    assert.equal((await cartao()).id, a.id);
    await c.fazer('aprovar', dados);
    await primeiro;
    assert.deepEqual(await liberadas(), [bot]);
    assert.ok(!c.casa.conectores.ids().includes('@tela'));
    enviar = true;
    const segundo = c.conversar(canal, 'continua');
    const b = await cartao();
    assert.equal(b.ferramenta, 'gesto na tela');
    await c.fazer('aprovar', { id: b.id, sim: false });
    await segundo;
    assert.equal(gestos, 1);
    enviar = false;
    await c.casa.conversas.enviar(canal, { texto: 'aviso automático' });
    const g = await cartao();
    assert.equal(g.ferramenta, 'usar a tela');
    await c.fazer('aprovar', { id: g.id, sim: false });
    await c.ate(async () => !(await c.ler('resumo')).vivos.length);
    await c.fazer('tela-perguntar', { bot });
    assert.deepEqual(await liberadas(), []);
    const ultimo = c.conversar(canal, 'confere');
    const d = await cartao();
    assert.equal(d.ferramenta, 'usar a tela');
    await c.casa.aprovacoes.decidir(d.id, true);
    await ultimo;
    assert.deepEqual(await liberadas(), []);
  } finally { await c.fechar(); }
});

test('o juiz recebe as catorze falas anteriores do dono e a proposta, mesmo sem citação literal', async () => {
  let pergunta = '', viu = false;
  const c = await montarCasa(async ({ porta }) => {
    viu = !(await porta.usar('tela_ver', { para: 'ler a nota', pedido_dele: 'ver a tela' })).erro;
    return fim('ok');
  }, time, { tela, perguntar: async (p) => { if (p.includes('<acao>')) pergunta = p; return '{"pediu": true}'; } });
  try {
    const fala = (texto: string, meta: Record<string, unknown> = { voz: true }) => c.casa.store.criarMensagem({ canal, autor: 'voce', texto, meta });
    const falas = [...Array.from({ length: 10 }, (_, i) => 'papo ' + i), 'olha', 'a nota', 'na tela', 'pode'];
    for (const t of ['descartada', ...falas]) await fala(t);
    await fala('convidado', { digitou: true, pessoaId: 'outra' });
    await fala('gatilho', {});
    await c.casa.store.criarMensagem({ canal, autor: bot, texto: 'Posso olhar agora?' });
    await c.conversar(canal, 'vai');
    assert.ok(viu);
    assert.ok(pergunta.includes('<anteriores>' + JSON.stringify(falas) + '</anteriores>'));
    assert.ok(pergunta.includes('<bot>Posso olhar agora?</bot>'));
    assert.ok(pergunta.includes('<dono>vai</dono>'));
  } finally { await c.fechar(); }
});
