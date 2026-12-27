import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { setTimeout as esperar } from 'node:timers/promises';
import { Orquestra, type OrquestraOptions } from '../src/bots/orquestra.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { BotRunner, type Comando } from '../src/bots/runner.ts';
import { PgBotStore } from '../src/bots/store.ts';
import { lerJsonCodex } from '../src/bots/transcricao.ts';
import { Conversas, type OpcoesDasConversas } from '../src/casa/conversas.ts';
import { Eventos } from '../src/casa/eventos.ts';
import { PortaDeFerramentas } from '../src/casa/porta-de-ferramentas.ts';
import { CasaStore, type MensagemCasa } from '../src/casa/store.ts';

mkdirSync('.tmp', { recursive: true });
const pasta = mkdtempSync(resolve('.tmp', 'execucao-'));
const url = 'pglite:' + join(pasta, 'casa_test');
let store: CasaStore, bots: PgBotStore;
before(async () => {
  store = await CasaStore.open(url);
  bots = await PgBotStore.open(url);
});
after(async () => {
  await bots?.close();
  await store?.close();
  rmSync(pasta, { recursive: true, force: true });
});

const nome = 'chefe', canal = 'bot:' + nome;
const evento = (item: object) => JSON.stringify({ type: 'item.completed', item });
const fala = (text: string) => evento({ type: 'agent_message', text });
const erro = (tool: string) => evento({ type: 'mcp_tool_call', server: 'night', tool, result: { isError: true } });
async function ate(pronto: () => boolean) {
  for (let i = 0; i < 300 && !pronto(); i++) await esperar(5);
  assert.ok(pronto(), 'o pedido ficou preso');
}

async function montar(motor: (cmd: Comando, n: number, sinal: AbortSignal) => string | Promise<string>,
  extras: Pick<OpcoesDasConversas, 'conferirAcao' | 'juntarMs'> = {}, dados?: OrquestraOptions['dados']) {
  const registro = carregarBots('bots');
  const chamadas: Comando[] = [], respostas: MensagemCasa[] = [];
  let juizes = 0;
  const runner = new BotRunner({
    registro, store: bots, pastaTrabalho: pasta, pastaSkills: ['skills', 'openbot/skills'],
    codexBin: 'falso', claudeBin: 'falso',
    casa: { mandou: async () => { juizes++; return false; } },
    juiz: () => ({ id: 'teste', motor: 'claude', perguntar: async () => { juizes++; return '{"veredito":"pronto"}'; } }),
    executar: async (cmd, sinal) => {
      chamadas.push(cmd);
      cmd.aoSair?.(JSON.stringify({ type: 'thread.started', thread_id: 'fio-teste' }) + '\n');
      const stdout = await motor(cmd, chamadas.length, sinal);
      return { code: 0, stdout, stderr: '', morto: sinal.aborted };
    },
  });
  await runner.registrarTodos();
  const time = new Orquestra(runner, bots, { dados });
  const op = { store, time, eventos: new Eventos(), esperaMs: 5, caminhoDoAnexo: () => pasta, juntarMs: 0, ...extras,
    aoResponder: (_: unknown, m: MensagemCasa) => respostas.push(m) };
  const c = new Conversas(op);
  time.podeSeguir = (b, desde) => c.podeSeguir(b, desde);
  await c.abrir();
  return { c, op, runner, chamadas, respostas, juizes: () => juizes };
}

