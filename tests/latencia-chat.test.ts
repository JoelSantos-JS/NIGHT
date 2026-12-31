import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test, type TestContext } from 'node:test';
import { setImmediate as proximo, setTimeout as esperar } from 'node:timers/promises';
import type { RpcCliente } from '../src/app/voz-ao-vivo.ts';
import { capacidade } from '../src/bots/capacidade.ts';
import { ChatCodex } from '../src/bots/chat-codex.ts';
import { Orquestra } from '../src/bots/orquestra.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { BotRunner, VAR_PORTA, type Comando } from '../src/bots/runner.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';
import { Conversas, rascunhoDaConversa } from '../src/casa/conversas.ts';
import { Eventos } from '../src/casa/eventos.ts';
import { CasaStore, type MensagemCasa } from '../src/casa/store.ts';

class Rpc extends EventEmitter implements RpcCliente {
  fio = 'fio';
  chaves: string[] = [];
  resposta?: (vez: number) => string | undefined;
  metodos: string[] = [];
  instrucoes: string[] = [];
  entradas: string[] = [];
  correcoes: string[] = [];
  inicio = Promise.withResolvers<void>();
  espera?: Promise<void>;
  carregado = false;
  recusar = false;
  fechado = false;
  iniciar() {}
  avisar() {}
  responder() {}
  responderErro() {}
  parar() { this.fechado = true; }
  async pedir(method: string, p: any) {
    this.metodos.push(method);
    if (method === 'thread/loaded/list') return { data: this.carregado ? [this.fio] : [] };
    if (method === 'thread/unsubscribe') this.carregado = false;
    if (method === 'thread/start' || method === 'thread/resume') {
      this.carregado = true;
      this.instrucoes.push(p.developerInstructions);
      this.chaves.push(p.config.mcp_servers.night?.http_headers.Authorization);
      return { thread: { id: this.fio, ephemeral: p.ephemeral ?? false }, cwd: p.cwd, approvalPolicy: 'never',
        sandbox: { type: p.sandbox === 'read-only' ? 'readOnly' : 'workspaceWrite' } };
    }
    if (method === 'mcpServerStatus/list') return { data: [{ name: 'night', tools: { ler: {} } }] };
    if (method === 'turn/steer') {
      this.correcoes.push(p.input[0].text);
      return { turnId: p.expectedTurnId };
    }
    if (method === 'turn/interrupt') this.emit('notificacao', { method: 'turn/completed',
      params: { threadId: p.threadId, turn: { id: p.turnId, status: 'interrupted' } } });
    if (method === 'turn/start') {
      if (this.recusar) throw Object.assign(new Error('Recusado'), { code: -32602 });
      this.entradas.push(p.input[0].text);
      const id = String(this.entradas.length);
      const emitir = (method: string, params: object) =>
        this.emit('notificacao', { method, params: { threadId: p.threadId, turnId: id, ...params } });
      emitir('turn/started', { turn: { id } });
      this.inicio.resolve();
      if (this.espera) await this.espera;
      const text = this.resposta ? this.resposta(this.entradas.length) : 'Certo.';
      if (text === undefined) return { turn: { id } };
      emitir('item/completed', { item: { type: 'agentMessage', text } });
      emitir('turn/completed', { turn: { id, status: 'completed' } });
      return { turn: { id } };
    }
    return {};
  }
}

