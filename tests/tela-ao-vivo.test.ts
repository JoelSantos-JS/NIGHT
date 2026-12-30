import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, mkdtempSync, readdirSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Computador, type Mao } from '../src/casa/computador.ts';
import { TelaAoVivo, type Quadro } from '../src/casa/tela-ao-vivo.ts';
import { PortaDeFerramentas, type OpcoesDaPorta } from '../src/casa/porta-de-ferramentas.ts';
import { rotasDoLider } from '../src/casa/http.ts';
import { Casa } from '../src/casa/casa.ts';

const bot = 'dr-night';
const medida = { largura: 2560, altura: 1440, x: 2, y: 6, janela: 'Notas pessoais', monitor: 2, monitores: 2, x0: -2560 };
const quadro = (n = 1): Quadro => ({ medida, muito: n > 1, png: Buffer.from([n]) });
const mao: Mao = { disponivel: () => true, medir: async () => medida, foto: async () => { throw Error('abriu outra captura'); }, fazer: async () => {} };
const esperar = () => new Promise<void>(ok => setImmediate(ok));

test('um processo, sem duplicatas, no máximo cinco quadros e 8 MiB, sem nada depois de parar', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let abertos = 0, fechados = 0, n = 1;
  const vivo = new TelaAoVivo(undefined, () => {
    abertos++;
    return { foto: async () => n > 7 ? { ...quadro(), png: Buffer.alloc(5 * 1024 * 1024, n) } : quadro(n), fechar: () => { fechados++; } };
  });
  const pc = new Computador(mao);
  const avanca = async () => { t.mock.timers.tick(1000); await esperar(); };
  await Promise.all([vivo.comecar(bot), vivo.comecar(bot)]);
  await avanca();
  assert.equal(abertos, 1);
  assert.throws(() => vivo.ver(bot, pc, 1));
  assert.equal(vivo.contexto('outro'), '');
  for (n = 2; n <= 7; n++) await avanca();
  assert.equal(vivo.ver(bot, pc).monitor, 2);
  assert.equal(vivo.ver(bot, pc, 4).png[0], 3);
  await assert.rejects(pc.usar({ acao: 'clicar', oque: 'abrir', x: 1, y: 2 }, async () => null), /tela_ver/);
  assert.throws(() => vivo.ver(bot, pc, 5));
  assert.equal(vivo.contexto(bot).split(' | ').length, 5);
  await avanca(); n++; await avanca();
  assert.equal(vivo.bytes, 5 * 1024 * 1024);
  vivo.parar();
  assert.equal(fechados, 1);
  assert.equal(vivo.bytes, 0);
  assert.equal(vivo.contexto(bot), '');
  assert.throws(() => vivo.ver(bot, pc));
});

test('o bloqueio apaga a tela sem tentar de novo', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let vezes = 0;
  const vivo = new TelaAoVivo(undefined, () => ({ foto: async () => ++vezes === 1 ? quadro() : null, fechar() {} }));
  await vivo.comecar(bot);
  t.mock.timers.tick(1000); await esperar();
  assert.equal(vivo.estado.ativa, false);
  assert.equal(vivo.bytes, 0);
  assert.equal(vezes, 2);
});

test('só uma fala renova os 30 minutos e uma foto atrasada não reabre a câmera', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const atraso = Promise.withResolvers<Quadro>();
  let vezes = 0;
  const vivo = new TelaAoVivo(undefined, () => ({ foto: async () => ++vezes === 1 ? quadro() : atraso.promise, fechar() {} }));
  await vivo.comecar(bot);
  t.mock.timers.tick(29 * 60_000);
  vivo.falou();
  t.mock.timers.tick(30 * 60_000 - 1);
  assert.ok(vivo.estado.ativa);
  t.mock.timers.tick(1);
  atraso.resolve(quadro(2)); await esperar();
  assert.equal(vivo.estado.ativa, false);
  assert.equal(vivo.bytes, 0);
});

test('queda avisa, reinicia uma vez e encerra na segunda falha', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let abertos = 0, vezes = 0;
  const vivo = new TelaAoVivo(undefined, () => {
    abertos++;
    return { foto: async () => { if (++vezes !== 2) throw Error('falhou'); return quadro(); }, fechar() {} };
  });
  assert.ok(await vivo.comecar(bot));
  assert.match(vivo.estado.aviso, /caiu/);
  t.mock.timers.tick(1000); await esperar();
  assert.equal(abertos, 2);
  assert.equal(vivo.estado.ativa, false);
  assert.equal(vivo.bytes, 0);
});

test('desligar encerra a captura antes de concluir a reunião', async () => {
  const vivo = new TelaAoVivo(undefined, () => ({ foto: async () => quadro(), fechar() {} }));
  await vivo.comecar(bot);
  await Casa.prototype.acabouCall.call({ telaAoVivo: vivo, lembrarDaCall: async () => {}, reunioes: { depoisDaCall: async () => ({ trabalhos: [] }) } } as unknown as Casa, 'canal', [bot], 0);
  assert.equal(vivo.estado.ativa, false);
  assert.equal(vivo.bytes, 0);
});

