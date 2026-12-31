import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { EventEmitter } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Conversas, rascunhoDaConversa, textoDaConversa } from '../src/casa/conversas.ts';
import { rotaDoConvidado } from '../src/casa/convidado.ts';
import { Eventos, type Evento } from '../src/casa/eventos.ts';
import { PortaDeFerramentas, type OpcoesDaPorta } from '../src/casa/porta-de-ferramentas.ts';
import { CasaStore, type MensagemCasa } from '../src/casa/store.ts';
import { CodexRpc } from '../src/app/voz-ao-vivo.ts';
import { Orquestra } from '../src/bots/orquestra.ts';
import { esquecerLotacao } from '../src/agents/lotacao.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { BotRunner, VAR_PORTA, type AoVivo, type Comando } from '../src/bots/runner.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';

function montar(t: TestContext, falha = '', conferencia = '', porta?: PortaDeFerramentas) {
  let cliente: CodexRpc;
  const vivos: { receber?(v: AoVivo): void } = {};
  const pastaTrabalho = mkdtempSync(join(tmpdir(), 'chat-codex-'));
  const store = new MemoriaBotStore();
  const registro = carregarBots('bots');
  const bot = registro.bots.get('dr-night')!;
  Object.assign(bot, { motor: 'codex', modelo: null, web: true, skills: [], autonomia: 'rascunho' });
  registro.bots.set('outro', { ...bot, nome: 'outro', pastaSaida: 'outro', comanda: false });
  const chamadas: { method: string; p: any }[] = [];
  const servidores: { args: string[]; env: NodeJS.ProcessEnv }[] = [];
  const recebidos: string[] = [], fechados: string[] = [], limites: string[] = [];
  const exec: Comando[] = [];
  const saidasNoExec: number[] = [], prazos: number[] = [];
  let retomadas = 0;
  let saidas = 0;
  const inicio = Promise.withResolvers<void>();
  let conta = 'a', numero = 0, paradas = 0;
  class Cliente extends CodexRpc {
    override iniciar() {
      super.iniciar();
      this['proc']!.once('exit', () => saidas++);
    }
    override async pedir(method: string, p: object, ms?: number) {
      chamadas.push({ method, p });
      if (method === 'thread/resume' && falha === 'prazo') {
        prazos.push(ms!);
        if (prazos.length === 1) {
          const inicio = Date.now();
          let leitura = 0;
          t.mock.method(Date, 'now', () => inicio + (leitura++ ? 4100 : 3950));
          throw new Error('active writer');
        }
      }
      const r = await super.pedir(method, p, ms);
      if (method === 'mcpServerStatus/list') recebidos.push((r.data as { recebido: string }[])[0]!.recebido);
      if (method === 'mcpServerStatus/list' && porta) await porta.atender(recebidos.at(-1)!.slice(7), { id: 1, method: 'tools/list' });
      return r;
    }
    override parar() { paradas++; super.parar(); }
  }
  const runner = new BotRunner({
    registro, pastaTrabalho, pastaSkills: [], store, juiz: () => null, maxVoltas: conferencia ? 1 : 0,
    conferirLicoes: () => conferencia ? [conferencia] : [],
    modelos: { de: () => 'modelo', sobe: () => false }, tempoMaximoMs: 10000, ...(/^(mudo|lotado)/.test(falha) ? { silencioDaIaMs: 400 } : {}),
    codexBin: 'codex-local', claudeBin: 'fora',
    criarRpcChat: (_, cwd, op) => {
      servidores.push(op);
      cliente = new Cliente(process.execPath, cwd, {
        args: [join(import.meta.dirname, 'fixtures', 'codex-chat.mjs')], env: { ...op.env, FALHA: falha.startsWith('mudo') && servidores.length > 1 ? falha === 'mudo e recusa' ? 'recusar' : '' : falha.replace(' e recusa', '') },
      });
      cliente.on('notificacao', m => { if (m.method === 'turn/started' && !conferencia) inicio.resolve(); });
      return cliente;
    },
    casa: {
      conta: () => ({ id: conta, env: { CODEX_HOME: conta } }),
      aoRetomar: () => { retomadas++; },
      aoLimite: (_, id) => { limites.push(id); conta = 'b'; return true; },
      aoMudar: v => { vivos.receber?.(v); if (v.texto === 'Começando.' && v.volta === (conferencia ? 1 : 0)) inicio.resolve(); },
      porta: async (b, id) => {
        if (porta) return porta.abrir(b, id);
        const token = 'teste-' + ++numero;
        return { token, url: 'http://127.0.0.1/mcp-bot', ferramentas: [],
          listou: () => falha !== 'porta' && recebidos.at(-1) === 'Bearer ' + token,
          fechar: () => fechados.push(token) };
      },
    },
    executar: async cmd => {
      saidasNoExec.push(saidas);
      exec.push(cmd);
      if (falha === 'queda exec') return { code: 1, morto: false, stderr: 'processo encerrado',
        stdout: JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Concluí o envio do pedido 429.' } }) };
      return { code: 0, morto: false, stderr: '',
        stdout: JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Pelo exec.' } }) };
    },
  });
  t.after(async () => { runner.chat.fechar(); await rm(pastaTrabalho, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); });
  const time = new Orquestra(runner, store);
  const conversar = (texto: string) => time.executar(bot.nome, texto, undefined, undefined, undefined,
    { modo: 'conversa', direta: true, sessao: { id: null } });
  const pedidos = (method: string) => chamadas.filter(c => c.method === method).map(c => c.p);
  const iniciou = async (pedido: Promise<unknown>) => Promise.race([inicio.promise, pedido.then(() => assert.fail('Não iniciou'))]);
  return { vivos, concluir: () => cliente.avisar('teste/fim'), runner, bot, time, conversar, iniciou, servidores, pedidos, recebidos, fechados, exec, limites, saidasNoExec, prazos, paradas: () => paradas, retomadas: () => retomadas };
}

const portaLocal = () => new PortaDeFerramentas({
  base: () => 'http://localhost', conectores: { listar: () => [] },
} as unknown as OpcoesDaPorta);

test('fio carregado só é reutilizado na mesma configuração e a chave morre entre turnos', async t => {
  const porta = portaLocal();
  const c = montar(t, '', '', porta);
  const rodar = (sessao: { id: string | null; motor?: string }) =>
    c.runner.rodar(c.bot.nome, 'oi', { modo: 'conversa', sessao });
  const r = await rodar({ id: null });
  const token = c.recebidos[0]!.slice(7);
  assert.equal(await porta.atender(token, { id: 2, method: 'tools/list' }), null);
  const s = await rodar(r.sessao!);
  assert.equal(s.sessao?.id, r.sessao?.id);
  assert.equal(c.pedidos('turn/start').length, 2);
  assert.equal(c.pedidos('thread/start').length, 1);
  assert.equal(c.pedidos('thread/unsubscribe').length, 0);
  assert.equal(c.pedidos('thread/resume').length, 0);
  assert.equal(c.recebidos.length, 1);
  assert.equal(await porta.atender(token, { id: 3, method: 'ping' }), null);
  c.bot.web = false;
  await rodar(s.sessao!);
  assert.equal(c.pedidos('thread/resume').length, 1);
  assert.notEqual(c.recebidos[1], c.recebidos[0]);
  assert.equal(c.exec.length, 0);
});

test('IA muda é refeita sozinha uma vez, na mesma resposta e com a conversa certa', async t => {
  const c = montar(t, 'mudo');
  const r = await c.runner.rodar(c.bot.nome, 'oi', { modo: 'conversa', sessao: { id: null } });
  assert.match(r.resultado, /Tudo certo/);
  assert.equal(c.servidores.length, 2);
  assert.equal(c.exec.length, 0, 'não troca de caminho');
  const [antes, depois] = c.pedidos('turn/start').map(p => [p.threadId, p.input[0].text]);
  assert.equal(antes![1], depois![1], 'o mesmo pedido');
  const s = await c.runner.rodar(c.bot.nome, 'e agora?', { modo: 'conversa', sessao: r.sessao! });
  assert.equal(s.sessao?.id, r.sessao?.id);
  assert.equal(c.pedidos('turn/start').at(-1).threadId, r.sessao!.id, 'continua no fio que respondeu');
});

for (const [falha, refaz] of [['mudo surdo', true], ['lotado surdo', false]] as const) {
  test(`queda em que nem o pedido de parar responde: ${refaz ? 'sem nada feito, recomeça sozinha' : 'se já agiu, não repete'}`, async t => {
    const real = globalThis.setTimeout;
    t.mock.method(globalThis, 'setTimeout', ((f: () => void, ms?: number, ...a: unknown[]) => real(f, ms === 8000 ? 60 : ms, ...a as [])) as typeof setTimeout);
    const c = montar(t, falha);
    const r = await c.runner.rodar(c.bot.nome, 'oi', { modo: 'conversa', sessao: { id: null } });
    assert.equal(c.pedidos('turn/interrupt').length, 1);
    assert.equal(c.exec.length, 0);
    assert.equal(c.servidores.length, refaz ? 2 : 1);
    if (refaz) assert.match(r.resultado, /Tudo certo/); else assert.equal(r.rodada.estado, 'falhou');
  });
}

test('servidor lotado: continua na mesma conversa, até no meio do trabalho, sem repetir o que fez', async t => {
  t.after(esquecerLotacao);
  const c = montar(t, 'lotado');
  const r = await c.runner.rodar(c.bot.nome, 'oi', { modo: 'conversa', sessao: { id: null } });
  assert.match(r.resultado, /Tudo certo/);
  assert.equal(c.servidores.length, 1, 'sem abrir outro processo');
  assert.equal(c.exec.length, 0);
  const vezes = c.pedidos('turn/start');
  assert.equal(vezes.length, 3);
  assert.equal(c.retomadas(), 2, 'cada continuação pede conferência antes de repetir uma ação');
  assert.ok(vezes.every(v => v.threadId === r.sessao!.id));
  assert.notEqual(vezes[1].model, vezes[0].model, 'o outro modelo está livre');
  assert.ok(vezes.slice(1).every(v => /Continue o pedido acima/.test(v.input[0].text) && !/Pedido/.test(v.input[0].text)));
  assert.equal(r.transcricao.ferramentas.filter(f => /uma-vez/.test(String(f.alvo))).length, 1, 'guarda o que fez antes da queda');
});

test('continuação que também fica muda não prende a conversa por horas', { timeout: 15000 }, async t => {
  t.after(esquecerLotacao);
  const c = montar(t, 'lotado e mudo');
  const r = await c.runner.rodar(c.bot.nome, 'oi', { modo: 'conversa', sessao: { id: null } });
  assert.equal(r.rodada.estado, 'falhou');
  assert.equal(c.pedidos('turn/start').length, 6);
});

test('parar no meio da troca de turno não interrompe duas vezes nem começa outro', async t => {
  t.after(esquecerLotacao);
  const c = montar(t, 'lotado');
  const conversa = c.conversar('trave');
  await c.iniciou(conversa);
  for (const fim = Date.now() + 5000; !c.pedidos('turn/interrupt').length && Date.now() < fim;) await new Promise(ok => setTimeout(ok, 5));
  c.time.mudarRota(c.bot.nome, 'em azul');
  c.time.cancelar(c.bot.nome);
  await conversa;
  assert.equal(c.pedidos('turn/interrupt').length, 1);
  assert.equal(c.pedidos('turn/steer').length, 0, 'a correção não entra em um turno que está saindo');
  assert.equal(c.pedidos('turn/start').length, 1);
});

test('a correção feita enquanto a IA estava muda vai junto pelo outro caminho', async t => {
  const c = montar(t, 'mudo e recusa');
  const conversa = c.conversar('aguarde');
  await c.iniciou(conversa);
  c.time.mudarRota(c.bot.nome, 'em azul', ['foto.png']);
  await conversa;
  assert.equal(c.exec.length, 1);
  assert.match(c.exec[0]!.args.at(-1)!, /aguarde[\s\S]*em azul/);
  assert.ok(c.exec[0]!.args.some(a => a.includes('foto.png')));
});

test('quem já deu sinal não é refeito, mesmo que demore', async t => {
  const c = montar(t, 'mudo depois');
  const conversa = c.conversar('aguarde');
  await c.iniciou(conversa);
  await new Promise(ok => setTimeout(ok, 700));
  c.concluir();
  await conversa;
  assert.equal(c.servidores.length, 1);
  assert.equal(c.pedidos('turn/start').length, 1);
});

test('a conversa abre sem as ferramentas pessoais do Codex', async t => {
  const c = montar(t);
  await c.runner.rodar(c.bot.nome, 'oi', { modo: 'conversa', sessao: { id: null } });
  const { mcp_servers } = c.pedidos('thread/start')[0].config;
  assert.deepEqual(mcp_servers.pessoal, { enabled: false });
  assert.ok(mcp_servers.night.url);
});

test('a porta recusa outro bot, rodada encerrada, POST atrasado e catálogo diferente', async t => {
  const porta = portaLocal(), fio = {};
  const { bot } = montar(t);
  const abrir = async (nome: string, podeSubir = false) => (await porta.abrir({ ...bot, nome }, 't', { podeSubir }))!;
  const primeira = await abrir(bot.nome);
  const chave = primeira.vincular(fio)!;
  const ping = () => porta.atender(chave, { id: 1, method: 'ping' });
  assert.ok(await ping());
  const vigente = porta.vigente(chave);
  primeira.desvincular(true);
  assert.equal(await porta.atender(primeira.token, { id: 2, method: 'ping' }), null);
  assert.equal(await ping(), null);
  assert.equal(primeira.vincular(fio), null);
  const outra = await abrir('outro');
  assert.equal(outra.vincular(fio), null);
  outra.fechar();
  const diferente = await abrir(bot.nome, true);
  assert.equal(diferente.vincular(fio), null);
  diferente.fechar();
  const segunda = await abrir(bot.nome);
  assert.equal(segunda.vincular(fio), chave);
  assert.equal(vigente(), false);
  assert.ok(await ping());
  segunda.fechar();
  assert.equal(await ping(), null);
});

test('Prova multilinha fica fora do rascunho e da entrega sem cortar frases', () => {
  const frase = 'A Prova está marcada.\nProva de amanhã.';
  const objeto = '- **Prova:** {\n"acao": true,\n"detalhe": {"texto":"aspas \\" }"},\n"interno": 1\n}';
  for (const filtrar of [rascunhoDaConversa, textoDaConversa]) {
    for (let i = objeto.indexOf('{'); i <= objeto.length; i++) {
      assert.equal(filtrar(frase + '\n' + objeto.slice(0, i)), frase);
    }
    assert.equal(filtrar(frase + '\n' + objeto + '\nAté lá.'), frase + '\nAté lá.');
    assert.equal(filtrar(frase + '\nProva:\n{\n"acao": true\n}'), frase);
  }
});

test('cada corte de bloco ou rótulo só mostra um prefixo da entrega', () => {
  for (const parte of ['```night_mandar\n[{"para":"privado"}]\n```', 'Status: pronto', '- **Prova**: interna',
    '**Desbloqueia:** não', 'Checagem 1: sim', '{"acao":true}', 'Depois da call: ação']) {
    const texto = 'Gato.\n' + parte;
    for (let i = 5; i <= texto.length; i++) assert.equal(rascunhoDaConversa(texto.slice(0, i)), 'Gato.', parte + ' ' + i);
  }
});

for (const falhar of [false, true]) test('rascunho em memória até ' + (falhar ? 'falha' : 'entrega'), { timeout: 60000 }, async t => {
  const c = montar(t);
  const pasta = mkdtempSync(join(tmpdir(), 'chat-banco-'));
  const store = await CasaStore.open('pglite:' + join(pasta, 'casa_test'));
  const eventos = new Eventos(), recebidos: Evento[] = [];
  const exibido = Promise.withResolvers<string>(), fim = Promise.withResolvers<MensagemCasa>();
  const chat = new Conversas({ store, time: c.time, eventos, juntarMs: 0, aoResponder: (_, m) => fim.resolve(m) });
  t.after(async () => { chat.parar(); await store.close(); await rm(pasta, { recursive: true, force: true }); });
  c.vivos.receber = v => chat.aoVivo(v);
  await chat.abrir();
  eventos.ouvir(e => {
    recebidos.push(e);
    if (e.tipo === 'vivo' && e.rascunho === 'Gato.') exibido.resolve(e.id);
  });
  await chat.enviar('bot:' + c.bot.nome, { texto: falhar ? 'rascunho falhar' : 'rascunho', digitou: true });
  const id = await exibido.promise;
  assert.equal(chat.emCurso(c.bot.nome)?.rascunho, 'Gato.');
  assert.equal((await store.mensagem(id))?.texto, '');
  assert.deepEqual(recebidos.flatMap(e => e.tipo === 'vivo' && e.rascunho ? [e.rascunho] : []), ['Ga', 'Gato.']);
  c.concluir();
  const final = await fim.promise;
  assert.equal(final.id, id);
  assert.equal(final.estado, falhar ? 'falhou' : 'feita');
  assert.equal(chat.emCurso(c.bot.nome), null);
  if (falhar) {
    assert.ok(recebidos.some(e => e.tipo === 'vivo' && e.rascunho === ''));
    assert.match(final.texto, /^Gato\.\n\n.*Continuar/);
    assert.doesNotMatch(final.texto, /night_mandar|Prova|Status/);
    assert.equal(final.meta.erro, 'sem resposta');
  }
  else assert.equal(final.texto, 'Gato.');
  assert.doesNotMatch(JSON.stringify(recebidos), /night_mandar|Status|Prova|interno|não mostrar/);
});

test('o Codex refaz o turno e o texto anterior sai antes de chegar o novo', { timeout: 10000 }, async t => {
  const c = montar(t);
  const textos: string[] = [];
  c.vivos.receber = v => {
    if (v.parcial === undefined) return;
    const texto = rascunhoDaConversa(v.parcial);
    textos.push(texto);
    if (texto === 'Gato.') c.concluir();
  };
  const r = await c.conversar('rascunho refazer');
  assert.equal(r.raiz.rodada?.rodada.estado, 'terminou');
  assert.deepEqual(textos.slice(0, 2), ['Cachorro.', '']);
  assert.equal(textos.at(-1), 'Gato.');
  assert.doesNotMatch(textos.join(''), /interno/);
});

test('a conferência interna não devolve rascunho ao abrir a conversa', () => {
  const chat = new Conversas({} as ConstructorParameters<typeof Conversas>[0]);
  chat['agora'].set('bot', { canal: 'grupo:a', id: '1', fio: null, pessoaId: null, usou: false, falas: [], ajuda: [],
    guardou: [], perguntas: [], mudancas: [], partes: [], mostras: [], aprendeu: [], conferindo: true, rascunho: 'SEM_NOVIDADE' });
  assert.equal(chat.emCurso('bot')?.rascunho, undefined);
});

test('o SSE do convidado só passa o rascunho de grupo ativo dele', async () => {
  const eventos = new Eventos(), linhas: string[] = [];
  const req = Object.assign(new EventEmitter(), { method: 'GET' }) as IncomingMessage;
  const res = { writeHead() {}, write: (linha: string) => linhas.push(linha) } as unknown as ServerResponse;
  const store = { canais: async () => ['grupo:a', 'grupo:b', 'grupo:c'].map(id => ({ id, tipo: 'grupo', arquivado: id === 'grupo:c' })) };
  await rotaDoConvidado({ eventos, store } as unknown as Parameters<typeof rotaDoConvidado>[0],
    { id: 'p', nome: 'visitante', canais: ['grupo:a', 'grupo:c'] }, req, res, new URL('http://localhost/api/casa/eventos'), () => true);
  try {
    for (const canal of ['grupo:a', 'grupo:b', 'grupo:c', 'bot:b']) eventos.emitir({ tipo: 'vivo', bot: 'b', canal, id: '1',
      texto: null, ferramenta: null, desde: '', chamadas: 0, rascunho: canal === 'grupo:a' ? 'permitido' : 'privado' });
    assert.match(linhas.join(''), /permitido/);
    assert.doesNotMatch(linhas.join(''), /privado/);
  } finally { req.emit('close'); }
});

test('reutiliza o processo, recarrega a sessão, troca o token e desconta o total anterior', async t => {
  const c = montar(t);
  const pasta = c.runner.pastaDoBot(c.bot);
  const r = await c.runner.rodar(c.bot.nome, 'ferramentas', {
    modo: 'conversa', sessao: { id: null }, imagens: ['foto.png'], pastas: [join(pasta, 'anexos')],
  });
  assert.equal(r.sessao?.id, 'fio1');
  assert.deepEqual(r.transcricao.ferramentas.map(f => f.nome), ['comando', 'arquivo', 'web_search', 'mcp:night/exemplo']);
  assert.equal(r.transcricao.ferramentas[0]?.codigo, 2);
  assert.deepEqual(r.transcricao.arquivosEscritos, ['nota.txt']);
  assert.deepEqual(r.transcricao.mensagens, ['Começando.', 'Tudo certo.']);
  const s = await c.runner.rodar(c.bot.nome, 'longo', { modo: 'conversa', sessao: r.sessao });
  assert.ok(s.transcricao.resultado.endsWith(' fim'));
  assert.deepEqual(s.transcricao.tokens, { entrada: 40, cache: 20, saida: 10 });
  assert.equal(c.servidores.length, 1);
  assert.equal(c.servidores[0]!.env[VAR_PORTA], undefined);
  assert.equal(c.servidores[0]!.env.CODEX_HOME, 'a');
  assert.equal(c.servidores[0]!.args[0], 'app-server');
  const [fio] = c.pedidos('thread/start');
  assert.equal(fio.model, 'modelo');
  assert.equal(fio.sandbox, 'workspace-write');
  assert.equal(fio.config.web_search, 'live');
  assert.ok(fio.developerInstructions.length);
  assert.deepEqual(fio.runtimeWorkspaceRoots, [pasta, join(pasta, 'anexos')]);
  assert.equal(c.pedidos('thread/resume')[0].threadId, 'fio1');
  assert.equal(c.pedidos('turn/start')[0].effort, 'medium');
  assert.deepEqual(c.pedidos('turn/start')[0].input[1], { type: 'localImage', path: 'foto.png' });
  assert.deepEqual(c.recebidos, ['Bearer teste-1', 'Bearer teste-2']);
  assert.deepEqual(c.fechados, ['teste-1', 'teste-2']);
  assert.equal(c.exec.length, 0);
  c.runner.chat.fechar();
  assert.equal(c.paradas(), 1);
});

test('fio que o Codex não descarrega é retomado em outro processo, sem cair para o exec', async t => {
  const c = montar(t, 'preso');
  const r = await c.runner.rodar(c.bot.nome, 'oi', { modo: 'conversa', sessao: { id: null } });
  const s = await c.runner.rodar(c.bot.nome, 'oi', { modo: 'conversa', sessao: r.sessao });
  assert.equal(s.sessao?.id, r.sessao?.id);
  assert.equal(c.servidores.length, 2);
  assert.equal(c.pedidos('thread/resume').length, 2);
  assert.equal(c.pedidos('turn/start').length, 2);
  assert.equal(c.exec.length, 0);
});

for (const semChat of [true, false]) test('exec resume espera exit ' + (semChat ? 'na rotina' : 'na queda do chat'), async t => {
  const c = montar(t, semChat ? '' : 'porta', '', semChat ? portaLocal() : undefined);
  const sessao = semChat ? (await c.runner.rodar(c.bot.nome, 'oi', { modo: 'conversa', sessao: { id: null } })).sessao
    : { id: 'anterior', motor: 'codex::a' };
  await c.runner.rodar(c.bot.nome, 'continue', { modo: 'conversa', semChat, sessao });
  assert.ok(c.exec[0]?.args.includes('resume'));
  assert.deepEqual(c.saidasNoExec, [1]);
});

test('active writer aos 3950 ms não abre outra tentativa depois de 4 s', async t => {
  const c = montar(t, 'prazo');
  await c.runner.rodar(c.bot.nome, 'oi', { modo: 'conversa', sessao: { id: 'anterior', motor: 'codex::a' } });
  assert.equal(c.prazos.length, 1);
});

test('retoma id do exec e não persiste conversa sem sessão', async t => {
  const c = montar(t);
  c.bot.autonomia = 'investigar';
  const r = await c.runner.rodar(c.bot.nome, 'oi', { modo: 'conversa', sessao: { id: 'do-exec', motor: 'codex::a' } });
  assert.equal(r.sessao?.id, 'do-exec');
  assert.equal(c.pedidos('thread/resume')[0].threadId, 'do-exec');
  const s = await c.runner.rodar(c.bot.nome, 'oi', { modo: 'conversa' });
  assert.equal(c.pedidos('thread/start')[0].ephemeral, true);
  assert.equal(c.pedidos('thread/start')[0].sandbox, 'read-only');
  assert.equal(s.sessao, undefined);
  assert.equal(c.exec.length, 0);
});

test('steer aceito mesmo quando o fim chega antes do recibo', async t => {
  const c = montar(t);
  const pedido = c.conversar('aguarde');
  await c.iniciou(pedido);
  c.time.mudarRota(c.bot.nome, 'em azul');
  const r = await pedido;
  assert.equal(r.raiz.resultado, 'Recebi em azul');
  assert.equal(c.pedidos('turn/steer').length, 1);
  assert.equal(c.pedidos('turn/interrupt').length, 0);
  assert.equal(c.pedidos('turn/start').length, 1);
  assert.equal(c.exec.length, 0);
});

for (const modo of ['recuse', 'acabou']) test('steer recusado, ' + modo + ' — recomeça uma vez com as duas notas', async t => {
  const c = montar(t);
  const pedido = c.conversar('aguarde ' + modo);
  await c.iniciou(pedido);
  c.time.mudarRota(c.bot.nome, 'em azul');
  c.time.mudarRota(c.bot.nome, 'com brilho');
  const r = await pedido;
  assert.equal(r.raiz.resultado, 'Tudo certo.');
  assert.equal(c.pedidos('turn/steer').length, 1);
  assert.equal(c.pedidos('turn/interrupt').length, modo === 'acabou' ? 0 : 1);
  const turnos = c.pedidos('turn/start');
  assert.equal(turnos.length, 2);
  assert.deepEqual(turnos[1].input[0].text.match(/em azul|com brilho/g), ['em azul', 'com brilho']);
  assert.equal(c.exec.length, 0);
});

for (const modo of ['', 'trave']) test('parar interrompe o turno ' + modo, async t => {
  const c = montar(t);
  const pedido = c.conversar('aguarde ' + modo);
  await c.iniciou(pedido);
  c.time.cancelar(c.bot.nome);
  const rodada = (await pedido).raiz.rodada!.rodada;
  assert.equal(rodada.estado, 'terminou');
  assert.equal(rodada.veredito, null);
  assert.equal(rodada.conferencia?.por, 'interrompida');
  assert.deepEqual(c.pedidos('turn/interrupt'), [{ threadId: 'fio1', turnId: 'vez1' }]);
  assert.equal(c.paradas(), modo ? 1 : 0);
  assert.equal(c.exec.length, 0);
});

for (const falha of ['antes', 'porta', 'recusar']) test('usa exec uma vez antes de iniciar, falha ' + falha, async t => {
  const c = montar(t, falha);
  assert.equal((await c.conversar('olá')).raiz.resultado, 'Pelo exec.');
  assert.equal(c.exec.length, 1);
  assert.equal(c.exec[0]!.env[VAR_PORTA], 'teste-1');
  assert.equal(c.pedidos('turn/start').length, falha === 'recusar' ? 1 : 0);
});

test('queda após início preserva as ferramentas sem repetir nada', async t => {
  const c = montar(t);
  const r = await c.conversar('ferramentas e queda');
  assert.equal(r.raiz.rodada?.rodada.estado, 'falhou');
  assert.equal(r.raiz.rodada?.transcricao.ferramentas.length, 4);
  assert.equal(c.pedidos('turn/start').length, 1);
  assert.equal(c.exec.length, 0);
});

for (const via of ['chat', 'exec']) test('429 na resposta antes da queda não troca de conta pelo ' + via, async t => {
  const c = montar(t, via === 'exec' ? 'queda exec' : '');
  const r = await c.runner.rodar(c.bot.nome, 'ferramentas, pedido 429 e queda', { modo: 'conversa', semChat: via === 'exec' });
  assert.equal(r.rodada.estado, 'falhou');
  assert.match(r.transcricao.resultado, /pedido 429/);
  assert.deepEqual(c.limites, []);
  assert.equal(c.pedidos('turn/start').length + c.exec.length, 1);
});

test('limite estruturado muda a conta, o processo e o token', async t => {
  const c = montar(t);
  const r = await c.conversar('limite');
  assert.equal(r.raiz.resultado, 'Tudo certo.');
  assert.deepEqual(c.limites, ['a']);
  assert.deepEqual(c.servidores.map(s => s.env.CODEX_HOME), ['a', 'b']);
  assert.deepEqual(c.recebidos, ['Bearer teste-1', 'Bearer teste-2']);
  assert.equal(c.pedidos('thread/resume').length, 0);
  assert.equal(c.exec.length, 0);
});

test('rotina mantém o exec', async t => {
  const c = montar(t);
  await c.time.rodarRotina(c.bot.nome, 'oi', 'rotina');
  assert.equal(c.exec.length, 1);
  assert.equal(c.servidores.length, 0);
});

test('retomar um fio antigo não encerra o turno de outro bot na mesma conta', async t => {
  const c = montar(t, '', '', portaLocal());
  const anterior = await c.runner.rodar('outro', 'oi', { modo: 'conversa', sessao: { id: null } });
  const iniciou = Promise.withResolvers<void>();
  c.vivos.receber = v => { if (v.texto === 'Começando.') iniciou.resolve(); };
  const ocupado = c.conversar('aguarde');
  await Promise.race([iniciou.promise, ocupado.then(() => assert.fail('Não iniciou'))]);
  await c.runner.rodar('outro', 'continue', { modo: 'conversa', sessao: anterior.sessao });
  assert.equal(c.exec.length, 0);
  assert.equal(c.servidores.length, 2);
  assert.equal(c.pedidos('thread/resume')[0]?.threadId, anterior.sessao!.id);
  assert.equal(c.paradas(), 0);
  assert.deepEqual(c.pedidos('thread/unsubscribe'), [{ threadId: anterior.sessao!.id }]);
  c.time.mudarRota(c.bot.nome, 'o primeiro');
  assert.equal((await ocupado).raiz.resultado, 'Recebi o primeiro');
});

test('conversa que o outro processo não soltou não é aberta em dois lugares', async t => {
  const c = montar(t, 'segura', '', portaLocal());
  const anterior = await c.runner.rodar('outro', 'oi', { modo: 'conversa', sessao: { id: null } });
  const iniciou = Promise.withResolvers<void>();
  c.vivos.receber = v => { if (v.texto === 'Começando.') iniciou.resolve(); };
  const ocupado = c.conversar('aguarde');
  await Promise.race([iniciou.promise, ocupado.then(() => assert.fail('Não iniciou'))]);
  await c.runner.rodar('outro', 'continue', { modo: 'conversa', sessao: anterior.sessao });
  assert.equal(c.pedidos('thread/resume').length, 0);
  assert.ok(c.exec[0]?.args.includes(anterior.sessao!.id));
  c.time.mudarRota(c.bot.nome, 'o primeiro');
  assert.equal((await ocupado).raiz.resultado, 'Recebi o primeiro');
});

test('na mesma conta, cada bot que conversa ao mesmo tempo tem o seu processo, até três, e depois eles são reaproveitados', async t => {
  const c = montar(t);
  let comecaram = 0;
  const tres = Promise.withResolvers<void>();
  c.vivos.receber = v => { if (v.texto === 'Começando.' && ++comecaram === 3) tres.resolve(); };
  c.runner['o'].registro.bots.set('mais', { ...c.bot, nome: 'mais', pastaSaida: 'mais', comanda: false });
  c.runner['o'].registro.bots.set('extra', { ...c.bot, nome: 'extra', pastaSaida: 'extra', comanda: false });
  const primeiro = c.conversar('aguarde');
  const outros = ['outro', 'mais'].map(b => c.runner.rodar(b, 'aguarde', { modo: 'conversa' }));
  await Promise.race([tres.promise, primeiro.then(() => assert.fail('Não iniciou'))]);
  const quarto = await c.runner.rodar('extra', 'oi', { modo: 'conversa' });
  assert.equal(quarto.resultado, 'Pelo exec.');
  assert.equal(c.servidores.length, 3);
  assert.equal(new Set(c.recebidos).size, 3);
  assert.equal(c.exec[0]!.env[VAR_PORTA], 'teste-4');
  c.time.mudarRota(c.bot.nome, 'o primeiro');
  assert.equal((await primeiro).raiz.resultado, 'Recebi o primeiro');
  assert.equal(c.paradas(), 0, 'o fim de um não derruba os outros');
  const depois = await c.runner.rodar('extra', 'seguinte', { modo: 'conversa' });
  assert.notEqual(depois.resultado, 'Pelo exec.');
  assert.equal(c.servidores.length, 3);
  c.runner.chat.fechar();
  await Promise.all(outros);
  assert.equal(c.exec.length, 1);
});

test('o Codex que demora a abrir continua sendo esperado, sem recomeçar em outro processo', async t => {
  const c = montar(t, 'abre devagar');
  await c.conversar('oi');
  assert.equal(c.exec.length, 0);
  assert.equal(c.servidores.length, 1);
});

test('perda do recibo de turn/start não autoriza repetir o pedido', async t => {
  const c = montar(t, 'sem recibo');
  const r = await c.conversar('oi');
  assert.equal(r.raiz.rodada?.rodada.estado, 'falhou');
  assert.equal(c.pedidos('turn/start').length, 1);
  assert.equal(c.exec.length, 0);
});

test('queda durante steer sem recibo informa a dúvida e não repete o turno', async t => {
  const c = montar(t);
  const pedido = c.conversar('aguarde e caia');
  await c.iniciou(pedido);
  c.time.mudarRota(c.bot.nome, 'em verde');
  const r = await pedido;
  assert.match(r.raiz.resultado, /não confirmou a correção/);
  assert.equal(c.pedidos('turn/start').length, 1);
  assert.equal(c.exec.length, 0);
});

for (const aceita of [true, false]) test('queda na conferência com correção ' + (aceita ? 'aceita' : 'sem recibo') + ' não devolve a resposta anterior', async t => {
  const c = montar(t, '', aceita ? 'aguarde, aceite e caia' : 'aguarde e caia');
  const pedido = c.conversar('responda');
  await c.iniciou(pedido);
  c.time.mudarRota(c.bot.nome, 'em azul');
  const { raiz } = await pedido;
  assert.equal(raiz.rodada?.rodada.volta, 1);
  assert.equal(raiz.rodada?.rodada.estado, 'falhou');
  assert.notEqual(raiz.resultado, 'Tudo certo.');
  if (!aceita) assert.match(raiz.resultado, /não confirmou a correção/);
  else assert.doesNotMatch(raiz.resultado, /não confirmou a correção/);
  assert.equal(c.pedidos('turn/start').length, 2);
});

test('queda no primeiro steer avisa da dúvida e envia só a segunda correção', async t => {
  const c = montar(t);
  const pedido = c.conversar('aguarde e caia');
  await c.iniciou(pedido);
  c.time.mudarRota(c.bot.nome, 'em azul');
  c.time.mudarRota(c.bot.nome, 'com brilho');
  const { raiz } = await pedido;
  assert.equal(c.pedidos('turn/steer').length, 1);
  const turnos = c.pedidos('turn/start');
  assert.equal(turnos.length, 2);
  assert.deepEqual(turnos[1].input[0].text.match(/em azul|com brilho/g), ['com brilho']);
  assert.match(raiz.resultado, /não confirmou a correção/);
  assert.match(raiz.rodada!.transcricao.resultado, /Tudo certo/);
});

test('steer recusado recomeça com as fotos e pastas das correções', async t => {
  const c = montar(t);
  const pasta = c.runner.pastaDoBot(c.bot);
  const y = join(pasta, 'segunda'), z = join(pasta, 'terceira');
  const pedido = c.time.executar(c.bot.nome, 'aguarde acabou', undefined, undefined, undefined,
    { modo: 'conversa', sessao: { id: null }, imagens: ['X.png'] });
  await c.iniciou(pedido);
  c.time.mudarRota(c.bot.nome, 'use Y', [join(y, 'Y.png')]);
  c.time.mudarRota(c.bot.nome, 'e Z', [join(z, 'Z.png')]);
  await pedido;
  const input = c.pedidos('turn/start')[1].input;
  assert.match(input[0].text, /use Y[\s\S]*e Z/);
  assert.deepEqual(input.slice(1), [{ type: 'localImage', path: join(y, 'Y.png') }, { type: 'localImage', path: join(z, 'Z.png') }]);
  assert.deepEqual(c.pedidos('thread/resume')[0].runtimeWorkspaceRoots, [pasta, y, z]);
});

test('correção aceita vai junto na troca de conta', async t => {
  const c = montar(t);
  const pedido = c.conversar('aguarde o limite');
  await c.iniciou(pedido);
  c.time.mudarRota(c.bot.nome, 'em verde');
  const r = await pedido;
  assert.equal(r.raiz.resultado, 'Tudo certo.');
  assert.deepEqual(c.pedidos('turn/start')[1].input[0].text.match(/em verde/g), ['em verde']);
  assert.equal(c.exec.length, 0);
});
