// A voz direta (do jeito do Soaken): login próprio, uma voz por bot, e os recados pelo canal da ligação.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ContaChatGpt, type ChavesDaConta } from '../src/app/conta-chatgpt.ts';
import { pedacos, VozDireta, sonsDaFala } from '../src/app/voz-direta.ts';
import { pareceEco, VozAoVivo, type RespostaNight } from '../src/app/voz-ao-vivo.ts';
import { ordemDeParar } from '../src/bots/intencao.ts';

const jwt = (o: object) => `x.${Buffer.from(JSON.stringify(o)).toString('base64url')}.y`;
const ACESSO = jwt({ 'https://api.openai.com/auth': { chatgpt_account_id: 'conta-1' } });
function guarda(inicio: ChavesDaConta | null = null) { let v = inicio ? JSON.stringify(inicio) : null; return { ler: () => v, guardar: (x: string) => { v = x; }, tirar: () => { v = null; } }; }
const boas = (m: Partial<ChavesDaConta> = {}): ChavesDaConta => ({ access: ACESSO, refresh: 'r1', vence: Date.now() + 3_600_000, conta: 'conta-1', ...m });
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

describe('conta do ChatGPT para a voz', () => {
  test('entrar: abre a volta aqui, troca o código, guarda; volta forjada não derruba', async () => {
    const g = guarda(); const pedidos: string[] = [];
    const c = new ContaChatGpt({ guarda: g, porta: 14_551, fetch: (async (u: string, i: RequestInit) => { pedidos.push(String(i.body)); assert.match(String(u), /\/oauth\/token$/); return Response.json({ access_token: ACESSO, refresh_token: 'r', expires_in: 3600 }); }) as typeof fetch });
    const { url, fim } = await c.entrar(); const u = new URL(url);
    assert.equal(u.searchParams.get('code_challenge_method'), 'S256'); assert.equal(c.entrou, false);
    assert.equal((await fetch('http://127.0.0.1:14551/auth/callback?state=errado&code=x')).status, 400); assert.equal(c.noMeio, true);
    assert.equal((await fetch(`http://127.0.0.1:14551/auth/callback?state=${u.searchParams.get('state')}&code=abc`)).status, 200);
    assert.equal(await fim, true); assert.equal(c.entrou, true); assert.match(pedidos[0]!, /code_verifier=/);
    let desligou = 0; c.aoSair = () => { desligou++; }; c.sair(); assert.equal(c.entrou, false); assert.equal(desligou, 1, 'a ligação aberta desliga junto');
  });
  test('chave vencendo renova uma vez só, mesmo com duas ligações juntas; recusada, pede login', async () => {
    let n = 0; const g = guarda(boas({ vence: Date.now() + 1000 }));
    const c = new ContaChatGpt({ guarda: g, fetch: (async () => { n++; return Response.json({ access_token: ACESSO, refresh_token: 'r2', expires_in: 3600 }); }) as unknown as typeof fetch });
    const [a, b] = await Promise.all([c.chaves(), c.chaves()]); assert.equal(n, 1); assert.equal(a.refresh, 'r2'); assert.equal(b.refresh, 'r2');
    const d = new ContaChatGpt({ guarda: guarda(boas({ vence: 0 })), fetch: (async () => new Response('', { status: 400 })) as unknown as typeof fetch });
    await assert.rejects(d.chaves(), /Entre de novo/); assert.equal(d.entrou, false);
  });
  test('só recusa do modelo ativa a reserva até sair ou trocar de conta', async () => {
    const g = guarda(boas());
    let falha = 'invalid SDP';
    const c = new ContaChatGpt({ guarda: g, fetch: async () => {
      const erro = falha; falha = '';
      return erro ? new Response(erro, { status: 400 }) : new Response('v=0 resposta');
    } });
    const modelo = async () => (await c.abrirVoz('v=0', '', 'cove')).modelo;
    await assert.rejects(modelo());
    assert.equal(await modelo(), 'gpt-live-1.2');
    falha = 'model_not_found';
    assert.equal(await modelo(), 'gpt-live-1-codex');
    assert.equal(await modelo(), 'gpt-live-1-codex');
    g.guardar(JSON.stringify(boas({ conta: 'outra' })));
    assert.equal(await modelo(), 'gpt-live-1.2');
    const antiga = new VozDireta(c);
    await antiga.pedir('thread/realtime/start', { transport: { sdp: 'v=0' } });
    antiga.doNavegador({ type: 'error', antes: true, error: { code: 'invalid_sdp' } });
    assert.equal(await modelo(), 'gpt-live-1.2');
    c.recusouNaAbertura('gpt-live-1.2');
    c.sair(); g.guardar(JSON.stringify(boas({ conta: 'outra' })));
    antiga.doNavegador({ type: 'error', antes: true, error: { code: 'model_not_found' } });
    assert.equal(await modelo(), 'gpt-live-1.2');
  });
  test('abre com a voz do bot e só os 4 campos que a conta aceita; voz recusada cai na reserva', async () => {
    const corpos: any[] = [];
    const c = new ContaChatGpt({ guarda: guarda(boas()), fetch: (async (_u: string, i: RequestInit) => { const b = JSON.parse(String(i.body)); corpos.push(b); return b.session.audio.output.voice === 'neer' ? new Response('voice neer not available', { status: 422 }) : new Response('v=0 resposta'); }) as unknown as typeof fetch });
    assert.deepEqual(await c.abrirVoz('v=0 o', 'regra', 'ember'), { sdp: 'v=0 resposta', voz: 'ember', modelo: 'gpt-live-1.2' });
    assert.deepEqual(Object.keys(corpos[0].session).sort(), ['audio', 'delegation', 'instructions', 'model']);
    assert.equal((await c.abrirVoz('v=0 o', 'regra', 'neer')).voz, 'cove');
    // Recusou só depois de abrir, pelo canal: a próxima ligação já vai com o modelo que sempre funcionou.
    c.recusouNaAbertura('gpt-live-1.2');
    assert.equal((await c.abrirVoz('v=0 o', '', 'ember')).modelo, 'gpt-live-1-codex');
    c.recusouNaAbertura('gpt-live-1-codex');
    assert.equal((await c.abrirVoz('v=0 o', '', 'ember')).modelo, 'gpt-live-1-codex');
    const cheio = new ContaChatGpt({ guarda: guarda(boas()), fetch: (async () => new Response('usage limit', { status: 429 })) as unknown as typeof fetch });
    await assert.rejects(cheio.abrirVoz('v=0', '', 'cove'), /limite de voz/);
  });
});

