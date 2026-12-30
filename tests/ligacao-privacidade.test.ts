import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { CallComBots, conversaDaEquipe, type ControleDaLigacao } from '../src/app/call.ts';
import { VozAoVivo } from '../src/app/voz-ao-vivo.ts';
import { VozDireta } from '../src/app/voz-direta.ts';
import { Eventos } from '../src/casa/eventos.ts';
import type { Casa } from '../src/casa/casa.ts';
import { montarCasa, fim, ficha } from './casa-ajuda.ts';

async function ligar(t: TestContext, comecaCom = ['produto', 'radar']) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 100_000 });
  const eventos = new Eventos();
  const bots = ['chefe', 'produto', 'radar'].map(nome => ({ nome, titulo: nome, voz: 'marin', personalidade: nome }));
  const criar = () => new VozAoVivo({
    criarCliente: () => new VozDireta({ abrirVoz: async (_, __, voz) => ({ sdp: 'v=0', voz }) }),
    pedir: async () => { throw Error('Saiu da ligação'); },
  });
  const principal = criar();
  const iniciado = Promise.withResolvers<ControleDaLigacao>();
  const terminar = Promise.withResolvers<void>();
  const casa = {
    eventos, store: { lerCanal() {}, canal: async () => null, emEstado: async () => [] },
    conversas: {
      paradoEm: 0, dizer: async () => ({ id: '1', criadoEm: new Date().toISOString() }),
      vez: async (_b: string, _m: unknown, _i: string, _p: boolean, controle: ControleDaLigacao) => {
        iniciado.resolve(controle);
        await terminar.promise;
        return { estado: 'feita', texto: 'Resposta atrasada' };
      },
    },
  } as unknown as Casa;
  let fim: string[] = [];
  const call = new CallComBots({
    principal, lead: 'chefe', livre: true, filaUnica: true, comecaCom, novaVoz: criar,
    bot: nome => bots.find(b => b.nome === nome) ?? null, bots: () => bots,
    abrir: async () => ({ canal: 'teste', desde: 1 }), acabou(_, nomes) { fim = nomes; },
    responder: conversaDaEquipe(casa),
  });
  t.after(async () => { terminar.resolve(); await call.encerrar(); await principal.pararTudo(); });
  await principal.iniciar('v=0', call.opcoesLivres('chefe'));
  call.comecar();
  const ids = new Map<string, string>();
  for (const bot of call.convidados) {
    const { sessionId } = await call.abrirFalante(bot, 'v=0');
    ids.set(bot, sessionId);
    call.receberCanal(sessionId, [{ type: 'canal.aberto' }]);
  }
  function tirar(nome: string, avisar = true) {
    bots.splice(bots.findIndex(b => b.nome === nome), 1);
    if (avisar) eventos.emitir({ tipo: 'mudou', o: 'bots' });
  }
  return { call, principal, tirar, ids, iniciado, terminar, fim: () => fim };
}

test('avisa até quando nenhum convidado da ligação anterior existe mais', async t => {
  const { principal } = await ligar(t, ['ausente']);
  assert.deepEqual(principal.eventosDesde(0).find(e => e.tipo === 'chamar')?.bots, []);
});

test('falha ao recriar a voz de quem tinha a palavra devolve o microfone ao líder', async t => {
  const { call, principal } = await ligar(t);
  await call.mexer({ acao: 'passar', bots: ['produto'] });
  t.mock.method(VozAoVivo.prototype, 'iniciar', async () => { throw Error('sem cliente'); });
  await assert.rejects(call.abrirFalante('produto', 'v=0'), /sem cliente/);
  assert.equal(principal.eventosDesde(0).filter(e => e.tipo === 'palavra').at(-1)?.bot, 'chefe');
});

test('arquivar quem fala corta a sessão no evento, atualiza a tela e cancela a resposta pendente', async t => {
  const { call, principal, tirar, ids, iniciado, terminar, fim } = await ligar(t);
  await call.mexer({ acao: 'passar', bots: ['produto'] });
  const pedido = call.pedir('Veja minha tela');
  const controle = await iniciado.promise;
  tirar('produto');
  assert.deepEqual(principal.eventosDesde(0).filter(e => e.tipo === 'chamar').at(-1)?.bots, ['radar']);
  assert.equal(principal.eventosDesde(0).filter(e => e.tipo === 'palavra').at(-1)?.bot, 'chefe');
  assert.equal(controle.aberta(), false);
  assert.ok(controle.vida?.aborted);
  assert.equal(call.receberCanal(ids.get('produto')!, [{ type: 'canal.aberto' }]), false);
  assert.ok(!call.canalDesde(0).some(c => c.s === ids.get('produto')));
  terminar.resolve();
  await (await pedido).depois;
  await call.desligarPeloPainel();
  assert.deepEqual(fim(), ['chefe', 'radar']);
});

