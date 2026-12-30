import { leitoresDaCasa, olhoDaCasa } from '../src/transcricao/visao.ts';
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { contaDoAmbiente } from '../src/agents/uso.ts';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { Contas, lerLimite, type AbrirConta } from '../src/agents/contas.ts';
import { comandoDeInstalar } from '../src/agents/instalar-ia.ts';

const URL_CLAUDE = 'https://claude.com/cai/oauth/authorize?code=true&state=abc';
const URL_CODEX = 'https://auth.openai.com/oauth/authorize?state=abc&client_id=teste';

class Processo extends EventEmitter {
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new PassThrough();
  entrada = '';
  morto = false;
  fechado = false;

  constructor() {
    super();
    this.stdin.on('data', (d) => { this.entrada += d.toString(); });
  }

  sair(code: number | null = 0): void {
    if (this.fechado) return;
    this.fechado = true;
    this.stdout.end();
    this.stderr.end();
    this.emit('close', code);
  }

  kill(): boolean {
    this.morto = true;
    this.sair(null);
    return true;
  }
}

interface Chamada {
  bin: string;
  args: string[];
  env: NodeJS.ProcessEnv;
  processo: Processo;
}

function preparar(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'darklune-contas-'));
  const raiz = join(dir, 'perfis');
  const arquivo = join(dir, 'dados', 'contas.json');

  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const chamadas: Chamada[] = [];
  const conectadas = new Set<string>();
  const logins: Chamada[] = [];

  let agora = Date.parse('2026-12-26T12:00:00Z');
  let responderLogin: ((c: Chamada) => void) | undefined;
  let responderStatus: ((c: Chamada) => void) | undefined;

  const abrir: AbrirConta = (bin, args, opcoes) => {
    const processo = new Processo();
    const env = opcoes.env ?? {};
    const c = { bin, args, env, processo };
    chamadas.push(c);

    const login = args.join(' ') === 'login' || args.join(' ') === 'auth login --claudeai';
    if (login) logins.push(c);

    queueMicrotask(() => {
      if (processo.fechado) return;

      if (args[0] === '--version') {
        processo.stdout.write(`${bin} 1.2.3\n`);
        processo.sair();
        return;
      }

      if (login) {
        if (responderLogin) {
          responderLogin(c);
          return;
        }

        if (bin === 'claude') {
          processo.stderr.write(`If the browser didn't open, visit: ${URL_CLAUDE}\n`);
          processo.stdout.write('Paste code here if prompted >');
        } else {
          processo.stderr.write('If your browser did not open, navigate to this URL to authenticate:\n\n');
          processo.stderr.write(`${URL_CODEX}\n`);
        }
        return;
      }

      if (responderStatus) {
        responderStatus(c);
        return;
      }

      const pasta = bin === 'claude' ? env.CLAUDE_CONFIG_DIR : env.CODEX_HOME;
      const sim = !!pasta && conectadas.has(pasta);
      if (bin === 'claude') {
        processo.stdout.write(JSON.stringify({
          loggedIn: sim,
          email: sim ? 'teste@example.com' : null,
          subscriptionType: sim ? 'pro' : null,
        }));
      } else {
        processo.stderr.write(sim ? 'Logged in using ChatGPT' : 'Not logged in');
      }
      processo.sair(sim ? 0 : 1);
    });

    return processo as unknown as ChildProcessWithoutNullStreams;
  };

  const opcoes = {
    arquivo, raiz, abrir,
    claudeBin: 'claude',
    codexBin: 'codex',
    agora: () => agora,
  };

  const contas = new Contas(opcoes);

  const pasta = (nome: string) => {
    const p = join(dir, nome);
    mkdirSync(p, { recursive: true });
    conectadas.add(p);
    return p;
  };

  const concluir = (c: Chamada) => {
    const p = c.bin === 'claude' ? c.env.CLAUDE_CONFIG_DIR : c.env.CODEX_HOME;
    if (p) conectadas.add(p);
    c.processo.sair(0);
  };

  return {
    contas, opcoes, arquivo, raiz, chamadas, logins, conectadas, pasta, concluir,
    avancar: (ms: number) => { agora += ms; },
    login: (fn: (c: Chamada) => void) => { responderLogin = fn; },
    status: (fn: (c: Chamada) => void) => { responderStatus = fn; },
  };
}

