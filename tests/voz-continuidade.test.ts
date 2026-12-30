import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { registroVoz } from '../src/app/registro-voz.ts';
import { VozDireta } from '../src/app/voz-direta.ts';
import { Melhorias } from '../src/casa/melhorias.ts';
import { ficha, fim, montarCasa } from './casa-ajuda.ts';

test('falhar antes de criar a sessão ou desligar sem falar desocupa a Casa', async t => {
  let falha = true;
  const c = await montarCasa(() => fim('ok'), [ficha('chefe')], {}, {
    criarClienteVoz: () => {
      if (falha) throw Error('sem cliente de voz');
      return new VozDireta({ abrirVoz: async (sdp, _, voz) => ({ sdp, voz }) });
    },
  });
  t.after(() => c.fechar());
  const voz = (rota: string, dados: object) => fetch(c.base + '/api/voz/' + rota, {
    method: 'POST', headers: { origin: c.base }, body: JSON.stringify({ ...dados, token: c.token }),
  });
  const abrir = () => voz('iniciar', { bot: 'chefe', sdp: 'v=0' });
  const presentes = () => c.casa.ligacao?.aberta();
  assert.equal((await abrir()).status, 502);
  assert.equal(c.casa.emLigacao(), false);
  assert.equal(c.casa.ligacao, null);
  falha = false;
  const { sessionId } = await (await abrir()).json() as any;
  assert.ok(sessionId);
  assert.equal((await voz('iniciar', { bot: 'ausente', sdp: 'v=0' })).status, 400);
  assert.equal(c.casa.emLigacao(), true);
  assert.deepEqual(presentes(), ['chefe']);
  await voz('parar', { sessionId });
  assert.equal(c.casa.ligacao, null);
  assert.equal(registroVoz(c.data).permite(sessionId), false);
});

test('só a última ligação pode voltar após reiniciar e a autorização expira', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000000 });
  const data = mkdtempSync(join(tmpdir(), 'voz-id-'));
  const r = registroVoz(data);
  r.autorizar('a');
  r.autorizar('b');
  assert.equal(registroVoz(data).permite('a'), false);
  assert.equal(registroVoz(data).permite('b'), true);
  t.mock.timers.tick(181000);
  assert.equal(registroVoz(data).permite('b'), false);
});

