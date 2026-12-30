import assert from 'node:assert/strict';
import processos from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as esperar } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { aoUsar, type UsoDeTokens } from '../src/agents/uso.ts';
import { capacidade } from '../src/bots/capacidade.ts';
import { coletar, passosDaRodada, permitido, validarScript } from '../src/bots/coleta-rotina.ts';
import { Orquestra } from '../src/bots/orquestra.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { AgendaDosBots, MemoriaRotinaStore } from '../src/bots/rotinas.ts';
import { BotRunner, VAR_PORTA } from '../src/bots/runner.ts';
import { ScriptsDeRotina } from '../src/bots/scripts-rotina.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';
import { lerJsonCodex, lerStreamClaude } from '../src/bots/transcricao.ts';
import { PortaDeFerramentas } from '../src/casa/porta-de-ferramentas.ts';
import { rotasDoLider } from '../src/casa/http.ts';

const args = { endereco: 'https://loja.test/preco' };
const passo = { nome: 'pagina_ler', args };
const script = { prefixos: ['Preço: '], formato: 'Preço: {1}' };
const linha = (x: unknown) => JSON.stringify(x);

// Só no teste, se o cercado recusar fork, simula o canal IPC executando o mesmo módulo.
function canal(t: TestContext) {
  const fork = processos.fork;
  let informou = false;
  t.mock.method(processos, 'fork', (arquivo: string, a: string[], op: processos.ForkOptions) => {
    assert.deepEqual(op.env, {});
    assert.ok(op.execArgv?.includes('--permission'));
    try { return fork(arquivo, a, op); }
    catch (e: any) {
      if (e.code !== 'EPERM') throw e;
      if (!informou) t.diagnostic('spawn EPERM: intérprete real com IPC simulado em Worker.');
      informou = true;
      const w = new Worker(`
        const { parentPort } = require('node:worker_threads');
        process.send = m => parentPort.postMessage(m);
        parentPort.once('message', m => {
          parentPort.on('message', x => process.emit('message', x));
          process.once('newListener', () => setImmediate(() => process.emit('message', m)));
          import(${linha(pathToFileURL(arquivo).href)});
        });
      `, { eval: true, execArgv: [], env: {} });
      return Object.assign(w, { send: w.postMessage.bind(w), kill: w.terminate.bind(w) });
    }
  });
}