test('a roda confere o cadastro antes de mandar contexto, mesmo antes do aviso da equipe', async t => {
  const { call, principal, tirar, ids } = await ligar(t);
  await call.mexer({ acao: 'roda', fala: 'Assunto privado', posicoes: { chefe: 'contra', produto: 'a favor', radar: 'a favor' } });
  tirar('produto', false);
  t.mock.timers.tick(400);
  assert.equal(principal.eventosDesde(0).filter(e => e.tipo === 'palavra').at(-1)?.bot, 'radar');
  assert.ok(!call.canalDesde(0).some(c => c.s === ids.get('produto')));
  assert.deepEqual(call.convidados, ['radar']);
  assert.doesNotMatch(await call.mexer({ acao: 'ver' }), /Produto/);
  await assert.rejects(call.abrirFalante('produto', 'v=0'));
});

test('remover quem atende fecha a ligação e todos os microfones', async t => {
  const { call, principal, tirar } = await ligar(t);
  tirar('chefe');
  assert.equal(call.emAndamento, false);
  assert.equal(principal.ativa, false);
  assert.deepEqual(call.convidados, []);
  assert.deepEqual(call.canalDesde(0), []);
});

test('uma abertura que termina depois da remoção não reativa a sessão', async t => {
  const { call, tirar } = await ligar(t);
  const abrindo = call.abrirFalante('produto', 'v=0');
  await Promise.resolve();
  tirar('produto');
  await assert.rejects(abrindo);
  assert.deepEqual(call.convidados, ['radar']);
});

test('o encerramento usado pela Casa corta a sessão principal antes de remover a ficha', async t => {
  const { call, principal } = await ligar(t);
  await call.mexer({ acao: 'encerrar' });
  assert.equal(principal.ativa, false);
  assert.deepEqual(principal.canalDesde(0), []);
});

test('uma tela atrasada recebe a lista atual mesmo após o limite de eventos', async t => {
  const { principal, tirar } = await ligar(t);
  const desde = principal.eventosDesde(0).at(-1)!.n;
  tirar('produto');
  for (let i = 0; i < 205; i++) principal.anunciar({ tipo: 'textoPronto', bot: 'chefe', ms: i });
  const eventos = principal.eventosDesde(desde);
  assert.deepEqual(eventos.filter(e => e.tipo === 'chamar').at(-1)?.bots, ['radar']);
  assert.deepEqual(eventos.filter(e => e.tipo === 'vozes').at(-1)?.bots, ['radar']);
});

test('da tela à sessão de voz, arquivar e excluir retiram só o bot escolhido', async t => {
  const c = await montarCasa(() => fim('-'), [ficha('chefe'), ficha('produto'), ficha('radar')], {}, {
    criarClienteVoz: () => new VozDireta({ abrirVoz: async (_, __, voz) => ({ sdp: 'v=0', voz }) }),
  });
  t.after(() => c.fechar());
  const voz = async (rota: string, dados: object) => {
    const r = await fetch(c.base + '/api/voz/' + rota, {
      method: 'POST', headers: { 'content-type': 'application/json', origin: c.base, 'x-night': c.token },
      body: JSON.stringify({ ...dados, token: c.token }),
    });
    const resposta = await r.json();
    assert.equal(r.status, 200, JSON.stringify(resposta));
    return resposta as { sessionId: string; eventos: { tipo: string; bots: string[] }[]; ativa: boolean; ok: boolean };
  };
  const { sessionId } = await voz('iniciar', { sdp: 'v=0', bot: 'chefe', com: ['produto', 'radar'] });
  const canal = (id: string) => voz('canal', { sessionId: id, eventos: [{ type: 'canal.aberto' }] });
  for (const [bot, acao, restantes] of [['produto', 'bot-guardar', ['radar']], ['radar', 'bot-apagar', []]] as const) {
    const convidado = await voz('falante', { sessionId, bot, sdp: 'v=0' });
    assert.ok((await canal(convidado.sessionId)).ok);
    await c.fazer(acao, { bot });
    assert.equal((await canal(convidado.sessionId)).ok, false);
    const painel = await voz('eventos', { sessionId });
    assert.equal(painel.ativa, true);
    for (const tipo of ['chamar', 'vozes']) assert.deepEqual(painel.eventos.filter(e => e.tipo === tipo).at(-1)?.bots, restantes);
    assert.deepEqual(c.casa.ligacao?.aberta(), ['chefe', ...restantes]);
  }
  await c.fazer('bot-guardar', { bot: 'chefe' });
  assert.equal((await voz('eventos', { sessionId })).ativa, false);
});
