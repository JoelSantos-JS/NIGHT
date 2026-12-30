import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ficha, fim, montarCasa } from './casa-ajuda.ts';

const lider = 'dr-night';
const equipe = [ficha(lider, { comanda: true }), ficha('olheiro', { motor: 'codex', web: true }), ficha('produto')];

test('1. Olheiro nasce pausado e só volta pelo dono', async t => {
  const c = await montarCasa(async ({ porta }) => {
    await porta.usar('retomar', { bots: ['olheiro'] });
    return fim('Ok.');
  }, equipe, { conferirAcao: async p => JSON.stringify({ autorizou: p.includes('voltar a trabalhar') }) });
  t.after(() => c.fechar());
  const parado = () => c.casa.conversas.pausado('olheiro');
  assert.ok(parado());
  await c.conversar('bot:' + lider, 'Como vai?');
  assert.ok(parado());
  await c.conversar('bot:' + lider, 'Olheiro pode voltar a trabalhar.');
  assert.ok(!parado());
  await c.fazer('bot-parar', { bot: 'olheiro' });
  await c.fazer('bot-retomar', { bot: 'olheiro' });
  assert.ok(!parado());
});

test('1. ordem do dono passada pelo líder solta o bot pausado', async t => {
  const chamadas: string[] = [];
  const c = await montarCasa(({ pedido }) => {
    chamadas.push(pedido);
    return fim(chamadas.length === 1 ? 'Vou verificar.\n```night_mandar\n[{"para":"produto","objetivo":"Revisar a oferta","espera_resposta":true}]\n```' : 'Confira.');
  }, equipe);
  t.after(() => c.fechar());
  await c.fazer('bot-parar', { bot: 'produto' });
  await c.conversar('bot:' + lider, 'Confira a oferta');
  await c.ate(() => chamadas.length >= 2);
  assert.ok(!c.casa.conversas.pausado('produto'));
  assert.match(chamadas[1]!, /Revisar a oferta/);
});

test('2. só o pedido atual ao juiz autoriza o líder a aceitar Modelar ideia', async t => {
  const julgados: string[] = [];
  let id = '';
  const c = await montarCasa(async ({ porta, pedido }) => {
    if (pedido.includes('Modela a ideia I12')) return fim('Ficha pronta.');
    await porta.usar('painel_fazer', { acao: 'sugestao', dados: { id, aceita: true } });
    return fim('Ok.');
  }, equipe, { conferirAcao: async p => {
    julgados.push(p);
    return JSON.stringify({ autorizou: p.includes('Quero a ficha da I12') });
  } });
  t.after(() => c.fechar());
  const r = c.casa.ronda;
  r.sugerir({ chave: 'i', bot: 'olheiro', titulo: 'I12 · Exportação', porque: 'Planilha', pedido: 'Modela a ideia I12 do Caderno de ideias.' });
  id = r.sugestoes()[0]!.id;
  await assert.rejects(c.fazer('sugestao', { id, aceita: true }), /pausado/);
  assert.equal(r.sugestoes().length, 1);
  await c.fazer('bot-retomar', { bot: 'olheiro' });
  await c.conversar('bot:' + lider, 'Qual o horário?');
  assert.equal(r.sugestoes().length, 1);
  assert.ok(julgados.some(p => p.includes('Qual o horário?') && p.includes('I12')));
  await c.conversar('bot:' + lider, 'Quero a ficha da I12');
  assert.equal(r.sugestoes().length, 0);
  await c.ate(async () => (await c.ler('mensagens', { canal: 'bot:olheiro' })).mensagens.some((m: { texto: string }) => m.texto === 'Ficha pronta.'));
  assert.ok(julgados.some(p => p.includes('Quero a ficha da I12') && !p.includes('Qual o horário?')));
});

for (const motor of ['claude', 'codex']) test('4. chat e voz do Olheiro só com ' + motor, async t => {
  const leituras: string[] = [];
  const c = await montarCasa(async ({ porta }) => {
    await porta.usar('documento_ler', { documento: 'Caderno de ideias' });
    const r = await porta.usar('coletar_ideias', { busca: 'lojas', fontes: ['hn'] });
    leituras.push(r.texto);
    return fim('Li o caderno.');
  }, equipe, {
    buscarPagina: async () => ({ corpo: '{"hits":[]}', tipo: 'application/json' }),
    contas: async () => ({ claude: motor === 'claude', codex: motor === 'codex' }),
  });
  t.after(() => c.fechar());
  c.casa.conversas.retomarBots(['olheiro']);
  const [chat] = await c.conversar('bot:olheiro', 'Leia o caderno.');
  assert.equal(chat.texto, 'Li o caderno.');
  const falas: string[] = [];
  await c.casa.falarNaCall('bot:olheiro', 'Leia o caderno.', ['olheiro'], (_, texto) => falas.push(texto), {
    aberta: () => true, sinal: new AbortController().signal, presentes: () => ['olheiro'], mexer: async () => '',
  });
  assert.deepEqual(falas, ['Li o caderno.']);
  assert.equal(leituras.filter(x => x.includes('Sem novidades')).length, 2);
  assert.ok(c.chamadas.every(({ cmd }) => motor === 'claude'
    ? !/Edit|Write|Bash/.test(cmd.args[cmd.args.indexOf('--tools') + 1]!) : cmd.args.includes('read-only')));
  assert.deepEqual(c.chamadas.map(x => x.cmd.bin), Array(2).fill(motor === 'claude' ? 'c' : 'x'));
});