test('a gravação remove pausas e marcas partidas entre turnos da mesma voz', () => {
  const voz = new VozDireta({ abrirVoz: async () => { throw Error(); } });
  const falas: string[] = [];
  voz.on('notificacao', m => { if (m.method.endsWith('/done') && m.params.text) falas.push(m.params.text); });
  const partes = ['Eu não montaria o<break time="120ms"/> plano.', '[ri', '] Pra fazer produto', 'Outra<bre', 'ak time="50ms"/> frase.'];
  for (const [i, transcript] of partes.entries()) voz.doNavegador({ type: 'turn.done', turn: { role: 'assistant', id: String(i), transcript } });
  assert.deepEqual(falas, ['Eu não montaria o plano.', 'Pra fazer produto', 'Outra', 'frase.']);
});

test('risada e suspiro da voz viram palavra na transcrição', () => {
  assert.equal(sonsDaFala('Custa caro. [laugh] Foi separado? [sigh] É. [click]'), 'Custa caro. (risos) Foi separado? (suspiro) É.');
});

describe('ligação direta', () => {
  function bancada(pedir: (t: string) => Promise<RespostaNight> = async (t) => ({ texto: `feito: ${t}` })) {
    const aberturas: { regra: string; voz: string }[] = []; const pedidos: string[] = [];
    const v = new VozAoVivo({
      pedir: (t) => { pedidos.push(t); return pedir(t); }, contarParadaMs: 60,
      criarCliente: () => new VozDireta({ abrirVoz: async (_s, regra, voz) => { aberturas.push({ regra, voz }); return { sdp: 'v=0 r', voz }; } }),
      ehParar: (t) => ordemDeParar(t) !== null,
    });
    const canal = () => v.canalDesde(0).map((c) => c.e as any); const texto = (e: any) => e.content[0].text as string;
    return { v, aberturas, pedidos, canal, texto };
  }
  const disse = (id: string, role: string, transcript: string) => ({ type: 'turn.done', turn: { id, role, transcript } });
  const delegou = (id: string, text: string) => ({ type: 'delegation.created', item: { id, content: [{ text }] } });

  test('cada bot abre com a própria voz, sem Codex; a regra vai na abertura e de novo em silêncio', async () => {
    const b = bancada(); const r = await b.v.iniciar('v=0 o', { voz: 'ember', regra: 'Você é o Radar.', quem: 'radar' });
    assert.equal(r.sdp, 'v=0 r'); assert.equal(b.aberturas[0]!.voz, 'ember'); assert.match(b.aberturas[0]!.regra, /Radar/);
    assert.equal(b.canal()[0].channel, 'commentary'); assert.match(b.texto(b.canal()[0]), /Radar/); await b.v.pararTudo();
  });
  test('o pedido vai ao DarkLune e a resposta volta para aquele pedido, uma vez só', async () => {
    const b = bancada(); const { sessionId } = await b.v.iniciar('v=0 o');
    assert.equal(b.v.receberCanal('outra', [delegou('d1', 'x')]), false);
    b.v.receberCanal(sessionId, [delegou('d1', 'qual o gasto de hoje?'), delegou('d1', 'qual o gasto de hoje?')]); await espera(30);
    assert.deepEqual(b.pedidos, ['qual o gasto de hoje?']);
    const e = b.canal().at(-1); assert.equal(e.type, 'delegation.context.append'); assert.equal(e.delegation_item_id, 'd1'); assert.match(b.texto(e), /feito: qual o gasto/); await b.v.pararTudo();
  });
  test('"para tudo" é cumprido na hora em que a frase acaba, mesmo que a voz não repasse; repassado, não roda de novo', async () => {
    const b = bancada(async () => ({ texto: 'Parei tudo: 1 bot (Radar).' })); const { sessionId } = await b.v.iniciar('v=0 o');
    b.v.receberCanal(sessionId, [disse('t1', 'user', 'Para tudo, para tudo!')]); await espera(150);
    assert.equal(b.pedidos.length, 1); assert.match(b.texto(b.canal().at(-1)), /Parei tudo/); assert.equal(b.canal().at(-1).channel, 'speakable');
    b.v.receberCanal(sessionId, [delegou('d2', 'para tudo')]); await espera(30);
    assert.equal(b.pedidos.length, 1); assert.match(b.texto(b.canal().at(-1)), /já contou/); await b.v.pararTudo();
  });
  test('duas ordens seguidas: "para o radar" e logo "para tudo" cumprem as duas; a mesma frase repetida, não', async () => {
    const b = bancada(async (t) => ({ texto: /tudo/.test(t) ? 'Parei tudo: 1 bot (Design).' : 'Parei o que rodava aqui.' })); const { sessionId } = await b.v.iniciar('v=0 o');
    b.v.receberCanal(sessionId, [disse('t1', 'user', 'para aí')]); b.v.receberCanal(sessionId, [disse('t2', 'user', 'para aí')]); b.v.receberCanal(sessionId, [disse('t3', 'user', 'para tudo')]); await espera(150);
    assert.deepEqual(b.pedidos, ['para aí', 'para tudo']); assert.ok(b.canal().some((e: any) => /Parei tudo/.test(b.texto(e)))); await b.v.pararTudo();
  });
  test('o que a caixa de som devolve pelo microfone não vira pedido', async () => {
    const b = bancada(); const { sessionId } = await b.v.iniciar('v=0 o');
    b.v.receberCanal(sessionId, [disse('a', 'assistant', 'O radar terminou a busca de ofertas de inglês agora há pouco.'), disse('b', 'user', 'o radar terminou a busca de ofertas de inglês agora'), delegou('c', 'O radar terminou a busca de ofertas de inglês')]); await espera(30);
    assert.equal(b.pedidos.length, 0); assert.ok(!b.v.eventosDesde(0).some((e) => e.tipo === 'transcricao' && e.papel === 'voce')); await b.v.pararTudo();
    assert.equal(pareceEco('para tudo', ['vou parar tudo agora']), false, 'frase curta nunca é eco');
  });
  test('pedaços de até 500 bytes sem quebrar letra', () => {
    const t = 'ção '.repeat(400); const p = pedacos(t); assert.equal(p.join(''), t); assert.ok(p.every((x) => Buffer.byteLength(x) <= 500));
  });
});