async function delegacao(t: TestContext, maxVoltas = 0) {
  t.mock.method(capacidade, 'podeAquecer', () => true);
  const pastaTrabalho = await mkdtemp(join(tmpdir(), 'delegacao-'));
  const store = new MemoriaBotStore();
  const base = carregarBots('bots').bots.get('dr-night')!;
  const bots = new Map(['lider', 'colega'].map(nome => [nome, { ...base, nome, pastaSaida: nome, skills: [],
    comanda: nome === 'lider', motor: 'codex' as const, autonomia: 'rascunho' as const, podeFalarCom: [] }]));
  const lider = new Rpc(), colega = new Rpc();
  colega.fio = 'segundo';
  lider.resposta = vez => vez === 1 ? 'Dividi.\n```night_mandar\n[{"para":"colega","objetivo":"Preparar exemplo"}]\n```\nStatus: pronto' : 'Certo.';
  colega.resposta = () => undefined;
  const servidores: Rpc[] = [], exec: Comando[] = [], fechadas: string[] = [];
  let numero = 0, conta = 'a';
  const runner = new BotRunner({ registro: { bots, erros: [] }, pastaTrabalho, pastaSkills: [], store,
    juiz: () => null, maxVoltas, codexBin: 'falso', tempoMaximoMs: 5000,
    criarRpcChat: (_, __, op) => {
      assert.equal(op.env[VAR_PORTA], undefined);
      const rpc = servidores.length === 0 ? lider : servidores.length === 1 ? colega : new Rpc();
      if (servidores.length > 1) rpc.fio = 'nova-conta';
      servidores.push(rpc);
      return rpc;
    },
    executar: async cmd => {
      exec.push(cmd);
      await writeFile(cmd.args[cmd.args.indexOf('-o') + 1]!, 'Arquivo final.');
      return { code: 0, morto: false, stdout: '', stderr: '' };
    },
    casa: {
      unica: () => true,
      conta: (_, preferida) => ({ id: preferida ?? conta, env: {} }),
      aoLimite: () => { conta = 'b'; return true; },
      porta: async () => {
        const token = 'simulado-' + ++numero;
        return { token, url: 'local', ferramentas: [], listou: () => true, vincular: () => token,
          desvincular() {}, fechar: () => fechadas.push(token) };
      },
    },
  });
  t.after(async () => { runner.chat.fechar(); await rm(pastaTrabalho, { recursive: true, force: true }); });
  const time = new Orquestra(runner, store);
  const iniciar = () => time.executar('lider', 'Pedido', undefined, undefined, undefined,
    { modo: 'conversa', direta: true, sessao: { id: null } });
  const emitir = (method: string, dados: object) => colega.emit('notificacao', {
    method, params: { threadId: colega.fio, turnId: '1', ...dados },
  });
  return { iniciar, emitir, time, runner, lider, colega, exec, servidores, fechadas };
}

test('delegação aguarda o texto tardio, preserva uso e retoma o líder com os dois processos vivos', { timeout: 10000 }, async t => {
  const c = await delegacao(t);
  Object.assign(c.colega, { fimDoProcesso: new Promise(() => {}) });
  const fim = c.iniciar();
  await c.colega.inicio.promise;
  c.emitir('turn/completed', { turn: { id: '1', status: 'completed' } });
  await proximo();
  c.emitir('item/completed', { turnId: 'antigo', item: { type: 'agentMessage', text: 'Outro turno.' } });
  c.emitir('thread/tokenUsage/updated', { tokenUsage: { total: { inputTokens: 25, cachedInputTokens: 5, outputTokens: 4 } } });
  const text = 'Exemplo ' + 'x'.repeat(10000) + ' inteiro.\nStatus: pronto\nProva: exemplo.';
  c.emitir('item/completed', { item: { type: 'agentMessage', phase: 'final_answer', text } });
  const r = await fim;
  const filho = r.raiz.filhos[0]!.rodada!;
  assert.equal(filho.transcricao.resultado, text);
  assert.deepEqual(filho.transcricao.tokens, { entrada: 20, cache: 5, saida: 4 });
  assert.ok(c.lider.entradas[1]!.includes('inteiro.'));
  assert.equal(r.raiz.rodada?.sessao?.id, 'fio');
  assert.equal(c.lider.instrucoes.length, 1);
  assert.equal(c.lider.metodos.includes('thread/unsubscribe'), false);
  assert.deepEqual(c.colega.chaves, ['Bearer simulado-2']);
  assert.deepEqual(c.fechadas, ['simulado-1', 'simulado-2', 'simulado-3']);
  assert.equal(c.exec.length, 0);
  assert.equal(c.servidores.length, 2);
  assert.ok(c.servidores.every(s => !s.fechado));
  assert.deepEqual(c.runner.rodando(), []);
});