async function montar(t: TestContext, escrever = false) {
  canal(t);
  mkdirSync('.tmp', { recursive: true });
  const pastaTrabalho = mkdtempSync(resolve('.tmp/rotina-'));
  t.after(() => rmSync(pastaTrabalho, { recursive: true, force: true }));
  const arquivo = join(pastaTrabalho, 'scripts.json');
  const registro = carregarBots('bots'), store = new MemoriaBotStore(), avisos: string[] = [];
  const b = registro.bots.get('chefe')!;
  b.skills = []; b.web = true; b.motor = 'codex'; b.auto = false;
  b.secoes.Rotinas = '- cedo: todo-dia 07:00 | ' + (escrever ? 'Comente o preço.' : 'Mostre o preço.');
  const id = b.nome + '/cedo';
  const estado = { cheias: 0, curtas: 0, criou: 0, leituras: 0, pagina: 'Preço: 15', sombra: '', reservar: false, semPasso: false, semConta: false };
  const porta = new PortaDeFerramentas({ base: () => 'local', conectores: { listar: () => [] },
    buscarPagina: async () => { estado.leituras++; return { corpo: '<p>' + estado.pagina + '</p>', tipo: 'text/html' }; },
  } as any);
  const runner = new BotRunner({ registro, store, pastaTrabalho, pastaSkills: [], juiz: () => null, codexBin: 'falso', maxVoltas: 0,
    pedirLink: async url => { assert.equal(url, args.endereco); return new Response(); },
    casa: { porta: porta.abrir.bind(porta), unica: () => true, conta: () => ({ id: 'simulada', env: {},
      reserva: async () => ({ limite: 0, ate: estado.reservar && estado.cheias >= 3 ? Date.now() + 250 : 0 }) }) },
    executar: async cmd => {
      const pedido = cmd.args.at(-1)!;
      const token = cmd.env[VAR_PORTA];
      const eventos: unknown[] = [];
      let text: string;
      if (token) {
        estado.cheias++;
        if (!estado.semPasso) {
          const { result } = await porta.atender(token, { method: 'tools/call', id: 1, params: { name: passo.nome, arguments: args } }) as any;
          assert.equal(result.isError, undefined);
          eventos.push({ type: 'item.completed', item: { type: 'mcp_tool_call', server: 'night', tool: passo.nome, arguments: args, result } });
        }
        await esperar(110);
        text = 'Status: pronto\nResultado: ' + (escrever ? 'Está barato.' : estado.pagina) + '\nProva: ' + args.endereco;
      } else {
        assert.ok(cmd.args.includes('read-only') && cmd.args.includes('features.shell_tool=false'));
        if (pedido.startsWith('Escreva o script')) {
          estado.criou++;
          text = linha({ ...script, formato: escrever ? null : script.formato });
        } else {
          estado.curtas++;
          assert.ok(pedido.length < 500 && pedido.includes('"dados":["15"]') && !pedido.includes('BOT.md'));
          text = linha({ resultado: 'Está barato.' });
        }
      }
      eventos.push({ type: 'item.completed', item: { type: 'agent_message', text } },
        { type: 'turn.completed', usage: { input_tokens: token ? 1000 : 80, cached_input_tokens: 20, output_tokens: 20 } });
      return { stdout: eventos.map(linha).join('\n'), code: 0, stderr: '', morto: false };
    },
  });
  const time = new Orquestra(runner, store);
  const agora = new Date(2027, 1, 1, 6);
  const banco = new MemoriaRotinaStore(() => agora);
  async function abrir() {
    const scripts = await ScriptsDeRotina.abrir(arquivo, {
      curta: runner.curtaRotina.bind(runner), pode: () => true,
      ler: async (bot, p, s) => estado.sombra || porta.lerRotina(bot, p, s),
    });
    return new AgendaDosBots({ bots: () => [b], rodando: () => time.rodando(), rodarRotina: time.rodarRotina.bind(time) },
      banco, { scripts, agora: () => agora, aoTerminar: (_, x) => avisos.push(x),
        contas: async () => estado.semConta ? [] : [{ ligada: true, ia: 'codex', estado: 'pronto' }] });
  }
  let agenda = await abrir();
  await agenda.decidir(id, 'ligar');
  const ver = async () => (await agenda.listar())[0]!;
  async function rodar() {
    agora.setDate(agora.getDate() + 1);
    agora.setHours(7);
    assert.deepEqual(await agenda.tick(), [id]);
    return (await ver()).ultimoResultado!;
  }
  async function treinar() {
    const antes = estado.criou;
    for (let i = 0; i < 3; i++) await rodar();
    for (let i = 0; i < 100 && !(await ver()).script?.emProva; i++) await esperar(5);
    assert.equal(estado.criou, antes + 1, linha(await ver()));
    assert.ok((await ver()).script?.emProva);
    return rodar();
  }
  return { b, agenda, id, arquivo, estado, avisos, rodar, ver, treinar, agora, reiniciar: async () => { agenda = await abrir(); } };
}

test('3 iguais, prova em paralelo, reinício, zero IA e retorno na mesma rodada', async t => {
  const x = await montar(t);
  const antes = await x.treinar();
  assert.equal(x.estado.leituras, 5);
  assert.equal(x.avisos.filter(a => a.startsWith('Script ligado')).length, 1);
  assert.doesNotMatch(readFileSync(x.arquivo, 'utf8'), /Preço: 15/);
  await x.reiniciar();
  x.estado.semConta = true;
  const depois = await x.rodar();
  x.estado.semConta = false;
  assert.equal(depois, antes);
  assert.equal(x.estado.cheias, 4);
  const s = (await x.ver()).script!;
  assert.ok(s.ativo);
  assert.equal(s.normal?.tokens, 1000);
  assert.equal(s.porScript?.tokens, 0);
  assert.equal(s.porScript?.chamadas, 0);
  t.diagnostic(linha(s));
  x.estado.pagina = 'Preço: 22';
  assert.match(await x.rodar(), /Preço: 22/);
  assert.equal(x.estado.cheias, 4);
  x.estado.pagina = 'Valor: 30';
  assert.match(await x.rodar(), /Valor: 30/);
  assert.equal(x.estado.cheias, 5);
  assert.match((await x.ver()).script!.motivo!, /forma/);
  await x.rodar();
  assert.equal((await x.ver()).script?.ativo, false);
  assert.equal(x.estado.cheias, 6);
  x.estado.pagina = 'Preço: 35';
  await x.treinar();
  assert.ok((await x.ver()).script?.ativo);
  assert.equal(x.estado.criou, 2);
});

