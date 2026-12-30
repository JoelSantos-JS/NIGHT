import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runInNewContext } from 'node:vm';
import { VozDireta } from '../src/app/voz-direta.ts';
import { VozAoVivo } from '../src/app/voz-ao-vivo.ts';
import { registroVoz } from '../src/app/registro-voz.ts';
import { rotasDoLider } from '../src/casa/http.ts';
import { stripTypeScriptTypes } from 'node:module';
import { ContaChatGpt, FalhaDaConta } from '../src/app/conta-chatgpt.ts';

const inicio = Date.parse('2026-12-25T12:00:00Z');
const janela = (usado: unknown, horas = 5) => ({
  used_percent: usado, limit_window_seconds: horas * 3600, reset_at: inicio / 1000 + horas * 3600,
});
function preparar(fetch?: typeof globalThis.fetch) {
  let agora = inicio;
  let salvo: string | null = JSON.stringify({ access: 'acesso-teste', refresh: 'renovar-teste', conta: 'id-teste', vence: inicio + 86400000 });
  const pedidos: RequestInit[] = [];
  const dados = { plan_type: 'plus', email: 'oculto', rate_limit: {
    allowed: true, limit_reached: false, primary_window: janela(20), secondary_window: janela(30, 168),
  } };
  const conta = new ContaChatGpt({
    agora: () => agora, guarda: { ler: () => salvo, tirar: () => { salvo = null; }, guardar: () => assert.fail() },
    fetch: fetch ?? (async (url, op) => {
      assert.equal(url, 'https://chatgpt.com/backend-api/wham/usage');
      pedidos.push(op!);
      return Response.json(dados);
    }),
  });
  return { conta, pedidos, dados, r: dados.rate_limit, passar: (ms: number) => { agora += ms; } };
}

test('voz consulta só a conta do cofre, divide a leitura, expira em 60 s e esquece ao sair', async () => {
  const { conta, pedidos, passar } = preparar();
  const [a] = await Promise.all([conta.consumo(), conta.consumo()]);
  assert.equal(a?.plano, 'plus');
  assert.deepEqual(a.janelas.map(j => [j.nome, j.usado, j.volta]), [
    ['sessao', 20, '2026-12-25T17:00:00.000Z'], ['semana', 30, '2027-01-01T12:00:00.000Z'],
  ]);
  assert.doesNotMatch(JSON.stringify(a), /oculto|id-teste|acesso-teste|renovar-teste/);
  const op = pedidos[0]!;
  assert.equal(op.method, 'GET');
  assert.equal(new Headers(op.headers).get('authorization'), 'Bearer acesso-teste');
  assert.equal(new Headers(op.headers).get('chatgpt-account-id'), 'id-teste');
  assert.equal(op.redirect, 'error');
  assert.ok(op.signal);
  passar(59999); await conta.consumo();
  assert.equal(pedidos.length, 1);
  passar(1); await conta.consumo();
  assert.equal(pedidos.length, 2);
  conta.sair();
  assert.equal(await conta.consumo(), null);
});

test('uma queda pede leitura nova e só promete a última renovação necessária', async () => {
  const { conta, r } = preparar();
  assert.equal((await conta.consumo())?.limite, false);
  r.primary_window = janela(100);
  assert.equal((await conta.consumo(true))?.volta, '2026-12-25T17:00:00.000Z');
  r.secondary_window = janela(100, 168);
  assert.equal((await conta.consumo(true))?.volta, '2027-01-01T12:00:00.000Z');
  r.primary_window = janela(null);
  r.secondary_window = janela(101, 168);
  r.limit_reached = true;
  const semHora = await conta.consumo(true);
  assert.equal(semHora?.limite, true);
  assert.equal(semHora.volta, null);
  assert.deepEqual(semHora.janelas, []);
});

test('resposta estranha ou janela vencida não vira 0% nem limite', async () => {
  const { conta, r } = preparar();
  r.primary_window = janela('100');
  r.secondary_window.reset_at = inicio / 1000;
  Reflect.deleteProperty(r, 'allowed');
  Reflect.deleteProperty(r, 'limit_reached');
  const d = await conta.consumo();
  assert.equal(d?.limite, null);
  assert.deepEqual(d.janelas, []);
  assert.ok(d.erro);
});

test('aos 10 segundos, aborta até a leitura presa e mantém a cota desconhecida', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let sinal: AbortSignal | null | undefined;
  const { conta } = preparar(async (_, op) => { sinal = op?.signal; return new Promise(() => {}); });
  const espera = conta.consumo();
  await Promise.resolve();
  t.mock.timers.tick(9999);
  assert.equal(sinal?.aborted, false);
  t.mock.timers.tick(1);
  assert.equal(sinal?.aborted, true);
  assert.equal((await espera)?.limite, null);
});

test('troca de conta durante a consulta não entrega dados antigos', async () => {
  const { conta } = preparar();
  const leitura = conta.consumo();
  conta.sair();
  assert.equal(await leitura, null);
});