test('a segunda rodada do delegado retoma a mesma sessão de imediato com outra chave', async t => {
  const c = await delegacao(t, 1);
  c.colega.resposta = vez => {
    if (vez > 1) return 'Conclusão.\nStatus: pronto';
    c.emitir('item/completed', { item: { type: 'commandExecution', command: 'ler exemplo', exitCode: 0 } });
    return 'Parcial.\nStatus: continuar';
  };
  const r = await c.iniciar();
  assert.equal(r.raiz.filhos[0]!.rodada?.sessao?.id, 'segundo');
  assert.equal(c.colega.metodos.filter(m => m === 'thread/resume').length, 1);
  assert.deepEqual(c.colega.chaves, ['Bearer simulado-2', 'Bearer simulado-3']);
  assert.equal(c.servidores.length, 2);
  assert.equal(c.exec.length, 0);
});

test('queda do processo após resposta completa não repete o turno nem perde a entrega', async t => {
  const c = await delegacao(t);
  const fim = c.iniciar();
  await c.colega.inicio.promise;
  c.emitir('item/completed', { item: { type: 'agentMessage', text: 'Entrega concluída.' } });
  c.emitir('turn/completed', { turn: { id: '1', status: 'completed' } });
  c.colega.emit('saiu');
  const filho = (await fim).raiz.filhos[0]!.rodada!;
  assert.equal(filho.transcricao.resultado, 'Entrega concluída.');
  assert.equal(filho.rodada.estado, 'terminou');
  assert.equal(c.colega.entradas.length, 1);
  assert.equal(c.exec.length, 0);
});

test('limite do delegado troca a conta e a chave sem deslocar o líder', async t => {
  const c = await delegacao(t);
  const fim = c.iniciar();
  await c.colega.inicio.promise;
  c.emitir('turn/completed', { turn: { id: '1', status: 'failed', error: { codexErrorInfo: 'usageLimitExceeded' } } });
  const r = await fim;
  assert.equal(r.raiz.filhos[0]!.rodada!.transcricao.resultado, 'Certo.');
  assert.deepEqual(c.servidores[2]!.chaves, ['Bearer simulado-3']);
  assert.equal(c.lider.entradas.length, 2);
  assert.equal(c.exec.length, 0);
});

test('falha depois do fim sem texto não vira sucesso nem repete o trabalho', async t => {
  const c = await delegacao(t);
  const fim = c.iniciar();
  await c.colega.inicio.promise;
  c.emitir('turn/completed', { turn: { id: '1', status: 'completed' } });
  await proximo();
  c.emitir('error', { error: { message: 'Falha tardia' }, willRetry: false });
  const filho = (await fim).raiz.filhos[0]!.rodada!;
  assert.equal(filho.rodada.estado, 'falhou');
  assert.match(filho.transcricao.motivoFalha!, /Falha tardia/);
  assert.equal(c.colega.entradas.length, 1);
  assert.equal(c.exec.length, 0);
});

for (const corrigir of [false, true]) test(corrigir ? 'correção reinicia só o delegado com a nota' : 'parar interrompe o delegado', async t => {
  const c = await delegacao(t);
  const fim = c.iniciar();
  await c.colega.inicio.promise;
  if (corrigir) {
    c.colega.resposta = () => 'Corrigido.\nStatus: pronto\nProva: exemplo.';
    c.time.mudarRota('colega', 'Em azul.');
  } else c.time.cancelar('colega');
  const filho = (await fim).raiz.filhos[0]!;
  assert.equal(c.colega.metodos.filter(m => m === 'turn/interrupt').length, 1);
  assert.equal(c.colega.entradas.length, corrigir ? 2 : 1);
  if (corrigir) {
    assert.ok(c.colega.entradas[1]!.includes('Em azul.'));
    assert.equal(new Set(c.colega.chaves).size, 2);
  } else assert.equal(filho.rodada?.conferencia.por, 'interrompida');
  assert.equal(c.exec.length, 0);
  assert.deepEqual(c.runner.rodando(), []);
});