test('chat direto e sessão retomada dispensam espera, recadastro do time e juiz de documento simples', async t => {
  const inicioMotor: number[] = [];
  const consultas = [...new Set([store['pool'], bots['pool']])].map(p => t.mock.method(p, 'query'));
  const sql = () => consultas.reduce((n, c) => n + c.mock.callCount(), 0);
  let ateMotor = 0;
  const { c, chamadas, respostas, juizes } = await montar((cmd, n) => {
    inicioMotor.push(performance.now());
    ateMotor = sql();
    if (n === 1) return fala('Bom dia!');
    writeFileSync(join(cmd.cwd, 'nota.txt'), 'feito');
    return evento({ type: 'file_change', changes: [{ path: 'nota.txt' }] }) + '\n' + fala('Aqui está.\nStatus: pronto\nProva: nota.txt');
  });
  t.after(() => c.parar());
  const cadastro = t.mock.method(bots, 'registrar'), historico = t.mock.method(store, 'mensagens');
  for (const texto of ['oi', 'registre a nota']) {
    const inicio = performance.now(), n = respostas.length, iniciais = sql();
    await c.enviar(canal, { texto, digitou: true });
    await ate(() => respostas.length > n && !c.ocupada());
    const cmd = chamadas[n]!;
    const sistema = JSON.parse(cmd.args.find(a => a.startsWith('developer_instructions='))!.slice('developer_instructions='.length));
    t.diagnostic(JSON.stringify({ ateMotorMs: Math.round(inicioMotor[n]! - inicio), totalMs: Math.round(performance.now() - inicio),
      sqlAntes: ateMotor - iniciais, sqlDepois: sql() - ateMotor,
      sistema: sistema.length, pedido: cmd.args.at(-1)!.length, cadastros: cadastro.mock.callCount(), historicos: historico.mock.callCount(), juizes: juizes() }));
  }
  assert.equal(chamadas.length, 2);
  assert.ok(chamadas[1]!.args.includes('resume'));
  assert.equal(juizes(), 0);
  assert.ok(cadastro.mock.callCount() <= 2);
  assert.equal(historico.mock.callCount(), 4);
});

test('voz responde na primeira rodada e orienta a alternativa no retorno da leitura', async t => {
  let ateMotor = 0;
  const { c, chamadas, juizes } = await montar(() => {
    ateMotor = performance.now();
    return fala('Bom dia!');
  });
  t.after(() => c.parar());
  const inicio = performance.now();
  const pedido = await c.dizer(canal, 'voce', 'oi', { voz: true });
  const resposta = await c.vez(nome, pedido);
  const cmd = chamadas[0]!;
  const sistema = JSON.parse(cmd.args.find(a => a.startsWith('developer_instructions='))!.slice('developer_instructions='.length));
  t.diagnostic(JSON.stringify({ vozAteMotorMs: Math.round(ateMotor - inicio), totalMs: Math.round(performance.now() - inicio),
    sistema: sistema.length, pedido: cmd.args.at(-1)!.length }));
  assert.equal(resposta.texto, 'Bom dia!');
  assert.equal(chamadas.length, 1);
  assert.equal(juizes(), 0);
  const erro = await c.ferramentaNaVoz('app_usar', {}, async () => ({ content: [], isError: true }), true);
  assert.match(erro.content?.at(-1)?.text ?? '', /outra fonte/);
  await ate(() => !c.ocupada());
});

test('falha de leitura no fim volta uma vez na sessão, recusa de envio não volta', async t => {
  const { c, runner, chamadas } = await montar((_, n) => n === 1 ? erro('arquivo_ler') + '\n' + fala('Não abriu.')
    : n === 2 ? fala('Encontrei a cópia.') : erro('email_enviar') + '\n' + fala('Não enviei.\nStatus: perguntar\nDesbloqueia: aprovação do Joel'));
  t.after(() => c.parar());
  const op = { modo: 'conversa' as const, sessao: { id: null } };
  const r = await runner.rodar(nome, 'leia o arquivo', op);
  assert.equal(r.resultado, 'Encontrei a cópia.');
  assert.equal(chamadas.length, 2);
  assert.ok(chamadas[1]!.args.includes('resume'));
  assert.match(chamadas[1]!.args.at(-1)!, /outro caminho/);
  assert.equal((await runner.rodar(nome, 'prepare o envio', op)).status, 'perguntar');
  assert.equal(chamadas.length, 3);
});

test('a voz recebe alternativa mesmo quando o pesquisador lança erro antes de responder', async t => {
  const { c, runner } = await montar(() => fala('oi'));
  t.after(() => c.parar());
  const porta = new PortaDeFerramentas({
    base: () => 'http://localhost', conectores: { listar: () => [] }, eventos: new Eventos(),
    ferramentaNaVoz: c.ferramentaNaVoz.bind(c), parte: async () => { throw Error('Sem conta livre'); },
  } as unknown as ConstructorParameters<typeof PortaDeFerramentas>[0]);
  const s = (await porta.abrir({ ...runner.bot(nome)!, motor: 'codex' }, 'teste', { voz: true }))!;
  t.after(s.fechar);
  const r = await porta.atender(s.token, { id: 1, method: 'tools/call',
    params: { name: 'parte_com', arguments: { tipo: 'pesquisa', pedido: 'Origem?' } } });
  assert.match(JSON.stringify(r), /Sem conta livre.*outra fonte/);
});