test('login cai de madrugada, avisa uma vez e a conta pronta assume', async t => {
  const f = preparar(t);
  const avisos: string[] = [];
  const contas = new Contas({ ...f.opcoes, aoDesconectar: c => avisos.push(c.id) });
  const pasta = f.pasta('turno');
  const a = await contas.cadastrar('claude', 'Turno', pasta);
  const b = await contas.cadastrar('claude', 'Reserva', f.pasta('reserva'));
  await contas.listar();
  assert.equal(contas.escolher('claude', a.id)?.id, a.id);
  f.conectadas.delete(pasta);
  f.avancar(10 * 3600000);
  await contas.listar();
  assert.equal(contas.escolher('claude', a.id)?.id, b.id);
  f.avancar(61000);
  await contas.listar();
  assert.deepEqual(avisos, [a.id]);
});

test('as duas contas padrão aparecem mesmo sem login', async (t) => {
  const { contas } = preparar(t);
  const lista = await contas.listar();

  assert.equal(lista.length, 2);
  assert.deepEqual(lista.map((c) => c.id), ['claude-padrao', 'codex-padrao']);
  for (const c of lista) {
    assert.equal(c.padrao, true);
    assert.equal(c.pasta, null);
    assert.equal(c.ligada, true);
    assert.equal(c.estado, 'sem-login');
    assert.equal(c.versao, '1.2.3');
    assert.deepEqual(contas.ambiente(c.id), {});
    assert.throws(() => contas.tirar(c.id), /padrão/);
  }
  assert.equal(contas.escolher('claude'), null);
  assert.equal(contas.escolher('codex'), null);
});

test('conferir de novo percebe a queda de login antes de vencer o cache', async t => {
  const f = preparar(t);
  f.status(c => { c.processo.stdout.write('{"loggedIn":true}'); c.processo.sair(); });
  assert.equal((await f.contas.listar())[0]!.estado, 'pronto');
  f.status(c => { c.processo.stdout.write('{"loggedIn":false}'); c.processo.sair(); });
  assert.equal((await f.contas.listar('atualizar'))[0]!.estado, 'sem-login');
  await f.contas.listar();
  assert.equal(f.chamadas.length, 8);
});

test('Começar aproveita a consulta e só reconfirma a conta escolhida quando vence', async t => {
  const f = preparar(t);
  const conta = await f.contas.cadastrar('claude', 'Projeto', f.pasta('projeto'));
  await f.contas.listar();
  f.chamadas.length = 0;
  const conferir = () => f.contas.listar(undefined, conta.id);
  assert.equal((await conferir()).find(c => c.id === conta.id)?.estado, 'pronto');
  assert.equal(f.chamadas.length, 0);
  f.avancar(60000);
  f.conectadas.clear();
  const [a, b] = await Promise.all([conferir(), conferir()]);
  for (const lista of [a, b, await conferir()]) {
    assert.deepEqual(lista.map(c => [c.id, c.estado]), [[conta.id, 'sem-login']]);
  }
  assert.deepEqual(f.chamadas.map(c => c.bin), ['claude', 'claude']);
});

test('cache de 60 segundos compartilha consultas e devolve cópias', async (t) => {
  const f = preparar(t);
  const [a, b] = await Promise.all([f.contas.listar(), f.contas.listar()]);
  assert.equal(f.chamadas.length, 4);

  a[0]!.nome = 'Alteração externa';
  assert.notEqual(b[0]!.nome, 'Alteração externa');

  f.avancar(59_999);
  await f.contas.listar();
  assert.equal(f.chamadas.length, 4);

  f.avancar(1);
  await f.contas.listar();
  assert.equal(f.chamadas.length, 8);

  f.contas.mudar('claude-padrao', { ligada: false });
  await f.contas.listar();
  assert.equal(f.chamadas.length, 12);
});