test('delegação recusada antes do turno preserva arquivo final e limpeza do exec', async t => {
  const c = await delegacao(t);
  c.colega.recusar = true;
  const r = await c.iniciar();
  assert.equal(r.raiz.filhos[0]!.rodada!.transcricao.resultado, 'Arquivo final.');
  assert.equal(c.exec.length, 1);
  const { args, env } = c.exec[0]!;
  assert.equal(env[VAR_PORTA], 'simulado-2');
  assert.equal(args[args.indexOf('--sandbox') + 1], 'workspace-write');
  assert.equal(existsSync(args[args.indexOf('-o') + 1]!), false);
});

let pasta: string, banco: CasaStore;
after(async () => {
  await banco?.close();
  if (pasta) await rm(pasta, { recursive: true, force: true, maxRetries: 3 });
});

async function montar(t: TestContext, nome: string, juntarMs?: number) {
  pasta ??= await mkdtemp(join(tmpdir(), 'latencia-'));
  banco ??= await CasaStore.open('pglite:' + join(pasta, 'casa_test'));
  const pastaTrabalho = join(pasta, nome);
  const pastaSkills = join(pastaTrabalho, 'origem');
  await mkdir(pastaTrabalho, { recursive: true });
  const store = new MemoriaBotStore();
  const bot = carregarBots('bots').bots.get('dr-night')!;
  Object.assign(bot, { nome, pastaSaida: 'teste', motor: 'codex', comanda: true, skills: [], podeFalarCom: [] });
  const registro = { bots: new Map([[bot.nome, bot]]), erros: [] };
  const servidores: Rpc[] = [];
  const estado = { mapa: '', memorias: [] as string[], regras: [] as string[], ferramentas: ['ler'], conta: 'a', exec: '' };
  const runner = new BotRunner({
    registro, pastaTrabalho, pastaSkills, store, juiz: () => null, maxVoltas: 0,
    codexBin: 'falso', claudeBin: 'fora', regrasDoDono: () => estado.regras,
    executar: async cmd => {
      if (!servidores.at(-1)?.recusar) assert.fail('não deve cair no exec');
      estado.exec = cmd.args.at(-1)!;
      return { code: 0, morto: false, stderr: '',
        stdout: JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Certo.' } }) };
    },
    criarRpcChat: () => { const rpc = new Rpc(); servidores.push(rpc); return rpc; },
    casa: {
      conta: () => ({ id: estado.conta, env: { CODEX_HOME: estado.conta } }),
      mapa: async () => estado.mapa, memorias: async () => estado.memorias,
      porta: async () => ({ url: 'local', token: 'simulado', ferramentas: estado.ferramentas,
        vincular: () => 'simulado', desvincular() {}, listou: () => true, fechar() {} }),
    },
  });
  let fim = Promise.withResolvers<MensagemCasa>();
  const acervo = { consultar: async (): Promise<string | null> => null };
  const chat = new Conversas({ store: banco, time: new Orquestra(runner, store), eventos: new Eventos(), juntarMs,
    jaExiste: () => acervo.consultar(),
    aoResponder: (_, m) => fim.resolve(m) });
  t.after(() => { chat.parar(); runner.chat.fechar(); });
  await chat.abrir();
  const enviar = async (texto: string, canal = 'bot:' + nome) => {
    fim = Promise.withResolvers<MensagemCasa>();
    await chat.enviar(canal, { texto, digitou: true });
    const resposta = await fim.promise;
    assert.equal(resposta.estado, 'feita', resposta.texto);
    return resposta;
  };
  return { chat, enviar, estado, servidores, bot, registro, acervo, pastaSkills };
}

test('30 mensagens individuais com mapa novo a cada turno', { timeout: 120000 }, async t => {
  const c = await montar(t, 'medida');
  const medir = process.env.NIGHT_MEDIR_CHAT;
  process.env.NIGHT_MEDIR_CHAT = '1';
  t.after(() => { if (medir === undefined) delete process.env.NIGHT_MEDIR_CHAT; else process.env.NIGHT_MEDIR_CHAT = medir; });
  const tempos: number[] = [], preparo: number[] = [], desdeFila: number[] = [];
  let enfileirou = 0, fila = 0, quentes = 0;
  t.mock.method(console, 'info', (prefixo: string, linha: string) => {
    if (prefixo !== '[chat]') return;
    const { etapa, ms } = JSON.parse(linha);
    if (etapa === 'banco.enfileirar') enfileirou = performance.now();
    if (etapa === 'banco.fila') fila = ms;
    if (etapa === 'fio.quente') quentes++;
    if (etapa === 'turn/start') { tempos.push(ms); preparo.push(ms - fila); desdeFila.push(performance.now() - enfileirou); }
  });
  for (let i = 0; i < 30; i++) {
    c.estado.mapa = 'Mapa ' + i;
    await c.enviar('Mensagem ' + i);
  }
  const rpc = c.servidores[0]!;
  const retomadas = rpc.metodos.filter(m => m === 'thread/resume').length;
  const medirMs = (ns: number[]) => {
    const ordenados = ns.toSorted((a, b) => a - b);
    return { media: +(ns.reduce((a, b) => a + b, 0) / ns.length).toFixed(1), mediana: +((ordenados[14]! + ordenados[15]!) / 2).toFixed(1) };
  };
  t.diagnostic(JSON.stringify({ quentes, retomadas, chegada: medirMs(tempos), enfileirar: medirMs(desdeFila), bancoFila: medirMs(preparo) }));
  assert.equal(tempos.length, 30);
  assert.equal(c.servidores.length, 1);
  assert.equal(rpc.metodos.filter(m => m === 'thread/start').length, 1);
  assert.equal(rpc.entradas.length, 30);
  assert.equal(quentes, 29);
  assert.equal(retomadas, 0);
  assert.ok(medirMs(desdeFila).mediana < 700);
  assert.ok(!rpc.instrucoes[0]!.includes('Mapa 0'));
  for (const [i, texto] of rpc.entradas.entries()) {
    assert.equal(estadoDe(texto).mapa, 'Mapa ' + i);
    assert.ok(texto.includes('Mensagem ' + i));
  }
  assert.equal(new Set(rpc.entradas.map(texto => estadoDe(texto).versao)).size, 30);
});

function estadoDe(texto: string) {
  assert.ok(texto.startsWith('<estado_do_night>'));
  return JSON.parse(texto.split('\n')[1]!);
}

test('foco só inicializa, trechos se juntam, correção chega ao turno e grupo mantém a espera', { timeout: 90000 }, async t => {
  t.mock.method(capacidade, 'podeAquecer', () => true);
  const c = await montar(t, 'teste');
  await c.chat.contaDaSessao('teste', null);
  await c.chat.contaDaSessao('teste', null);
  await proximo();
  const rpc = c.servidores[0]!;
  assert.deepEqual(rpc.metodos, ['initialize']);
  const preparando = Promise.withResolvers<void>(), consultado = Promise.withResolvers<null>();
  c.acervo.consultar = () => { preparando.resolve(); return consultado.promise; };
  const soltar = Promise.withResolvers<void>();
  rpc.espera = soltar.promise;
  const resposta = c.enviar('Primeiro trecho');
  const trecho = (texto: string) => c.chat.enviar('bot:teste', { texto, digitou: true });
  await esperar(50);
  await trecho('Segundo trecho');
  await esperar(230);
  const { mensagem } = await trecho('Último trecho');
  await preparando.promise;
  assert.ok(Date.now() - Date.parse(mensagem.criadoEm) >= 700);
  await trecho('Durante o preparo');
  consultado.resolve(null);
  await Promise.race([rpc.inicio.promise, resposta.then(() => assert.fail('Sem turno no servidor preparado'))]);
  assert.ok(rpc.entradas[0]!.includes('Primeiro trecho\n\nSegundo trecho\n\nÚltimo trecho\n\nDurante o preparo'));
  await trecho('Complemento');
  soltar.resolve();
  await resposta;
  assert.deepEqual(rpc.correcoes, ['Complemento']);
  assert.equal(rpc.entradas.length, 1);
  assert.equal(c.servidores.length, 1);
  const grupo = await c.chat.criarGrupo('Grupo', ['teste']);
  const agora = Date.now();
  await c.enviar('Mensagem do grupo', grupo.id);
  assert.ok(Date.now() - agora >= 700);
});

test('estado por campo, remoção, compactação e mudanças que invalidam o fio', { timeout: 90000 }, async t => {
  const c = await montar(t, 'contexto', 0);
  c.estado.mapa = 'Mapa atual';
  c.estado.memorias = ['Registro A'];
  const colega = { ...c.bot, nome: 'colega', titulo: 'Função temporária', comanda: false };
  c.registro.bots.set(colega.nome, colega);
  await c.enviar('Primeiro');
  const rpc = c.servidores[0]!;
  for (const texto of ['Mapa atual', 'Registro A', 'Função temporária']) {
    assert.ok(!rpc.instrucoes[0]!.includes(texto));
    assert.ok(rpc.entradas[0]!.includes(texto));
  }
  await c.enviar('Mesmo estado');
  assert.ok(!rpc.entradas[1]!.includes('<estado_do_night>'));
  c.estado.memorias = [];
  await c.enviar('Sem memórias');
  assert.equal(estadoDe(rpc.entradas[2]!).memorias, '');
  assert.equal(estadoDe(rpc.entradas[2]!).mapa, undefined);
  c.registro.bots.delete(colega.nome);
  await c.enviar('Sem colegas');
  assert.equal(estadoDe(rpc.entradas[3]!).contatos, '');
  rpc.emit('notificacao', { method: 'thread/compacted', params: { threadId: 'fio' } });
  await c.enviar('Depois da compactação');
  assert.equal(estadoDe(rpc.entradas[4]!).mapa, 'Mapa atual');
  assert.equal(rpc.instrucoes.length, 1);
  c.estado.regras.push('Regra permanente');
  await c.enviar('Regra');
  assert.ok(rpc.instrucoes[1]!.includes('Regra permanente'));
  c.bot.hash = 'outra ficha';
  await c.enviar('Ficha');
  c.bot.autonomia = 'investigar';
  await c.enviar('Permissão');
  c.estado.ferramentas.push('buscar');
  await c.enviar('Ferramentas');
  assert.equal(rpc.metodos.filter(x => x === 'thread/resume').length, 4);
  assert.equal(estadoDe(rpc.entradas.at(-1)!).mapa, 'Mapa atual');
  c.estado.conta = 'b';
  await c.enviar('Outra conta');
  assert.equal(c.servidores.length, 2);
  assert.ok(c.servidores[1]!.metodos.includes('thread/start'));
  assert.equal(estadoDe(c.servidores[1]!.entradas[0]!).mapa, 'Mapa atual');
  c.servidores[1]!.recusar = true;
  await c.enviar('Pedido alternativo');
  assert.equal(estadoDe(c.estado.exec).mapa, 'Mapa atual');
  assert.ok(c.estado.exec.includes('Pedido alternativo'));
});

test('a seleção de habilidades varia por pedido e uma edição na mesma seleção invalida o fio', { timeout: 90000 }, async t => {
  const c = await montar(t, 'selecao', 0);
  c.bot.skills = ['floresta', 'oceano', ...Array.from({ length: 14 }, (_, i) => 'outra-' + i)];
  for (const nome of c.bot.skills) {
    const dir = join(c.pastaSkills, nome);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'SKILL.md'), '---\ndescription: ' + nome + '\n---\n');
  }
  await c.enviar('floresta');
  await c.enviar('oceano');
  const rpc = c.servidores[0]!;
  assert.equal(rpc.instrucoes.length, 1);
  assert.ok(estadoDe(rpc.entradas[0]!).selecao.includes('floresta'));
  assert.ok(estadoDe(rpc.entradas[1]!).selecao.includes('oceano'));
  await writeFile(join(c.pastaSkills, 'oceano', 'SKILL.md'), '---\ndescription: oceano\n---\nRevisão');
  await c.enviar('oceano');
  assert.equal(rpc.metodos.filter(m => m === 'thread/resume').length, 1);
});

