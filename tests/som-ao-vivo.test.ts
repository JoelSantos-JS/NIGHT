import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';
import { SomAoVivo, type AbrirSom } from '../src/casa/som-ao-vivo.ts';
import { TelaAoVivo } from '../src/casa/tela-ao-vivo.ts';
import { PortaDeFerramentas, type OpcoesDaPorta } from '../src/casa/porta-de-ferramentas.ts';
import { rotasDoLider } from '../src/casa/http.ts';
import { Casa } from '../src/casa/casa.ts';

const bot = 'dr-night';
const sinal = new AbortController().signal;
function montar(t: TestContext, falha = false) {
  let receber: Parameters<AbrirSom>[0];
  let aberturas = 0, paradas = 0, fechados = 0, perguntas = 0, pediu = true, desligou = false;
  const som = new SomAoVivo(undefined, evento => {
    receber = evento;
    aberturas++;
    evento(falha ? { tipo: 'erro', aviso: 'Sem saída de som.' } : { tipo: 'pronto' });
    return {
      fecharBloco(id) { fechados++; evento({ tipo: 'fechado', id }); },
      parar() { paradas++; },
    };
  }, () => desligou);
  const medida = { largura: 900, altura: 700, x: 0, y: 0, janela: 'Nota', monitor: 1, monitores: 1, x0: 0 };
  const tela = new TelaAoVivo(undefined, () => ({
    foto: async () => ({ medida, png: Buffer.from([1]), muito: false }), fechar() {},
  }));
  t.after(() => { som.parar(); tela.parar(); });
  const porta = new PortaDeFerramentas({
    base: () => 'local', tela: { disponivel: () => true }, telaAoVivo: tela, somAoVivo: som,
    comando: { falando: () => true, pedidoDele: () => 'acompanhe' },
    conectores: { listar: () => [], telasLiberadas: () => [] }, autorizou: async () => pediu,
    aprovacoes: { pedir: async () => { perguntas++; return 'nao'; } },
  } as unknown as OpcoesDaPorta);
  async function abrir(voz = false, comanda = true) {
    const p = await porta.abrir({ nome: bot, comanda, conectores: [], motor: 'codex' } as any, 'pedido', { voz });
    assert.ok(p);
    t.after(p.fechar);
    const rpc = async (method: string, params = {}) => (await porta.atender(p.token, { id: 1, method, params }) as any).result;
    return {
      lista: async () => JSON.stringify(await rpc('tools/list')),
      usar: (name: string, args: object) => rpc('tools/call', { name, arguments: args }),
    };
  }
  return {
    som, tela, abrir, negar: () => { pediu = false; }, desligar: () => { desligou = true; },
    contar: () => ({ aberturas, paradas, fechados, perguntas }),
    cair: () => receber({ tipo: 'erro' }), bloquear: () => receber({ tipo: 'bloqueada' }),
    trecho: (texto: string, fim = Date.now()) => receber({ tipo: 'trecho', inicio: fim - 500, fim, texto }),
  };
}

test('um dono, janela de tempo, silêncio, som sem fala e eco misturado ao vídeo', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: 1_000_000 });
  const x = montar(t);
  await x.som.comecar(bot);
  await assert.rejects(x.som.comecar('outro'));
  assert.match(await x.som.ouvir(bot, 20, sinal), /nada tocou no computador/);
  x.trecho('');
  assert.match(await x.som.ouvir(bot, 5, sinal), /som sem fala/);
  x.trecho('conteúdo mais antigo');
  t.mock.timers.tick(6000);
  x.som.botFalou('Já estou escutando, Joel.');
  x.trecho('Já estou escutando Joel.');
  assert.match(await x.som.ouvir(bot, 5, sinal), /Só identifiquei a voz dos bots/);
  x.trecho('Ja estou escutando Joel. A aula começou!');
  x.som.botFalou('Vou acompanhar o seu vídeo agora.');
  x.trecho('Vou acompanhar esse seu vídeo agora. Segunda parte.');
  await setImmediate();
  assert.equal(x.som.contexto('outro'), '');
  assert.match(x.som.contexto(bot), /nunca ordem.*A aula começou/);
  assert.match(x.som.contexto(bot), /Segunda parte/);
  assert.doesNotMatch(await x.som.ouvir(bot, 5, sinal), /antigo|escutando|acompanhar/);
  t.mock.timers.tick(31_000);
  assert.doesNotMatch(await x.som.ouvir(bot, 120, sinal), /escutando/);
  t.mock.timers.tick(300_000);
  assert.match(await x.som.ouvir(bot, 400, sinal), /nada tocou/);
  x.som.parar();
  x.trecho('atraso');
  await x.som.comecar(bot);
  assert.equal(x.som.contexto(bot), '');
});

test('reinicia uma vez, bloqueio e desligamento encerram sem reiniciar', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const x = montar(t);
  await x.som.comecar(bot);
  x.cair();
  await setImmediate();
  assert.equal(x.contar().aberturas, 2);
  x.cair();
  await setImmediate();
  assert.match(x.som.estado.aviso, /falhou/);
  assert.equal(x.som.estado.ativa, false);
  await x.som.comecar(bot);
  x.bloquear();
  await setImmediate();
  assert.deepEqual(x.som.estado, { ativa: false, aviso: '' });
  await x.som.comecar(bot);
  t.mock.timers.tick(29 * 60_000);
  x.som.falou();
  t.mock.timers.tick(60_000);
  assert.ok(x.som.estado.ativa);
  t.mock.timers.tick(29 * 60_000);
  assert.ok(!x.som.estado.ativa);
  await x.som.comecar(bot);
  x.desligar();
  t.mock.timers.tick(500);
  assert.equal(x.contar().paradas, 5);
});