test('consulta de pesquisa e leitura da extensão podem mudar de fonte, ação recusada não pode', async t => {
  const tentar = (tool: string, args: object) => evento({ type: 'mcp_tool_call', server: 'night', tool,
    arguments: args, result: { isError: true } }) + '\n' + fala('Não encontrei a página.');
  const { c, runner, chamadas } = await montar((_, n) => {
    if (n === 1) return tentar('parte_com', { pedido: 'a'.repeat(400), tipo: 'pesquisa' });
    if (n === 3) return tentar('chrome', { acao: 'ler' });
    if (n === 5) return tentar('chrome', { acao: 'clicar', efeito: 'enviar' });
    return fala('Li a outra fonte.');
  });
  t.after(() => c.parar());
  const rodar = () => runner.rodar(nome, 'Veja a fonte', { modo: 'conversa', sessao: { id: null } });
  assert.equal((await rodar()).resultado, 'Li a outra fonte.');
  assert.equal((await rodar()).resultado, 'Li a outra fonte.');
  assert.equal((await rodar()).status, 'bloqueado');
  assert.equal(chamadas.length, 5);
});

test('pergunta comum e bloqueio sem a linha de formato não chamam juiz nem repetem o pedido', async t => {
  const { c, runner, chamadas, juizes } = await montar((_, n) => n === 1
    ? fala('Qual das duas contas?\nStatus: perguntar') : fala('O acesso depende de você.\nStatus: bloqueado'));
  t.after(() => c.parar());
  assert.equal((await runner.rodar(nome, 'vamos conversar', { modo: 'conversa' })).status, 'perguntar');
  assert.equal((await runner.rodar(nome, 'abra o painel', { modo: 'conversa' })).status, 'bloqueado');
  assert.equal(chamadas.length, 2);
  assert.equal(juizes(), 0);
});

test('um erro repetido não vira pronto nem pede uma terceira tentativa', async t => {
  const { c, runner, chamadas } = await montar(() => erro('arquivo_ler') + '\n' + fala('Não abriu.'));
  t.after(() => c.parar());
  const r = await runner.rodar(nome, 'leia o arquivo', { modo: 'conversa' });
  assert.equal(chamadas.length, 2);
  assert.equal(r.status, 'bloqueado');
});

test('o Codex não dá prova de gravação para operações que falharam', () => {
  const t = lerJsonCodex([erro('app_usar'), evento({ type: 'mcp_tool_call', status: 'failed' }),
    evento({ type: 'file_change', status: 'failed', changes: [{ path: 'fantasma.txt' }] })].join('\n'));
  assert.deepEqual(t.arquivosEscritos, []);
  assert.deepEqual(t.ferramentas.map(f => f.erro), [true, true, true]);
});

test('o comprovante não ocupa a fila do chat nem atrasa a resposta', async t => {
  const juiz = Promise.withResolvers<string>();
  const { c, op, respostas } = await montar(() => fala('Enviei.\nProva: {"acao":true}'));
  c.parar();
  const chat = new Conversas({ ...op, juntarMs: 0, conferirAcao: () => juiz.promise });
  t.after(() => { juiz.resolve('{"falsa":false}'); chat.parar(); });
  await chat.enviar(canal, { texto: 'faça', digitou: true });
  await ate(() => respostas.length === 1 && !chat.ocupada());
});

test('pausa fecha pedido automático mesmo quando o bot continua ocupado', async t => {
  const { c, op, chamadas } = await montar(() => fala('Não deve rodar.'));
  t.after(() => c.parar());
  await c.pararOutros('radar', [nome]);
  t.mock.method(op.time, 'rodando', () => [nome]);
  await c.enviar(canal, { texto: 'aviso automático' });
  await ate(() => !c.ocupada());
  assert.equal((await store.mensagens(canal)).at(-1)?.estado, 'parada');
  assert.equal(chamadas.length, 0);
});