test('login do Claude aceita URL dividida e entrega uma linha no stdin', async (t) => {
  const f = preparar(t);
  f.login(({ processo }) => {
    processo.stderr.write('If the browser didn\'t open, visit: https://claude.com/cai/');
    processo.stderr.write('oauth/authorize?code=true&');
    processo.stderr.write('state=abc\n');
    processo.stdout.write('Paste code here if prompted >');
  });

  const inicio = await f.contas.entrar('claude');
  assert.equal(inicio.url, URL_CLAUDE);
  assert.equal(inicio.pedeCodigo, true);
  assert.equal(inicio.id, 'claude-1');
  assert.equal(f.contas.andamento(inicio.id), 'esperando');

  const chamada = f.logins[0]!;
  assert.deepEqual(chamada.args, ['auth', 'login', '--claudeai']);
  assert.equal(chamada.env.BROWSER, 'none');
  assert.equal(chamada.env.CLAUDE_CONFIG_DIR, join(f.raiz, 'claude-1'));
  assert.equal((await f.contas.listar()).length, 2);
  assert.equal(existsSync(f.arquivo), false);

  await assert.rejects(f.contas.codigo(inicio.id, 'abc\ndef'), /linha/);
  await f.contas.codigo(inicio.id, ' codigo-de-teste ');
  assert.equal(chamada.processo.entrada, 'codigo-de-teste\n');
  await assert.rejects(f.contas.codigo(inicio.id, 'outro'), /já foi enviado/);

  f.concluir(chamada);
  assert.equal(f.contas.andamento(inicio.id), 'pronto');

  const conta = (await f.contas.listar()).find((c) => c.id === inicio.id)!;
  assert.equal(conta.estado, 'pronto');
  assert.equal(conta.plano, 'pro');
  assert.equal(conta.email, 'teste@example.com');
  assert.equal(conta.padrao, false);
  assert.equal(f.contas.escolher('claude')?.id, inicio.id);
  assert.deepEqual(f.contas.ambiente(inicio.id), {
    CLAUDE_CONFIG_DIR: join(f.raiz, 'claude-1'),
  });

  const gravado = readFileSync(f.arquivo, 'utf8');
  assert.doesNotMatch(gravado, /codigo-de-teste|example\.com|state=abc/);
});

test('Codex reaproveita o login em andamento e reserva a porta 1455', async (t) => {
  const f = preparar(t);
  const [a, b] = await Promise.all([
    f.contas.entrar('codex'),
    f.contas.entrar('codex'),
  ]);

  assert.deepEqual(a, b);
  assert.equal(a.url, URL_CODEX);
  assert.equal(a.pedeCodigo, false);
  assert.equal(f.logins.length, 1);
  assert.deepEqual(f.logins[0]!.args, ['login']);
  assert.equal(f.logins[0]!.env.CODEX_HOME, join(f.raiz, 'codex-1'));
  assert.equal(f.logins[0]!.env.BROWSER, 'none');

  await assert.rejects(f.contas.entrar('codex', 'codex-padrao'), /1455/);
  await assert.rejects(f.contas.codigo(a.id, 'teste'), /Claude/);

  const claude = await f.contas.entrar('claude');
  assert.equal(f.logins.length, 2);
  f.contas.cancelar(claude.id);

  f.concluir(f.logins[0]!);
  assert.equal(f.contas.andamento(a.id), 'pronto');
  assert.equal(f.contas.escolher('codex')?.id, a.id);

  const proxima = await f.contas.entrar('codex');
  assert.notEqual(proxima.id, a.id);
  f.contas.cancelar(proxima.id);
});

test('porta ocupada por outro programa produz erro claro e libera a tentativa', async (t) => {
  const f = preparar(t);
  f.login(({ processo }) => {
    processo.stderr.write('bind failed: Address already in use (os error 10048)\n');
    processo.sair(1);
  });

  await assert.rejects(f.contas.entrar('codex'), /1455/);
  assert.equal((await f.contas.listar()).length, 2);

  f.login(({ processo }) => processo.stdout.write(`${URL_CODEX}\n`));
  const nova = await f.contas.entrar('codex');
  assert.equal(nova.url, URL_CODEX);
  f.contas.cancelar(nova.id);
});

test('cancelar impede cadastro mesmo com saída tardia de sucesso', async (t) => {
  const f = preparar(t);
  const inicio = await f.contas.entrar('claude');
  const p = f.logins[0]!.processo;

  f.contas.cancelar(inicio.id);
  f.contas.cancelar(inicio.id);
  p.emit('close', 0);

  assert.equal(p.morto, true);
  assert.deepEqual(f.contas.andamento(inicio.id), { erro: 'Login cancelado.' });
  assert.equal((await f.contas.listar()).length, 2);
  assert.equal(existsSync(join(f.raiz, inicio.id)), true);
  assert.equal(existsSync(f.arquivo), false);
});

