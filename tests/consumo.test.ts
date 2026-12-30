import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { Worker } from 'node:worker_threads';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import {
  appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, utimesSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { Conta } from '../src/agents/contas.ts';
import { Consumo, lerClaude, lerCodex, lerOutro, type OutraConta } from '../src/agents/consumo.ts';
import { TokensDoClaude, somarDias } from '../src/agents/tokens-claude.ts';

const AGORA = new Date(2026, 11, 26, 9, 0).getTime();
const FUTURO = new Date(AGORA + 3_600_000).toISOString();
const UNIX = Math.floor((AGORA + 3_600_000) / 1000);

function pasta(t: TestContext): string {
  const p = mkdtempSync(join(tmpdir(), 'darklune-teste-consumo-'));
  t.after(() => rmSync(p, { recursive: true, force: true }));
  return p;
}

function conta(id: string, ia: Conta['ia'] = 'codex'): Conta {
  return {
    id, ia, nome: id, ligada: true, padrao: false, email: null, estado: 'pronto',
    plano: null, pasta: null, versao: null, limiteAte: null,
  };
}

class Processo extends EventEmitter {
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new PassThrough();
  morto = false;
  pedidos: Record<string, unknown>[] = [];

  constructor(responder: (pedido: Record<string, unknown>, p: Processo) => void) {
    super();
    let resto = '';
    this.stdin.on('data', (d: Buffer) => {
      resto += d.toString();
      let i: number;
      while ((i = resto.indexOf('\n')) >= 0) {
        const linha = resto.slice(0, i);
        resto = resto.slice(i + 1);
        const pedido = JSON.parse(linha) as Record<string, unknown>;
        this.pedidos.push(pedido);
        queueMicrotask(() => { if (!this.morto) responder(pedido, this); });
      }
    });
  }

  dizer(d: unknown): void {
    const s = `${JSON.stringify(d)}\n`;
    this.stdout.write(s.slice(0, 5));
    this.stdout.write(s.slice(5));
  }

  kill(): boolean {
    if (!this.morto) {
      this.morto = true;
      this.emit('close', null);
    }
    return true;
  }

  filho(): ChildProcessWithoutNullStreams {
    return this as unknown as ChildProcessWithoutNullStreams;
  }
}

const limites = {
  rateLimits: {
    primary: { usedPercent: 38, windowDurationMins: 300, resetsAt: UNIX },
    secondary: { usedPercent: 16, windowDurationMins: 10080, resetsAt: UNIX },
    planType: 'team',
  },
};

test('Claude prefere a porcentagem precisa, evita duplicação e converte centavos', () => {
  const d = lerClaude({
    type: 'control_response',
    response: { subtype: 'success', request_id: '2', response: {
      subscription_type: 'pro',
      rate_limits: {
        five_hour: { utilization: 52, utilization_precise: 51.7, resets_at: FUTURO },
        seven_day: { utilization: 36, resets_at: FUTURO },
        limits: [
          { kind: 'session', percent: 52 },
          { kind: 'weekly_all', percent: 36 },
          { kind: 'weekly_all', percent: 99, scope: { desconhecido: true } },
        ],
        spend: {
          enabled: true,
          used: { amount_minor: 486, currency: 'BRL', exponent: 2 },
          limit: { amount_minor: 56500, currency: 'BRL', exponent: 2 },
        },
      },
    } },
  }, AGORA);
  assert.equal(d.plano, 'pro');
  assert.deepEqual(d.janelas.map((j) => j.usado), [51.7, 36]);
  assert.deepEqual(d.extra, { usado: 4.86, limite: 565, moeda: 'BRL' });
  assert.equal(d.erro, null);
});

test('Claude antigo, limites vencidos, porcentagem fora da faixa e moeda diferente', () => {
  assert.match(lerClaude({ subtype: 'error' }).erro ?? '', /Atualize o Claude Code/);
  const d = lerClaude({ rate_limits: {
    limits: [
      { kind: 'session', percent: 150, resets_at: FUTURO },
      { kind: 'weekly_all', percent: 70, resets_at: new Date(AGORA).toISOString() },
    ],
    spend: {
      enabled: true, used: { amount_minor: 15, currency: 'USD', exponent: 2 },
      limit: { amount_minor: 500, currency: 'BRL', exponent: 2 },
    },
  } }, AGORA);
  assert.deepEqual(d.janelas.map((j) => j.usado), [100, 0]);
  assert.equal(d.janelas[1]?.volta, null);
  assert.equal(d.extra?.limite, null);
});

test('Codex usa dias do calendário local, sem somar o total da vida', () => {
  const d = lerCodex({ id: 2, result: limites }, { id: 3, result: {
    summary: { lifetimeTokens: 2594534310 },
    dailyUsageBuckets: [
      { startDate: '2026-12-26', tokens: 10 },
      { startDate: '2026-12-20', tokens: 20 },
      { startDate: '2026-12-19', tokens: 30 },
      { startDate: '2026-11-27', tokens: 40 },
      { startDate: '2026-11-26', tokens: 50 },
      { startDate: '2026-12-27', tokens: 60 },
      null, { startDate: '2026-12-26', tokens: -100 },
    ],
  } }, AGORA);
  assert.deepEqual(d.tokens, { hoje: 10, semana: 30, mes: 100, onde: 'conta' });
  assert.equal(d.janelas[0]?.volta, FUTURO);
  assert.equal(d.plano, 'team');
  assert.equal(lerCodex(limites, { error: {} }, AGORA).tokens, null);
  assert.deepEqual(somarDias({}, AGORA), { hoje: 0, semana: 0, mes: 0 });
});

test('Codex aceita o mapa de limites e não confunde uma janela nova com a semana', () => {
  const d = lerCodex({ rateLimitsByLimitId: { codex: {
    primary: { usedPercent: -3, windowDurationMins: 60 },
    secondary: { usedPercent: 92, resetsAt: UNIX - 7200 },
  } } }, null, AGORA);
  assert.equal(d.janelas[0]?.nome, 'outra');
  assert.deepEqual(d.janelas.map((j) => j.usado), [0, 0]);
});

test('os três serviços por chave mantêm dinheiro e caracteres separados', () => {
  assert.deepEqual(lerOutro('deepseek', {
    balance_infos: [{ currency: 'USD', total_balance: '4.20' }],
  }).saldo, { valor: 4.2, moeda: 'USD' });
  assert.deepEqual(lerOutro('openrouter', {
    data: { total_credits: 10, total_usage: 3.2 },
  }).saldo, { valor: 6.8, moeda: 'USD' });
  const e = lerOutro('elevenlabs', {
    tier: 'creator', character_count: 1200, character_limit: 100000, next_character_count_reset_unix: UNIX,
  }, AGORA);
  assert.equal(e.plano, 'creator');
  assert.deepEqual(e.creditos, { usado: 1200, limite: 100000, volta: FUTURO });
  assert.equal(e.extra, null);
});

test('respostas incompletas e lixo não viram consumo inventado', () => {
  for (const v of [null, undefined, 0, 'lixo', [], { rate_limits: { limits: [null, 1] } }]) {
    assert.deepEqual(lerClaude(v).janelas, []);
    assert.equal(lerCodex(v, v).tokens, null);
    assert.equal(lerOutro('deepseek', v).saldo, null);
  }
  assert.equal(lerOutro('openrouter', { data: { total_credits: ' ', total_usage: 0 } }).saldo, null);
});

test('leituras simultâneas compartilham processos, respeitam a ordem e o cache', async (t) => {
  const dados = pasta(t);
  const lista = Array.from({ length: 7 }, (_, i) => conta(`codex-${i}`));
  lista.push({ ...conta('desligada'), ligada: false });
  lista.push({ ...conta('sem-login'), estado: 'sem-login' });
  const processos: Processo[] = [];
  let ativos = 0;
  let pico = 0;
  let agora = AGORA;
  const consumo = new Consumo({
    dados, agora: () => agora,
    contas: {
      listar: async () => lista,
      pasta: () => dados,
      processo: (id, args) => {
        assert.deepEqual(args, ['app-server']);
        ativos++;
        pico = Math.max(pico, ativos);
        const p = new Processo((q, f) => {
          if (q.id === 1) f.dizer({ id: 1, result: {} });
          if (q.id === 2 && id === 'codex-1') { f.emit('error', new Error('falha privada')); return; }
          if (q.id === 3) {
            f.dizer({ id: 3, error: { code: -32601 } });
            setImmediate(() => { if (!f.morto) f.dizer({ id: 2, result: limites }); });
          }
        });
        p.once('close', () => { ativos--; });
        processos.push(p);
        return p.filho();
      },
    },
  });

  const a = consumo.ver();
  const b = consumo.ver(true);
  assert.equal(a, b);
  const r = await a;
  assert.ok(pico > 1 && pico <= 3, `abriu ${pico} de uma vez`);
  assert.equal(ativos, 0);
  assert.equal(processos.length, 7);
  assert.deepEqual(r.map((c) => c.id), lista.slice(0, 7).map((c) => c.id));
  assert.ok(r[1]?.erro);
  assert.equal(r[0]?.tokens, null);
  assert.equal(r[0]?.janelas[0]?.usado, 38);
  assert.equal(r[2]?.erro, null);
  assert.ok(processos.every((p) => p.morto));
  assert.deepEqual(processos[0]?.pedidos.map((q) => q.method),
    ['initialize', 'initialized', 'account/rateLimits/read', 'account/usage/read']);
  assert.ok(processos[0]?.pedidos.every((q) => !('jsonrpc' in q)));

  assert.equal(consumo.usado('codex-0'), Math.max(...r[0]!.janelas.map((j) => j.usado)));
  const obra = await consumo.usoDaObra([lista[0]!]);
  assert.equal(obra.get('codex-0')?.usado, 38);
  assert.equal(processos.length, 7);
  assert.equal(consumo.usado('codex-1'), undefined);
  r[0]!.janelas[0]!.usado = 99;
  agora += 59_999;
  assert.equal((await consumo.ver())[0]?.janelas[0]?.usado, 38);
  assert.equal(processos.length, 7);
  agora++;
  await consumo.ver();
  assert.equal(processos.length, 14);
  await consumo.ver(true);
  assert.equal(processos.length, 21);
});

test('Claude ignora outras respostas e encerra a CLI mesmo quando ela não sai', async (t) => {
  const dados = pasta(t);
  let processo: Processo | undefined;
  let argumentos: string[] = [];
  let cwd = '';

  const consumo = new Consumo({
    dados, agora: () => AGORA,
    contas: {
      listar: async () => [{ ...conta('claude-1', 'claude'), estado: 'erro' }],
      pasta: () => dados,
      processo: (_id, args, dir) => {
        argumentos = args;
        cwd = dir;
        processo = new Processo((_q, p) => {
          p.stdout.write('lixo\n');
          p.dizer({ type: 'control_response', response: { request_id: '1', subtype: 'success' } });
          p.dizer({ type: 'control_response', response: { request_id: '2', subtype: 'error' } });
        });
        return processo.filho();
      },
    },
  });

  const [r] = await consumo.ver();
  assert.match(r?.erro ?? '', /Atualize/);
  assert.equal(processo?.morto, true);
  assert.equal(argumentos.at(-1), '');
  assert.ok(argumentos.includes('--no-session-persistence'));
  assert.ok(argumentos.includes('--strict-mcp-config'));
  assert.notEqual(cwd, dados);
  assert.deepEqual(processo?.pedidos[0], {
    type: 'control_request', request_id: '2', request: { subtype: 'get_usage' },
  });
});

test('não entrega chave a domínio parecido, endereço inseguro ou serviço desconhecido', async (t) => {
  const dados = pasta(t);
  const outras: OutraConta[] = [
    'https://api.deepseek.com.exemplo.org',
    'https://api.deepseek.com@exemplo.org',
    'https://exemplo.org@api.deepseek.com',
    'http://api.deepseek.com',
    'https://api.deepseek.com:8443',
    'https://api.deepseek.com\\@exemplo.org',
  ].map((host) => ({ id: 'deepseek', nome: 'DeepSeek', host, chave: 'segredo' }));
  outras.push({ id: 'kimi', nome: 'Kimi', host: 'api.deepseek.com', chave: 'segredo' });
  let chamadas = 0;
  const consumo = new Consumo({
    dados, outras: () => outras,
    contas: { listar: async () => [], pasta: () => dados, processo: () => { throw new Error(); } },
    fetch: async () => { chamadas++; throw new Error('segredo'); },
  });
  const r = await consumo.ver();
  assert.equal(chamadas, 0);
  assert.ok(r.every((c) => c.erro));
  assert.doesNotMatch(JSON.stringify(r), /segredo/);
});

test('fetch usa só os endereços oficiais, bloqueia redirecionamento e esconde erros', async (t) => {
  const dados = pasta(t);
  const chamadas: { url: string; opcoes?: RequestInit }[] = [];
  const consumo = new Consumo({
    dados,
    contas: { listar: async () => [], pasta: () => dados, processo: () => { throw new Error(); } },
    outras: () => [
      { id: 'deepseek', nome: 'DeepSeek', host: 'https://api.deepseek.com/anthropic', chave: 'segredo-a' },
      { id: 'elevenlabs', nome: 'ElevenLabs', host: 'api.elevenlabs.io', chave: 'segredo-b' },
      { id: 'openrouter', nome: 'OpenRouter', host: 'https://openrouter.ai/api', chave: 'segredo-c' },
    ],
    fetch: async (url, opcoes) => {
      chamadas.push({ url: String(url), opcoes });
      if (String(url).includes('deepseek')) return Response.json({ balance_infos: [{ currency: 'USD', total_balance: '4.20' }] });
      if (String(url).includes('elevenlabs')) return new Response('segredo-b', { status: 401 });
      throw new Error('segredo-c');
    },
  });
  const r = await consumo.ver();
  assert.deepEqual(chamadas.map((c) => c.url), [
    'https://api.deepseek.com/user/balance',
    'https://api.elevenlabs.io/v1/user/subscription',
    'https://openrouter.ai/api/v1/credits',
  ]);
  for (const c of chamadas) {
    assert.equal(c.opcoes?.redirect, 'error');
    assert.equal(c.opcoes?.method, 'GET');
    assert.ok(c.opcoes?.signal);
  }
  assert.equal(new Headers(chamadas[0]?.opcoes?.headers).get('Authorization'), 'Bearer segredo-a');
  assert.equal(new Headers(chamadas[1]?.opcoes?.headers).get('xi-api-key'), 'segredo-b');
  assert.equal(r[0]?.saldo?.valor, 4.2);
  assert.match(r[1]?.erro ?? '', /pode ler/);
  assert.ok(r[2]?.erro);
  assert.doesNotMatch(JSON.stringify(r), /segredo/);
});

test('prazo do fetch cancela a leitura mesmo se o serviço não responder', async (t) => {
  const dados = pasta(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let sinal: AbortSignal | null | undefined;
  const consumo = new Consumo({
    dados,
    contas: { listar: async () => [], pasta: () => dados, processo: () => { throw new Error(); } },
    outras: () => [{ id: 'deepseek', nome: 'DeepSeek', host: 'api.deepseek.com', chave: 'segredo' }],
    fetch: async (_url, o) => { sinal = o?.signal; return new Promise<Response>(() => {}); },
  });
  const leitura = consumo.ver();
  for (let i = 0; i < 10 && !sinal; i++) await Promise.resolve();
  assert.ok(sinal);
  t.mock.timers.tick(15_001);
  const [r] = await leitura;
  assert.equal(sinal.aborted, true);
  assert.match(r?.erro ?? '', /demorou/);
});

test('prazo da CLI mata o processo e preserva os limites já recebidos', async (t) => {
  const dados = pasta(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let liberar!: () => void;
  const recebeu = new Promise<void>((ok) => { liberar = ok; });
  const p = new Processo((q, f) => {
    if (q.id === 1) f.dizer({ id: 1, result: {} });
    if (q.id === 2) { f.dizer({ id: 2, result: limites }); liberar(); }
  });
  const consumo = new Consumo({
    dados, agora: () => AGORA,
    contas: { listar: async () => [conta('codex')], pasta: () => dados, processo: () => p.filho() },
  });
  const leitura = consumo.ver();
  await recebeu;
  t.mock.timers.tick(20_001);
  const [r] = await leitura;
  assert.equal(p.morto, true);
  assert.equal(r?.janelas[0]?.usado, 38);
  assert.equal(r?.tokens, null);
});

function mensagem(id: string, n: number, quando = AGORA, pedido = 'pedido-privado'): string {
  return JSON.stringify({
    type: 'assistant', timestamp: new Date(quando).toISOString(), requestId: pedido,
    message: {
      id, content: [{ text: 'CONVERSA QUE NÃO DEVE IR PARA O CACHE' }],
      usage: { input_tokens: n, cache_creation_input_tokens: 2, cache_read_input_tokens: 3, output_tokens: 4 },
    },
  });
}

test('Claude conta em segundo plano, corrige blocos repetidos e retoma por byte após reiniciar', async (t) => {
  const dados = pasta(t);
  const dir = join(dados, 'perfil', 'projects', 'projeto', 'sub');
  mkdirSync(dir, { recursive: true });
  const arquivo = join(dir, 'sessao.jsonl');
  const gravarData = () => utimesSync(arquivo, new Date(AGORA), new Date(AGORA));
  const parcial = mensagem('c', 30);
  const linhas = [
    'lixo', '{"type":"user","message":{"usage":{}}}',
    mensagem('a', 1), mensagem('a', 10), mensagem('b', 20),
  ].join('\r\n') + '\r\n';
  writeFileSync(arquivo, linhas + parcial.slice(0, 45));
  gravarData();

  const pastaConta = join(dados, 'perfil');
  let tokens = new TokensDoClaude(dados, () => AGORA);
  tokens.atualizar('a', pastaConta);
  tokens.atualizar('a', pastaConta);
  assert.equal(tokens.ver('a')?.contando, true);
  assert.equal(tokens.ver('a')?.semTotais, true);
  await tokens.pronto();
  assert.equal(tokens.ver('a')?.hoje, 48);
  assert.equal(tokens.ver('a')?.contando, undefined);

  const cache = join(dados, 'consumo-claude.json');
  const texto = readFileSync(cache, 'utf8');
  assert.doesNotMatch(texto, /CONVERSA|pedido-privado|sessao\.jsonl|projeto/);
  assert.ok(texto.includes(`"ate":${Buffer.byteLength(linhas)}`));

  appendFileSync(arquivo, parcial.slice(45) + '\n' + mensagem('a', 100) + '\n');
  gravarData();
  tokens = new TokensDoClaude(dados, () => AGORA);
  tokens.atualizar('a', pastaConta);
  await tokens.pronto();
  assert.equal(tokens.ver('a')?.hoje, 177);

  writeFileSync(arquivo, mensagem('nova', 5) + '\n');
  gravarData();
  tokens.atualizar('a', pastaConta);
  assert.equal(tokens.ver('a')?.contando, true);
  assert.equal(tokens.ver('a')?.semTotais, undefined);
  assert.equal(tokens.ver('a')?.hoje, 177);
  await tokens.pronto();
  assert.equal(tokens.ver('a')?.mes, 14);

  unlinkSync(arquivo);
  tokens.atualizar('a', pastaConta);
  await tokens.pronto();
  assert.equal(tokens.ver('a')?.mes, 0);
});

test('Claude separa pastas, ignora arquivo antigo e evita contar cópia da sessão', async (t) => {
  const dados = pasta(t);
  const criar = (perfil: string, nome: string, texto: string, ms = AGORA) => {
    const dir = join(dados, perfil, 'projects');
    mkdirSync(dir, { recursive: true });
    const arquivo = join(dir, nome);
    writeFileSync(arquivo, texto + '\n');
    utimesSync(arquivo, new Date(ms), new Date(ms));
    return arquivo;
  };
  const a = criar('a', 'a.jsonl', mensagem('igual', 1));
  criar('a', 'copia.jsonl', mensagem('igual', 1));
  criar('a', 'velho.jsonl', mensagem('velha', 900), AGORA - 35 * 86400000);
  criar('b', 'b.jsonl', mensagem('igual', 20));
  const tokens = new TokensDoClaude(dados, () => AGORA);
  tokens.atualizar('a', join(dados, 'a'));
  tokens.atualizar('b', join(dados, 'b'));
  await tokens.pronto();
  assert.equal(tokens.ver('a')?.hoje, 10);
  assert.equal(tokens.ver('b')?.hoje, 29);
  unlinkSync(a);
  tokens.atualizar('a', join(dados, 'a'));
  await tokens.pronto();
  assert.equal(tokens.ver('a')?.hoje, 10);
});

test('Claude usa o dia local, distingue pedidos e aceita linha maior que um bloco', async (t) => {
  const dados = pasta(t);
  const dir = join(dados, 'projects');
  mkdirSync(dir, { recursive: true });
  const ontem = new Date(2026, 11, 25, 23, 59).getTime();
  const arquivo = join(dir, 'grande.jsonl');
  const grande = mensagem('a', 10, ontem).replace('CONVERSA', 'ç'.repeat(150000));
  writeFileSync(arquivo, `${grande}\n${mensagem('a', 11, AGORA, 'outro')}\n`);
  utimesSync(arquivo, new Date(AGORA), new Date(AGORA));
  const tokens = new TokensDoClaude(dados, () => AGORA);
  tokens.atualizar('perfil', dados);
  await tokens.pronto();
  assert.equal(tokens.ver('perfil')?.hoje, 20);
  assert.equal(tokens.ver('perfil')?.semana, 39);
});

test('Claude mantém zero visível durante a recontagem', async (t) => {
  const dados = pasta(t);
  const tokens = new TokensDoClaude(dados, () => AGORA);
  tokens.atualizar('a', dados);
  await tokens.pronto();
  tokens.atualizar('a', dados);
  assert.deepEqual(tokens.ver('a'), {
    hoje: 0, semana: 0, mes: 0, onde: 'computador', contando: true,
  });
  await tokens.pronto();
});

test('worker com prazo vencido é encerrado, preserva a soma e libera a fila', async (t) => {
  const dados = pasta(t);
  mkdirSync(join(dados, 'projects'));
  const arquivo = join(dados, 'projects', 'a.jsonl');
  writeFileSync(arquivo, mensagem('a', 10) + '\n');
  utimesSync(arquivo, new Date(AGORA), new Date(AGORA));
  const tokens = new TokensDoClaude(dados, () => AGORA);
  tokens.atualizar('a', dados);
  await tokens.pronto();
  assert.equal(tokens.ver('a')?.hoje, 19);

  const encerrar = t.mock.method(Worker.prototype, 'terminate');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  tokens.atualizar('a', dados);
  tokens.atualizar('b', join(dados, 'b'));
  await Promise.resolve();
  t.mock.timers.tick(89_999);
  assert.equal(encerrar.mock.callCount(), 0);
  t.mock.timers.tick(1);
  assert.equal(encerrar.mock.callCount(), 1);
  await tokens.pronto();
  assert.equal(tokens.ver('a')?.hoje, 19);
  assert.equal(tokens.ver('a')?.contando, undefined);
  assert.equal(tokens.ver('b')?.hoje, 0);
});

test('falha ao recontar preserva os números anteriores', async (t) => {
  const dados = pasta(t);
  const dir = join(dados, 'projects');
  mkdirSync(dir);
  const arquivo = join(dir, 'a.jsonl');
  writeFileSync(arquivo, mensagem('a', 7) + '\n');
  utimesSync(arquivo, new Date(AGORA), new Date(AGORA));
  const tokens = new TokensDoClaude(dados, () => AGORA);
  tokens.atualizar('a', dados);
  await tokens.pronto();
  rmSync(dir, { recursive: true });
  writeFileSync(dir, 'não é uma pasta');
  tokens.atualizar('a', dados);
  await tokens.pronto();
  assert.equal(tokens.ver('a')?.hoje, 16);
  assert.equal(tokens.ver('a')?.contando, undefined);
});

test('JSONL aceita 8 MB, descarta o excesso até LF e retoma na linha seguinte', async (t) => {
  const dados = pasta(t);
  mkdirSync(join(dados, 'projects'));
  const arquivo = join(dados, 'projects', 'a.jsonl');
  const limite = 8 * 1024 * 1024;
  const linha = mensagem('a', 1);
  const exata = linha + ' '.repeat(limite - Buffer.byteLength(linha));
  writeFileSync(arquivo, exata + '\n' + ' '.repeat(limite + 1));
  utimesSync(arquivo, new Date(AGORA), new Date(AGORA));
  const tokens = new TokensDoClaude(dados, () => AGORA);
  tokens.atualizar('a', dados);
  await tokens.pronto();
  assert.equal(tokens.ver('a')?.hoje, 10);

  appendFileSync(arquivo, mensagem('b', 100) + '\n' + mensagem('c', 2) + '\n');
  utimesSync(arquivo, new Date(AGORA), new Date(AGORA));
  tokens.atualizar('a', dados);
  await tokens.pronto();
  assert.equal(tokens.ver('a')?.hoje, 21);
});

test('Claude prefere o instante mais recente e o maior total em empate', async (t) => {
  const dados = pasta(t);
  const dir = join(dados, 'projects');
  mkdirSync(dir);
  const arquivo = join(dir, 'a.jsonl');
  writeFileSync(arquivo, [
    mensagem('a', 30), mensagem('a', 1, AGORA - 1000),
    mensagem('b', 40), mensagem('b', 2),
    mensagem('c', 100, AGORA - 1000), mensagem('c', 3),
  ].join('\n') + '\n');
  utimesSync(arquivo, new Date(AGORA), new Date(AGORA));
  const copia = join(dir, 'copia.jsonl');
  writeFileSync(copia, mensagem('a', 2) + '\n');
  utimesSync(copia, new Date(AGORA + 1000), new Date(AGORA + 1000));
  const tokens = new TokensDoClaude(dados, () => AGORA);
  tokens.atualizar('a', dados);
  await tokens.pronto();
  assert.equal(tokens.ver('a')?.hoje, 100);
});

test('o ranking mantém a última leitura válida entre atualizações', async t => {
  let agora = AGORA;
  let falha = false;
  const dados = pasta(t);
  const consumo = new Consumo({ dados, agora: () => agora, contas: {
    listar: async () => [conta('a')], pasta: () => dados,
    processo: () => new Processo((q, f) => {
      f.dizer({ id: q.id, result: q.id === 2 && !falha ? limites : {} });
    }).filho(),
  } });
  const lista = await consumo.ver();
  agora += 299_999;
  assert.equal(consumo.leituras()[0]?.janelas[0]?.usado, 38);
  falha = true;
  await consumo.ver();
  assert.equal(consumo.leituras()[0]?.em, lista[0]?.em);
  falha = false;
  await consumo.ver(true);
  assert.notEqual(consumo.leituras()[0]?.em, lista[0]?.em);
});

test('fundo e obra consultam só a conta escolhida e dividem a leitura por 60 segundos', async t => {
  let agora = AGORA, chamadas = 0;
  const dados = pasta(t);
  const c = conta('escolhida');
  const consumo = new Consumo({ dados, agora: () => agora, contas: {
    listar: async () => [c, conta('outra')],
    pasta: () => dados,
    processo: id => {
      chamadas++;
      assert.equal(id, c.id);
      return new Processo((q, f) => {
        if (q.id === 1 || q.id === 3) f.dizer({ id: q.id, result: {} });
        if (q.id === 2) f.dizer({ id: 2, result: { rateLimits: {
          primary: { usedPercent: chamadas === 1 ? 95 : 100, resetsAt: UNIX, windowDurationMins: 300 },
        } } });
      }).filho();
    },
  } });
  const r = { ate: UNIX * 1000, limite: 0 };
  assert.deepEqual(await Promise.all([consumo.reserva(c), consumo.reserva(c)]), [r, r]);
  agora += 59_999;
  assert.equal((await consumo.previa(c))[0]?.janelas[0]?.usado, 95);
  assert.deepEqual(await consumo.reserva(c), r);
  assert.equal(chamadas, 1);
  agora++;
  assert.equal((await consumo.reserva(c)).limite, r.ate);
  assert.equal(chamadas, 2);
});

test('renovação de limite invalida o cache antes dos 60 segundos', async (t) => {
  const dados = pasta(t);
  let agora = AGORA;
  let chamadas = 0;
  const consumo = new Consumo({
    dados, agora: () => agora,
    contas: {
      listar: async () => [conta('codex')],
      pasta: () => dados,
      processo: () => {
        chamadas++;
        return new Processo((q, f) => {
          if (q.id === 1) f.dizer({ id: 1, result: {} });
          if (q.id === 2) f.dizer({ id: 2, result: { rateLimits: {
            primary: { usedPercent: chamadas === 1 ? 100 : 7, resetsAt: (agora + 10000) / 1000 },
            secondary: { usedPercent: chamadas === 1 ? 100 : 2, resetsAt: (agora + 20000) / 1000 },
          } } });
          if (q.id === 3) f.dizer({ id: 3, result: {} });
        }).filho();
      },
    },
  });
  assert.equal((await consumo.ver())[0]?.janelas[0]?.usado, 100);
  assert.equal(consumo.volta('codex'), agora + 20000);
  agora += 9999;
  await consumo.ver();
  assert.equal(chamadas, 1);
  agora++;
  assert.equal((await consumo.ver())[0]?.janelas[0]?.usado, 7);
  assert.equal(consumo.volta('codex'), null);
  assert.equal(chamadas, 2);
});

test('renovação de créditos também invalida o cache', async (t) => {
  const dados = pasta(t);
  let agora = AGORA;
  let chamadas = 0;
  const consumo = new Consumo({
    dados, agora: () => agora,
    contas: { listar: async () => [], pasta: () => dados, processo: () => { throw new Error(); } },
    outras: () => [{ id: 'elevenlabs', nome: 'ElevenLabs', host: 'api.elevenlabs.io', chave: 'teste' }],
    fetch: async () => Response.json({
      character_count: ++chamadas === 1 ? 900 : 12, character_limit: 1000,
      next_character_count_reset_unix: (agora + 10000) / 1000,
    }),
  });
  assert.equal((await consumo.ver())[0]?.creditos?.usado, 900);
  agora += 10000;
  assert.equal((await consumo.ver())[0]?.creditos?.usado, 12);
  assert.equal(chamadas, 2);
});

for (const fecha of [true, false]) {
  test(`CLI espera ${fecha ? 'o close depois de kill' : 'até 3 segundos sem close'}`, async (t) => {
    const dados = pasta(t);
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let matou!: () => void;
    const sinal = new Promise<void>((ok) => { matou = ok; });
    const p = new Processo((q, f) => {
      if (q.id === 1) f.dizer({ id: 1, result: {} });
      if (q.id === 2) f.dizer({ id: 2, result: limites });
      if (q.id === 3) f.dizer({ id: 3, result: {} });
    });
    p.kill = () => { p.morto = true; matou(); return true; };
    const consumo = new Consumo({
      dados, agora: () => AGORA,
      contas: { listar: async () => [conta('codex')], pasta: () => dados, processo: () => p.filho() },
    });
    let terminou = false;
    const leitura = consumo.ver().then((r) => { terminou = true; return r; });
    await sinal;
    t.mock.timers.tick(2999);
    await new Promise<void>((ok) => setImmediate(ok));
    assert.equal(terminou, false);
    if (fecha) p.emit('close', null);
    else t.mock.timers.tick(1);
    assert.equal((await leitura)[0]?.janelas[0]?.usado, 38);
  });
}