test('pausa encerra o chat mesmo se o motor demorar para confirmar o cancelamento', async t => {
  const motor = Promise.withResolvers<string>();
  const { c, chamadas, op } = await montar(() => motor.promise);
  t.after(() => { motor.resolve(fala('Tarde.')); c.parar(); });
  const pedido = await c.dizer(canal, 'voce', 'faça', { digitou: true });
  const resposta = c.vez(nome, pedido);
  await ate(() => chamadas.length === 1);
  await c.pararOutros('radar', [nome]);
  await ate(() => !c.ocupada());
  assert.equal((await resposta).estado, 'parada');
  motor.resolve(fala('Tarde.'));
  await ate(() => !op.time.rodando().includes(nome));
  assert.equal((await store.mensagens(canal)).at(-1)?.estado, 'parada');
});

test('desligar mantém os pedidos dele, em curso e na fila, e libera a próxima ligação mesmo com o motor preso', async t => {
  const motor = Promise.withResolvers<string>();
  const { c, chamadas } = await montar((_, n) => n === 1 ? motor.promise : fala('Outra ligação.'));
  t.after(() => { motor.resolve(fala('Tarde.')); c.parar(); });
  const pedir = async (vida: AbortSignal) => {
    const m = await c.dizer(canal, 'voce', 'oi', { voz: true });
    return c.vez(nome, m, '', false, { vida, sinal: vida, aberta: () => !vida.aborted, presentes: () => [nome], mexer: async () => '' });
  };
  const vida = new AbortController();
  const primeira = pedir(vida.signal);
  await ate(() => chamadas.length === 1);
  const segunda = pedir(vida.signal);
  await esperar(40);
  vida.abort();
  const nova = pedir(new AbortController().signal);
  await ate(() => chamadas.length === 3);
  assert.equal((await segunda).estado, 'feita');
  assert.equal((await nova).texto, 'Outra ligação.');
  assert.equal((await store.emEstado('trabalhando')).length, 1);
  motor.resolve(fala('Tarde.'));
  assert.equal((await primeira).texto, 'Tarde.');
  await ate(() => !c.ocupada());
  assert.equal((await store.emEstado('trabalhando')).length, 0);
});

test('desligar durante a espera do comprovante preserva a entrega', async t => {
  const liberar = Promise.withResolvers<void>();
  const { c, chamadas, op } = await montar(() => {
    void c.ferramentaNaVoz('arquivo_escrever', {}, async () => {
      await liberar.promise;
      return { content: [] };
    });
    return fala('Aguardo.');
  });
  t.after(() => { liberar.resolve(); c.parar(); });
  const vida = new AbortController();
  const m = await c.dizer(canal, 'voce', 'oi', { voz: true });
  const resposta = c.vez(nome, m, '', false, { vida: vida.signal, sinal: vida.signal, aberta: () => !vida.signal.aborted, presentes: () => [nome], mexer: async () => '' });
  await ate(() => chamadas.length === 1 && !op.time.rodando().includes(nome));
  await esperar(40);
  assert.equal((await store.emEstado('trabalhando')).length, 1);
  vida.abort();
  liberar.resolve();
  await ate(() => !c.ocupada());
  assert.equal((await resposta).estado, 'feita');
});

test('desligar corta a reação entre bots sem atribuir a parada ao dono', async t => {
  const vida = new AbortController();
  const { c, chamadas, op } = await montar(async (_, _n, sinal) => {
    await new Promise(resolve => sinal.addEventListener('abort', resolve, { once: true }));
    return '';
  });
  t.after(() => c.parar());
  const m = await c.dizer(canal, 'produto', 'Outra proposta', { voz: true });
  const resposta = c.vez(nome, m, '', true, { vida: vida.signal, sinal: vida.signal, aberta: () => !vida.signal.aborted, presentes: () => [nome], mexer: async () => '' });
  await ate(() => chamadas.length === 1);
  vida.abort();
  assert.equal((await resposta).estado, 'parada');
  await ate(() => !op.time.rodando().length);
  await esperar(40);
  assert.equal((await bots.tarefas({ dono: nome, limite: 1 }))[0]?.motivo, 'ligação encerrada');
});

test('reinício não converte ajuda da ligação em novo pedido de chat', async t => {
  const { c, op, chamadas } = await montar(() => fala('Não devia repetir.'));
  c.parar();
  const pedido = await c.dizer(canal, 'voce', 'pedido na ligação', { voz: true });
  const m = await c.dizer(canal, nome, 'Passei.', { pedido: pedido.id, fala: true, ajuda: [{ estado: 'trabalhando' }] });
  const nova = new Conversas(op);
  t.after(() => nova.parar());
  await nova.abrir();
  const retomadas = await nova.retomar();
  await ate(() => !nova.ocupada());
  assert.equal(retomadas, 0);
  assert.equal(chamadas.length, 0);
  assert.deepEqual((await store.mensagem(m.id))!.meta.status, 'continuar');
});