test('retoma na mesma conversa, mantém velocidade, barra uma aba antiga e informa a casa', async t => {
  const regras: string[] = [];
  const iniciou = Promise.withResolvers<void>(), soltar = Promise.withResolvers<void>();
  const montar = (data?: string) => montarCasa(() => fim('ok'), [ficha('chefe'), ficha('produto')], data ? { data } : {}, {
    criarClienteVoz: () => new VozDireta({ abrirVoz: async (sdp, regra, voz) => {
      regras.push(regra);
      if (sdp === 'v=0 lenta') { iniciou.resolve(); await soltar.promise; }
      return { sdp, voz };
    } }),
  });
  let c = await montar();
  const pasta = c.data;
  t.after(() => c.fechar());
  const voz = async (rota: string, dados: object) => {
    const r = await fetch(c.base + '/api/voz/' + rota, {
      method: 'POST', headers: { 'content-type': 'application/json', origin: c.base },
      body: JSON.stringify({ ...dados, token: c.token }),
    });
    return await r.json() as any;
  };
  const aberta = async () => (await c.ler('resumo')).ligacao;
  assert.equal(await aberta(), false);
  const canal = (await c.casa.abrirCall(['chefe'], null)).canal;
  assert.equal((await c.casa.abrirCall(['chefe', 'produto'], canal)).canal, canal);
  const oferta = { bot: 'chefe', sdp: 'v=0', ritmo: 'calma' };
  const historico = 'voce: O assunto é a cor da capa.';
  const antiga = { ...oferta, retomar: true, sessionId: (await voz('iniciar', oferta)).sessionId };
  const perdida = { sessionId: (await voz('iniciar', oferta)).sessionId, retomar: true, historico };
  assert.ok(antiga.sessionId && perdida.sessionId && antiga.sessionId !== perdida.sessionId);
  await c.fechar();
  c = await montar(pasta);
  assert.equal((await voz('eventos', antiga)).sumiu, false);
  assert.equal((await voz('iniciar', antiga)).encerrada, true);
  assert.equal((await voz('eventos', perdida)).sumiu, true);
  const { sessionId } = await voz('iniciar', { ...oferta, ...perdida, com: ['produto'] });
  assert.ok(sessionId);
  assert.doesNotMatch(regras.at(-1)!, /cor da capa/);
  const inicio = await voz('eventos', { sessionId });
  assert.ok(inicio.canal.some(({ e }: any) => e.channel === 'commentary' && e.content[0].text.includes(JSON.stringify(historico))));
  assert.equal(await aberta(), true);
  assert.deepEqual(c.casa.ligacao?.aberta(), ['chefe', 'produto']);
  assert.equal((await voz('ritmo', { sessionId, ritmo: 'rapida' })).ok, true);
  const convidado = await voz('falante', { sessionId, bot: 'produto', sdp: 'v=0' });
  assert.ok(convidado.sessionId);
  assert.doesNotMatch(regras.at(-1)!, /cor da capa/);
  assert.match(regras.at(-1)!, /Fale rápido/);
  await voz('eventos', { sessionId, queda: 'voltou' });
  const volta = await voz('iniciar', { ...oferta, ...perdida, sessionId, queda: 'failed' });
  assert.equal(volta.sessionId, sessionId);
  assert.equal(volta.ritmo, 'rapida');
  assert.doesNotMatch(regras.at(-1)!, /cor da capa/);
  assert.match(regras.at(-1)!, /Fale rápido/);
  assert.doesNotMatch(regras.at(-1)!, /Fale devagar/);
  const antes = await voz('eventos', { sessionId, queda: 'voltou' });
  assert.ok(!antes.canal.some((x: any) => x.e.channel === 'speakable'));
  await voz('canal', { sessionId, eventos: Array.from({ length: 6 }, (_, i) => ({ type: 'turn.done', turn: { id: String(i), role: 'assistant' } })) });
  const depois = await voz('eventos', { sessionId, desdeCanal: antes.canal.at(-1).n });
  assert.match(JSON.stringify(depois.canal), /Fale rápido/);
  const lenta = voz('iniciar', { sessionId, retomar: true, sdp: 'v=0 lenta' });
  await iniciou.promise;
  await voz('parar', { sessionId });
  assert.equal(await aberta(), false);
  for (const bot of ['chefe', '']) {
    const nova = await voz('iniciar', { ...oferta, bot });
    soltar.resolve();
    assert.equal((await lenta).sdp, undefined);
    assert.equal(nova.ritmo, 'rapida');
    assert.match(regras.at(-1)!, /Fale rápido/);
    assert.equal(await aberta(), true);
    assert.equal(c.casa.ocupada(), true);
    assert.equal((await voz('iniciar', { ...oferta, ...perdida, sessionId })).encerrada, true);
    assert.equal((await voz('eventos', { sessionId: nova.sessionId })).ativa, true);
    await voz('parar', { sessionId: nova.sessionId });
    assert.equal(await aberta(), false);
  }
  assert.equal(registroVoz(pasta).ritmo, 'rapida');
  const log = readFileSync(join(pasta, 'ligacao.log'), 'utf8');
  assert.match(log, /abertura.*\n.*queda servidor.*\n.*volta servidor.*\n.*queda failed.*\n.*volta failed.*\n.*fim/);
  assert.ok(!log.includes(sessionId) && !log.includes('capa'));
});

test('atraso só durante ligação, rotação do arquivo e nenhum motivo livre', t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let agora = 0;
  t.mock.method(performance, 'now', () => agora);
  const pasta = mkdtempSync(join(tmpdir(), 'voz-log-'));
  const arquivo = join(pasta, 'ligacao.log');
  writeFileSync(arquivo, 'x'.repeat(65536));
  const registro = registroVoz(pasta);
  registro.abrir(false);
  registro.informar('conteúdo qualquer');
  agora = 1500; t.mock.timers.tick(500);
  agora += 3300; t.mock.timers.tick(500);
  registro.fechar(false);
  agora += 4000; t.mock.timers.tick(500);
  const log = readFileSync(arquivo, 'utf8');
  assert.match(log, /atraso 2800ms/);
  assert.equal(log.split('atraso').length, 2);
  assert.doesNotMatch(log, /conteúdo/);
  assert.equal(statSync(arquivo + '.1').size, 65536);
});

test('a instalação espera a ligação e continua cancelável', async () => {
  let ativa = true;
  const m = new Melhorias({ raiz: '.', oficina: () => '.', emLigacao: () => ativa });
  const fim = new AbortController();
  const primeira = m.esperarLigacao(fim.signal);
  fim.abort();
  await assert.rejects(primeira, { name: 'AbortError' });
  let terminou = false;
  const outra = m.esperarLigacao().then(() => { terminou = true; });
  await new Promise(ok => setImmediate(ok));
  assert.equal(terminou, false);
  ativa = false;
  await outra;
});
