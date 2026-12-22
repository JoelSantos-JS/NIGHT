import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { buscarApps, lerServidor, quemPublicou } from '../src/casa/apps.ts';
import { baixar, daRedeDeCasa, nomeDoArquivo } from '../src/casa/baixar.ts';
import { podeGastar, precisaDoSim } from '../src/casa/conectores.ts';
// @ts-expect-error módulo da tela, sem tipos
import { lerConfig } from '../src/app/tela/config-mcp.js';
import { ficha, fim, montarCasa, type Roteiro } from './casa-ajuda.ts';

const ativo = { _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active', isLatest: true } } };

describe('achar e ler apps', () => {
  test('lista oficial: endereço, npm, python e chaves; versão velha e docker ficam fora; o dono do app vem antes', async () => {
    const vozes = { ...ativo, server: { name: 'io.elevenlabs/mcp', title: 'ElevenLabs', description: 'voz', websiteUrl: 'https://elevenlabs.io/mcp', remotes: [{ type: 'streamable-http', url: 'https://api.x.io/mcp' }] } };
    const outro = { ...ativo, server: { name: 'io.github.fulano/elevenlabs', title: 'ElevenLabs', packages: [{ registryType: 'npm', identifier: '@f/eleven', version: '1.2.0', transport: { type: 'stdio' }, environmentVariables: [{ name: 'ELEVENLABS_API_KEY', isSecret: true, isRequired: true }] }] } };
    const docker = { ...ativo, server: { name: 'a.b/c', packages: [{ registryType: 'oci', identifier: 'x', transport: { type: 'stdio' } }] } };
    const velha = { server: vozes.server, _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active', isLatest: false } } };
    let pedido = '';
    const l = await buscarApps('ElevenLabs', (async (u: string) => { pedido = String(u); return new Response(JSON.stringify({ servers: [outro, docker, velha, vozes] })); }) as any);
    assert.match(pedido, /search=elevenlabs/); assert.deepEqual(l.map((a) => a.quem), ['elevenlabs.io', 'fulano no GitHub']);
    assert.deepEqual([l[0]!.url, l[0]!.entrada], ['https://api.x.io/mcp', 'conta']); assert.deepEqual([l[1]!.comando, l[1]!.args, l[1]!.entrada], ['npx', ['-y', '@f/eleven@1.2.0'], 'token']);
    assert.equal(quemPublicou('app.falso.higgsfield/x'), 'higgsfield.falso.app');
    assert.equal(lerServidor({ ...ativo, server: { name: 'a.b/c', packages: [{ registryType: 'npm', identifier: 'x; rm -rf /', transport: { type: 'stdio' } }] } }), null, 'nome de pacote estranho não vira comando');
  });
  test('colar: endereço, JSON do Claude, trecho solto e exemplo com chave por preencher', () => {
    assert.deepEqual(lerConfig('https://mcp.higgsfield.ai/mcp')[0], { id: 'higgsfield', nome: 'mcp.higgsfield.ai', url: 'https://mcp.higgsfield.ai/mcp', entrada: 'conta', campos: [] });
    const [e] = lerConfig('"mcpServers": { "ElevenLabs": { "command": "uvx", "args": ["elevenlabs-mcp"], "env": { "ELEVENLABS_API_KEY": "<insert-your-api-key-here>" } } }');
    assert.deepEqual([e!.id, e!.comando, e!.args, e!.entrada, e!.campos[0]!.valor], ['elevenlabs', 'uvx', ['elevenlabs-mcp'], 'token', '']);
    assert.equal(lerConfig('{"servers":{"a":{"url":"https://a.b/mcp","headers":{"X-Key":"k1"}},"b":{"command":"npx"}}}').length, 2);
    assert.throws(() => lerConfig('oi'), /Não entendi/);
  });
  test('o que espera o sim: nem o servidor dizendo "só leio" libera gerar, mandar ou apagar', () => {
    const f = (name: string, le?: boolean) => ({ name, annotations: le ? { readOnlyHint: true } : {} });
    assert.equal(precisaDoSim(f('list_voices', true)), false); assert.equal(precisaDoSim(f('list_voices')), true); assert.equal(precisaDoSim(f('generateVideo', true)), true); assert.equal(precisaDoSim(f('send-message', true)), true);
    assert.equal(podeGastar(f('text_to_speech')), true); assert.equal(podeGastar(f('create_task')), false);
  });
  test('baixar: só internet por https, segue redirecionamento conferindo de novo, limita o tamanho e só tipos conhecidos', async () => {
    const pasta = mkdtempSync(join(tmpdir(), 'baixar-')); const achar = async (h: string) => [{ address: h === 'casa.x' ? '192.168.0.1' : '93.184.216.34' }];
    const pedir = (async (u: URL) => u.pathname === '/vai' ? new Response(null, { status: 302, headers: { location: 'https://b.x/f.mp3' } }) : u.pathname === '/casa' ? new Response(null, { status: 302, headers: { location: 'https://casa.x/' } }) : new Response('som', { headers: { 'content-type': u.pathname === '/exe' ? 'application/x-msdownload' : 'audio/mpeg' } })) as any;
    assert.deepEqual(await baixar('https://a.x/vai', '../../Voz da abertura.exe', pasta, { pedir, achar }), { arquivo: 'Voz-da-abertura.mp3', bytes: 3 }); assert.equal(readFileSync(join(pasta, 'Voz-da-abertura.mp3'), 'utf8'), 'som');
    for (const u of ['http://a.x/f', 'https://casa.x/f', 'https://a.x/casa', 'https://127.0.0.1/f', 'https://[::1]/f']) await assert.rejects(baixar(u, 'x', pasta, { pedir, achar }), /https|rede daqui/, u);
    await assert.rejects(baixar('https://a.x/exe', 'x', pasta, { pedir, achar }), /não baixo/); await assert.rejects(baixar('https://a.x/f', 'grande', pasta, { pedir, achar, max: 2 }), /grande demais/); assert.ok(!existsSync(join(pasta, 'grande.mp3')));
    assert.ok(daRedeDeCasa('::ffff:10.0.0.1') && !daRedeDeCasa('8.8.8.8')); assert.throws(() => nomeDoArquivo('x', 'text/html'), /não baixo/);
  });
});

/** Um "ElevenLabs" de mentira que roda como programa local: vozes, geração de áudio, e muitas outras ferramentas. */
const PROGRAMA = `
const n = Number(process.argv[2] || 0); const m = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const tools = [{ name: 'list_voices', description: 'Lista as vozes', annotations: { readOnlyHint: true }, inputSchema: { type: 'object' } }, { name: 'text_to_speech', description: 'Gera audio', inputSchema: { type: 'object', properties: { text: { type: 'string' } } } }, ...Array.from({ length: n }, (_, i) => ({ name: 'extra_' + i, description: 'Ferramenta ' + i, annotations: { readOnlyHint: true } }))];
require('readline').createInterface({ input: process.stdin }).on('line', (l) => { const q = JSON.parse(l); if (q.id === undefined) return;
  if (q.method === 'initialize') return m({ jsonrpc: '2.0', id: q.id, result: { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'x' } } });
  if (q.method === 'tools/list') return m({ jsonrpc: '2.0', id: q.id, result: { tools } });
  const t = q.params.name; m({ jsonrpc: '2.0', id: q.id, result: { content: t === 'text_to_speech' ? [{ type: 'audio', data: Buffer.from('som de ' + q.params.arguments.text).toString('base64'), mimeType: 'audio/mpeg' }] : [{ type: 'text', text: t + ' chave ' + (process.env.CHAVE_A || '-') + (process.env.CHAVE_B || '-') }] } }); });
`;

describe('conectar e usar qualquer app', () => {
  let c: Awaited<ReturnType<typeof montarCasa>>; let roteiro: Roteiro = () => fim('oi'); let programa: string; let achados: any[] = [];
  before(async () => {
    programa = join(mkdtempSync(join(tmpdir(), 'app-')), 'app.cjs'); writeFileSync(programa, PROGRAMA);
    c = await montarCasa((x) => roteiro(x), [ficha('dr-night', { comanda: true, criaBots: true }), ficha('video')], { buscarApps: (async () => achados) as any });
  });
  after(async () => { await c.fechar(); });
  const comPorta = async (bot: string, f: (p: Parameters<Roteiro>[0]) => Promise<unknown>) => { let saiu: any; roteiro = async (x) => { saiu = await f(x); return fim('feito'); }; await c.conversar(`bot:${bot}`, 'vai'); return saiu; };
  const responder = async (sim: boolean) => { const p = await c.ate(async () => (await c.ler('inicio')).aprovacoes[0]); await c.fazer('aprovar', { id: p.id, sim }); return p; };

  test('duas chaves no cofre, nunca na ficha nem no pedido do bot; o principal usa sem ninguém ligar, o outro só depois', async () => {
    const r = await c.fazer('conector-salvar', { id: 'vozes', nome: 'Vozes', comando: process.execPath, args: [programa], entrada: 'token', campo: '', segredos: { CHAVE_A: 'segredo-a', CHAVE_B: 'segredo-b' }, bots: [] });
    assert.match(r.texto, /Conectou: 2 ferramentas/);
    assert.doesNotMatch(readFileSync(join(c.data, 'conectores.json'), 'utf8') + readFileSync(join(c.data, 'cofre.json'), 'utf8') + JSON.stringify(await c.ler('conectores')), /segredo-[ab]/);
    const s = await comPorta('dr-night', async ({ porta, sistema }) => ({ sistema, vozes: await porta.usar('vozes__list_voices', {}) }));
    assert.match(s.vozes.texto, /chave segredo-asegredo-b/); assert.doesNotMatch(s.sistema, /segredo-/);
    assert.ok((await comPorta('video', ({ porta }) => porta.usar('vozes__list_voices', {}))).erro);
    await c.fazer('conector-bots', { id: 'vozes', bots: ['video'] }); assert.ok(!(await comPorta('video', ({ porta }) => porta.usar('vozes__list_voices', {}))).erro);
  });
  test('gerar espera o sim e avisa do crédito; o áudio vira arquivo na pasta do bot', async () => {
    const [r, p] = await comPorta('video', async ({ porta }) => { const [x, y] = await Promise.all([porta.usar('vozes__text_to_speech', { text: 'oi' }), responder(true)]); return [x, y]; });
    assert.match(p.resumo, /Vozes: text to speech \(pode gastar créditos/); const arq = /baixados\/\S+\.mp3/.exec(r.texto)![0]; assert.equal(readFileSync(join(c.data, 'bots', 'video', arq), 'utf8'), 'som de oi');
    const [nao] = await comPorta('video', async ({ porta }) => Promise.all([porta.usar('vozes__text_to_speech', { text: 'x' }), responder(false)])); assert.ok(nao.erro);
  });
  test('app com muitas ferramentas: o bot recebe duas portas em vez de cem, e a regra do sim é a mesma', async () => {
    await c.fazer('conector-salvar', { id: 'grande', nome: 'Grande', comando: process.execPath, args: [programa, '100'], entrada: 'nenhuma' });
    const r = await comPorta('dr-night', async ({ porta, sistema }) => ({ nomes: (await porta.pedir('tools/list')).result.tools.map((t: any) => t.name), sistema, tudo: await porta.usar('app_ver', { app: 'Grande' }), uma: await porta.usar('app_ver', { app: 'grande', procurar: 'extra_42' }), usa: await porta.usar('app_usar', { app: 'grande', ferramenta: 'extra_42' }), gera: (await Promise.all([porta.usar('app_usar', { app: 'grande', ferramenta: 'text_to_speech', argumentos: { text: 'x' } }), responder(false)]))[0] }));
    assert.ok(r.nomes.includes('app_usar') && !r.nomes.some((n: string) => n.startsWith('grande__') || n.startsWith('vozes__'))); assert.match(r.sistema, /grande \(Grande, 102 ferramentas\)/);
    assert.match(r.tudo.texto, /text_to_speech \(espera o sim\)[\s\S]*chame de novo com procurar/); assert.match(r.uma.texto, /extra_42[\s\S]*campos:/); assert.match(r.usa.texto, /extra_42 chave/); assert.ok(r.gera.erro);
    await c.fazer('conector-tirar', { id: 'grande' });
  });
  test('falta um app: o principal procura, pede ao Joel, conecta e entrega ao bot certo; sem sim, nada muda', async () => {
    achados = [{ id: 'dublagem', nome: 'Dublagem', para: 'dubla vídeo', quem: 'dublagem.com', comando: process.execPath, args: [programa], entrada: 'nenhuma', campos: [] }];
    const r = await comPorta('dr-night', async ({ porta }) => {
      const lista = await porta.usar('apps_procurar', { procurar: 'dublagem' }); const pede = () => porta.usar('app_conectar', { numero: 1, porque: 'dublar o vídeo da oferta' });
      const [nao] = await Promise.all([pede(), responder(false)]); const antes = c.casa.conectores.ids().includes('dublagem');
      const [sim, p] = await Promise.all([pede(), responder(true)]); const [liga] = await Promise.all([porta.usar('app_ligar', { app: 'Dublagem', bot: 'video' }), responder(true)]);
      return { lista, nao, antes, sim, p, liga };
    });
    assert.match(r.lista.texto, /1\. Dublagem, publicado por dublagem\.com/); assert.ok(r.nao.erro); assert.equal(r.antes, false);
    assert.match(r.sim.texto, /Conectado: 2 ferramentas/); assert.match(r.p.detalhe, /Para quê: dublar[\s\S]*Instala e roda neste computador/); assert.match(r.liga.texto, /video já pode usar/);
    assert.deepEqual((await c.ler('bot', { nome: 'video' })).ficha.conectores, ['vozes', 'dublagem']);
    assert.ok((await comPorta('video', ({ porta }) => porta.usar('app_conectar', { numero: 1, porque: 'quero' }))).erro, 'só quem comanda pede app novo');
  });
});

test('programa que caiu: mostra o motivo, não a linha do registro do npm', async () => {
  const { motivoDaQueda } = await import('../src/casa/mcp-cliente.ts');
  assert.match(motivoDaQueda('npm error code E404\nnpm error 404 Not Found - GET https://registry.npmjs.org/x\nnpm error A complete log of this run can be found in: /x/_logs/1.log\n'), /E404/);
  assert.equal(motivoDaQueda('algo deu ruim\n'), 'algo deu ruim');
});

test('esperando o sim por muito tempo: a porta manda sinais de vida e a resposta chega no fim', async () => {
  const c = await montarCasa(async ({ porta }) => {
    const r = fetch(porta.url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: porta.token }, body: JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'rodar_comando', arguments: { comando: 'echo ola', para: 'teste' } } }) });
    const res = await r; const tipo = res.headers.get('content-type'); const corpo = res.text();
    const p = await c.ate(async () => (await c.ler('inicio')).aprovacoes[0]); await c.fazer('aprovar', { id: p.id, sim: false });
    const t = await corpo; return fim(`${tipo} | ${/^: esperando/.test(t)} | ${/data: \{"jsonrpc":"2.0","id":7/.test(t)}`);
  }, [ficha('escritor')]);
  process.env.NIGHT_MCP_ESPERA_MS = '1';
  try { const [m] = await c.conversar('bot:escritor', 'vai'); assert.match(m.texto, /text\/event-stream \| true \| true/); } finally { delete process.env.NIGHT_MCP_ESPERA_MS; await c.fechar(); }
});
