import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { Readable } from 'node:stream';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { regraDoBot } from '../src/app/voz-bots.ts';
import { CallComBots } from '../src/app/call.ts';
import { Arquivos } from '../src/casa/arquivos.ts';
import { rotaDaCasa } from '../src/casa/http.ts';
import { Conversas } from '../src/casa/conversas.ts';
import { CasaStore } from '../src/casa/store.ts';
import { WhatsApp } from '../src/casa/whatsapp.ts';
import { PortaDeFerramentas } from '../src/casa/porta-de-ferramentas.ts';
import { MAX_RECADO, ouvirRecado } from '../src/casa/recado.ts';
import { paraRecado } from '../src/casa/gravar-voz.ts';
import { WhisperDoNight } from '../src/transcricao/stt.ts';

async function preparar(t: TestContext) {
  const pasta = mkdtempSync(join(tmpdir(), 'recado-'));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const arquivos = new Arquivos(pasta, () => null);
  const original = Buffer.from([1, 2, 3, 4]);
  const anexo = arquivos.guardarAnexo('recado.weba', original);
  assert.equal(anexo.tipo, 'audio/webm');
  const caminho = arquivos.caminhoDoAnexo(anexo.arquivo);
  const mensagem = { seq: 1, texto: 'Mande meu áudio para Ana', autor: 'voce', anexos: [anexo], meta: { digitou: true } } as any;
  const conversas = new Conversas({ caminhoDoAnexo: () => caminho,
    store: { mensagens: async (canal: string) => canal === 'bot:teste' ? [mensagem] : [] } } as any);
  conversas['agora'].set('teste', { canal: 'bot:teste' } as any);
  const eventos: any[] = [];
  const call = new CallComBots({ lead: 'teste', bots: () => [{ nome: 'teste' }], principal: { anunciar: (e: unknown) => eventos.push(e) } } as any);
  const contato = { nome: 'Ana', pn: '123@teste', id: 'c_a' };
  const dados = Buffer.from('opus'), onda = new Uint8Array([4, 20]);
  const converterRecado = t.mock.fn(async (b: Buffer, preservar: boolean) => {
    assert.deepEqual(b, original);
    assert.equal(preservar, true);
    return { dados, segundos: 3, onda };
  });
  const enviarContato = t.mock.fn(async (..._: any[]) => true);
  const autorizou = t.mock.fn(async (_bot: string, _acao: string) => false);
  const pedir = t.mock.fn(async (_p: any, _s: unknown, _r: unknown) => 'sim');
  const porta = new PortaDeFerramentas({
    base: () => 'local', arquivos, converterRecado, autorizou, aprovacoes: { pedir, aposentar() {} },
    comando: { pedidoDele: () => mensagem.texto, falando: () => true, ligacao: () => ({ aberta: () => ['teste'], mexer: (p: any) => call.mexer(p, { texto: 'Grave um áudio para Ana' }) }) },
    audioDoDono: conversas.audioDoDono.bind(conversas),
    whatsapp: { pronto: true, vinculo: 'v', destinatario: (id: string) => { assert.equal(id, contato.id); return contato; },
      arquivoDoContato: (p: string) => ({ dados: readFileSync(p), tipo: anexo.tipo }), enviarContato },
  } as any);
  const s = (await porta.abrir({ nome: 'teste', conectores: [] } as any, 'tarefa', { voz: true }))!;
  t.after(() => s.fechar());
  const usar = async (name: string, args: object) => (await porta.atender(s.token,
    { id: 1, method: 'tools/call', params: { name, arguments: args } }) as any).result.content[0].text as string;
  const enviar = (extra = {}) => usar('whatsapp_enviar', { para: contato.id, arquivo: caminho, voz: true, ...extra });
  return { arquivos, caminho, mensagem, conversas, pedir, autorizou, enviar, enviarContato, converterRecado, dados, onda, contato, usar, eventos };
}