test('encomenda espera folga em segundo plano, sem prender a voz ou a agenda', async t => {
  const x = await montar(t);
  x.estado.reservar = true;
  try {
    for (let i = 0; i < 3; i++) await x.rodar();
    assert.equal(x.estado.criou, 0);
    assert.ok(capacidade.esperas().some(e => e.motivo.includes('Saldo reservado')));
    const voz = await capacidade.usar({ conta: 'simulada', tipo: 'voz', sinal: AbortSignal.timeout(500) }, async () => true);
    assert.ok(voz);
  } finally { x.estado.reservar = false; }
  for (let i = 0; i < 300 && !(await x.ver()).script?.emProva; i++) await esperar(5);
  assert.equal(x.estado.criou, 1);
  await x.rodar();
  assert.ok((await x.ver()).script?.ativo);
});

test('texto usa uma chamada curta, botão desliga mesmo após reinício', async t => {
  const x = await montar(t, true);
  await x.treinar();
  const usos: UsoDeTokens[] = [];
  t.after(aoUsar(u => usos.push(u)));
  assert.match(await x.rodar(), /Está barato/);
  assert.deepEqual(usos.map(u => [u.bot, u.rotina, u.contaId]), [['chefe', 'cedo', 'simulada']]);
  assert.equal(x.estado.curtas, 1);
  assert.equal(x.estado.cheias, 4);
  const s = (await x.ver()).script!;
  assert.equal(s.porScript?.tokens, 80);
  t.diagnostic(linha(s));
  const rotas = rotasDoLider({ o: { agenda: x.agenda }, eventos: { emitir() {} } } as any);
  await rotas.fazer('rotina-normal', { id: x.id });
  await x.reiniciar();
  for (let i = 0; i < 4; i++) await x.rodar();
  assert.equal(x.estado.cheias, 8);
  assert.equal(x.estado.criou, 1);
});

test('dados divergentes recusam a prova e não encomendam de novo', async t => {
  const x = await montar(t);
  x.estado.sombra = 'Preço: 16';
  await x.treinar();
  for (let i = 0; i < 4; i++) await x.rodar();
  assert.equal(x.estado.criou, 1);
  assert.equal(x.estado.cheias, 8);
  assert.match((await x.ver()).script!.motivo!, /prova/);
});

test('anúncio fora da linha usada pode mudar até durante a prova', async t => {
  const x = await montar(t, true);
  x.estado.sombra = 'Oferta de hoje\nPreço: 15\nBanner';
  await x.treinar();
  assert.ok((await x.ver()).script?.ativo);
  x.estado.sombra = 'Preço: 15\nRodapé novo';
  assert.match(await x.rodar(), /Está barato/);
  assert.equal(x.estado.cheias, 4);
});

test('ficha, pedido e horário invalidam o script e a sequência', async t => {
  const x = await montar(t);
  await x.treinar();
  x.b.hash += 'nova';
  assert.equal((await x.ver()).script, undefined);
  await x.rodar();
  x.b.secoes.Rotinas += ' hoje';
  assert.equal((await x.ver()).script, undefined);
  await x.agenda.decidir(x.id, 'ligar');
  await x.rodar();
  x.b.secoes.Rotinas = x.b.secoes.Rotinas!.replace('07:00', '06:00');
  await x.agenda.decidir(x.id, 'ligar');
  await x.rodar();
  assert.equal(x.estado.criou, 1);
  assert.equal(x.estado.cheias, 7);
});

test('não aprende só escrita nem endereços que variam', async t => {
  const x = await montar(t);
  x.estado.semPasso = true;
  for (let i = 0; i < 4; i++) await x.rodar();
  x.estado.semPasso = false;
  const original = args.endereco;
  try { for (let i = 0; i < 5; i++) { args.endereco = original + i; await x.rodar(); } }
  finally { args.endereco = original; }
  assert.equal(x.estado.criou, 0);
});