test('o início visível sai no próprio evento, mesmo depois de uma nova tentativa', async t => {
  const rpc = new Rpc(), soltar = Promise.withResolvers<void>();
  rpc.espera = soltar.promise;
  const chat = new ChatCodex('PORTA', 10000, () => rpc);
  t.after(() => chat.fechar());
  const vistos: string[] = [];
  const rodada = chat.rodar({ bin: 'local', pasta: '.', env: {}, bot: carregarBots('bots').bots.get('dr-night')!,
    prompt: 'Instrução', pedido: 'Pedido', sessao: { id: 'fio', retomar: false }, sinal: new AbortController().signal,
    porta: { token: 'teste-local', url: 'local', listou: () => true },
    esperando: () => false, aoSair() {}, mudancas: [], parcial: texto => { vistos.push(rascunhoDaConversa(texto)); } });
  await rpc.inicio.promise;
  const emitir = (method: string, p: object) =>
    rpc.emit('notificacao', { method, params: { threadId: 'fio', turnId: '1', ...p } });
  const item = { type: 'agentMessage', id: 'a', phase: 'final_answer' };
  emitir('item/started', { item });
  emitir('item/agentMessage/delta', { itemId: 'a', delta: 'O' });
  assert.equal(vistos.at(-1), '');
  emitir('item/agentMessage/delta', { itemId: 'a', delta: 'i.' });
  assert.equal(vistos.at(-1), 'Oi.');
  emitir('item/agentMessage/delta', { itemId: 'a', delta: ' teste-' });
  emitir('item/agentMessage/delta', { itemId: 'a', delta: 'local' });
  assert.ok(vistos.every(t => !t.includes('teste-')));
  emitir('error', { willRetry: true });
  emitir('item/started', { item: { ...item, id: 'b' } });
  emitir('item/completed', { item: { ...item, id: 'b', text: 'Tudo bem.\nStatus: pronto' } });
  assert.equal(vistos.at(-1), 'Tudo bem.');
  soltar.resolve();
  assert.equal((await rodada)?.code, 0);
});