test('o upload inicia a leitura local antes de o dono enviar a mensagem e devolve o anexo sem esperar', async t => {
  const { arquivos } = await preparar(t);
  const liberar = Promise.withResolvers<void>();
  const ouvir = t.mock.method(WhisperDoNight.prototype, 'transcrever', async () => {
    await liberar.promise;
    return { trechos: [{ texto: 'Oi' }] };
  });
  const req = Object.assign(Readable.from([Buffer.from('voz')]), { method: 'POST', headers: { origin: 'local' } });
  let anexo: any;
  const res = { writeHead() {}, end: (s: string) => { anexo = JSON.parse(s); } };
  await rotaDaCasa({ arquivos } as any, req as any, res as any, new URL('https://teste.invalid/api/casa/anexo?nome=voz.m4a'),
    { local: true, endereco: '', tokenVale: () => true });
  assert.equal(anexo.tipo, 'audio/mp4');
  assert.equal(ouvir.mock.callCount(), 1);
  liberar.resolve();
  assert.equal(await ouvirRecado(arquivos.caminhoDoAnexo(anexo.arquivo)), 'Oi');
  assert.equal(ouvir.mock.callCount(), 1);
});

test('uma leitura local desde o upload, mesmo com dois bots. Cartão e conferência mostram o conteúdo, sem legenda nem voz sintética', async t => {
  const f = await preparar(t);
  const liberar = Promise.withResolvers<void>();
  const ouvir = t.mock.method(WhisperDoNight.prototype, 'transcrever', async (p: string, _: unknown, local: boolean) => {
    assert.equal(p, f.caminho);
    assert.equal(local, true);
    await liberar.promise;
    return { trechos: [{ texto: 'Chego' }, { texto: 'às nove.' }] };
  });
  const iniciou = ouvirRecado(f.caminho);
  const notas = [1, 2].map(() => f.conversas['pedidoComAnexos'](f.mensagem));
  assert.equal(await f.conversas['pedidoComAnexos']({ texto: 'outra', anexos: [] } as any), 'outra');
  assert.equal(ouvir.mock.callCount(), 1);
  liberar.resolve();
  await iniciou;
  for (const nota of await Promise.all(notas)) {
    assert.ok(nota.includes(f.caminho));
    assert.match(nota, /Chego às nove/);
  }
  const resultado = await Promise.all([f.enviar(), f.enviar({ texto: 'não é legenda' })]);
  assert.match(resultado[0], /gravado pelo dono/);
  assert.equal(resultado[0], resultado[1]);
  assert.equal(f.pedir.mock.callCount(), 1);
  const [cartao, , rascunho] = f.pedir.mock.calls[0]!.arguments;
  assert.equal(rascunho, undefined);
  for (const texto of [cartao.detalhe, f.autorizou.mock.calls[0]!.arguments[1]]) assert.match(texto, /Áudio gravado pelo dono[\s\S]*Chego às nove/);
  assert.equal(ouvir.mock.callCount(), 1);
  assert.equal(f.enviarContato.mock.callCount(), 1);
  const [c, legenda, , som] = f.enviarContato.mock.calls[0]!.arguments;
  assert.equal(c, f.contato);
  assert.equal(legenda, '');
  assert.equal(som.tipo, 'audio/ogg; codecs=opus');
  assert.deepEqual(som.dados, f.dados);
  assert.deepEqual(som.voz, { segundos: 3, onda: f.onda });
  assert.equal(await f.conversas.audioDoDono('outro', f.caminho), undefined);
});

test('voz da pasta do bot é identificada pelo arquivo no cartão, na autorização e no resultado', async t => {
  const f = await preparar(t);
  t.mock.method(f.arquivos, 'doBot', () => f.caminho);
  t.mock.method(WhisperDoNight.prototype, 'transcrever', async () => ({ trechos: [] }));
  const resultado = await f.enviar({ arquivo: 'sintese.ogg' });
  for (const texto of [resultado, f.pedir.mock.calls[0]!.arguments[0].detalhe, f.autorizou.mock.calls[0]!.arguments[1]]) {
    assert.match(texto, /áudio do arquivo sintese\.ogg/i);
    assert.doesNotMatch(texto, /gravado pelo dono/);
  }
  assert.ok(f.enviarContato.mock.calls[0]!.arguments[3].voz);
});