test('os dois motores registram fatos sem gravar a página, erro ou pendência não conta', () => {
  const content = [{ type: 'text', text: 'Preço: 777' }];
  const codex = lerJsonCodex(linha({ type: 'item.completed', item: { type: 'mcp_tool_call', server: 'night', tool: passo.nome, arguments: args, result: { content } } }));
  const chamada = linha({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'mcp__night__pagina_ler', id: 'a', input: args }] } });
  const claude = (is_error: boolean) => lerStreamClaude(chamada + '\n' + linha({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'a', content, is_error }] } }));
  assert.deepEqual(passosDaRodada(codex.ferramentas), passosDaRodada(claude(false).ferramentas));
  assert.equal(passosDaRodada(codex.ferramentas)?.dados[0], 'Preço: 777');
  assert.doesNotMatch(linha(codex), /Preço: 777/);
  assert.equal(passosDaRodada(claude(true).ferramentas), undefined);
  assert.equal(passosDaRodada(lerStreamClaude(chamada).ferramentas), undefined);
});

test('sem poder novo, ação externa continua no cartão e o script não chega a chamá-la', async () => {
  const bot = carregarBots('bots').bots.get('chefe')!;
  bot.web = false; bot.conectores = ['loja'];
  let cartoes = 0, enviou = 0;
  const c = { id: 'loja', nome: 'Loja', sempre: [] };
  const porta = new PortaDeFerramentas({ base: () => 'local', conectores: { listar: () => [c], achar: () => c,
    ferramentas: async () => [{ name: 'enviar' }], chamar: () => { enviou++; } },
    aprovacoes: { pedir: async () => { cartoes++; return 'nao'; } } } as any);
  const sinal = AbortSignal.timeout(3000);
  await assert.rejects(porta.lerRotina(bot, passo, sinal));
  for (const nome of ['loja__enviar', 'navegador_senha', 'app_usar', 'arquivo_apagar', 'rodar_comando'])
    await assert.rejects(porta.lerRotina(bot, { nome, args: {} }, sinal));
  assert.equal(cartoes, 0);
  const p = (await porta.abrir(bot, 'normal'))!;
  try { await porta.atender(p.token, { method: 'tools/call', id: 1, params: { name: 'loja__enviar' } }); }
  finally { p.fechar(); }
  assert.equal(cartoes, 1);
  assert.equal(enviou, 0);
  assert.equal(permitido({ ...passo, args: { endereco: args.endereco + '?token=x' } }), false);
});

test('prazo interrompe até uma leitura que não responde, vazio encerra a coleta', async t => {
  canal(t);
  await assert.rejects(coletar([passo], script, () => new Promise(() => {}), 150), /Prazo/);
  await assert.rejects(coletar([passo], script, async () => '  '), /vazia/);
  await assert.rejects(coletar([passo], script, async () => 'Preço: 12\ntoken=exemplo'), /inválida/);
  assert.equal(validarScript({ ...script, formato: '{1} e {2}' }, 1), false);
  assert.equal(validarScript({ ...script, comando: 'extra' } as typeof script, 1), false);
});

test('processo indisponível devolve o pedido à orquestra sem repetir o horário', async t => {
  const x = await montar(t);
  await x.treinar();
  t.mock.restoreAll();
  t.mock.method(processos, 'fork', () => { throw Error('spawn EPERM'); });
  x.estado.pagina = 'Preço: 28';
  assert.match(await x.rodar(), /Preço: 28/);
  assert.equal(x.estado.cheias, 5);
  assert.deepEqual(await x.agenda.tick(), []);
  assert.equal((await x.ver()).script?.motivo, 'Falha no coletor.');
});

