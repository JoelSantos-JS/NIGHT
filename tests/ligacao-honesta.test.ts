import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setTimeout as esperar } from 'node:timers/promises';
import { CallComBots, conversaDaEquipe, type ControleDaLigacao } from '../src/app/call.ts';
import { VozAoVivo } from '../src/app/voz-ao-vivo.ts';
import { VozDireta } from '../src/app/voz-direta.ts';
import { lerBot } from '../src/bots/registry.ts';
import { conferirPromessa } from '../src/casa/comprovantes.ts';
import { ficha, fim, linha, montarCasa } from './casa-ajuda.ts';

const lead = 'dr-night', canal = 'bot:' + lead;
const bots = [lead, 'marketing', 'produto'].map(nome => ficha(nome, { motor: 'codex', comanda: nome === lead }));

const falarCom = (c: Awaited<ReturnType<typeof montarCasa>>) => {
  const responder = conversaDaEquipe(c.casa), falas: string[] = [];
  const controle = { aberta: () => true, presentes: () => [lead], livre: true, trabalho: false,
    mexer: async () => '', resultado: (t: string) => { falas.push('resultado/' + t); } } as unknown as ControleDaLigacao;
  return { falas, dizer: (texto: string, extra = {}) => responder(canal, texto, [lead], [lead], (b, t) => falas.push(b + '/' + t), { ...controle, ...extra } as ControleDaLigacao) };
};

test('a resposta antes da queda fica na conversa, na voz e no histórico, separada do erro', async t => {
  const resposta = 'Joel, o evento completo fica em R$ 1.234. O aluguel do som custa 503 reais.';
  const c = await montarCasa(async () => [fim(resposta), linha({ type: 'turn.failed', error: { message: 'ECONNRESET' } })].join('\n'), bots);
  t.after(() => c.fechar());
  const { falas, dizer } = falarCom(c);
  await dizer('Pesquise o evento.');
  const m = (await c.casa.store.mensagens(canal)).at(-1)!;
  assert.equal(m.estado, 'falhou');
  assert.ok(m.texto.startsWith(resposta));
  assert.match(m.texto, /Continuar/);
  assert.equal(m.meta.erro, 'ECONNRESET');
  assert.doesNotMatch(JSON.stringify(m.meta.falta), /1.234/);
  assert.deepEqual(falas, [lead + '/' + m.texto]);
  await dizer('E o hotel?');
  assert.ok(c.chamadas.at(-1)!.pedido.includes('1.234'));
});

test('o modelo distingue uma resposta completa de uma espera antes de abrir trabalho', async t => {
  let resolveu = true;
  const c = await montarCasa(async () => fim('Foram duas.'), bots, { perguntar: async () => resolveu ? 'sim' : 'não' });
  t.after(() => c.fechar());
  const { dizer } = falarCom(c);
  await dizer('Qual a soma?', { jaDisse: 'Duas.' });
  assert.equal(c.chamadas.length, 0);
  // Tarefa explícita não espera outra IA decidir: o próprio agente recebe o que a voz já disse.
  await dizer('Quanto deu?', { jaDisse: 'Duas.', trabalho: true });
  assert.equal(c.chamadas.length, 1);
  assert.match(JSON.stringify(c.chamadas[0]), /já falou isto a Joel/);
  resolveu = false;
  await dizer('Confira as vendas.', { jaDisse: 'Estou vendo.' });
  assert.equal(c.chamadas.length, 2);
});