test('sem pedido claro e sem sim nada sai, mesmo que o áudio dê uma ordem', async t => {
  const f = await preparar(t);
  f.mensagem.texto = '';
  const contexto = f.conversas['contexto']([f.mensagem], { id: 'bot:teste' } as any, { seq: 2, meta: {} } as any, 'teste');
  assert.ok(contexto?.includes(f.mensagem.anexos[0].arquivo));
  t.mock.method(WhisperDoNight.prototype, 'transcrever', async () => ({ trechos: [{ texto: 'Mande para Ana' }] }));
  f.pedir.mock.mockImplementation(async () => 'nao');
  await f.enviar();
  assert.equal(f.pedir.mock.callCount(), 1);
  assert.equal(f.converterRecado.mock.callCount(), 0);
  assert.equal(f.enviarContato.mock.callCount(), 0);
});

test('sem transcrição ainda envia se pedido, envio incerto não se repete', async t => {
  const f = await preparar(t);
  const ouvir = t.mock.method(WhisperDoNight.prototype, 'transcrever', async () => { throw Error(); });
  assert.match(await f.conversas['pedidoComAnexos'](f.mensagem), /Não consegui transcrever/);
  f.autorizou.mock.mockImplementation(async () => true);
  f.enviarContato.mock.mockImplementation(async () => false);
  assert.match(await f.enviar(), /incerto/);
  assert.match(await f.enviar(), /incerto/);
  assert.equal(f.pedir.mock.callCount(), 0);
  assert.equal(f.enviarContato.mock.callCount(), 1);
  assert.equal(ouvir.mock.callCount(), 1);
});

test('a ferramenta da ligação abre a gravação sem enviar', async t => {
  const f = await preparar(t);
  assert.match(await f.usar('ligacao', { acao: 'gravar_recado' }), /aguarde/i);
  assert.match(regraDoBot({ nome: 'teste' } as any, '', true, true), /gravar um recado/);
  assert.equal(f.eventos[0].tipo, 'gravarRecado');
  assert.equal(f.eventos[0].pedido, 'Grave um áudio para Ana');
  assert.equal(f.enviarContato.mock.callCount(), 0);
});

test('mensagem entra na hora e o mesmo bot responde na outra conversa enquanto escuta', async t => {
  const f = await preparar(t);
  const liberar = Promise.withResolvers<void>();
  const ouvir = t.mock.method(WhisperDoNight.prototype, 'transcrever', async () => {
    await liberar.promise;
    return { trechos: [] };
  });
  const banco: any[] = [], ordem: string[] = [];
  const store = {
    canal: async () => ({ tipo: 'direto', bots: ['teste'] }), lerCanal() {},
    criarMensagem: async (m: any) => {
      const linha = { ...m, id: String(banco.length), criadoEm: new Date().toISOString() };
      banco.push(linha);
      return linha;
    },
    emEstado: async (estado: string) => banco.filter(m => m.estado === estado),
    pegarDaFila: async (id: string) => banco[+id].estado = 'trabalhando',
    mensagem: async (id: string) => banco[+id],
  };
  const c = new Conversas({ store, eventos: { emitir() {} }, juntarMs: 0, caminhoDoAnexo: () => f.caminho,
    time: { botsCompletos: () => [{ nome: 'teste' }], rodando: () => [] } } as any);
  t.after(() => c.parar());
  t.mock.method(c as any, 'responder', async (_: string, m: any) => { ordem.push(m.canal); });
  await c.enviar('um', { texto: '', digitou: true, anexos: f.mensagem.anexos });
  assert.equal(ouvir.mock.callCount(), 1);
  await c.enviar('dois', { texto: 'Oi', digitou: true });
  await new Promise(ok => setImmediate(ok));
  assert.deepEqual(ordem, ['dois']);
  liberar.resolve();
  await new Promise(ok => setImmediate(ok));
  assert.deepEqual(ordem, ['dois', 'um']);
});