test('falha da CLI não devolve saída, código ou credenciais', async (t) => {
  const f = preparar(t);
  const segredo = 'segredo-de-teste-123456';

  f.login(({ processo }) => {
    processo.stderr.write(`access_token=${segredo}\n`);
    processo.sair(1);
  });

  await assert.rejects(f.contas.entrar('codex'), (e: Error) => {
    assert.equal(e.message.includes(segredo), false);
    return true;
  });

  assert.equal(JSON.stringify(f.contas.andamento('codex-1')).includes(segredo), false);
  assert.equal(existsSync(f.arquivo), false);
});

test('não abre endereço de outro domínio', async (t) => {
  const f = preparar(t);
  f.login(({ processo }) => {
    processo.stdout.write('https://auth.openai.com.exemplo.invalid/oauth/authorize?state=abc\n');
    processo.sair(1);
  });
  await assert.rejects(f.contas.entrar('codex'), /login/);
  assert.equal((await f.contas.listar()).length, 2);
});

test('prazo de dez minutos encerra o processo sem cadastrar', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = preparar(t);
  const inicio = await f.contas.entrar('claude');

  t.mock.timers.tick(599_999);
  assert.equal(f.contas.andamento(inicio.id), 'esperando');
  t.mock.timers.tick(1);

  assert.equal(f.logins[0]!.processo.morto, true);
  assert.match(JSON.stringify(f.contas.andamento(inicio.id)), /venceu/);
  assert.equal(existsSync(f.arquivo), false);
});

test('lê somente e-mail e plano do id_token do Codex', async (t) => {
  const f = preparar(t);
  const pasta = f.pasta('codex-existente');
  const claims = {
    email: 'joel@example.com',
    sub: 'identificador-privado',
    'https://api.openai.com/auth': {
      chatgpt_plan_type: 'plus',
      chatgpt_account_id: 'conta-privada',
    },
  };

  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const token = `cabecalho.${payload}.assinatura`;

  writeFileSync(join(pasta, 'auth.json'), JSON.stringify({
    tokens: {
      id_token: token,
      access_token: 'acesso-privado',
      refresh_token: 'renovacao-privada',
    },
  }));

  const c = await f.contas.cadastrar('codex', 'Trabalho', pasta);
  assert.equal(c.email, claims.email);
  assert.equal(c.plano, 'plus');
  assert.equal(c.estado, 'pronto');
  assert.deepEqual(f.contas.ambiente(c.id), { CODEX_HOME: c.pasta });
  assert.equal(contaDoAmbiente(f.contas.ambiente(c.id)), c.id);

  const lista = JSON.stringify(await f.contas.listar());
  const json = readFileSync(f.arquivo, 'utf8');

  for (const segredo of [token, payload, 'identificador-privado', 'conta-privada', 'acesso-privado', 'renovacao-privada']) {
    assert.equal(lista.includes(segredo), false);
    assert.equal(json.includes(segredo), false);
  }

  assert.equal(json.includes(claims.email), false);
  assert.equal(json.includes('plus'), false);

  const [salvo] = JSON.parse(json).filter((x: { id: string }) => x.id === c.id);
  assert.deepEqual(Object.keys(salvo).sort(), ['ia', 'id', 'ligada', 'limiteAte', 'nome', 'pasta']);
});

test('auth.json inválido não derruba um login confirmado pela CLI', async (t) => {
  const f = preparar(t);
  const pasta = f.pasta('codex-incompleto');
  writeFileSync(join(pasta, 'auth.json'), '{arquivo incompleto');

  const c = await f.contas.cadastrar('codex', 'Reserva', pasta);
  assert.equal(c.estado, 'pronto');
  assert.equal(c.email, null);
  assert.equal(c.plano, null);
});

test('não aceita Codex conectado por chave de API', async (t) => {
  const f = preparar(t);
  f.status(({ processo }) => {
    processo.stdout.write('Logged in using an API key');
    processo.sair(0);
  });

  await assert.rejects(
    f.contas.cadastrar('codex', 'API', f.pasta('por-api')),
    /assinatura/,
  );
});