test('minutos vêm de ligações medidas na janela, sem somar pausas, outra conta em uso ou renovação', async () => {
  const { conta, r, passar } = preparar();
  const medir = async (compartilha = false) => {
    conta.acompanhar(() => compartilha);
    return (await conta.consumo())?.minutosDeVoz;
  };
  assert.equal(await medir(), undefined);
  passar(60000);
  r.primary_window.used_percent = 22;
  assert.equal(await medir(), 39);
  conta.pausarMedida();
  passar(120000);
  r.primary_window.used_percent = 30;
  assert.equal(await medir(), 35);
  passar(60000);
  r.primary_window.used_percent = 34;
  assert.equal(await medir(), 22);
  passar(60000);
  r.primary_window.reset_at += 60;
  assert.equal(await medir(), undefined);
  passar(60000);
  r.primary_window.used_percent = 36;
  assert.equal(await medir(true), undefined);
});

test('Ajustes inclui o cartão de voz com duas barras e retira ao sair', async () => {
  const { conta } = preparar();
  const rotas = rotasDoLider({ contaDaVoz: conta, o: { orquestra: { botsCompletos: () => [] },
    consumo: { ver: async () => [{ id: 'outra' }] } } } as any);
  const lista = async () => await rotas.ler('consumo', new URLSearchParams()) as any[];
  const itens = await lista();
  assert.deepEqual(itens.map(c => c.id), ['outra', 'chatgpt-voz']);
  const js = readFileSync('src/app/tela/consumo.js', 'utf8');
  const cartao = runInNewContext(js.slice(js.indexOf('const local'), js.indexOf('export function consumoDasContas')) + '\ncartao',
    { h: (...args: unknown[]) => args, marca: () => '', traduzir: (t: string) => t, semTraduzir: (f: () => void) => f() });
  const tela = JSON.stringify(cartao(itens[1]));
  for (const item of ['Conta da voz', 'Plano plus', '5 horas', 'Semana', '20%', '30%']) assert.ok(tela.includes(item));
  assert.doesNotMatch(tela, /Tempo estimado/);
  assert.match(JSON.stringify(cartao({ ...itens[1], minutosDeVoz: 39 })), /39 min/);
  conta.sair();
  assert.deepEqual(await lista(), [{ id: 'outra' }]);
});

test('ligacao.log registra limite na abertura e na queda, sem duplicar o desligamento', t => {
  const pasta = mkdtempSync(join(tmpdir(), 'voz-limite-'));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const log = registroVoz(pasta);
  log.fechar('limite');
  log.abrir(false);
  log.informar('canal');
  log.fechar('limite');
  log.fechar(false);
  const linhas = readFileSync(join(pasta, 'ligacao.log'), 'utf8').trim().split('\n');
  assert.deepEqual(linhas.map(l => l.slice(25)), ['fim limite', 'abertura painel', 'queda canal', 'fim limite']);
});

// Executa só a rota, sem abrir porta, navegador nem conta de verdade.
test('antes de refazer o áudio a rota confere a cota e avisa também os eventos', async () => {
  const fonte = readFileSync('src/app/server.ts', 'utf8');
  const js = stripTypeScriptTypes(fonte.slice(fonte.indexOf('  async function limiteDaVoz('), fonte.indexOf('  // ---------- HTTP ----------')));
  const { conta, r } = preparar();
  const voz = {
    sessaoId: 'a', direta: true, tentativas: 0,
    async parar() { this.sessaoId = ''; },
    async reabrir() { this.tentativas++; return 'v=0'; },
  };
  const rota = runInNewContext(js + '\nrotaVoz', {
    deps: { casa: { contaDaVoz: conta } }, registro: registroVoz(), FalhaDaConta, voz,
    vozDireta: () => true, podeRetomar: () => true, ultima: { sessionId: 'a' },
    redactKeyLike: (s: string) => s, abrindo: false, refazendo: '', ritmo: 'normal',
  });
  const retomar = () => rota('/api/voz/iniciar', { sessionId: 'a', sdp: 'v=0', retomar: true });
  assert.equal((await retomar()).status, 200);
  assert.equal(voz.tentativas, 1);
  r.primary_window.used_percent = 100;
  const resposta = await retomar();
  assert.equal(resposta.status, 429);
  assert.equal(resposta.corpo.volta, '2026-12-25T17:00:00.000Z');
  assert.equal(voz.tentativas, 1);
  assert.equal(voz.sessaoId, '');
  assert.equal((await rota('/api/voz/eventos', { sessionId: 'a' })).corpo.limite, true);
});

test('recusa por limite na abertura preserva o motivo sem repassar o corpo da resposta', async () => {
  const { conta } = preparar(async () => new Response('privado', { status: 429 }));
  const voz = new VozAoVivo({ criarCliente: () => new VozDireta(conta), pedir: async () => ({ texto: '' }) });
  await assert.rejects(voz.iniciar('v=0 oferta'), (e: unknown) =>
    e instanceof FalhaDaConta && e.motivo === 'limite' && !e.message.includes('privado'));
  assert.equal(voz.ativa, false);
});
