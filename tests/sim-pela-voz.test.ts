import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { CallComBots } from '../src/app/call.ts';
import { VozAoVivo } from '../src/app/voz-ao-vivo.ts';
import { VozDireta } from '../src/app/voz-direta.ts';
import { ficha, fim, montarCasa, type Roteiro } from './casa-ajuda.ts';

let c: Awaited<ReturnType<typeof montarCasa>>;
let roteiro: Roteiro;
const bot = 'dr-night';
const perguntas: string[] = [];
before(async () => {
  c = await montarCasa((x) => roteiro(x), [ficha(bot, { comanda: true }), ficha('chefe'), ficha('escritor')], {
    tela: { disponivel: () => true, medir: async () => ({ largura: 800, altura: 600, janela: 'Editor', x: 1, y: 1 }), foto: async () => Buffer.from('png'), fazer: async () => {} },
    perguntar: async (p) => {
      if (p.includes('<dono>Consegue ver minha tela agora?</dono>') && p.includes('educadamente')) return '{"pediu":true}';
      if (!p.includes('"decisao"')) return '{}';
      perguntas.push(p);
      const { fala } = JSON.parse(p.split('\n').at(-1)!);
      return JSON.stringify({ decisao: fala === 'vá em frente' ? 'sim' : fala === 'deixa quieto' ? 'nao' : null });
    },
  });
});
after(async () => { await c?.fechar(); });

test('a demora libera a ponte em silêncio e entrega a resposta depois', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const voz = new VozAoVivo({ pedir: async () => ({ texto: '' }) });
  const ditas: string[] = [];
  voz.dizer = async (s) => { ditas.push(s); return true; };
  let terminar!: () => void;
  const call = new CallComBots({
    bot: () => null, bots: () => [], lead: bot, principal: voz, novaVoz: () => voz,
    abrir: async () => ({ canal: `bot:${bot}`, desde: 1 }), acabou: () => {},
    responder: async (_canal, _texto, _quem, _presentes, falar, controle) => {
      controle.passo!(bot, 'WebSearch');
      t.mock.timers.tick(11_999);
      assert.deepEqual(ditas, []);
      t.mock.timers.tick(24_001);
      await new Promise<void>((ok) => { terminar = ok; });
      falar(bot, 'Achei.');
    },
  });
  const r = await call.pedir('Pesquise');
  assert.deepEqual(ditas, []);
  terminar();
  assert.equal(await r.depois, 'Achei.');
  await call.encerrar();
});

function ligar(outros: string[] = []) {
  const ditas: string[] = [];
  const principal = new VozAoVivo({ pedir: async () => ({ texto: '' }) });
  principal.dizer = async (texto) => { ditas.push(texto); return true; };
  const call = new CallComBots({
    bot: (nome) => ({ nome, voz: 'ember', titulo: nome, personalidade: null }), bots: () => [],
    lead: bot, comecaCom: outros, principal, novaVoz: () => principal,
    abrir: (p) => c.casa.abrirCall(p, null),
    responder: (canal, texto, quem, _, falar, controle) => c.casa.falarNaCall(canal, texto, quem, falar, controle),
    acabou: () => {},
  });
  call.comecar();
  return { call, ditas };
}

function pedir(ferramenta = 'usar a tela') {
  roteiro = async ({ sinal, porta }) => {
    const texto = c.casa.conversas.pedidoDele(bot);
    if (texto !== 'olhe agora') return fim('Continuo aqui.');
    if (ferramenta === 'usar a tela') {
      const v = await porta.usar('tela_ver', { para: 'conferir a janela do editor' });
      return fim(v.erro ? 'Recusado.' : 'Autorizado.');
    }
    const r = await c.casa.aprovacoes.pedir({ bot, ferramenta, resumo: 'Conferir a janela', detalhe: 'Janela do editor' }, sinal);
    return fim(r === 'sim' ? 'Autorizado.' : 'Recusado.');
  };
}