test('cadastrar exige pasta existente, login ativo e pasta exclusiva', async (t) => {
  const f = preparar(t);
  await assert.rejects(f.contas.cadastrar('claude', 'Ausente', join(f.raiz, 'ausente')), /não existe/);

  const p = f.pasta('existente');
  f.conectadas.delete(p);
  await assert.rejects(f.contas.cadastrar('claude', 'Sem login', p), /login ativo/);

  f.conectadas.add(p);
  await f.contas.cadastrar('claude', 'Ativa', p);
  await assert.rejects(f.contas.cadastrar('claude', 'Repetida', p), /já está em uso/);
  await assert.rejects(f.contas.cadastrar('codex', 'Outra IA', p), /já está em uso/);
});

test('a conta pessoal continua disponível à conversa, nunca à obra nem como reserva', async t => {
  const f = preparar(t);
  const a = await f.contas.cadastrar('codex', 'Uso normal', f.pasta('.codex-pessoal'));
  const b = await f.contas.cadastrar('codex', 'Trabalho', f.pasta('trabalho'));
  const inicio = f.chamadas.length;
  const trabalho = await f.contas.paraObra('codex');
  assert.ok(trabalho.some(c => c.id === b.id));
  assert.ok(!trabalho.some(c => c.id === a.id));
  assert.ok(!f.chamadas.slice(inicio).some(c => c.env.CODEX_HOME === a.pasta));
  await f.contas.listar();
  assert.equal(f.contas.escolher('codex', a.id)?.id, a.id);
  assert.equal(f.contas.escolher('codex', a.id, undefined, true), null);
  assert.equal(f.contas.escolher('codex', b.id, undefined, true)?.id, b.id);
  f.contas.limite(b.id);
  assert.equal(f.contas.escolher('codex', b.id, undefined, true), null);
});

test('ordem, preferência, limite e desligamento escolhem a próxima conta', async (t) => {
  const f = preparar(t);
  const a = await f.contas.cadastrar('claude', 'A', f.pasta('a'));
  const b = await f.contas.cadastrar('claude', 'B', f.pasta('b'));
  const c = await f.contas.cadastrar('codex', 'C', f.pasta('c'));

  await f.contas.listar();
  assert.equal(f.contas.escolher('claude')?.id, a.id);
  assert.equal(f.contas.unica('codex'), true);
  assert.equal(f.contas.unica('claude'), false);
  assert.equal(f.contas.escolher('claude', b.id)?.id, b.id);
  assert.equal(f.contas.escolher('claude', c.id)?.id, a.id);
  const uso = (id: string) => id === a.id ? 80 : 15;
  assert.equal(f.contas.escolher('claude', null, uso)?.id, b.id);
  assert.equal(f.contas.escolher('claude', a.id, uso)?.id, a.id);
  assert.equal(f.contas.escolher('claude', a.id, (id) => id === a.id ? 98 : 15)?.id, b.id);

  f.contas.mudar(b.id, { antes: a.id, nome: 'Primeira' });
  assert.equal(f.contas.escolher('claude')?.id, b.id);
  assert.equal(f.contas.escolher('claude')?.nome, 'Primeira');

  f.contas.limite(b.id);
  assert.equal(f.contas.escolher('claude', b.id)?.id, a.id);
  assert.equal(f.contas.escolher('codex')?.id, c.id);

  const bloqueada = (await f.contas.listar()).find((x) => x.id === b.id)!;
  assert.equal(bloqueada.limiteAte, '2026-12-26T12:15:00.000Z');

  const fim = Date.parse(bloqueada.limiteAte!);
  assert.equal(f.contas.volta('claude', id => id === a.id ? fim + 1 : null), fim);
  assert.equal(f.contas.volta('claude', id => id === a.id ? fim - 1 : fim + 1), fim - 1);
  f.contas.mudar(a.id, { ligada: false });
  assert.equal(f.contas.escolher('claude'), null);

  assert.equal(f.contas.volta('claude'), Date.parse(bloqueada.limiteAte!));
  assert.equal(f.contas.volta(), null);
  f.contas.limite(c.id, new Date('2026-12-26T12:20:00Z'));
  assert.equal(f.contas.volta(), Date.parse(bloqueada.limiteAte!));
  f.avancar(899_999);
  assert.equal(f.contas.escolher('claude'), null);
  f.avancar(1);
  assert.equal(f.contas.escolher('claude')?.id, b.id);
  assert.equal(f.contas.escolher('claude')?.limiteAte, null);

  f.contas.limite(b.id, new Date('2026-12-26T15:00:00Z'));
  assert.equal(f.contas.escolher('claude'), null);
  assert.throws(() => f.contas.mudar(b.id, { antes: c.id }), /mesma IA/);
  assert.throws(() => f.contas.ambiente('inexistente'), /não encontrada/);
});