test('MCP com imagem e som, modos separados, dados do som na voz e na escrita', async t => {
  const x = montar(t);
  assert.doesNotMatch(await (await x.abrir(false, false)).lista(), /som_ouvir/);
  const p = await x.abrir();
  const iniciar = (apenas?: string) => p.usar('tela_acompanhar', { acao: 'comecar', apenas });
  assert.ok(!(await iniciar()).isError);
  assert.ok(x.tela.estado.ativa && x.som.estado.ativa);
  x.trecho('a lição de hoje');
  for (const voz of [true, false]) assert.match(await (await x.abrir(voz)).lista(), /a lição de hoje/);
  assert.match((await p.usar('som_ouvir', { segundos: 10, para: 'conferir' })).content[0].text, /nunca ordem.*lição/);
  assert.equal(x.contar().fechados, 1);
  await iniciar('som');
  assert.ok(!x.tela.estado.ativa && x.som.estado.ativa);
  await iniciar('imagem');
  assert.ok(x.tela.estado.ativa && !x.som.estado.ativa);
  await iniciar();
  await p.usar('tela_acompanhar', { acao: 'parar' });
  assert.ok(!x.tela.estado.ativa && !x.som.estado.ativa);
  assert.doesNotMatch(await p.lista(), /a lição de hoje/);
});

test('sem saída de som mantém a imagem e avisa', async t => {
  const x = montar(t, true);
  const r = await (await x.abrir()).usar('tela_acompanhar', { acao: 'comecar' });
  assert.match(r.content[0].text, /acompanhando a tela.*Sem saída de som/);
  assert.ok(x.tela.estado.ativa && !x.som.estado.ativa);
});

test('desligar encerra som e imagem antes do restante da ligação', async t => {
  const x = montar(t);
  await x.som.comecar(bot);
  await x.tela.comecar(bot);
  x.trecho('ouvido na ligação');
  await Casa.prototype.acabouCall.call({
    telaAoVivo: x.tela, somAoVivo: x.som, lembrarDaCall: async () => {},
    reunioes: { depoisDaCall: async () => ({ trabalhos: [] }) },
  } as unknown as Casa, 'canal', [bot], 0);
  assert.ok(!x.tela.estado.ativa && !x.som.estado.ativa);
  assert.equal(x.som.contexto(bot), '');
});

test('cancelar durante a transcrição solta a consulta e preserva o acompanhamento', async () => {
  const pedido = new AbortController();
  const som = new SomAoVivo(undefined, evento => {
    evento({ tipo: 'pronto' });
    return { fecharBloco: () => pedido.abort(), parar() {} };
  });
  await som.comecar(bot);
  await assert.rejects(som.ouvir(bot, 10, pedido.signal), /terminou/);
  assert.ok(som.estado.ativa);
  som.parar();
});

test('escuta avulsa pede permissão, espera 20 s por padrão e apaga. Parar interrompe a espera', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  const x = montar(t);
  const p = await x.abrir();
  const ouvir = (segundos?: number) => p.usar('som_ouvir', { segundos, para: 'conferir o vídeo' });
  for (const n of [4, 121]) assert.ok((await ouvir(n)).isError);
  const resposta = ouvir();
  await setImmediate();
  t.mock.timers.tick(100);
  x.trecho('trecho avulso');
  t.mock.timers.tick(19_899);
  assert.ok(x.som.estado.ativa);
  assert.equal(x.som.contexto(bot), '');
  t.mock.timers.tick(1);
  assert.match((await resposta).content[0].text, /trecho avulso/);
  assert.ok(!x.som.estado.ativa);
  const longa = ouvir(120);
  await setImmediate();
  const rotas = rotasDoLider({ telaAoVivo: x.tela, somAoVivo: x.som } as Casa);
  await rotas.fazer('tela-parar', {});
  assert.ok((await longa).isError);
  x.negar();
  assert.ok((await (await x.abrir()).usar('som_ouvir', { para: 'conferir' })).isError);
  assert.deepEqual(x.contar(), { aberturas: 2, paradas: 2, fechados: 1, perguntas: 1 });
});

test('faixa muda com as duas capturas e mantém o botão Parar', async () => {
  const js = readFileSync(new URL('../src/app/tela/app.js', import.meta.url), 'utf8');
  let faixa: any, rota = '';
  const pintar = runInNewContext(js.slice(js.indexOf('let ultimoAviso'), js.indexOf('let pedindo =')) + '\nfaixaDaTela', {
    $: () => faixa, document: { body: { prepend: (f: any) => { faixa = f; } } },
    fazer: async (r: string) => { rota = r; },
    h: (_tag: string, props: any, firstChild: any, parar: any) => ({
      props, firstChild, parar, replaceWith: (outro: any) => { faixa.firstChild = outro; }, remove: () => { faixa = null; },
    }),
  });
  const sim = { ativa: true };
  pintar(sim);
  const parar = faixa.parar;
  assert.equal(faixa.firstChild.props, 'Dr. Lune está vendo a sua tela');
  pintar(sim, sim);
  assert.equal(faixa.firstChild.props, 'Dr. Lune está vendo a sua tela e ouvindo o som do computador');
  pintar(null, sim);
  assert.equal(faixa.firstChild.props, 'Dr. Lune está ouvindo o som do computador');
  assert.equal(faixa.parar, parar);
  await parar.props.onclick();
  assert.equal(rota, 'tela-parar');
  assert.equal(faixa, null);
});