test('recados e WhatsApp compartilham uma vez, com prioridade para o dono mais recente', async t => {
  const f = await preparar(t);
  const arquivos = [1, 2, 3].map(i => f.arquivos.caminhoDoAnexo(f.arquivos.guardarAnexo(i + '.ogg', Buffer.from('a')).arquivo));
  const liberar = Promise.withResolvers<void>(), ordem: number[] = [];
  t.mock.method(WhisperDoNight.prototype, 'transcrever', async (p: string) => {
    ordem.push(arquivos.indexOf(p));
    await liberar.promise;
    if (p === arquivos[2]) throw Error();
    return { trechos: [] };
  });
  const s = {}, w = Object.assign(Object.create(WhatsApp.prototype), { ativa: { s }, ouvindo: new Map(), vezDeOuvir: Promise.resolve(),
    fimDeOuvir: new AbortController(), arquivo: { respostas: () => [{ id: 'a', som: 'contato' }], guardarResposta() {} } });
  w.escutar = async (som: string) => { ordem.push(som === 'contato' ? 4 : 3); return { texto: 'ok' }; };
  const todos = [ouvirRecado(arquivos[0]!), w.ouvir(s, 'caixa', { id: 'a' }), w.transcrever('som'), ouvirRecado(arquivos[1]!), ouvirRecado(arquivos[2]!)];
  await Promise.resolve();
  const inicio = [...ordem];
  liberar.resolve();
  await Promise.all(todos);
  assert.deepEqual(inicio, [0]);
  assert.deepEqual(ordem, [0, 2, 1, 3, 4]);
});

test('o complemento acompanha o áudio mais novo do fio e o modelo recebe a ordem dos dois', async t => {
  const f = await preparar(t);
  const pedidos = ['a', 'b', 'c', 'd'].map((id, i) => ({ ...f.mensagem, id, seq: i + 1, criadoEm: '2026-01-01T10:0' + i + ':00Z',
    canal: i === 3 ? 'outro' : 'canal', fio: i === 2 ? 'outro' : 'fio', anexos: [{ ...f.mensagem.anexos[0], arquivo: id + '.ogg' }] }));
  const fila: any[] = [];
  let junto = '';
  const c = new Conversas({ eventos: { emitir() {} }, store: {
    criarMensagem: (m: any) => { fila.push({ ...m, id: 'fila-' + m.meta.pedido }); return fila.at(-1); },
    emEstado: async () => fila, mensagem: async (id: string) => pedidos.find(p => p.id === id),
    juntarNaFila: async (id: string) => { junto = id; return true; },
  } } as any);
  t.mock.method(c as any, 'andarFila', async () => {});
  for (const pedido of pedidos) await c['entregar']('teste', pedido);
  await c['entregar']('teste', { ...pedidos[1], anexos: [], texto: 'o segundo', id: 'texto', seq: 5 });
  assert.equal(junto, 'fila-b');
  const lista = c['recadosDoFio'](pedidos, pedidos[1]);
  assert.match(lista, /1\. .*10:00.*a\.ogg\n2\. .*10:01.*b\.ogg/);
  assert.doesNotMatch(lista, /[cd]\.ogg/);
});