test('ao abrir, a conta ligada serve antes de a consulta responder; a desligada nunca', async t => {
  const f = preparar(t);
  const a = await f.contas.cadastrar('codex', 'A', f.pasta('a'));
  f.contas.mudar('codex-padrao', { ligada: false });
  const depois = new Contas(f.opcoes);
  assert.equal(depois.escolher('codex')?.id, a.id);
  assert.equal(depois.escolher('codex', a.id, undefined, true), null, 'obra espera a resposta');
  f.contas.mudar(a.id, { ligada: false });
  assert.equal(new Contas(f.opcoes).escolher('codex'), null);
  // Quem já respondeu que não tem login sai da lista.
  f.contas.mudar(a.id, { ligada: true });
  f.conectadas.clear();
  const fora = new Contas(f.opcoes);
  await fora.listar();
  assert.equal(fora.escolher('codex'), null);
});

test('ordem, nome, uso e limite sobrevivem à reinicialização', async (t) => {
  const f = preparar(t);
  const a = await f.contas.cadastrar('codex', 'A', f.pasta('a'));
  const b = await f.contas.cadastrar('codex', 'B', f.pasta('b'));

  f.contas.mudar(b.id, { antes: a.id, nome: 'Preferida' });
  f.contas.mudar(a.id, { ligada: false });
  f.contas.limite(b.id);

  const outra = new Contas(f.opcoes);
  assert.equal(outra.escolher('codex')?.id, 'codex-padrao', 'nem a desligada nem a que está no limite');

  const lista = (await outra.listar()).filter((c) => c.ia === 'codex');
  assert.deepEqual(lista.map((c) => c.id), ['codex-padrao', b.id, a.id]);
  assert.equal(lista[1]!.nome, 'Preferida');
  assert.equal(lista[2]!.ligada, false);
  assert.equal(outra.escolher('codex'), null);

  f.avancar(3_600_000);
  assert.equal(outra.escolher('codex')?.id, b.id);
  assert.deepEqual(readdirSync(join(f.arquivo, '..')), ['contas.json']);
});

test('entrar de novo mantém nome, ordem e estado de uso da conta', async (t) => {
  const f = preparar(t);
  const c = await f.contas.cadastrar('claude', 'Minha conta', f.pasta('minha'));
  f.contas.mudar(c.id, { ligada: false });

  const a = await f.contas.entrar('claude', c.id);
  const b = await f.contas.entrar('claude', c.id);
  assert.deepEqual(a, b);
  assert.equal(f.logins.length, 1);
  assert.equal(f.logins[0]!.env.CLAUDE_CONFIG_DIR, c.pasta);

  f.concluir(f.logins[0]!);
  const lista = await f.contas.listar();
  assert.equal(lista.filter((x) => x.id === c.id).length, 1);
  assert.equal(lista.find((x) => x.id === c.id)?.nome, 'Minha conta');
  assert.equal(lista.find((x) => x.id === c.id)?.ligada, false);
});

test('tirar não apaga arquivos, não desloga e não reutiliza uma pasta antiga', async (t) => {
  const f = preparar(t);
  const inicio = await f.contas.entrar('codex');
  f.concluir(f.logins[0]!);

  const pasta = f.contas.ambiente(inicio.id).CODEX_HOME!;
  const marcador = join(pasta, 'preservar.txt');
  writeFileSync(marcador, 'continua aqui');

  f.contas.tirar(inicio.id);
  assert.equal(readFileSync(marcador, 'utf8'), 'continua aqui');
  assert.equal((await f.contas.listar()).some((c) => c.id === inicio.id), false);
  assert.equal(f.chamadas.some((c) => c.args.includes('logout')), false);

  const outro = await f.contas.entrar('codex');
  assert.notEqual(outro.id, inicio.id);
  assert.notEqual(f.logins[1]!.env.CODEX_HOME, pasta);
  f.contas.cancelar(outro.id);
});