test('o líder muda só a própria personalidade por pedido direto e pode desfazer', async t => {
  const pedido = 'Assuma o jeito de um poeta.';
  let erro;
  const c = await montarCasa(async ({ porta }) => {
    const r = await porta.usar('mudar_em_mim', { pedido_dele: pedido, resumo: 'fala como poeta', personalidade: 'Fala em versos.', papel: 'Outro cargo.' });
    erro = r.erro ? r.texto : '';
    return fim('Já te respondo em verso.');
  }, bots, { perguntar: async () => '{"pediu":true}' });
  t.after(() => c.fechar());
  const principal = new VozAoVivo({ pedir: async () => ({ texto: '' }),
    criarCliente: () => new VozDireta({ abrirVoz: async (_, __, voz) => ({ sdp: 'v=0', voz }) }) });
  const call = new CallComBots({ principal, lead, livre: true, filaUnica: true,
    bots: () => c.orquestra.comVoz(), bot: n => c.orquestra.comVoz().find(b => b.nome === n) ?? null,
    novaVoz: () => principal, responder: conversaDaEquipe(c.casa), abrir: async () => ({ canal, desde: 1 }), acabou() {} });
  t.after(async () => { await call.encerrar(); await principal.pararTudo(); });
  await principal.iniciar('v=0', call.opcoesLivres(lead));
  call.comecar();
  await falarCom(c).dizer(pedido);
  assert.equal(erro, '');
  const ficha = c.casa.equipe.ficha(lead)!;
  assert.equal(ficha.secoes.Personalidade, 'Fala em versos.');
  assert.equal(ficha.secoes.Papel, bots[0]!.secoes.Papel);
  assert.match(JSON.stringify(principal.canalDesde(0)), /Adote agora.*Fala em versos/);
  const id = (await c.casa.store.mudancas(1))[0]!.id;
  await c.casa.principal.desfazer(id);
  assert.notEqual(c.casa.equipe.ficha(lead)!.secoes.Personalidade, 'Fala em versos.');
});

test('traço em resposta a uma cobrança não vira silêncio', async t => {
  let n = 0;
  const c = await montarCasa(async () => fim(++n === 1 ? '—' : 'Ainda não chegou nada da Produto.'), bots);
  t.after(() => c.fechar());
  const { falas, dizer } = falarCom(c);
  await dizer('E aí?');
  assert.deepEqual(falas, [lead + '/Ainda não chegou nada da Produto.']);
  assert.equal(n, 2);
});

test('concordância declarada fica em silêncio sem uma segunda rodada', async t => {
  let n = 0;
  const c = await montarCasa(async () => { n++; return fim('— ok'); }, bots);
  t.after(() => c.fechar());
  const { falas, dizer } = falarCom(c);
  await dizer('Beleza');
  assert.deepEqual(falas, []);
  assert.equal(n, 1);
});

test('o agente sabe o que a voz já respondeu e não fala de novo', async t => {
  const vistos: string[] = [];
  const c = await montarCasa(async cmd => { vistos.push(JSON.stringify(cmd)); return fim('— ok'); }, bots);
  t.after(() => c.fechar());
  const { falas, dizer } = falarCom(c);
  await dizer('Feijão ou macarrão?', { jaDisse: 'Feijão, sem pensar.' });
  assert.deepEqual(falas, []);
  assert.equal(vistos.length, 1);
  assert.match(vistos[0]!, /já falou isto a Joel[\s\S]*Feijão, sem pensar/);
});

test('traço de complemento da mesma fala continua mudo', async t => {
  let n = 0;
  const c = await montarCasa(async () => { n++; return fim('—'); }, bots);
  t.after(() => c.fechar());
  const { falas, dizer } = falarCom(c);
  await dizer('com calma', { complementoDe: { texto: 'Veja o preço', marca: '[RESPOSTA]' } });
  assert.deepEqual(falas, []);
  assert.equal(n, 1);
});

test('promessa sem nenhuma ação volta para o bot fazer', async t => {
  const pedidos: string[] = [];
  let n = 0;
  const c = await montarCasa(async cmd => {
    pedidos.push(cmd.pedido);
    return fim(++n === 1 ? 'Vou pedir ao Produto três exemplos.' : 'O Produto entregou os três.');
  }, bots, { conferirAcao: async (p: string) => p.includes('"promessa"') ? '{"promessa":true}' : '{"falsa":false}' });
  t.after(() => c.fechar());
  const { falas, dizer } = falarCom(c);
  const ditas: string[] = [];
  await dizer('Quero três exemplos do Produto', { corrigir: (_: string, texto: string) => ditas.push(texto) });
  await c.ate(() => ditas.length === 1);
  assert.deepEqual(falas, [lead + '/Vou pedir ao Produto três exemplos.']);
  assert.deepEqual(ditas, ['O Produto entregou os três.']);
  assert.match(pedidos[1]!, /nada começou/);
});