test('falha ao salvar a entrega encerra a vez e a fila segue sem repetir a ação', async t => {
  const { c, chamadas } = await montar(() => fala('Resolvido.'));
  t.after(() => c.parar());
  const mudar = store.mudarMensagem.bind(store);
  let falhou = false;
  t.mock.method(store, 'mudarMensagem', async (id: string, dados: Parameters<typeof mudar>[1]) => {
    if (!falhou && dados.estado === 'feita') { falhou = true; throw new Error('falha transitória'); }
    return mudar(id, dados);
  });
  const pedido = await c.dizer(canal, 'voce', 'uma tarefa', { digitou: true });
  const primeira = c.vez(nome, pedido, 'primeira');
  const segunda = c.vez(nome, pedido, 'segunda');
  await ate(() => chamadas.length === 2 && !c.ocupada());
  assert.equal((await primeira).estado, 'falhou');
  assert.equal((await segunda).estado, 'feita');
});

test('Parar enquanto a orquestra prepara os dados impede a partida do motor', async t => {
  const dados = Promise.withResolvers<string>();
  let preparando = false;
  const { c, op, chamadas } = await montar(() => fala('Tarde demais.'), {}, () => {
    preparando = true;
    return dados.promise;
  });
  t.after(() => { dados.resolve(''); c.parar(); });
  const executar = t.mock.method(op.time, 'executar');
  const pedido = await c.dizer(canal, 'voce', 'prepare os dados', { digitou: true });
  const resposta = c.vez(nome, pedido);
  await ate(() => preparando);
  await c.pararMensagem((await store.emEstado('trabalhando', nome))[0]!.id);
  assert.equal((await resposta).estado, 'parada');
  dados.resolve('pronto');
  const fim = await executar.mock.calls[0]!.result;
  assert.equal(chamadas.length, 0);
  assert.equal(fim!.raiz.tarefa.motivo, 'parado pelo Joel');
});

test('correção sem novidade não publica mensagem, aviso nem prévia no canal', async t => {
  const { c, chamadas, respostas } = await montar((_, n) => fala(n === 1
    ? 'Enviei a mensagem.\nProva: {"acao":true}'
    : 'Nada ficou pendente, Joel — os três resumos com links foram entregues, as anotações foram reunidas e as três abas da pesquisa foram fechadas, mantendo a original aberta.'),
    { conferirAcao: async () => '{"falsa":true}' });
  t.after(() => c.parar());
  const { mensagem } = await c.enviar(canal, { texto: 'confira o envio', digitou: true });
  await ate(() => chamadas.length === 2 && !c.ocupada());
  assert.equal(respostas.length, 1);
  assert.equal((await store.mensagens(canal)).filter(m => m.meta.pedido === mensagem.id).length, 1);
  assert.equal((await store.canais()).find(x => x.id === canal)?.ultima?.id, respostas[0]!.id);
});

test('refaz uma delegação recusada, sem postar a confirmação interna', async t => {
  const { c, chamadas, respostas } = await montar((_, n) => fala(n === 1
    ? 'Passei o pedido.\n```night_mandar\n[{"para":"bot-ausente","objetivo":"conferir a pesquisa"}]\n```'
    : 'SEM_NOVIDADE'));
  t.after(() => c.parar());
  const { mensagem } = await c.enviar(canal, { texto: 'confira a pesquisa', digitou: true });
  await ate(() => chamadas.length === 2 && !c.ocupada());
  assert.equal(respostas.length, 1);
  assert.equal((await store.mensagens(canal)).filter(m => m.meta.pedido === mensagem.id).length, 1);
});