test('navegador usa a porta e a leitura pública sem tocar na aba da ligação', async t => {
  canal(t);
  const b = carregarBots('bots').bots.get('chefe')!;
  b.navegador = true;
  let bloquear = false;
  const porta = new PortaDeFerramentas({ base: () => 'local', conectores: { listar: () => [] },
    navegadores: { disponivel: () => true, barrado: async () => bloquear ? 'bloqueado' : null },
    buscarPagina: async () => ({ corpo: '<p>Preço: 15</p>', tipo: 'text/html' }),
  } as any);
  const ler = porta.lerRotina.bind(porta, b);
  const p = { nome: 'navegador_abrir', args };
  const r = await coletar([p, p], { prefixos: ['Preço: ', ''], formato: '{1} e {2}' }, ler);
  assert.equal(r.resultado, '15 e Preço: 15');
  bloquear = true;
  await assert.rejects(coletar([p], script, ler), /ferramenta/);
});

test('JSON permite valores novos e detecta chave, tipo e vazio', async t => {
  canal(t);
  const forma = async (dado: unknown) => (await coletar([passo], { prefixos: [''], formato: '{1}' }, async () => linha(dado))).forma;
  const antes = await forma({ item1: 'azul' });
  assert.equal(await forma({ item1: 'verde' }), antes);
  assert.notEqual(await forma({ item2: 'verde' }), antes);
  assert.notEqual(await forma({ item1: 1 }), antes);
  assert.equal(await forma({ a: 1, b: true }), await forma({ b: false, a: 2 }));
  await assert.rejects(forma({ item1: [] }), /forma/);
});

test('só a linha única com prefixo conta, texto pode mudar se a IA escreve', async t => {
  canal(t);
  const forma = async (texto: string, formato: string | null = null) =>
    (await coletar([passo], { ...script, formato }, async () => texto)).forma;
  const a = 'Loja\nPreço: R$ 48,50\nOntem';
  const b = 'Outra vitrine\nPreço: R$ 51,20\nNovidade!';
  assert.equal(await forma(a), await forma(b));
  assert.equal(await forma(a, '{1}'), await forma(b, '{1}'));
  assert.notEqual(await forma(a), await forma('Preço: indisponível'));
  assert.equal(await forma('Preço: indisponível'), await forma('Preço: sob consulta'));
  assert.notEqual(await forma('Preço: indisponível', '{1}'), await forma('Preço: sob consulta', '{1}'));
  await assert.rejects(forma(a + '\nPreço: 10'), /forma/);
  await assert.rejects(forma('Preço: '), /forma/);
});

test('página inteira com IA aceita de um terço ao triplo e recusa erro, login e bloqueio', async t => {
  canal(t);
  const pagina = { prefixos: [''], formato: null };
  const ler = (texto: string, normal?: number[]) => coletar([passo], pagina, async () => texto, 15000, normal);
  const antes = await ler('A'.repeat(60));
  for (const n of [20, 180]) assert.equal((await ler('B'.repeat(n), antes.tamanhos)).forma, antes.forma);
  assert.equal((await ler('500 visitantes na loja hoje', antes.tamanhos)).forma, antes.forma);
  for (const texto of ['x'.repeat(19), 'x'.repeat(181), 'Erro 503\nServiço indisponível', 'Login\nE-mail e senha para entrar',
    'Access denied\nRequest blocked', 'Verifique se você é humano', '404 Not Found\nPage unavailable',
    'Entrar\nE-mail\nSenha\nEsqueci minha senha', 'Você foi bloqueado por segurança'])
    await assert.rejects(ler(texto, antes.tamanhos), /forma/, texto);
  const fixa = async (texto: string) => (await coletar([passo], { ...pagina, formato: '{1}' }, async () => texto)).forma;
  assert.notEqual(await fixa('Hoje: 1'), await fixa('Atual: 2'));
});

test('segunda aposentadoria pausa o aprendizado por 30 dias, inclusive após reinício', async t => {
  const x = await montar(t);
  t.mock.method(Date, 'now', () => x.agora.getTime());
  for (let i = 0; i < 2; i++) {
    x.estado.pagina = 'Preço: 15';
    await x.treinar();
    x.estado.pagina = 'Valor: 16';
    await x.rodar();
    await x.rodar();
    assert.equal((await x.ver()).script?.ativo, false);
    await x.reiniciar();
  }
  x.estado.pagina = 'Preço: 15';
  x.agora.setDate(x.agora.getDate() + 25);
  for (let i = 0; i < 4; i++) assert.match(await x.rodar(), /Preço: 15/);
  assert.equal(x.estado.criou, 2);
  await x.treinar();
  assert.equal(x.estado.criou, 3);
});