test('CLI ausente tem estado próprio e não impede a outra IA', async (t) => {
  const f = preparar(t);
  const contas = new Contas({ ...f.opcoes, codexBin: null });
  const lista = await contas.listar();
  assert.equal(lista.find((c) => c.ia === 'codex')?.estado, 'nao-instalado');
  assert.equal(lista.find((c) => c.ia === 'claude')?.estado, 'sem-login');
  await assert.rejects(contas.entrar('codex'), /não está instalado/);
});

test('instala com o programa oficial uma vez só, mostra o andamento e acha a IA sem reiniciar', async (t) => {
  const f = preparar(t);
  const abertos: { bin: string; args: string[]; processo: Processo }[] = [];
  let bin: string | null = null;
  const contas = new Contas({ ...f.opcoes, get codexBin() { return bin; }, abrir: (b, args, o) => {
    if (!args.at(-1)?.includes('chatgpt.com/codex/install')) return f.opcoes.abrir(b, args, o);
    const processo = new Processo();
    abertos.push({ bin: b, args, processo });
    return processo as unknown as ChildProcessWithoutNullStreams;
  } });
  const codex = async () => (await contas.listar()).find((c) => c.ia === 'codex')!;
  assert.equal((await codex()).instalacao, undefined);
  contas.instalar('codex');
  contas.instalar('codex');
  assert.equal(abertos.length, 1);
  assert.equal((await codex()).instalacao, 'andando');
  abertos[0]!.processo.stderr.write('sem espaço no disco');
  await new Promise((ok) => setImmediate(ok));
  abertos[0]!.processo.sair(1);
  await new Promise((ok) => setImmediate(ok));
  assert.deepEqual((await codex()).instalacao, { erro: 'sem espaço no disco' });

  contas.instalar('codex');
  bin = 'codex';
  abertos[1]!.processo.sair(0);
  await new Promise((ok) => setImmediate(ok));
  assert.equal((await codex()).instalacao, undefined);
  assert.equal((await codex()).estado, 'sem-login');
});

test('o instalador é o oficial em cada sistema', () => {
  assert.match(comandoDeInstalar('claude', 'win32').args.at(-1)!, /irm https:\/\/claude\.ai\/install\.ps1 \| iex$/);
  assert.match(comandoDeInstalar('codex', 'darwin').args.at(-1)!, /^curl -fsSL https:\/\/chatgpt\.com\/codex\/install\.sh \| bash$/);
});

test('ambiente dos processos não herda chaves nem tokens', async (t) => {
  const f = preparar(t);
  const nomes = ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'NIGHT_DATABASE_URL', 'TEST_TOKEN'];
  const anteriores = nomes.map((k) => process.env[k]);

  try {
    for (const k of nomes) process.env[k] = 'valor-que-nao-pode-passar';
    await f.contas.listar();
    const login = await f.contas.entrar('claude');
    f.contas.cancelar(login.id);

    for (const c of f.chamadas) {
      for (const k of nomes) assert.equal(c.env[k], undefined);
      assert.equal(Object.values(c.env).includes('valor-que-nao-pode-passar'), false);
    }
  } finally {
    nomes.forEach((k, i) => {
      const v = anteriores[i];
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    });
  }
});

test('arquivo inválido não é sobrescrito silenciosamente', (t) => {
  const f = preparar(t);
  mkdirSync(join(f.arquivo, '..'), { recursive: true });
  writeFileSync(f.arquivo, '{incompleto');

  assert.throws(() => new Contas(f.opcoes), /lista de contas/);
  assert.equal(readFileSync(f.arquivo, 'utf8'), '{incompleto');
});