test('parecer atrasado registra a divergência sem reabrir um pedido depois de outra mensagem do dono', async t => {
  const juiz = Promise.withResolvers<string>();
  const { c, chamadas, respostas } = await montar((_, n) => fala(n === 1 ? 'Enviei.\nProva: {"acao":true}' : 'Certo.'),
    { conferirAcao: () => juiz.promise });
  t.after(() => { juiz.resolve('{"falsa":false}'); c.parar(); });
  const { mensagem } = await c.enviar(canal, { texto: 'crie a tarefa', digitou: true });
  await ate(() => respostas.length === 1 && !c.ocupada());
  await c.enviar(canal, { texto: 'esquece, já resolvi', digitou: true });
  await ate(() => respostas.length === 2 && !c.ocupada());
  const criar = t.mock.method(store, 'criarMensagem');
  const mudar = t.mock.method(store, 'mudarMensagem');
  juiz.resolve('{"falsa":true}');
  await ate(() => mudar.mock.callCount() > 0 && !c['corrigindo'].size && !c.ocupada());
  assert.equal(criar.mock.callCount(), 0);
  assert.equal(chamadas.length, 2);
  assert.equal((await store.mensagem(mensagem.id))?.meta.acaoDivergente, true);
});

test('mensagem do dono em outro fio não impede a correção do primeiro', async t => {
  const juiz = Promise.withResolvers<string>();
  const { c, chamadas, respostas } = await montar((_, n) => fala(n === 1 ? 'Publiquei.\nProva: {"acao":true}' : 'Corrigido.'),
    { conferirAcao: () => juiz.promise });
  t.after(() => { juiz.resolve('{"falsa":false}'); c.parar(); });
  const { mensagem } = await c.enviar(canal, { texto: 'crie a tarefa', digitou: true });
  await ate(() => respostas.length === 1 && !c.ocupada());
  await c.dizer(canal, 'voce', 'outro assunto', { digitou: true }, mensagem.id);
  juiz.resolve('{"falsa":true}');
  await ate(() => respostas.length === 2 && !c.ocupada());
  assert.equal(respostas[1]!.meta.correcaoAcao, true);
  assert.equal(chamadas.length, 2);
});

test('só o texto digitado pelo dono junta pedaços por 700 ms desde o último', async t => {
  const inicios: number[] = [];
  const { c, chamadas, respostas } = await montar(() => { inicios.push(Date.now()); return fala('Ok.'); }, { juntarMs: undefined });
  t.after(() => c.parar());
  await c.enviar(canal, { texto: 'crie uma tarefa para o Radar', digitou: true });
  await esperar(150);
  const { mensagem } = await c.enviar(canal, { texto: 'para sexta', digitou: true });
  await ate(() => !c.ocupada() && respostas.length > 0);
  assert.equal(chamadas.length, 1);
  assert.match(chamadas[0]!.args.at(-1)!, /Radar[\s\S]*para sexta/);
  assert.ok(inicios[0]! >= Date.parse(mensagem.criadoEm) + 700);
  const agora = Date.now();
  await c.enviar(canal, { texto: 'aviso interno' });
  await ate(() => respostas.length === 2);
  await c.vez(nome, await c.dizer(canal, 'voce', 'oi', { voz: true }));
  assert.ok(inicios[2]! - agora < 700);
});

test('a segunda rodada conserva arquivos e passos da primeira nos links e na conferência', async t => {
  let dados = '';
  const { c, chamadas, respostas } = await montar((cmd, n) => {
    if (n === 2) return evento({ type: 'mcp_tool_call', server: 'night', tool: 'documento_ler' }) + '\n' + fala('Conferi.\nProva: {"acao":true}');
    writeFileSync(join(cmd.cwd, 'nota.txt'), 'feito');
    return [evento({ type: 'file_change', changes: [{ path: 'nota.txt' }] }), erro('arquivo_ler'), fala('Não abriu.')].join('\n');
  }, { conferirAcao: async p => { dados = p; return '{"falsa":false}'; } });
  t.after(() => c.parar());
  await c.enviar(canal, { texto: 'grave a nota e leia o documento', digitou: true });
  await ate(() => respostas.length === 1 && !!dados && !c.ocupada());
  assert.equal(chamadas.length, 2);
  const meta = respostas[0]!.meta;
  assert.deepEqual(meta.arquivos, ['nota.txt']);
  assert.match(JSON.stringify(meta.gravado), /nota\.txt/);
  const prova = JSON.parse(dados.split('\n').at(-1)!);
  assert.deepEqual(prova.gravados, ['nota.txt']);
  assert.deepEqual(prova.ferramentas, meta.passos);
  assert.equal(prova.ferramentas.length, 3);
});