test('pergunta educada para olhar agora passa pelo juiz da tela', async () => {
  const { call } = ligar();
  roteiro = async ({ porta }) => fim((await porta.usar('tela_ver', { para: 'ler a janela', pedido_dele: 'Consegue ver minha tela agora?' })).erro ? 'Falhou.' : 'Vi.');
  try {
    assert.equal((await call.pedir('Consegue ver minha tela agora?')).texto, 'Vi.');
    assert.deepEqual(call.pendentes, []);
  } finally { await call.encerrar(); }
});

for (const [fala, resposta] of [['vá em frente', 'Autorizado.'], ['deixa quieto', 'Recusado.']] as const) {
  test(fala + ' decide só depois do aviso, outra pergunta não fica presa', async () => {
    const { call, ditas } = ligar();
    pedir();
    try {
      const r = await call.pedir('olhe agora');
      assert.equal(r.calado, true);
      assert.match(ditas[0]!, /conferir a janela.*voz.*cartão/);
      const id = call.pendentes[0]!;
      assert.ok(id);
      assert.equal((await call.ouvir()!('E aí?')).texto, 'Continuo aqui.');
      assert.deepEqual(call.pendentes, [id]);
      await call.ouvir()!(fala);
      assert.match(perguntas.at(-1)!, /janela do editor/);
      assert.equal(await r.depois, resposta);
      assert.deepEqual(call.pendentes, []);
    } finally { await call.encerrar(); }
  });
}

test('publicação exige toque, mesmo com autorização falada', async () => {
  const { call, ditas } = ligar();
  pedir('publicar app');
  try {
    const r = await call.pedir('olhe agora');
    assert.match(ditas[0]!, /toque no cartão/);
    const n = perguntas.length;
    await call.ouvir()!('vá em frente');
    assert.equal(perguntas.length, n);
    await c.casa.aprovacoes.decidir(call.pendentes[0]!, false);
    assert.equal(await r.depois, 'Recusado.');
  } finally { await call.encerrar(); }
});

test('grupo reaproveitado troca os participantes e não traz o assunto anterior', async () => {
  roteiro = async () => fim('Tudo certo.');
  const a = ligar(['chefe']).call;
  await a.pedir('assunto antigo');
  await a.encerrar();
  const b = ligar(['escritor']).call;
  await b.pedir('outro assunto');
  await b.encerrar();
  const canais = (await c.casa.store.canais()).filter((x) => x.nome === 'Ligações');
  assert.equal(canais.length, 1);
  assert.deepEqual(canais[0]!.bots, [bot, 'escritor']);
  assert.doesNotMatch(c.chamadas.at(-1)!.pedido, /assunto antigo/);
});

test('delegação do modelo, eco e turno anterior ao aviso não decidem', async () => {
  const v = new VozAoVivo({ pedir: async () => ({ texto: '' }), criarCliente: () => new VozDireta({
    abrirVoz: async (_sdp, _regra, voz) => ({ sdp: 'v=0 resposta', voz }),
  }) });
  const falas: string[] = [];
  let anunciado = false;
  const { sessionId } = await v.iniciar('v=0', { ouvirCartao: () => {
    const vale = anunciado;
    return async (t) => { if (vale) falas.push(t); return { calado: true, texto: '' }; };
  } });
  const turno = (id: string, transcript?: string) => ({ type: transcript ? 'turn.done' : 'turn.created', turn: { id, role: 'user', transcript } });
  try {
    v.receberCanal(sessionId, [turno('antes')]);
    anunciado = true;
    v.anunciar({ tipo: 'transcricao', papel: 'night', quem: bot, texto: 'Pode continuar.' });
    v.receberCanal(sessionId, [turno('antes', 'sim'), turno('eco'), turno('eco', 'Pode continuar.'),
      { type: 'delegation.created', item: { id: 'd', content: [{ text: 'sim' }] } }, turno('nova'), turno('nova', 'vá em frente')]);
    assert.deepEqual(falas, ['vá em frente']);
  } finally { await v.pararTudo(); }
});