test('só o juiz decide o que é promessa, e falha dele não atrapalha', async () => {
  assert.equal(await conferirPromessa(async () => '{"promessa":false}', 'E aí?', 'Quer que eu peça?'), null);
  assert.equal(await conferirPromessa(async () => { throw Error('fora'); }, 'a', 'Vou fazer'), null);
  assert.equal(await conferirPromessa(async () => assert.fail('traço não consulta'), 'a', '—'), null);
  assert.match((await conferirPromessa(async () => '{"promessa":true}', 'a', 'Vou fazer'))!, /Comece agora/);
});

test('ordem nova do dono vence a pausa antiga, e a pausa nova vence a ordem', async t => {
  const c = await montarCasa(async () => fim('ok'), bots);
  t.after(() => c.fechar());
  const x = c.casa.conversas;
  const antes = Date.now() - 1000;
  await x.pararOutros(lead, ['produto']);
  assert.equal(x.liberarPeloDono('produto', antes), false);
  assert.ok(x.pausado('produto'));
  assert.equal(x.liberarPeloDono('produto', Date.now() + 5), true);
  assert.equal(x.pausado('produto'), false);
  assert.equal(x.podeSeguir('produto', antes), false, 'o trabalho antigo continua parado');
});

async function ligar(t: TestContext) {
  const criar = () => new VozAoVivo({
    criarCliente: () => new VozDireta({ abrirVoz: async (_, __, voz) => ({ sdp: 'v=0', voz }) }),
    pedir: async () => { throw Error('Fora da ligação'); },
  });
  const principal = criar();
  const fichas = bots.map(b => ({ ...b, personalidade: null, genero: 'feminino' as const }));
  const call = new CallComBots({
    lead, principal, livre: true, filaUnica: true, bots: () => fichas,
    bot: nome => fichas.find(b => b.nome === nome) ?? null, novaVoz: criar,
    abrir: async () => ({ canal, desde: 1 }), responder: async () => {}, acabou() {},
  });
  t.after(async () => { await call.encerrar(); await principal.pararTudo(); });
  await principal.iniciar('v=0', call.opcoesLivres(lead));
  await call.mexer({ acao: 'trazer', bots: ['marketing', 'produto'] });
  const abrir = async (bot: string) => {
    const { sessionId } = await call.abrirFalante(bot, 'v=0');
    call.receberCanal(sessionId, [{ type: 'canal.aberto' }]);
    return { diz(texto: string) {
      const turn = { id: bot + texto, role: 'assistant' };
      call.receberCanal(sessionId, [{ type: 'turn.created', turn }, { type: 'turn.done', turn: { ...turn, transcript: texto } }]);
    } };
  };
  const ate = async (pronto: () => boolean) => { for (let i = 0; i < 100 && !pronto(); i++) await esperar(50); assert.ok(pronto(), 'não saiu'); };
  return { call, abrir, ate };
}

test('cada bot mandado sair se despede com a própria voz e sai sozinho', async t => {
  const { call, abrir, ate } = await ligar(t);
  const marketing = await abrir('marketing'), produto = await abrir('produto');
  const r = await call.mexer({ acao: 'pedir_saida', bots: ['marketing', 'produto'] });
  assert.match(r, /por conta própria/);
  assert.deepEqual(call.convidados, ['marketing', 'produto'], 'ninguém foi expulso');
  marketing.diz('Fui, Joel.');
  await ate(() => !call.convidados.includes('marketing'));
  assert.deepEqual(call.convidados, ['produto']);
  produto.diz('Até já.');
  await ate(() => !call.convidados.length);
  assert.ok(call.emAndamento);
});

test('quem ainda não tem voz sai do mesmo jeito, e tirar continua imediato', async t => {
  const { call, ate } = await ligar(t);
  await call.mexer({ acao: 'pedir_saida', bots: ['marketing'] });
  await ate(() => !call.convidados.includes('marketing'));
  await call.mexer({ acao: 'tirar', bots: ['produto'] });
  assert.deepEqual(call.convidados, []);
});

test('ficha sem proibições do dono é válida e não ganha regra inventada', () => {
  const b = lerBot('/x/tons/BOT.md', '---\nnome: tons\ntitulo: Tons\nmotor: codex\nautonomia: investigar\npasta_saida: tons\n---\n\n# Papel\nEnsina.\n\n# Entradas\n- Pedido\n\n# Saída\n- Resposta\n\n# Pronto quando\n- Conferido\n');
  assert.equal(b.secoes.Nunca, '');
});