test('lerLimite entende hora, período, fuso, virada do dia e duração', () => {
  const agora = new Date('2026-12-26T20:00:00Z');

  const casos: [string, string][] = [
    ['Usage limit reached · resets 6pm (America/Bahia)', '2026-12-26T21:00:00.000Z'],
    ['Resets 12am (UTC)', '2026-12-27T00:00:00.000Z'],
    ['Usage limit reached. Try again at 21:30 UTC', '2026-12-26T21:30:00.000Z'],
    ['Resets 9:15 AM (America/Bahia)', '2026-12-27T12:15:00.000Z'],
    ['Try again at Dec 28, 2026, 2:30 PM UTC', '2026-12-28T14:30:00.000Z'],
    ['Try again in 2 hours 15 minutes', '2026-12-26T22:15:00.000Z'],
    ['Retry in 30 seconds', '2026-12-26T20:00:30.000Z'],
    ['Resets at 2026-12-26T23:15:00Z', '2026-12-26T23:15:00.000Z'],
  ];

  for (const [texto, esperado] of casos) {
    assert.equal(lerLimite(texto, agora)?.toISOString(), esperado, texto);
  }

  assert.equal(lerLimite('Usage limit reached', agora), null);
  assert.equal(lerLimite('Versão 1.2.3, processo iniciado às 14:30', agora), null);
  assert.equal(lerLimite('Resets 29:72 UTC', agora), null);
  assert.equal(lerLimite('Resets 4pm (Fuso/Inexistente)', agora), null);
});

test('visão pula Codex a 100%, usa só a conta do Claude e grava um novo limite da CLI', async t => {
  const f = preparar(t);
  const a = await f.contas.cadastrar('codex', 'A', f.pasta('a'));
  const b = await f.contas.cadastrar('claude', 'B', f.pasta('b'));
  await f.contas.listar();
  const fim = Date.parse('2026-12-26T12:20:00Z');
  const saldos: string[] = [];
  const chamadas: string[][] = [];
  const leitores = leitoresDaCasa(async cmd => {
    chamadas.push(cmd.args);
    assert.equal(cmd.env.CLAUDE_CONFIG_DIR, b.pasta);
    assert.ok(cmd.args.includes('--no-session-persistence'));
    const result = chamadas.length === 1 ? '[{"cena":"foto"}]' : 'usage limit, retry in 10 minutes';
    return { code: 0, stdout: JSON.stringify({ type: 'result', is_error: chamadas.length > 1, result }), stderr: '', morto: false };
  }, f.contas, { usado: id => id === a.id ? 100 : 10, volta: id => id === a.id ? fim : null,
    reserva: async c => { saldos.push(c.id); return { ate: 0, limite: 0 }; } });
  const ver = () => olhoDaCasa(leitores).ver([{ t: 0, arquivo: 'quadro.jpg' }], 'foto', new AbortController().signal);
  assert.equal((await ver())[0]?.cena, 'foto');
  await assert.rejects(ver(), /12:10:00/);
  await assert.rejects(ver(), /12:20:00/);
  assert.equal(chamadas.length, 2);
  assert.equal(f.contas.volta('claude'), fim - 600000);
  assert.deepEqual(saldos, [b.id, b.id]);
});

test('Codex da voz fica por último, inclusive na rotação, salvo escolha do dono', async t => {
  const f = preparar(t);
  f.contas.mudar('codex-padrao', { ligada: false });
  const pasta = f.pasta('voz');
  writeFileSync(join(pasta, 'auth.json'), JSON.stringify({ tokens: { account_id: 'id-privado' } }));
  const a = await f.contas.cadastrar('codex', 'A', pasta);
  const b = await f.contas.cadastrar('codex', 'B', f.pasta('b'));
  f.contas.voz = { entrou: true, mesmaConta: id => id === 'id-privado' };
  const escolher = (frente = 0) => f.contas.escolher('codex', a.id, id => id === a.id ? 2 : 82, false, frente)?.id;
  assert.equal(escolher(), b.id);
  assert.equal(escolher(1), b.id);
  const claims = { 'https://api.openai.com/auth': { chatgpt_account_id: 'id-privado' } };
  const token = 'a.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.b';
  writeFileSync(join(pasta, 'auth.json'), JSON.stringify({ tokens: { id_token: token } }));
  assert.equal(escolher(), b.id);
  assert.equal(f.contas.compartilhaVoz(), true);
  assert.equal((await f.contas.paraObra('codex')).find(c => c.id === a.id)?.daVoz, true);
  assert.equal(f.contas.escolher('codex', null, id => id === a.id ? 2 : 100)?.id, a.id);
  assert.doesNotMatch(JSON.stringify(await f.contas.listar()), /id-privado/);
  f.contas.mudar(a.id, { primeira: true });
  assert.equal(escolher(), a.id);
  f.contas.mudar(a.id, { primeira: false });
  f.contas.mudar(b.id, { ligada: false });
  assert.equal(escolher(), a.id);
});