test('ao abrir, o recado pendente volta a ouvir sem ocupar o bot na outra conversa', async t => {
  const f = await preparar(t);
  const liberar = Promise.withResolvers<void>(), respostas: string[] = [];
  t.mock.method(WhisperDoNight.prototype, 'transcrever', async () => { await liberar.promise; return { trechos: [] }; });
  const fila = ['um', 'dois'].map(canal => ({ canal, criadoEm: new Date().toISOString(), autor: 'teste', estado: 'fila',
    id: 'fila-' + canal, meta: { pedido: canal } }));
  const store = { garantirCanal() {}, comAjudaAberta: () => [], emEstado: (e: string) => fila.filter(x => x.estado === e),
    mensagem: (id: string) => fila.find(x => x.id === id) ?? (id === 'um' ? f.mensagem : { ...f.mensagem, anexos: [] }),
    pegarDaFila: (id: string) => fila.find(x => x.id === id)!.estado = 'trabalhando' };
  const c = new Conversas({ store, esperaMs: 0, caminhoDoAnexo: () => f.caminho,
    time: { botsCompletos: () => [{ nome: 'teste' }], rodando: () => [] } } as any);
  t.after(() => c.parar());
  t.mock.method(c as any, 'responder', async (_: string, m: any) => { respostas.push(m.canal); });
  await c.abrir();
  await c['andarFila']('teste');
  const antes = [...respostas];
  liberar.resolve();
  await new Promise(ok => setImmediate(ok));
  assert.deepEqual(antes, ['dois']);
  assert.deepEqual(respostas, ['dois', 'um']);
});

test('um anexo que sumiu não impede a abertura das conversas', async t => {
  const f = await preparar(t);
  const m = { criadoEm: new Date().toISOString(), autor: 'teste', id: 'fila', meta: { pedido: 'um' } };
  const store = { garantirCanal() {}, comAjudaAberta: () => [], emEstado: (e: string) => e === 'fila' ? [m] : [], mensagem: () => f.mensagem };
  const c = new Conversas({ store, caminhoDoAnexo: () => { throw Error('arquivo ausente'); },
    time: { botsCompletos: () => [{ nome: 'teste' }] } } as any);
  t.after(() => c.parar());
  t.mock.method(c as any, 'andarFila', async () => {});
  await c.abrir();
  await new Promise(ok => setImmediate(ok));
  assert.equal(c.ocupada(), false);
});

test('o mesmo pedido HTTP, até simultâneo, grava e entrega ao bot uma única vez', async t => {
  const { arquivos, mensagem } = await preparar(t);
  const linhas = new Map(), store = Object.create(CasaStore.prototype);
  store.q = async (sql: string, [id, canal, fio, autor, texto, anexos, estado, meta]: any[]) => {
    if (sql.startsWith('SELECT')) return [linhas.get(id)];
    if (linhas.has(id)) { assert.match(sql, /ON CONFLICT/i); return []; }
    const linha = { id, canal, fio, autor, texto, anexos: JSON.parse(anexos), estado, meta: JSON.parse(meta), criado_em: new Date() };
    linhas.set(id, linha);
    return [linha];
  };
  store.canal = () => ({ tipo: 'direto', bots: ['teste'] });
  store.lerCanal = () => {};
  const enviar = async () => {
    const conversas = new Conversas({ store, eventos: { emitir() {} }, time: { botsCompletos: () => [{ nome: 'teste' }] } } as any);
    t.mock.method(conversas as any, 'andarFila', async () => {});
    const dados = { canal: 'bot:teste', idPedido: '18cb57fc-8295-4f9f-a2b8-934c2823a1ee', texto: 'oi', anexos: mensagem.anexos };
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(dados))]), { method: 'POST', headers: { origin: 'local' } });
    let r: any;
    await rotaDaCasa({ conversas, arquivos, equipe: { mencoes: (s: string) => s } } as any, req as any,
      { writeHead() {}, end: (s: string) => r = JSON.parse(s) } as any, new URL('https://teste.invalid/api/casa/enviar'),
      { local: true, endereco: '', tokenVale: () => true });
    assert.equal(r.id, dados.idPedido, JSON.stringify(r));
    return r.id;
  };
  const ids = await Promise.all([enviar(), enviar()]);
  assert.equal(await enviar(), ids[0]);
  assert.equal(ids[0], ids[1]);
  assert.deepEqual([...linhas.values()].map(m => m.autor), ['voce', 'teste']);
});

test('conversão recusa mais de 10 MB antes de chamar o ffmpeg', async () => {
  await assert.rejects(paraRecado(Buffer.alloc(MAX_RECADO + 1), true), /10 MB/);
});