test('pedido direto posterior a parar tudo espera o motor anterior sem sair da fila', async t => {
  const antigo = Promise.withResolvers<string>();
  const { c, chamadas, op } = await montar((_, n) => n === 1 ? antigo.promise : fala('Resposta nova.'));
  t.after(() => { antigo.resolve(fala('Velha.')); c.parar(); });
  const primeira = c.vez(nome, await c.dizer(canal, 'voce', 'comece', { digitou: true }));
  await ate(() => chamadas.length === 1);
  await c.pararTudo();
  assert.equal((await primeira).estado, 'parada');
  const ocupacao = t.mock.method(op.time, 'rodando');
  const nova = c.vez(nome, await c.dizer(canal, 'voce', 'outra pergunta', { digitou: true }));
  await ate(() => ocupacao.mock.callCount() >= 2 || !c.ocupada() && ocupacao.mock.callCount() > 0);
  assert.equal(chamadas.length, 1);
  antigo.resolve(fala('Velha.'));
  await ate(() => !op.time.rodando().length && !c.ocupada());
  assert.equal((await nova).texto, 'Resposta nova.');
  assert.equal(chamadas.length, 2);
  assert.equal(c.pausado(nome), true);
});

test('mensagem digitada enquanto parar tudo esvazia a fila antiga sobrevive à pausa', async t => {
  const { c, chamadas, op } = await montar(() => fala('Nova.'));
  const liberar = Promise.withResolvers<void>();
  t.after(() => { liberar.resolve(); c.parar(); });
  const esperas = t.mock.method(store, 'esperas', async () => { await liberar.promise; return []; });
  let ocupado = true;
  t.mock.method(op.time, 'rodando', () => ocupado ? [nome] : []);
  const pausa = c.pararTudo();
  await ate(() => esperas.mock.callCount() === 1);
  await ate(() => Date.now() > c.paradoEm);
  await c.enviar(canal, { texto: 'pergunta nova', digitou: true });
  liberar.resolve();
  await pausa;
  ocupado = false;
  await ate(() => !c.ocupada());
  assert.equal(chamadas.length, 1);
});

test('clique recusado e leitura posterior não confirmam envio nem repetem a operação', async t => {
  const { c, runner, chamadas, juizes } = await montar(() => [
    erro('navegador_clicar'),
    evento({ type: 'mcp_tool_call', server: 'night', tool: 'navegador_ver', status: 'completed' }),
    fala('Mandei o e-mail.'),
  ].join('\n'));
  t.after(() => c.parar());
  const r = await runner.rodar(nome, 'mande o e-mail', { modo: 'conversa' });
  assert.equal(r.status, 'bloqueado');
  assert.equal(chamadas.length, 1);
  assert.equal(juizes(), 0);
});

for (const [item, relato] of [
  [{ type: 'command_execution', command: 'rg termo', exit_code: 1, aggregated_output: '' }, 'O termo não foi encontrado.'],
  [{ type: 'command_execution', command: 'rg palavra', exit_code: 1 }, 'Não encontrei nenhuma ocorrência.'],
  [{ type: 'command_execution', command: 'grep -i palavra notas.txt', exit_code: 1 }, 'A busca não achou nada.'],
  [{ type: 'command_execution', command: 'npm test', exit_code: 1, aggregated_output: '1 failed, 2 passed' }, 'Um teste falhou e dois passaram.'],
  [{ type: 'mcp_tool_call', server: 'night', tool: 'arquivo_ler', result: { isError: true, content: [{ text: 'ENOENT' }] } }, 'O arquivo não existe.'],
] as const) test('resultado negativo relatado em uma rodada — ' + relato, async t => {
  const { c, runner, chamadas } = await montar(() => evento(item) + '\n' + fala(relato));
  t.after(() => c.parar());
  const r = await runner.rodar(nome, 'confira e relate', { modo: 'conversa' });
  assert.equal(chamadas.length, 1);
  assert.equal(r.status, 'pronto');
  assert.equal(r.resultado, relato);
});

test('falha técnica de acesso não vale como busca vazia', async t => {
  const { c, runner, chamadas } = await montar(() =>
    evento({ type: 'command_execution', command: 'rg palavra', exit_code: 2, aggregated_output: 'Permission denied' }) + '\n' + fala('Não encontrei nada.'));
  t.after(() => c.parar());
  const r = await runner.rodar(nome, 'procure', { modo: 'conversa' });
  assert.equal(chamadas.length, 2);
  assert.equal(r.status, 'bloqueado');
});