test('MCP só passa texto ao abrir o pedido, uma imagem por conteúdo e nenhum arquivo', async t => {
  const pasta = mkdtempSync(join(tmpdir(), 'tela-viva-'));
  const vivo = new TelaAoVivo(undefined, () => ({ foto: async () => quadro(), fechar() {} }));
  t.after(() => { vivo.parar(); if (existsSync(pasta) && !readdirSync(pasta).length) rmdirSync(pasta); });
  let mandou = false, confirmacoes = 0;
  const porta = new PortaDeFerramentas({
    base: () => 'local', tela: mao, telaAoVivo: vivo, pastaDoBot: () => pasta,
    comando: { falando: () => true, pedidoDele: () => 'olha minha tela' },
    conectores: { listar: () => [], telasLiberadas: () => [] }, autorizou: async () => mandou,
    aprovacoes: { pedir: async () => { confirmacoes++; return 'nao'; } },
  } as unknown as OpcoesDaPorta);
  const abrir = async (comanda = true, motor = 'codex') => {
    const p = await porta.abrir({ nome: bot, comanda, conectores: [], motor } as unknown as Parameters<typeof porta.abrir>[0], 'pedido');
    assert.ok(p);
    t.after(p.fechar);
    const rpc = async (method: string, params = {}) => (await porta.atender(p.token, { id: 1, method, params }) as any).result;
    return {
      lista: async () => JSON.stringify(await rpc('tools/list')),
      usar: (name: string, args: object) => rpc('tools/call', { name, arguments: args }),
    };
  };
  assert.ok(!(await (await abrir(false)).lista()).includes('tela_acompanhar'));
  assert.ok(!(await (await abrir(true, 'claude')).lista()).includes('tela_ver'));
  const primeiro = await abrir();
  const negado = await primeiro.usar('tela_acompanhar', { acao: 'comecar' });
  assert.ok(negado.isError && !vivo.estado.ativa);
  assert.equal(confirmacoes, 1);
  mandou = true;
  const inicio = await primeiro.usar('tela_acompanhar', { acao: 'comecar' });
  assert.ok(!inicio.isError && vivo.estado.ativa, JSON.stringify(inicio));
  const outro = await abrir();
  assert.match(await outro.lista(), /Notas pessoais/);
  const fotos = async () => (await outro.usar('tela_ver', { para: 'ler a nota' })).content.filter((x: any) => x.type === 'image').length;
  assert.equal(await fotos(), 1);
  assert.equal(await fotos(), 0);
  mandou = false;
  const print = await outro.usar('tela_ver', { para: 'ler a nota', guardar: true });
  assert.ok(print.isError);
  assert.equal(confirmacoes, 2);
  assert.deepEqual(readdirSync(pasta), []);
  await outro.usar('tela_acompanhar', { acao: 'parar' });
  assert.equal(vivo.bytes, 0);
  assert.doesNotMatch(await outro.lista(), /Notas pessoais/);
  assert.equal(await fotos(), 0);
});

test('não espera o bot acabar de responder para interromper a captura ao desligar', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let desligou = false, fotos = 0;
  const vivo = new TelaAoVivo(undefined, () => ({
    foto: async () => quadro(++fotos), fechar() {},
  }), () => desligou);
  await vivo.comecar(bot);
  desligou = true;
  t.mock.timers.tick(1000);
  assert.equal(fotos, 1);
  assert.equal(vivo.estado.ativa, false);
  assert.equal(vivo.bytes, 0);
  assert.equal(await vivo.comecar(bot), false);
});

test('Parar no painel não envia nem guarda o título da janela', async () => {
  const vivo = new TelaAoVivo(undefined, () => ({ foto: async () => quadro(), fechar() {} }));
  const rotas = rotasDoLider({
    telaAoVivo: vivo, emLigacao: () => false, o: { orquestra: { botsCompletos: () => [], aoVivo: () => [] }, erros: () => [] },
    store: { aprovacoes: async () => [], canais: async () => [], avisosNovos: async () => 0 },
    comeco: { nome: () => 'Joel', idioma: () => 'pt', primeiroUso: () => false },
  } as unknown as Casa);
  await vivo.comecar(bot);
  const resumo = async () => JSON.stringify(await rotas.ler('resumo', new URLSearchParams()));
  assert.match(await resumo(), /"ativa":true/);
  assert.doesNotMatch(await resumo(), /Notas pessoais|png/);
  await rotas.fazer('tela-parar', {});
  assert.match(await resumo(), /"ativa":false/);
  assert.equal(vivo.bytes, 0);
});

test('gesto espera uma captura iniciada depois do clique mesmo com uma foto a caminho', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const atraso = Promise.withResolvers<Quadro>();
  let vezes = 0, gestos = 0;
  const vivo = new TelaAoVivo(undefined, () => ({ foto: async () => ++vezes === 2 ? atraso.promise : quadro(vezes), fechar() {} }));
  const pc = new Computador({ ...mao, fazer: async () => { gestos++; } }, 1);
  await vivo.comecar(bot);
  vivo.ver(bot, pc);
  t.mock.timers.tick(1000);
  const clique = pc.usar({ acao: 'clicar', x: 1, y: 2, oque: 'abrir' }, async () => null, () => vivo.depoisDoGesto(bot, pc));
  await esperar(); t.mock.timers.tick(1); await esperar();
  assert.equal(gestos, 1);
  atraso.resolve(quadro(2)); await esperar();
  t.mock.timers.tick(1000); await esperar();
  const resultado = await clique;
  assert.ok('png' in resultado && resultado.png[0] === 3);
  assert.equal(vivo.ver(bot, pc, 1).png[0], 2);
  vivo.parar();
});