test('com pouca memória só sai o mais antigo livre, e o ócio vence aos 300 segundos', async t => {
  let cabe = true;
  t.mock.method(capacidade, 'podeAquecer', () => cabe);
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const servidores: Rpc[] = [];
  const chat = new ChatCodex('PORTA', 10000, () => { const r = new Rpc(); servidores.push(r); return r; });
  t.after(() => chat.fechar());
  const processo = { bin: 'falso', pasta: '.', env: {} };
  for (const conta of ['a', 'b', 'c', 'b']) chat.aquecer({ ...processo, conta });
  const [ativo, recente, antigo] = servidores;
  const soltar = Promise.withResolvers<void>();
  ativo!.espera = soltar.promise;
  const rodada = chat.rodar({ ...processo, conta: 'a', bot: carregarBots('bots').bots.get('dr-night')!,
    prompt: 'Instrução', pedido: 'Pedido', sessao: { id: 'fio', retomar: false }, sinal: new AbortController().signal,
    esperando: () => false, aoSair() {}, mudancas: [] });
  await ativo!.inicio.promise;
  chat.aquecer({ ...processo, conta: 'a' });
  cabe = false;
  chat.aquecer({ ...processo, conta: 'd' });
  assert.equal(servidores.length, 3);
  t.mock.timers.tick(5000);
  assert.ok(antigo!.fechado && !ativo!.fechado && !recente!.fechado);
  cabe = true;
  soltar.resolve();
  assert.equal((await rodada)?.code, 0);
  t.mock.timers.tick(294999);
  assert.ok(!recente!.fechado && !ativo!.fechado);
  t.mock.timers.tick(1);
  assert.ok(recente!.fechado && !ativo!.fechado);
  t.mock.timers.tick(5000);
  assert.ok(ativo!.fechado);
});
