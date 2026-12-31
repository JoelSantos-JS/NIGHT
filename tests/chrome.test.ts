import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import { PortaDeFerramentas } from '../src/casa/porta-de-ferramentas.ts';
import { Chrome, origemChrome } from '../src/casa/chrome.ts';
import { Navegadores } from '../src/casa/navegador.ts';
import { ficha, fim, montarCasa } from './casa-ajuda.ts';
// @ts-expect-error módulo nativo da extensão, sem compilação
import { Abas } from '../extensao/abas.js';
// @ts-expect-error função injetada no Chrome
import { pagina, prepararRolagem } from '../extensao/pagina.js';

// @ts-expect-error módulo nativo do worker
import { enviar } from '../extensao/canal.js';

const origem = 'chrome-extension://' + 'a'.repeat(32);
const outra = 'chrome-extension://' + 'b'.repeat(32);
const sinal = new AbortController().signal;
const versao = JSON.parse(readFileSync(new URL('../extensao/manifest.json', import.meta.url), 'utf8')).version;

function simularExtensao(t: TestContext, executar: (d: any) => any) {
  const chrome = new Chrome();
  t.mock.getter(chrome, 'ligada', () => true);
  Object.assign(chrome, { atualizada: true });
  t.mock.method(chrome as any, 'enviar', async (d: any) => executar(d));
  return chrome;
}

function botao(innerText: string, dados = {}) {
  return { tagName: 'BUTTON', type: 'submit', innerText, isConnected: true, getClientRects: () => [1],
    getAttribute: () => '', matches: () => false, click() {}, ...dados };
}

function instalarPagina(t: TestContext, controles: any[]) {
  const document = { querySelectorAll: () => controles, getElementById: () => null,
    createTreeWalker: (): any => ({ nextNode: () => false }) };
  const globais = { document, location: new URL('https://8.8.8.8/'), NodeFilter: { SHOW_TEXT: 4 },
    getComputedStyle: () => ({ visibility: 'visible' }), darkLune: { itens: [] } };
  Object.assign(globalThis, globais);
  t.after(() => { for (const k of Object.keys(globais)) delete (globalThis as any)[k]; });
  return globais;
}

function paginaDinamica(t: TestContext, controles: any[] = []) {
  const { document } = instalarPagina(t, controles);
  const eventos: string[] = [], comandos: string[] = [];
  let observar: (() => void) | undefined;
  const pronto = Promise.withResolvers<void>();
  const corpo = botao('', { closest: () => null });
  const doc = Object.assign(document, {
    body: corpo, activeElement: corpo as any, hidden: true,
    dispatchEvent: (e: KeyboardEvent) => { if (e.key) eventos.push(e.type + ':' + e.key + ':' + e.code); },
  });
  doc.createTreeWalker = () => {
    let lido = false;
    return { nextNode() { if (lido) return false; return lido = true; }, currentNode: { parentElement: corpo, textContent: corpo.innerText } };
  };
  const w = globalThis as any;
  w.MutationObserver = class {
    constructor(fn: () => void) { observar = fn; }
    observe() { pronto.resolve(); }
    disconnect() { observar = undefined; }
  };
  w.KeyboardEvent = class extends Event {
    constructor(tipo: string, dados: KeyboardEventInit) { super(tipo, dados); Object.assign(this, { key: dados.key, code: dados.code }); }
  };
  t.after(() => { delete w.MutationObserver; delete w.KeyboardEvent; });
  pagina({ acao: 'ler' });
  const chrome = simularExtensao(t, async d => {
    comandos.push(d.acao);
    return { ...await pagina(d), aba: 7 };
  });
  const agir = (d: Record<string, unknown>) => chrome.agirComResultado(d, sinal, async () => assert.fail('sim inesperado'));
  return { doc, eventos, comandos, chrome, agir, observando: () => !!observar,
    get pronto() {
      setImmediate(() => pronto.reject(Error('Não instalou o observador.')));
      return pronto.promise;
    },
    mudar(texto: string) { corpo.innerText = texto; observar?.(); } };
}

test('mouseup troca Próxima por Publicar antes do clique', async t => {
  const eventos: string[] = [];
  const w = globalThis as any;
  Object.assign(w, { window: w, PointerEvent: Event, MouseEvent: Event });
  t.after(() => { delete w.window; delete w.PointerEvent; delete w.MouseEvent; });
  let trocar = false;
  const b = botao('Próxima', { type: 'button', getBoundingClientRect: () => ({ left: 1, top: 1, width: 2, height: 2 }),
    click: () => eventos.push('click'), dispatchEvent(e: Event) {
      eventos.push(e.type);
      if (trocar && e.type === 'mouseup') Object.assign(b, { type: 'submit', innerText: 'Publicar',
        form: { action: 'https://8.8.8.8/', getAttribute: () => 'post' } });
    } });
  const p = paginaDinamica(t, [b]);
  const fazer = { acao: 'clicar', item: 1, efeito: 'nenhum' };
  assert.equal((await p.agir(fazer)).isError, false);
  assert.deepEqual(eventos, ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']);
  trocar = true;
  eventos.length = 0;
  p.mudar('Vai');
  const r = await p.agir({ acao: 'reagir', prazoMs: 100, regras: [{ quando: { texto: 'Vai' }, fazer }] });
  assert.deepEqual(eventos, ['pointerdown', 'mousedown', 'pointerup', 'mouseup']);
  assert.match(r.texto, /página mudou/);
});

test('reagir aceita placar novo e recusa outra pergunta no diálogo ou formulário', async t => {
  let cliques = 0;
  const bloco = { innerText: 'Escolher foto?', getAttribute: () => '' };
  let dialogo = false;
  const b = botao('OK', { type: 'button', parentElement: bloco, click: () => cliques++,
    closest: (s: string) => dialogo && s.startsWith('dialog') ? bloco : null });
  const p = paginaDinamica(t, [b]);
  for (const tipo of ['placar', 'diálogo', 'formulário']) {
    dialogo = tipo === 'diálogo';
    Object.assign(b, { form: tipo === 'formulário' ? bloco : null });
    bloco.innerText = tipo === 'placar' ? 'Pontos 0' : 'Escolher foto?';
    p.mudar('');
    const fazer = { acao: 'clicar', item: 1, efeito: 'nenhum' };
    const alvo = pagina({ ...fazer, acao: 'conferir' }).alvo;
    const r = pagina({ acao: 'reagir', fim: { texto: 'Fim' }, regras: [{ quando: { texto: 'Vai' }, fazer: { ...fazer, alvo } }] });
    bloco.innerText = tipo === 'placar' ? 'Pontos 1' : 'Apagar foto?';
    p.mudar('Vai');
    p.mudar('Fim');
    assert.equal(cliques, 1, tipo);
    assert.match((await r).texto, tipo === 'placar' ? /Condição atendida/ : /página mudou/);
  }
});

test('esperar e reagir ignoram editor privado e usam innerText na página comum', async t => {
  const editor = botao('', { tagName: 'DIV', type: '', matches: () => true,
    getAttribute: (k: string) => k === 'aria-label' ? 'Senha' : '',
    closest: (s: string) => s.startsWith('script') ? editor : null });
  const p = paginaDinamica(t, [editor]);
  const corpo = p.doc.body;
  let privado = false, percursos = 0;
  Object.assign(p.doc, { querySelectorAll: (s: string) => s.includes(':not(:empty)') && !privado ? [] : [editor] });
  p.doc.createTreeWalker = () => {
    percursos++;
    const nos = [{ parentElement: editor, textContent: 'reservado' },
      { parentElement: corpo, textContent: 'texto ' }, { parentElement: corpo, textContent: 'público' }];
    let i = -1;
    return { nextNode: () => ++i < nos.length, get currentNode() { return nos[i]; } };
  };
  const espera = pagina({ acao: 'esperar', texto: 'reservado', id: 'espera' });
  p.mudar('placar');
  assert.equal(percursos, 0);
  privado = true;
  p.mudar('reservado\ntexto público');
  pagina({ acao: 'interromper', id: 'espera' });
  assert.match((await espera).texto, /Parado/);
  const fazer = { acao: 'teclar', tecla: 'a', efeito: 'nenhum' };
  const alvo = pagina({ ...fazer, acao: 'conferir' }).alvo;
  const r = pagina({ acao: 'reagir', id: 'regra', regras: [{ quando: { texto: 'reservado' }, fazer: { ...fazer, alvo } }] });
  pagina({ acao: 'interromper', id: 'regra' });
  await r;
  assert.deepEqual(p.eventos, []);
  const publico = await pagina({ acao: 'esperar', texto: 'texto público', prazoMs: 100 });
  assert.match(publico.texto, /Condição atendida/);
  assert.doesNotMatch(publico.texto, /reservado/);
});

test('keyup vai ao documento se o campo virou senha ou saiu durante a tecla', async t => {
  const recebidas: string[] = [];
  const campo = botao('', { tagName: 'INPUT', type: 'text', matches: () => true,
    dispatchEvent: (e: KeyboardEvent) => recebidas.push(e.type + e.key) });
  const p = paginaDinamica(t, [campo]);
  for (const mudanca of [{ type: 'password' }, { isConnected: false }]) {
    campo.type = 'text';
    const fazer = { acao: 'teclar', item: 1, tecla: 'a', teclas: ['a', 'b'], segurarMs: 5000, efeito: 'nenhum' };
    const alvo = pagina({ ...fazer, acao: 'conferir' }).alvo;
    const r = pagina({ ...fazer, alvo, id: 'tecla' });
    Object.assign(campo, mudanca);
    pagina({ acao: 'interromper', id: 'tecla' });
    assert.match((await r).texto, /Parado/);
  }
  assert.deepEqual(recebidas, ['keydowna', 'keydowna']);
  assert.deepEqual(p.eventos, ['keyup:a:KeyA', 'keyup:a:KeyA']);
});

test('esperar no lote lê a mudança na própria aba e desconecta inclusive no prazo', async t => {
  const itens = [botao('Voltar')];
  const p = paginaDinamica(t, itens);
  const leitura = p.agir({ acoes: [{ acao: 'esperar', texto: 'pronto' }, { acao: 'esperar', controle: 'Voltar', evento: 'sumir' }] });
  await p.pronto;
  p.mudar('carregando');
  assert.ok(p.observando());
  itens.pop();
  p.mudar('Agora pronto');
  const r = await leitura;
  assert.equal(r.isError, false);
  assert.match(r.texto, /\d+ ms[\s\S]*Agora pronto/);
  assert.deepEqual(p.comandos, ['esperar', 'esperar']);
  assert.equal(p.observando(), false);
  const prazo = await p.agir({ acao: 'esperar', controle: 'Voltar', prazoMs: 5 });
  assert.equal(prazo.isError, true);
  assert.match(prazo.texto, /Prazo encerrado/);
  assert.equal(p.observando(), false);
});

test('teclar envia pares ao documento em canvas e ao item, sem trocar foco', async t => {
  const campo = botao('Jogar');
  const p = paginaDinamica(t, [campo]);
  const recebidas: string[] = [];
  Object.assign(campo, { dispatchEvent: (e: KeyboardEvent) => recebidas.push(e.type + e.key) });
  p.doc.activeElement = { tagName: 'CANVAS' };
  const r = await p.agir({ acao: 'teclar', teclas: ['ArrowUp', 'Space', 'Esc', 'Tab', 'z', '4'], intervaloMs: 1, segurarMs: 1, efeito: 'nenhum' });
  assert.equal(r.isError, false, r.texto);
  assert.deepEqual(p.eventos, ['ArrowUp:ArrowUp', ' :Space', 'Escape:Escape', 'Tab:Tab', 'z:KeyZ', '4:Digit4']
    .flatMap(t => ['keydown:' + t, 'keyup:' + t]));
  await p.agir({ acao: 'teclar', item: 1, tecla: 'ArrowLeft', efeito: 'nenhum' });
  p.doc.activeElement = campo;
  await p.agir({ acao: 'teclar', tecla: 'ArrowRight', efeito: 'nenhum' });
  assert.deepEqual(recebidas, ['keydownArrowLeft', 'keyupArrowLeft', 'keydownArrowRight', 'keyupArrowRight']);
});

test('reagir detecta bordas e mudanças locais até o fim, sem consultas ao modelo', async t => {
  let cliques = 0;
  const placar = botao('Pontos 0');
  const p = paginaDinamica(t, [botao('Pular', { click: () => cliques++ }), placar]);
  const partida = p.agir({ acao: 'reagir', fim: { texto: 'Vitória' }, regras: [
    { quando: { texto: 'Agora' }, fazer: { acao: 'clicar', item: 1, efeito: 'nenhum' } },
    { quando: { item: 2, evento: 'mudar' }, fazer: { acao: 'teclar', tecla: 'Space', efeito: 'nenhum' } },
  ] });
  await p.pronto;
  p.mudar('Agora');
  assert.equal(cliques, 1);
  placar.innerText = 'Pontos 1';
  p.mudar('Agora mesmo');
  p.mudar('Pausa');
  p.mudar('Agora');
  p.mudar('Vitória');
  const r = await partida;
  assert.equal(r.isError, false, r.texto);
  assert.deepEqual(p.comandos, ['conferir', 'conferir', 'reagir']);
  assert.match(r.texto, /Agora.*2x.*\d+ ms[\s\S]*teclar 1x[\s\S]*Vitória/);
  assert.equal(cliques, 2);
  assert.deepEqual(p.eventos, ['keydown: :Space', 'keyup: :Space']);
  assert.equal(p.observando(), false);
});

test('o sim vem antes de armar, até para Enter no meio da sequência, e mudança de alvo interrompe', async t => {
  let cliques = 0;
  const form = { action: 'https://8.8.8.8/', getAttribute: () => 'get' };
  const campo = botao('', { tagName: 'INPUT', type: 'text', form });
  const jogar = botao('Jogar', { click: () => cliques++ });
  const p = paginaDinamica(t, [campo, botao('Publicar', { form }), jogar]);
  const regra = (fazer: object) => ({ acao: 'reagir', regras: [{ quando: { texto: 'Vai' }, fazer: { efeito: 'nenhum', ...fazer } }] });
  const negado = await p.chrome.agir(regra({ acao: 'teclar', item: 1, teclas: ['a', 'Enter'] }), sinal, async resumo => {
    assert.match(resumo, /Publicar/);
    assert.equal(p.observando(), false);
    return 'Recusado';
  });
  assert.equal(negado, 'Recusado');
  assert.deepEqual(p.comandos, ['conferir']);
  const partida = p.agir(regra({ acao: 'clicar', item: 3 }));
  await p.pronto;
  jogar.innerText = 'Comprar';
  p.mudar('Vai');
  const r = await partida;
  assert.equal(r.isError, true);
  assert.match(r.texto, /Comprar/);
  assert.equal(cliques, 0);
});

test('foco privado impede tecla e a troca por cartão interrompe a regra sem consultar o valor', async t => {
  const e = botao('', { tagName: 'INPUT', type: 'password', matches: () => true });
  Object.defineProperty(e, 'value', { get() { throw Error('leu o campo privado'); } });
  const p = paginaDinamica(t, [e]);
  p.doc.activeElement = e;
  const fazer = { acao: 'teclar', tecla: 'a', efeito: 'nenhum' };
  assert.match((await p.agir(fazer)).texto, /campo só do dono/);
  p.doc.activeElement = p.doc.body;
  const jogo = p.agir({ acao: 'reagir', regras: [{ quando: { texto: 'Já' }, fazer }] });
  await p.pronto;
  Object.assign(e, { type: 'text', autocomplete: 'cc-number' });
  p.doc.activeElement = e;
  p.mudar('Já');
  assert.match((await jogo).texto, /campo só do dono/);
  assert.deepEqual(p.eventos, []);
});

test('soltar libera a tecla na hora, cancela o resto e desliga a observação', async t => {
  const p = paginaDinamica(t);
  const fazer = { acao: 'teclar', teclas: ['ArrowUp', 'b'], segurarMs: 5000, efeito: 'nenhum' };
  const jogo = p.agir({ acao: 'reagir', regras: [{ quando: { texto: 'Já' }, fazer }] });
  await p.pronto;
  p.mudar('Já');
  assert.deepEqual(p.eventos, ['keydown:ArrowUp:ArrowUp']);
  pagina({ acao: 'soltar' });
  assert.deepEqual(p.eventos, ['keydown:ArrowUp:ArrowUp', 'keyup:ArrowUp:ArrowUp']);
  assert.equal(p.observando(), false);
  assert.match((await jogo).texto, /Parado/);
});

test('valida regras e limites antes de qualquer passo do lote', async t => {
  const p = paginaDinamica(t);
  const regra = { quando: { texto: 'Vai' }, fazer: { acao: 'teclar', tecla: 'a', efeito: 'nenhum' } };
  for (const passo of [{ acao: 'esperar', prazoMs: 30001, texto: 'a' }, { acao: 'reagir', regras: Array(11).fill(regra) },
    { acao: 'reagir', prazoMs: 60001, regras: [regra] }, { acao: 'reagir', regras: [{ ...regra, fazer: { acao: 'clicar', item: 1 } }] },
    { ...regra.fazer, tecla: 'F11' }, { ...regra.fazer, intervaloMs: -1 }]) {
    const r = await p.agir({ acoes: [{ acao: 'ler' }, passo] });
    assert.equal(r.isError, true);
    assert.match(r.texto, /inválid|10 regras|efeito/);
  }
  assert.deepEqual(p.comandos, []);
});

test('carga lenta em abrir + esperar observa antes de complete sem ativar a aba', async t => {
  let observou = false;
  const abas = new Abas({
    tabs: {
      create: async ({ active }: any) => { assert.equal(active, false); return { id: 7 }; },
      group: async () => 2, update: async (_: number, d: any) => assert.deepEqual(d, { url: 'https://8.8.8.8/' }),
      get: async () => ({ groupId: 2, status: 'loading', url: 'https://8.8.8.8/' }),
    },
    tabGroups: { update() {} }, storage: { session: { set() {} } },
    scripting: { executeScript: async ({ injectImmediately, args: [d] }: any) => {
      assert.equal(injectImmediately, true);
      assert.equal(d.acao, 'esperar');
      assert.equal(d.prazoMs, 30000);
      observou = true;
      return [{ result: { ok: true, texto: 'Pronta' } }];
    } },
  });
  const c = simularExtensao(t, d => abas.agir(d));
  const r = await c.agir({ acoes: [{ acao: 'abrir', endereco: 'https://8.8.8.8/' },
    { acao: 'esperar', texto: 'Pronta' }] }, sinal, async () => assert.fail());
  assert.equal(observou, true, r);
  assert.match(r, /Pronta/);
});

test('regra aprovada executa uma vez e mantém a conferência do total', async t => {
  let cliques = 0, pedidos = 0;
  const pagar = botao('Pagar', { click: () => cliques++ });
  const p = paginaDinamica(t, [pagar]);
  p.mudar('Total: R$ 50');
  const comprar = (total: number) => p.chrome.agirComResultado({ acao: 'reagir', prazoMs: 500, regras: [{
    quando: { texto: 'Total' }, fazer: { acao: 'clicar', item: 1, efeito: 'nenhum' },
  }] }, sinal, async (_, detalhe) => {
    assert.match(detalhe, /R\$ 50/);
    assert.equal(p.observando(), false);
    pedidos++;
    p.mudar('Total: R$ ' + total);
    return null;
  });
  assert.equal((await comprar(50)).isError, false);
  assert.equal((await comprar(55)).isError, true);
  assert.deepEqual([pedidos, cliques, p.observando()], [2, 1, false]);
});

test('escrita local dispara input e change e para se o campo virar cartão', async t => {
  const eventos: string[] = [];
  const campo = botao('', { type: 'text', tagName: 'INPUT', matches: () => true,
    dispatchEvent: (e: Event) => eventos.push(e.type) });
  let valor = '';
  Object.setPrototypeOf(campo, { set value(v: string) { valor = v; } });
  const p = paginaDinamica(t, [campo]);
  const jogo = p.agir({ acao: 'reagir', regras: [
    { quando: { texto: 'Nome' }, fazer: { acao: 'escrever', item: 1, texto: 'Lua' } },
  ] });
  await p.pronto;
  p.mudar('Nome');
  assert.equal(valor, 'Lua');
  p.mudar('Outro');
  Object.assign(campo, { autocomplete: 'cc-number' });
  p.mudar('Nome');
  assert.match((await jogo).texto, /campo só do dono/);
  assert.deepEqual(eventos, ['input', 'change']);
});

test('atraso do temporizador oculto identifica a tecla segurada', async t => {
  const p = paginaDinamica(t);
  let agora = 0;
  t.mock.method(performance, 'now', () => agora);
  p.doc.dispatchEvent = (e: KeyboardEvent) => { if (e.type === 'keyup') agora = 800; };
  const r = await p.agir({ acao: 'teclar', tecla: 'Space', segurarMs: 1, efeito: 'nenhum' });
  assert.match(r.texto, /segurarMs atrasou 799 ms/);
  const abas = new Abas({
    tabs: { get: async () => ({ groupId: 2 }) }, storage: { session: { set() {} } },
    scripting: { executeScript: async ({ args: [d] }: any) => [{ result: await pagina(d) }] },
  }, [7], 2);
  const chrome = simularExtensao(t, d => abas.agir(d));
  p.doc.dispatchEvent = (e: KeyboardEvent) => {
    if (e.type === 'keyup') {
      agora += 800;
      p.doc.activeElement = botao('', { tagName: 'INPUT', type: 'password' });
    }
  };
  const bloqueio = await chrome.agir({ acao: 'teclar', teclas: ['a', 'b'], segurarMs: 1, efeito: 'nenhum' }, sinal, async () => assert.fail());
  assert.match(bloqueio, /campo só do dono[\s\S]*segurarMs/);
  assert.equal(abas.dono, 7);
});

test('reagir bloqueia repetição se a navegação destruir a resposta da página', async () => {
  let injecoes = 0;
  const abas = new Abas({
    tabs: { get: async () => ({ groupId: 2 }) }, storage: { session: { set() {} } },
    scripting: { executeScript: async () => { injecoes++; return [{ result: null }]; } },
  }, [7], 2);
  await assert.rejects(abas.agir({ acao: 'reagir' }), /Use ler/);
  assert.match((await abas.agir({ acao: 'clicar' })).texto, /Use ler/);
  assert.equal(injecoes, 1);
});

test('a extensão continua depois dos primeiros 10 mil caracteres sem perder o fim do artigo', async t => {
  const { document } = instalarPagina(t, []);
  const artigos = [{}, {}].map(grupo => botao('', { closest: (s: string) => s.startsWith('article') ? grupo : null }));
  const trechos = ['a'.repeat(10001), 'b'.repeat(10500), 'Conclusão do artigo'];
  document.createTreeWalker = () => {
    let i = -1;
    return { nextNode: () => ++i < trechos.length, get currentNode() { return { parentElement: artigos[i > 1 ? 1 : 0], textContent: trechos[i] }; } };
  };
  const c = simularExtensao(t, pagina);
  const ler = (inicio?: number) => c.agir({ acao: 'ler', inicio }, sinal, async () => assert.fail('só leitura'));
  assert.match(await ler(), /inicio=10000/);
  assert.match(await ler(10000), /inicio=20000/);
  const fim = await ler(20000);
  assert.match(fim, /Conclusão do artigo/);
  assert.doesNotMatch(fim, /inicio=/);
  assert.match(await ler(), /Sem novidades/);
});

test('navegador próprio continua a leitura na mesma página e rodada, sem carregar de novo', async t => {
  const nav = new Navegadores({ pasta: '.', binario: null, segredo: () => null, aprovar: async () => assert.fail() });
  t.after(() => nav.fecharTudo());
  let url = 'https://artigo.test/', leituras = 0;
  const aba = { page: { url: () => url, waitForLoadState: async () => {},
    evaluate: async () => ({ titulo: 'Artigo', elementos: [], texto: 'a'.repeat(12000) + 'Fim ' + (++leituras) }) } };
  t.mock.method(nav as any, 'minhaVez', async () => aba);
  assert.match(await nav.ver('teste', sinal), /inicio=12000/);
  assert.match(await nav.ver('teste', sinal, 12000), /Fim 1/);
  await assert.rejects(nav.ver('teste', new AbortController().signal, 12000));
  url += 'outra';
  await assert.rejects(nav.ver('teste', sinal, 12000));
});

test('pesquisa abre aba própria por padrão e mantém o sim em endereços com ação', async t => {
  const chamadas: any[] = [];
  const c = simularExtensao(t, d => { chamadas.push(d); return { ok: true, texto: 'abri' }; });
  const abrir = (rota: string) => c.agir({ acao: 'abrir', endereco: 'https://8.8.8.8/' + rota }, sinal, async () => 'recusado');
  assert.equal(await abrir('artigo'), 'abri');
  assert.equal(chamadas[0].nova, true);
  assert.equal(await abrir('checkout'), 'recusado');
  assert.equal(chamadas.length, 1);
});

test('RF4 1 — sem efeito válido o próprio bot recebe erro antes de executar o lote', async t => {
  let chamadas = 0;
  const c = simularExtensao(t, () => { chamadas++; return { ok: true, texto: 'ok' }; });
  for (const acao of ['clicar', 'teclar']) for (const efeito of [undefined, '', null, 'outro', ['nenhum']]) {
    const passo = { acao, item: 1, tecla: 'Enter', efeito };
    for (const pedido of [passo, { acoes: [{ acao: 'rolar' }, passo] }]) {
      const r = await c.agirComResultado(pedido, sinal, async () => assert.fail('pediu ao dono'));
      assert.equal(r.isError, true);
      assert.match(r.texto, /efeito/);
      assert.equal(chamadas, 0);
    }
  }
});

test('RF4 1 — a extensão também recusa uma ativação sem efeito mesmo com alvo válido', t => {
  let cliques = 0;
  instalarPagina(t, [botao('Abrir detalhes', { click: () => cliques++ })]);
  pagina({ acao: 'ler' });
  for (const acao of ['clicar', 'teclar']) {
    const tecla = acao === 'teclar' ? 'Enter' : undefined;
    const { alvo } = pagina({ acao: 'conferir', item: 1, tecla });
    assert.match(pagina({ acao, item: 1, alvo, tecla }).texto, /efeito/);
    assert.equal(cliques, 0);
  }
});

test('RF5 4 — rótulo visível no início decide o sim em português, inglês e espanhol', async t => {
  const consultas = [
    'Buscar', 'Filtrar', 'Ver post', 'Ver pagamento', 'Ver como pagar', 'Abrir detalhes do Pix',
    'Mostrar mais postagens', 'Pagamento', 'Minhas compras', 'Próxima', 'Voltar', 'Continuar',
    'Search', 'Filter', 'View post', 'View payment', 'How to delete', 'Read more', 'Next', 'Back',
    'Show comments', 'Purchase history', 'Post details', 'Payment settings',
    'Buscar productos', 'Filtrar resultados', 'Ver publicación', 'Ver pago', 'Cómo enviar dinero',
    'Mostrar más', 'Siguiente', 'Anterior', 'Volver', 'Mis pedidos', 'Consultar saldo', 'Ver compra',
  ];
  const acoes = [
    'Pagar', 'Excluir conta', 'Publicar', 'Enviar mensagem', 'Comprar agora', 'Fazer Pix',
    'Mover para a lixeira', 'Agendar postagem', 'Apagar foto', 'Confirmar pedido',
    'Pay now', 'Delete account', 'Publish', 'Send message', 'Buy now', 'Post', 'Place order',
    'Sign in', 'Transfer funds', 'Submit',
    'Pagar ahora', 'Eliminar cuenta', 'Publicar foto', 'Enviar pedido', 'Comprar', 'Borrar todo',
    'Compartir', 'Suscribirse', 'Iniciar sesión', 'Realizar pedido',
  ];
  const controles: any[] = [];
  instalarPagina(t, controles);
  const c = simularExtensao(t, d => ({ ...pagina(d), aba: 7 }));
  const form = { action: 'https://8.8.8.8/', getAttribute: () => 'get' };
  for (const [pede, nomes] of [[false, consultas], [true, acoes]] as const) {
    for (const nome of nomes) {
      let pedidos = 0, cliques = 0;
      const dados = pede ? { type: 'button' } : { form, name: 'submit', id: 'delete', title: 'Enviar',
        getAttribute: (k: string) => k === 'aria-label' ? 'Pagar' : '' };
      controles[0] = botao(nome, { ...dados, click: () => cliques++ });
      const item = Number(pagina({ acao: 'ler' }).texto.match(/\[(\d+)\]/)[1]);
      await c.agir({ acao: 'clicar', item, efeito: 'nenhum' }, sinal, async () => { pedidos++; return 'Não.'; });
      assert.deepEqual([pedidos, cliques], pede ? [1, 0] : [0, 1], nome);
    }
  }
});

test('RF5 4 — o nome técnico identifica o alvo sem fazer parte do rótulo', t => {
  const controle = { ...botao('Buscar'), name: 'submit', id: 'pagar' };
  instalarPagina(t, [controle]);
  pagina({ acao: 'ler' });
  const { nome, rotulo, alvo } = pagina({ acao: 'conferir', item: 1 });
  assert.equal(nome, 'Buscar');
  assert.equal(rotulo, 'Buscar');
  controle.name = 'delete';
  assert.match(pagina({ acao: 'clicar', item: 1, alvo, efeito: 'nenhum' }).texto, /mudou/);
  assert.deepEqual(pagina({ acao: 'ler' }).anteriores, []);
});

test('RF5 4 — POST só contradiz nenhum se o controle submete e não é busca', async t => {
  const controles: any[] = [];
  instalarPagina(t, controles);
  const c = simularExtensao(t, d => ({ ...pagina(d), aba: 7 }));
  const form = { action: 'https://8.8.8.8/', getAttribute: () => 'post', querySelector: () => null };
  for (const [pede, nome, dados] of [
    [true, 'Mostrar mais', { type: 'submit', form }],
    [true, '', { tagName: 'INPUT', type: 'image', form }],
    [true, 'Continuar', { form, name: 'search', id: 'query' }],
    [false, 'Buscar', { type: 'submit', form }],
    [false, 'Filtrar resultados', { form }],
    [false, 'Search', { form }],
    [false, '🔎 Pesquisar', { form }],
    [false, 'Ir', { form: { ...form, getAttribute: (k: string) => k === 'role' ? 'search' : 'post' } }],
    [false, '', { tagName: 'INPUT', type: 'image', form: { ...form, querySelector: () => ({ type: 'search' }) } }],
    [false, 'Avançar', { type: 'button', form }],
    [false, 'Avançar', { form, getAttribute: (k: string) => k === 'formmethod' ? 'get' : '' }],
    [false, '', { tagName: 'INPUT', type: 'submit', value: 'Avançar' }],
    [false, '', { tagName: 'INPUT', type: 'image', alt: 'Avançar' }],
    [true, '', { tagName: 'INPUT', type: 'submit', value: 'Enviar', name: 'search' }],
    [true, 'Publicar', { form: { ...form, querySelector: () => ({ type: 'search' }) } }],
  ] as const) {
    let pedidos = 0, cliques = 0;
    controles[0] = botao(nome, { ...dados, click: () => cliques++ });
    const item = Number(pagina({ acao: 'ler' }).texto.match(/\[(\d+)\]/)[1]);
    await c.agir({ acao: 'clicar', item, efeito: 'nenhum' }, sinal, async () => { pedidos++; return 'Não.'; });
    assert.deepEqual([pedidos, cliques], pede ? [1, 0] : [0, 1], nome);
  }
});

test('RF4 11 — consulta GET e navegação ao lado de um rascunho não pedem o sim', async t => {
  const controles: any[] = [];
  instalarPagina(t, controles);
  const c = simularExtensao(t, d => ({ ...pagina(d), aba: 7 }));
  const campo = botao('', { tagName: 'INPUT', type: 'text', name: 'text', value: 'lua' });
  const form = { action: 'https://8.8.8.8/', getAttribute: () => 'get', querySelector: () => null, elements: [campo] };
  const parentElement = { querySelectorAll: () => [campo] };
  for (const nome of ['Buscar', 'Filtrar', 'Mostrar mais', 'Abrir detalhes', 'Fechar', 'Aceitar cookies', 'Próxima',
    'Ver fotos', 'Mostrar mais postagens', 'Abrir detalhes do Pix']) {
    let cliques = 0;
    const dados = ['Buscar', 'Filtrar'].includes(nome) ? { form } : { type: 'button' };
    controles[0] = botao(nome, { ...dados, parentElement, click: () => cliques++ });
    const item = Number(pagina({ acao: 'ler' }).texto.match(/\[(\d+)\]/)[1]);
    await c.agir({ acao: 'clicar', item, efeito: 'nenhum' }, sinal, async () => assert.fail(nome));
    assert.equal(cliques, 1, nome);
  }
});

test('RF4 1 e 11 — Enter usa a ação do botão padrão e respeita o efeito informado', async t => {
  let metodo = 'get', cliques = 0;
  const form = { action: 'https://8.8.8.8/', getAttribute: () => metodo, querySelector: () => null, elements: [] as any[] };
  const campo = botao('', { tagName: 'INPUT', type: 'text', name: 'text', value: 'lua', form });
  const padrao = botao('Buscar', { form, click: () => cliques++ });
  form.elements.push(campo, padrao);
  instalarPagina(t, form.elements);
  const c = simularExtensao(t, d => ({ ...pagina(d), aba: 7 }));
  pagina({ acao: 'ler' });
  for (const [m, n, efeito, pede] of [['get', 'Buscar', 'nenhum', 0], ['post', 'Buscar', 'nenhum', 0],
    ['post', 'Continuar', 'nenhum', 1], ['post', 'Buscar', 'conta', 1],
    ['get', 'Publicar', 'nenhum', 1], ['get', 'Buscar', 'enviar', 1]] as const) {
    metodo = m;
    padrao.innerText = n;
    let pedidos = 0;
    cliques = 0;
    const r = await c.agirComResultado({ acao: 'teclar', tecla: 'Enter', item: 1, efeito }, sinal,
      async () => { pedidos++; return 'Não.'; });
    assert.deepEqual([pedidos, cliques, r.isError], [pede, 1 - pede, !!pede], m + n + efeito);
  }
  const r = await c.agirComResultado({ acao: 'teclar', tecla: 'Enter', item: 1, efeito: 'enviar' }, sinal, async () => {
    form.elements[1] = { ...padrao };
    return null;
  });
  assert.equal(r.isError, true);
  assert.equal(cliques, 0);
});

test('RF5 4 — Enter em GET sem botão não pede sim por texto preenchido', async t => {
  let pedidos = 0, envios = 0;
  const form = { action: 'https://8.8.8.8/', getAttribute: () => 'get', querySelector: () => null,
    elements: [] as any[], requestSubmit: () => envios++ };
  const campo = botao('', { tagName: 'INPUT', type: 'text', name: 'mensagem', value: 'oi', form }) as any;
  form.elements.push(campo);
  instalarPagina(t, [campo]);
  const c = simularExtensao(t, d => ({ ...pagina(d), aba: 7 }));
  for (const type of ['text', 'search']) {
    campo.type = type;
    pagina({ acao: 'ler' });
    await c.agir({ acao: 'teclar', tecla: 'Enter', item: 1, efeito: 'nenhum' }, sinal, async () => { pedidos++; return 'Não.'; });
    assert.deepEqual([pedidos, envios], [0, type === 'search' ? 2 : 1]);
  }
});

test('RF4 2 — conserva endereços públicos longos e omite consultas', t => {
  const { location } = instalarPagina(t, []);
  for (const caminho of ['/status/1234567890123456789', '/contato/guia-de-atendimento', '/account/minhas-preferencias']) {
    location.href = 'https://8.8.8.8' + caminho + '?idioma=pt';
    assert.equal(pagina({ acao: 'anotar' }).url, location.origin + caminho);
  }
});

test('RF4 2 — códigos de conta no caminho e na query ficam fora do destino, cartão e notas', async t => {
  const codigo = 'Z9pXu22GaQwVkF8j3U';
  const link = botao('Abrir', { tagName: 'A', type: '', href: '' }) as any;
  const { location } = instalarPagina(t, [link]);
  const notas: string[] = [];
  const c = simularExtensao(t, d => ({ ...pagina(d), aba: 7, url: location.href }));
  for (const caminho of ['/account/resetPasswordConfirm/CODIGO', '/account/resetPasswordConfirm/' + codigo,
    '/minhaConta/validacao/' + codigo, '/convite/' + codigo, '/invitation?x=' + codigo,
    '/confirma%C3%A7%C3%A3o?chave=' + codigo, '/ACCOUNT/x/' + codigo, '/account/' + 'a5'.repeat(16)]) {
    location.href = link.href = 'https://8.8.8.8' + caminho;
    const leitura = pagina({ acao: 'ler' }).texto;
    const item = Number(leitura.match(/\[(\d+)\]/)[1]);
    const r = pagina({ acao: 'conferir', item });
    assert.equal(leitura.split('\n')[0], location.origin, caminho);
    assert.deepEqual([r.destino, r.url, pagina({ acao: 'anotar' }).url], Array(3).fill(location.origin), caminho);
    await c.agir({ acao: 'clicar', item, efeito: 'conta' }, sinal, async (_, detalhe) => {
      assert.equal(detalhe.split('\n')[0], 'Na página ' + location.origin);
      return 'Não.';
    });
    await c.agir({ acao: 'anotar', texto: 'Fonte' }, sinal, async () => null,
      { anotar: async s => { notas.push(s); }, ler: async () => notas });
    assert.equal(notas.at(-1), 'Fonte — ' + location.origin);
  }
});

test('RF4 3 — recibo por passo, sem contar envio negado, incerto ou não executado', async t => {
  let resultado: object = {};
  const c = simularExtensao(t, d => d.acao === 'conferir'
    ? { aba: 7, alvo: 'x', url: 'https://8.8.8.8/', nome: 'Enviar' }
    : d.acao === 'rolar' ? { ok: true, texto: 'ok' } : resultado);
  for (const modo of ['recusa', 'falha', 'incerto', 'sucesso']) {
    resultado = { ok: modo === 'sucesso', executada: modo === 'incerto', texto: modo };
    const r = await c.agirComResultado({ acoes: [{ acao: 'rolar', efeito: 'publicar' },
      { acao: 'clicar', item: 1, efeito: 'enviar' }, { acao: 'clicar', item: 2, efeito: 'apagar' }] },
    sinal, async () => modo === 'recusa' ? 'Não.' : null);
    assert.equal(r.isError, modo !== 'sucesso');
    assert.deepEqual(r.feitos, [{ acao: 'rolar', efeito: 'nenhum', ok: true },
      { acao: 'clicar', efeito: 'enviar', ok: modo === 'sucesso' }]);
  }
});

test('RF4 5 — linha reciclada antes da conferência ou depois do sim invalida o número', t => {
  let cliques = 0;
  const linha = { ...botao(''), closest: (s: string): any => s.startsWith('article') ? linha : null };
  const controle = botao('Abrir detalhes', { closest: linha.closest, click: () => cliques++ });
  const { document } = instalarPagina(t, [controle]);
  const node = { parentElement: linha, textContent: 'Produto A' };
  document.createTreeWalker = () => {
    let leu = false;
    return { currentNode: node, nextNode: () => !leu && (leu = true) };
  };
  pagina({ acao: 'ler' });
  node.textContent = 'Produto B';
  assert.match(pagina({ acao: 'conferir', item: 1 }).texto, /mudou/);
  const leitura = pagina({ acao: 'ler' });
  const item = Number(leitura.texto.match(/\[(\d+)\]/)[1]);
  const { alvo } = pagina({ acao: 'conferir', item });
  node.textContent = 'Produto C';
  assert.match(pagina({ acao: 'clicar', item, alvo }).texto, /mudou/);
  assert.equal(cliques, 0);
});

test('regressão 1 — metadados e contexto não são ações, efeito declarado sempre pede o sim', async t => {
  const controles: any[] = [];
  instalarPagina(t, controles);
  let cliques = 0, pedidos = 0;
  const c = simularExtensao(t, d => ({ ...pagina(d), aba: 7 }));
  const testar = async (pede: boolean, nome: string, dados = {}, efeito = 'nenhum') => {
    controles[0] = botao(nome, { click: () => cliques++, ...dados });
    const item = Number(pagina({ acao: 'ler' }).texto.match(/\[(\d+)\]/)[1]);
    cliques = pedidos = 0;
    await c.agir({ acao: 'clicar', item, efeito }, sinal, async () => { pedidos++; return 'Recusado.'; });
    assert.deepEqual([pedidos, cliques], pede ? [1, 0] : [0, 1], nome + ' ' + efeito);
  };
  for (const nome of ['Responder', 'Compartilhar', 'Comentar', 'Esvaziar lixeira', 'Seguir', 'Assinar', 'Confirmar pedido',
    'Reply', 'Share', 'Comment', 'Empty trash', 'Follow', 'Subscribe', 'Confirm order', 'Compartir', 'Vaciar papelera',
    'Suscribirse', 'Confirmar pedido', 'Eliminar', '  EXCLUIR  ', '📤 Enviar']) await testar(true, nome);
  await testar(false, '...', { title: 'Comentar' });
  await testar(false, 'Descrição longa '.repeat(20), { title: 'Compartir' });
  await testar(false, '...', { getAttribute: (k: string) => k === 'aria-label' ? 'Reply' : '' });
  for (const nome of ['', '➤', 'R$ 125,00', 'Ver post', 'Ver pagamento']) {
    await testar(false, nome, { name: 'submit', id: 'pagar' });
  }
  await testar(false, 'Aceitar todos os cookies');
  await testar(true, 'Aceitar cookies', {}, 'enviar');
  for (const efeito of ['enviar', 'publicar', 'apagar', 'comprar', 'conta']) await testar(true, 'Avançar', {}, efeito);
  for (const nome of ['Carregar mais', 'Abrir detalhes', 'Aceitar cookies', 'Próxima']) await testar(false, nome);
  const form = { getAttribute: () => 'get', querySelector: () => null, action: 'https://8.8.8.8/' };
  for (const type of ['submit', 'image']) await testar(false, 'Continuar', { type, form });
  const campoLivre = { getAttribute: () => '', matches: () => true };
  await testar(false, 'Pronto', { parentElement: { querySelectorAll: () => [{ ...campoLivre, tagName: 'TEXTAREA', value: '' }] } });
  await testar(false, 'Pronto', { parentElement: { querySelectorAll: () => [{ ...campoLivre, tagName: 'INPUT', type: 'search', value: 'lua' }] } });
  for (const campo of [{ tagName: 'TEXTAREA', value: 'texto' }, { tagName: 'INPUT', type: 'text', value: 'texto' },
    { tagName: 'DIV', isContentEditable: true, textContent: 'texto' },
    { tagName: 'INPUT', type: 'file', files: [1], get value() { throw Error('leu o arquivo'); } }]) {
    const regiao = { querySelectorAll: () => [campo] };
    const dados = { type: 'button', parentElement: { parentElement: regiao } };
    await testar(false, 'Pronto', dados);
    await testar(false, 'Filtrar', dados);
    await testar(false, 'Buscar', dados);
    await testar(true, 'Responder', dados);
  }
});

test('regressão 2 — recuperação e autenticação ficam fora da leitura, do cartão e das notas', async t => {
  const form = { getAttribute: () => '', querySelector: () => null, action: '' };
  const { location } = instalarPagina(t, [botao('Enviar', { form })]);
  const notas: string[] = [];
  const c = simularExtensao(t, d => ({ ...pagina(d), aba: 7, url: location.href }));
  for (const caminho of ['/password/reset/TOKEN', '/auth/TOKEN', '/conta/recuperar-senha/TOKEN', '/%72eset/TOKEN']) {
    location.pathname = caminho;
    form.action = location.href;
    const leitura = pagina({ acao: 'ler' }).texto;
    const item = Number(leitura.match(/\[(\d+)\]/)[1]);
    const conferir = pagina({ acao: 'conferir', item });
    assert.doesNotMatch(JSON.stringify([leitura, conferir, pagina({ acao: 'anotar' })]), /TOKEN/);
    await c.agir({ acao: 'clicar', item, efeito: 'nenhum' }, sinal, async (_, detalhe) => {
      assert.doesNotMatch(detalhe, /TOKEN/);
      return 'Recusado.';
    });
    await c.agir({ acao: 'anotar', texto: 'Fonte' }, sinal, async () => null,
      { anotar: async s => { notas.push(s); }, ler: async () => notas });
    assert.equal(notas.at(-1), 'Fonte — https://8.8.8.8');
  }
});

test('regressão 3 — itens vistos mantêm o número e o lote não pode adivinhar um novo', async t => {
  const cliques: string[] = [];
  const linha = { ...botao(''), closest: (s: string): any => s.startsWith('article') ? linha : null };
  const itens = [botao('Abrir detalhes', { closest: linha.closest, click: () => cliques.push('detalhes') }),
    botao('Voltar', { click: () => cliques.push('voltar') })];
  const { document } = instalarPagina(t, itens);
  document.createTreeWalker = () => {
    let leu = false;
    return { currentNode: { parentElement: linha, textContent: 'Artigo' }, nextNode: () => !leu && (leu = true) };
  };
  const c = simularExtensao(t, d => ({ ...pagina(d), aba: 7 }));
  const ler = { acao: 'ler' };
  const clicar = (item: number) => ({ acao: 'clicar', item, efeito: 'nenhum' });
  const agir = (...acoes: object[]) => c.agir({ acoes }, sinal, async () => null);
  assert.match(await agir(ler), /\[1\] button · Abrir detalhes/);
  const resposta = await agir(ler, clicar(1));
  assert.deepEqual(cliques, ['detalhes']);
  assert.match(resposta, /\[2\] button · Voltar/);
  itens.shift();
  itens.unshift(botao('Próxima', { click: () => cliques.push('nova') }));
  assert.match(await agir(ler, ler, clicar(3)), /\[3\] button · Próxima/);
  assert.deepEqual(cliques, ['detalhes']);
  await agir(clicar(3));
  assert.deepEqual(cliques, ['detalhes', 'nova']);
  itens[0]!.innerText = 'Outra ação';
  assert.match(await agir(ler, clicar(3)), /\[3\] button · Outra ação/);
  assert.deepEqual(cliques, ['detalhes', 'nova']);
});

test('regressão 4 — a demora depois do clique exige conferir e interrompe o lote', async t => {
  let cliques = 0, carregando = false, agora = 0;
  t.mock.method(Date, 'now', () => agora += 5100);
  const abas = new Abas({
    tabs: { get: async () => ({ groupId: 2, status: carregando ? 'loading' : 'complete' }) },
    storage: { session: { set: async () => {} } },
    scripting: { executeScript: async ({ args: [d] }: any) => {
      if (d.acao === 'conferir') return [{ result: { nome: 'Abrir detalhes', url: 'https://8.8.8.8', alvo: 'x' } }];
      if (d.acao === 'clicar') { cliques++; carregando = true; }
      return [{ result: { ok: true, texto: 'Feito.' } }];
    } },
  }, [7], 2);
  const c = simularExtensao(t, d => abas.agir(d));
  const clicar = { acao: 'clicar', item: 1, efeito: 'nenhum' };
  const agir = (...acoes: object[]) => c.agir({ acoes }, sinal, async () => null);
  const r = await agir(clicar, { acao: 'ver' });
  assert.match(r, /clique.*confira.*antes de repetir/i);
  assert.doesNotMatch(r, /Abas DarkLune/);
  await assert.rejects(abas.agir(clicar), /demorou para carregar/);
  assert.equal(cliques, 1);
  carregando = false;
  await agir(clicar);
  assert.equal(cliques, 1);
  await agir({ acao: 'ler' }, clicar);
  assert.equal(cliques, 1);
  await agir(clicar);
  assert.equal(cliques, 2);
});

test('regressão 5 — ocupado e consulta não geram comprovante na voz', async t => {
  const espera = Promise.withResolvers<void>();
  let entregues = 0, recibos = 0;
  const leituras: boolean[] = [];
  const chrome = simularExtensao(t, () => { entregues++; return { ok: true, texto: 'ok' }; });
  const porta = new PortaDeFerramentas({
    chrome, base: () => 'http://localhost', conectores: { listar: () => [] },
    comprovante: () => recibos++,
    ferramentaNaVoz: (_: string, __: object, executar: () => Promise<any>, leitura: boolean) => {
      leituras.push(leitura);
      return executar();
    },
  } as any);
  const sessao = (await porta.abrir(ficha('dr-night', { comanda: true }) as any, 'teste'))!;
  t.after(() => sessao.fechar());
  const lista = await porta.atender(sessao.token, { id: 1, method: 'tools/list' }) as any;
  const esquema = lista.result.tools.find((f: any) => f.name === 'chrome').inputSchema;
  for (const passo of [esquema, esquema.properties.acoes.items]) {
    assert.deepEqual(passo.if.properties.acao.enum, ['clicar', 'teclar']);
    assert.match(passo.properties.tecla.description, /ArrowUp/);
    assert.equal(passo.properties.regras.maxItems, 10);
    assert.deepEqual(passo.properties.regras.items.properties.fazer.then.required, ['efeito']);
    assert.deepEqual(passo.then.required, ['efeito']);
    assert.deepEqual(passo.properties.efeito.enum, ['nenhum', 'enviar', 'publicar', 'apagar', 'comprar', 'conta']);
  }
  const usar = async (args: object) => (await porta.atender(sessao.token, { id: 1, method: 'tools/call',
    params: { name: 'chrome', arguments: args } }) as any).result;
  const ocupado = chrome.agir({ acao: 'terminar' }, sinal, async () => null,
    { anotar: async () => {}, ler: async () => { await espera.promise; return []; } });
  const fechar = { acao: 'fechar' }, ler = { acao: 'ler' }, ver = { acao: 'ver' };
  const r = await usar(fechar);
  espera.resolve();
  await ocupado;
  assert.match(r.content[0].text, /ocupado/);
  assert.deepEqual([r.isError, recibos, entregues], [true, 0, 0]);
  assert.equal((await usar({ acao: 'clicar' })).isError, true);
  for (const args of [ler, ver, { acoes: [ler, ver] }, { acoes: [ler, fechar] }]) await usar(args);
  assert.deepEqual(leituras, [false, false, true, true, true, false]);
  assert.equal(recibos, 1);
});

test('regressão 6 — se Joel olha a aba de trabalho, abrir cria outra inativa no grupo', async () => {
  const chamadas: any[] = [];
  const abas = new Abas({
    tabs: {
      get: async (id: number) => ({ id, groupId: 2, windowId: 42, active: id === 7 }),
      create: async (d: any) => { chamadas.push(d); return { id: 8 }; },
      group: async (d: any) => { chamadas.push(d); return 2; },
      update: async (id: number, d: any) => chamadas.push({ id, ...d }),
    },
    storage: { session: { set: async () => {} } },
  }, [7], 2);
  const endereco = 'https://8.8.8.8/';
  await abas.agir({ acao: 'abrir', endereco });
  assert.deepEqual(chamadas, [{ url: 'about:blank', active: false, windowId: 42 }, { tabIds: [8], groupId: 2 }, { id: 8, url: endereco }]);
});

function simularRolagem(t: TestContext) {
  const document = Object.assign(new EventTarget(), { hidden: true });
  const fila: Function[] = [];
  class Nativo {
    rootMargin = '0px 0px 0px 0px';
    thresholds = [0];
    constructor(public avisar: Function) {}
    observe() {}
    disconnect() {}
  }
  class Caixa {
    constructor(public left = 0, public top = 0, public width = 0, public height = 0) {}
    get right() { return this.left + this.width; }
    get bottom() { return this.top + this.height; }
  }
  const cancelar = t.mock.fn();
  const globais = { window: globalThis, document, innerWidth: 100, innerHeight: 100, DOMRect: Caixa, IntersectionObserver: Nativo,
    requestAnimationFrame: (fn: Function) => fila.push(fn), cancelAnimationFrame: cancelar };
  Object.assign(globalThis, globais);
  t.after(() => {
    document.dispatchEvent(new Event('darklune:soltar'));
    for (const k of Object.keys(globais)) delete (globalThis as any)[k];
  });
  prepararRolagem();
  const mostrar = () => { document.hidden = false; document.dispatchEvent(new Event('visibilitychange')); };
  return { document, fila, mostrar, cancelar, Caixa, Nativo };
}

test('regressão 7 — entrega aviso nativo mesmo sem rolar e não inventa visibilidade', t => {
  const { document, mostrar, Caixa, Nativo } = simularRolagem(t);
  const recebidas: any[] = [];
  const obs = new (globalThis as any).IntersectionObserver(function(this: any, entradas: any[], origem: any) {
    assert.equal(this, origem);
    recebidas.push(...entradas);
  });
  const alvo = { isConnected: true, getBoundingClientRect: () => new Caixa(0, 0, 10, 10) };
  obs.observe(alvo);
  obs.observe({ ...alvo, getBoundingClientRect: () => new Caixa() });
  const entrada = { target: alvo, isIntersecting: true, intersectionRatio: 1 };
  obs.avisar([entrada], obs);
  assert.deepEqual(recebidas, [entrada]);
  document.dispatchEvent(new Event('darklune:medir'));
  assert.deepEqual(recebidas, [entrada]);
  mostrar();
  assert.equal(IntersectionObserver, Nativo);
  obs.avisar([entrada], obs);
  document.dispatchEvent(new Event('darklune:medir'));
  assert.equal(recebidas.length, 2);
});

test('regressão 8 — quadro oculto pode ser cancelado ao mostrar a aba', t => {
  const { mostrar, fila, cancelar } = simularRolagem(t);
  const rodaram: number[] = [];
  const id = requestAnimationFrame(() => rodaram.push(1));
  requestAnimationFrame(() => rodaram.push(2));
  mostrar();
  cancelAnimationFrame(id);
  cancelAnimationFrame(42);
  for (const fn of fila) fn(10);
  assert.deepEqual(rodaram, [2]);
  assert.deepEqual(cancelar.mock.calls.map(c => c.arguments), [[42]]);
  assert.equal(cancelAnimationFrame, cancelar);
});

async function conectar(c: Chrome, anuncio: object = { versao }) {
  const pin = c.ajustes(4517).codigo.split('-')[1];
  const transporte = async (_: string, init: RequestInit) => {
    const r = await c.receber(origem, JSON.parse(String(init.body)), sinal);
    return Response.json(r, { status: r ? 200 : 403 });
  };
  const par = await enviar({ segredo: pin }, { tipo: 'parear' }, sinal, origem, transporte);
  const buscar = (d = {}) => enviar(par, { tipo: 'buscar', ...anuncio, ...d }, sinal, origem, transporte);
  const espera = buscar();
  while (!c.ligada) await new Promise(resolve => setImmediate(resolve));
  return { buscar, espera, par, transporte };
}

test('versão ausente ou diferente recusa sequências antes do lote e mantém Enter', { timeout: 3000 }, async t => {
  for (const anuncio of [{}, { versao: '0.3.1', abas: 1 }]) {
    const c = new Chrome();
    t.after(() => c.parar());
    const { espera, buscar } = await conectar(c, anuncio);
    const enter = { acao: 'teclar', item: 1, efeito: 'nenhum' };
    for (const passo of [{ ...enter, teclas: ['ArrowDown', 'Enter'] }, { ...enter, tecla: 'ArrowDown' },
      { acao: 'esperar', texto: 'Já' }, { acao: 'reagir', regras: [{ quando: { texto: 'Já' }, fazer: enter }] }]) {
      const r = await c.agir({ acoes: [{ acao: 'ler' }, passo] }, sinal, async () => null);
      assert.match(r, /Recarregue a extensão/);
    }
    const r = c.agir(enter, sinal, async () => null);
    const conferir = await espera;
    assert.equal(conferir.acao, 'conferir');
    const d = await buscar({ id: conferir.id, aba: 7, texto: 'OK', nome: 'OK', alvo: 'ok', url: 'https://8.8.8.8/' });
    assert.equal(d.tecla, 'Enter');
    const proxima = buscar({ id: d.id, ok: true, texto: 'Feito.' });
    assert.equal(await r, 'Feito.');
    c.parar();
    await proxima;
  }
});

test('versão muda durante a conferência sem entregar a sequência nem recarregar em uso', { timeout: 3000 }, async t => {
  const c = new Chrome();
  t.after(() => c.parar());
  const { espera, buscar } = await conectar(c);
  const resultado = c.agir({ acao: 'teclar', item: 1, teclas: ['ArrowDown', 'Enter'], efeito: 'nenhum' }, sinal, async () => null);
  const conferir = await espera;
  assert.equal(conferir.acao, 'conferir');
  const d = await buscar({ versao: '0.3.1', abas: 0, id: conferir.id, aba: 7, texto: 'OK', nome: 'OK', alvo: 'ok', url: 'https://8.8.8.8/' });
  assert.deepEqual(d, {});
  assert.match(await resultado, /Recarregue a extensão/);
});

test('vigia interrompe a espera pelo canal autenticado sem aguardar o prazo da página', async () => {
  const c = new Chrome();
  const { espera, par, transporte } = await conectar(c);
  const tarefa = new AbortController();
  const resultado = c.agir({ acao: 'esperar', texto: 'Pronto' }, tarefa.signal, async () => null);
  const d = await Promise.race([espera, resultado.then(() => null)]);
  if (!d) c.parar();
  assert.ok(d);
  assert.equal(d.acao, 'esperar');
  const vigia = enviar(par, { tipo: 'vigiar', id: d.id }, sinal, origem, transporte);
  await new Promise(resolve => setImmediate(resolve));
  tarefa.abort();
  assert.deepEqual(await vigia, { parar: true });
  assert.match(await resultado, /interrompido/);
});

test('Ajustes, pareamento local e ferramenta pela porta do líder', async () => {
  let resposta = '';
  const c = await montarCasa(async ({ porta }) => {
    resposta = (await porta.usar('chrome', { acao: 'ver' })).texto;
    return fim('feito');
  }, [ficha('dr-night', { comanda: true }), ficha('video')]);
  try {
    await c.conversar('bot:video', 'vai');
    assert.match(resposta, /não tem a ferramenta/);
    await c.conversar('bot:dr-night', 'vai');
    assert.match(resposta, /Ajustes/);
    const { codigo } = await c.fazer('chrome');
    const [porta, pin] = codigo.split('-');
    assert.equal(porta, new URL(c.base).port);
    const post = (origin: string, d: object) => fetch(c.base + '/chrome', { method: 'POST', headers: { origin }, body: JSON.stringify(d) });
    assert.match(pin, /^[A-HJ-NP-Z2-9]{12}$/);
    const mandar = (segredo: string, d: object, o = origem) => enviar({ porta, segredo }, d, sinal, origem,
      (_: string, init: RequestInit) => post(o, JSON.parse(String(init.body))));
    const par = { tipo: 'parear' };
    await assert.rejects(mandar(pin, par, 'https://site.com'));
    await assert.rejects(mandar('0', par));
    const { segredo } = await mandar(pin, par);
    assert.ok(segredo);
    await assert.rejects(mandar(pin, par));
    await assert.rejects(mandar(segredo, { tipo: 'buscar' }, outra));
    const busca = mandar(segredo, { tipo: 'buscar' });
    await c.ate(() => c.casa.chrome.ligada);
    const conversa = c.conversar('bot:dr-night', 'consulte o chrome');
    const d = await busca;
    assert.equal(d.acao, 'ver');
    const proxima = mandar(segredo, { tipo: 'buscar', id: d.id, texto: 'Abas DarkLune: 7' });
    await conversa;
    assert.match(resposta, /Abas DarkLune: 7/);
    await mandar(segredo, { tipo: 'parar' });
    await proxima;
    assert.equal(c.casa.chrome.ligada, false);
  } finally { c.casa.chrome.parar(); await c.fechar(); }
});

test('recusa máquina ou Host externo', () => {
  assert.equal(origemChrome('10.0.0.1', '127.0.0.1:4517', 4517, origem), false);
  assert.equal(origemChrome('127.0.0.1', 'site.com', 4517, origem), false);
});

test('protocolo vincula o sim ao alvo e não repete comando entregue ao reconectar', async () => {
  const c = new Chrome();
  const { buscar, espera, par, transporte } = await conectar(c);
  let resumo = '';
  const acao = c.agir({ acao: 'clicar', item: 1, efeito: 'nenhum' }, sinal, async r => { resumo = r; return null; });
  const conferir = await espera;
  assert.equal(conferir?.acao, 'conferir');
  await assert.rejects(buscar({ id: 'errado', texto: 'feito' }));
  const clique = await buscar({ id: conferir?.id, texto: 'ok', nome: 'Publicar', url: 'https://site.com', alvo: 'botao', aba: 7 });
  assert.match(resumo, /Publicar/);
  assert.equal(clique?.alvo, 'botao');
  assert.equal(clique?.aba, 7);
  const entrou = Promise.withResolvers<void>();
  const nova = enviar(par, { tipo: 'buscar' }, sinal, origem, (url: string, init: RequestInit) => {
    const resposta = transporte(url, init);
    entrou.resolve();
    return resposta;
  });
  await entrou.promise;
  await enviar(par, { tipo: 'parar' }, sinal, origem, transporte);
  assert.deepEqual(await nova, {});
  assert.match(await acao, /interrompido/);
});

test('somente abas criadas aqui, inclusive dentro do grupo, e Parar solta sem fechar', async () => {
  const chamadas: number[] = [];
  const abas = new Abas({
    tabs: { create: async () => ({ id: 7 }), update: async () => {}, group: async () => 2, get: async (id: number) => { chamadas.push(id); return { groupId: 2 }; }, ungroup: async () => {} },
    tabGroups: { update: async () => {} }, storage: { session: { set: async () => {} } },
    scripting: { executeScript: async ({ target }: any) => { chamadas.push(target.tabId); return [{ result: { texto: 'ok' } }]; } },
  });
  await abas.agir({ acao: 'abrir', endereco: 'https://site.com' });
  assert.match((await abas.agir({ acao: 'fechar', aba: 8 })).texto, /não é/);
  await abas.agir({ acao: 'ler' });
  abas.parar();
  await assert.rejects(abas.agir({ acao: 'ler' }), /Parado/);
  assert.deepEqual(chamadas, [7, 7, 7, 7, 7]);
  assert.equal(abas.ids.size, 0);
});

test('campo privado prende só a aba dele até o dono continuar', async () => {
  const fechadas: number[] = [];
  let texto = 'campo só do dono';
  const abas = new Abas({
    tabs: { get: async () => ({ groupId: 2 }), remove: async (id: number) => { fechadas.push(id); } },
    storage: { session: { set: async () => {} } },
    scripting: { executeScript: async () => [{ result: { ok: texto === 'Feito.', texto } }] },
  }, [5, 7], 2);
  await abas.agir({ acao: 'conferir', item: 1 });
  assert.equal(abas.dono, 7);
  texto = 'Feito.';
  assert.equal((await abas.agir({ acao: 'ler' })).texto, 'campo só do dono');
  assert.match((await abas.agir({ acao: 'ver' })).texto, /7/);
  assert.equal((await abas.agir({ acao: 'ler', aba: 5 })).texto, 'Feito.');
  assert.equal(abas.dono, 7);
  assert.equal((await abas.agir({ acao: 'fechar', aba: 7 })).texto, 'Aba fechada.');
  assert.deepEqual(fechadas, [7]);
  assert.equal(abas.dono, null);
});

test('aba que o navegador pôs para dormir acorda e não prende a extensão', async t => {
  let frozen = true;
  const feito: string[] = [];
  const abas = new Abas({
    tabs: { get: async () => ({ groupId: 2, frozen }), reload: async () => { feito.push('recarregou'); frozen = false; } },
    storage: { session: { set: async () => {} } },
    scripting: { executeScript: ({ args: [d] }: any) => { feito.push(d.acao); return frozen || d.acao === 'clicar' ? new Promise(() => {}) : Promise.resolve([{ result: { ok: true, texto: 'Página' } }]); } },
  }, [7], 2);
  assert.equal((await abas.agir({ acao: 'ler' })).texto, 'Página');
  assert.deepEqual(feito, ['recarregou', 'ler']);
  // Acordada, mas travada por dentro: o comando desiste e a próxima leitura funciona.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const preso = assert.rejects(abas.agir({ acao: 'clicar', item: 1 }), /não respondeu/);
  for (let i = 0; i < 5; i++) await Promise.resolve();
  t.mock.timers.tick(10_000);
  await preso;
  assert.equal((await abas.agir({ acao: 'ler' })).texto, 'Página');
});

test('recusar o envio encerra a ação sem entregar o clique', async () => {
  const c = new Chrome();
  const { buscar, espera } = await conectar(c);
  let cartao = '';
  const acao = c.agir({ acao: 'clicar', item: 1, efeito: 'nenhum' }, sinal, async (_, detalhe) => { cartao = detalhe; return 'Recusado'; });
  const consulta = await espera;
  const pendente = buscar({ id: consulta?.id, aba: 3, texto: 'ok', nome: 'OK', envia: true, alvo: 'x', url: 'https://site.com/4111111111111111', detalhe: 'Total: R$ 50,00\nDestinatário: Ana' });
  assert.equal(await acao, 'Recusado');
  assert.match(cartao, /Total: R\$ 50,00\nDestinatário: Ana/);
  assert.doesNotMatch(cartao, /411111/);
  c.parar();
  assert.deepEqual(await pendente, {});
});

test('leitura numera o botão e o clique aprovado falha se o destino mudar', t => {
  const w = globalThis as any;
  let cliques = 0;
  const e = { isConnected: true, getClientRects: () => [1], tagName: 'A', innerText: 'Publicar', href: 'https://site.com/1',
    getAttribute: () => '', matches: () => false, click: () => cliques++ };
  const document = { querySelectorAll: () => [e], getElementById: () => null, createTreeWalker: () => ({ nextNode: () => false }) };
  Object.assign(w, { location: new URL('https://site.com'), document, NodeFilter: { SHOW_TEXT: 4 }, getComputedStyle: () => ({ visibility: 'visible' }), darkLune: { aviso: {} } });
  t.after(() => { for (const k of ['location', 'document', 'NodeFilter', 'getComputedStyle', 'darkLune']) delete w[k]; });
  assert.match(pagina({ acao: 'ler' }).texto, /\[1\] link · Publicar/);
  const { alvo } = pagina({ acao: 'conferir', item: 1 });
  e.href += '2';
  assert.match(pagina({ acao: 'clicar', item: 1, alvo }).texto, /mudou/);
  assert.equal(cliques, 0);
});

test('senha e cartão ficam com o dono, sem consultar value e sem clicar', t => {
  const w = globalThis as any;
  const e = { isConnected: true, getClientRects: () => [1], tagName: 'INPUT', type: 'password', autocomplete: '',
    getAttribute: () => '', matches: () => true, get value() { throw Error('leu o campo'); } };
  Object.assign(w, { location: new URL('https://site.com'), document: { getElementById: () => null }, getComputedStyle: () => ({ visibility: 'visible' }), darkLune: { aviso: {}, itens: new Map([[1, { e }]]) } });
  t.after(() => { for (const k of ['location', 'document', 'getComputedStyle', 'darkLune']) delete w[k]; });
  assert.equal(pagina({ acao: 'clicar', item: 1 }).texto, 'campo só do dono');
  e.type = 'text';
  e.autocomplete = 'cc-number';
  assert.equal(pagina({ acao: 'escrever', item: 1 }).texto, 'campo só do dono');
});

test('impostor não recebe código nem segredo e não consegue injetar, adulterar ou repetir comando', async () => {
  const c = new Chrome();
  const pin = c.ajustes(4517).codigo.split('-')[1]!;
  const pacotes: string[] = [];
  let original: any;
  let requisicao: any;
  const falso = async (_: string, init: RequestInit) => {
    pacotes.push(String(init.body));
    return Response.json(original ?? { corpo: { servidor: 'falso', id: '1', acao: 'clicar' }, mac: '0'.repeat(64) });
  };
  const real = async (_: string, init: RequestInit) => {
    pacotes.push(String(init.body));
    requisicao = JSON.parse(String(init.body));
    original = await c.receber(origem, requisicao, sinal);
    pacotes.push(JSON.stringify(original));
    return Response.json(original);
  };
  const codigo = { segredo: pin };
  await assert.rejects(enviar(codigo, { tipo: 'parear' }, sinal, origem, falso));
  const par = await enviar(codigo, { tipo: 'parear' }, sinal, origem, real);
  original = null;
  const buscar = (transporte: typeof real) => enviar(par, { tipo: 'buscar' }, sinal, origem, transporte);
  await assert.rejects(buscar(falso));
  const espera = buscar(real);
  while (!c.ligada) await new Promise(resolve => setImmediate(resolve));
  const acao = c.agir({ acao: 'ver' }, sinal, async () => null);
  assert.equal((await espera).acao, 'ver');
  assert.equal(await c.receber(origem, requisicao, sinal), null);
  await assert.rejects(buscar(falso));
  c.parar();
  await acao;
  await assert.rejects(enviar(par, { tipo: 'parar' }, sinal, origem, async (url: string, init: RequestInit) => {
    const r = await (await real(url, init)).json() as any;
    r.corpo.acao = 'clicar';
    return Response.json(r);
  }));
  for (const p of pacotes) {
    assert.ok(!p.includes(pin) && !p.includes(par.segredo));
  }
});

test('código expira em cinco minutos ou cinco erros', async t => {
  const c = new Chrome();
  const pin = () => c.ajustes(4517).codigo;
  const primeiro = pin();
  const tentar = () => enviar({ segredo: 'errado' }, { tipo: 'parear' }, sinal, origem, async (_: string, init: RequestInit) => {
    const r = await c.receber(origem, JSON.parse(String(init.body)), sinal);
    return Response.json(r, { status: r ? 200 : 403 });
  });
  for (let i = 0; i < 4; i++) await assert.rejects(tentar());
  assert.equal(pin(), primeiro);
  await assert.rejects(tentar());
  const segundo = pin();
  assert.notEqual(primeiro, segundo);
  const agora = Date.now();
  t.mock.method(Date, 'now', () => agora + 300_000);
  assert.notEqual(pin(), segundo);
});

test('abrir verifica a URL, clicar com efeito nenhum considera o rótulo do link', async () => {
  for (const [caminho, pede] of [
    ['/delete/42', true], ['/a?op=remove', true], ['/a?unsubscribe=1', true], ['/con%66irm', true],
    ['/checkout', true], ['/pay', true], ['/logout', true], ['/publish', true], ['/excluir', true],
    ['/apagar', true], ['/cancelar', true], ['/artigo', false], ['/busca?q=pay&query=delete&search=logout&text=confirm', false],
  ] as const) {
    for (const acao of ['abrir', 'clicar']) {
      const c = new Chrome();
      const { espera, buscar } = await conectar(c);
      const endereco = 'https://8.8.8.8' + caminho;
      let pedidos = 0;
      const resultado = c.agir({ acao, item: 1, endereco, efeito: 'nenhum' }, sinal, async () => { pedidos++; return null; });
      let comando = await espera;
      if (acao === 'clicar') comando = await buscar({ id: comando.id, aba: 1, alvo: 'x', texto: 'ok',
        url: 'https://site.com', nome: 'Como apagar e publicar', link: true, destino: endereco });
      assert.equal(comando.acao, acao);
      assert.equal(pedidos, Number(acao === 'abrir' && pede), acao + caminho);
      c.parar();
      await resultado;
    }
  }
});

test('controle ancestral, nomes, contexto, busca GET e dados aprovados', t => {
  const w = globalThis as any;
  let cliques = 0;
  let dialogo = false;
  const base = { isConnected: true, getClientRects: () => [1], getAttribute: () => '', matches: () => true, tagName: 'INPUT' };
  const quantidade = { ...base, name: 'quantidade', value: '1' };
  const pessoa = { ...base, name: 'destinatario', value: 'Ana' };
  const privado = { ...base, type: 'password', get value() { throw Error('leu senha'); } };
  const cartao = { ...base, type: 'text', autocomplete: 'cc-number', get value() { throw Error('leu cartão'); } };
  let metodo = 'get';
  const form = { innerText: '', action: 'https://site.com/busca', elements: [quantidade, pessoa, privado, cartao],
    getAttribute: () => metodo, querySelector: () => quantidade };
  const botao: any = { ...base, type: 'submit', value: 'Buscar', form, click: () => cliques++,
    closest: (seletor: string) => seletor.includes('dialog') ? (dialogo ? form : null) : botao };
  const filho = { ...base, tagName: 'SPAN', closest: () => botao };
  const document = { title: '', querySelectorAll: () => [filho, botao], getElementById: () => null, createTreeWalker: () => ({ nextNode: () => false }) };
  Object.assign(w, { location: new URL('https://site.com'), document, NodeFilter: { SHOW_TEXT: 4 }, getComputedStyle: () => ({ visibility: 'visible' }), darkLune: { aviso: {} } });
  t.after(() => { for (const k of ['location', 'document', 'NodeFilter', 'getComputedStyle', 'darkLune']) delete w[k]; });
  const conferir = () => {
    pagina({ acao: 'ler' });
    return pagina({ acao: 'conferir', item: 1 });
  };
  const clicar = (alvo: string) => pagina({ acao: 'clicar', item: 1, alvo, efeito: 'nenhum' }).texto;
  assert.equal(conferir().nome, 'Buscar');
  assert.equal(conferir().envia, false);
  assert.match(clicar(conferir().alvo), /Feito/);
  botao.type = 'button';
  botao.value = 'Excluir';
  assert.equal(conferir().nome, 'Excluir');
  for (const nome of ['Continuar', 'OK', 'Confirmar', 'Next']) {
    botao.value = nome;
    assert.equal(conferir().envia, false);
    metodo = 'post';
    assert.equal(conferir().envia, false);
    metodo = 'get';
    dialogo = true;
    assert.equal(conferir().envia, false);
    dialogo = false;
    document.title = 'Publicação';
    assert.equal(conferir().envia, false);
    document.title = '';
    w.location.pathname = '/checkout';
    assert.equal(conferir().envia, false);
    w.location.pathname = '/';
  }
  form.innerText = 'Total: R$ 50,00\nSenha: privada\nCartão: 4111111111111111';
  const r = conferir();
  assert.equal(r.envia, false);
  assert.equal(r.detalhe, 'Total: R$ 50,00\nDestinatário: Ana');
  assert.doesNotMatch(JSON.stringify(r), /privada|411111/);
  for (const mudar of [() => quantidade.value = '2', () => pessoa.value = 'Bia', () => form.innerText = 'Total: R$ 55,00']) {
    const { alvo } = conferir();
    mudar();
    assert.equal(clicar(alvo), 'A página mudou. Use ler de novo.');
  }
  assert.equal(cliques, 1);
  Object.assign(botao, { tagName: 'A', type: '', form: null, href: 'https://site.com/logout', matches: () => false, innerText: 'Sair' });
  assert.equal(conferir().destino, botao.href);
  assert.equal(conferir().nome, 'Sair');
});

test('abrir não troca a aba ativa, reaproveita a de trabalho e fixa a janela do grupo', async () => {
  const criadas: any[] = [], alteradas: any[] = [];
  const abas = new Abas({
    tabs: {
      create: async (d: any) => { criadas.push(d); return { id: 6 + criadas.length, windowId: 42 }; },
      update: async (id: number, d: any) => { alteradas.push({ id, ...d }); },
      group: async () => 2, get: async () => ({ groupId: 2, windowId: 42, status: 'complete', active: false }),
    },
    tabGroups: { update: async () => {} }, storage: { session: { set: async () => {} } },
    scripting: { executeScript: async () => [{ result: { texto: 'ok' } }] },
  });
  const abrir = (n: number, nova = false) => abas.agir({ acao: 'abrir', endereco: 'https://8.8.8.8/' + n, nova });
  await abrir(1);
  assert.equal(criadas[0].active, false);
  await abrir(2);
  assert.equal(criadas.length, 1);
  assert.equal(alteradas.at(-1).id, 7);
  assert.equal(alteradas.at(-1).url, 'https://8.8.8.8/2');
  await abrir(3, true);
  assert.equal(criadas.length, 2);
  assert.equal(criadas[1].windowId, 42);
  await abas.agir({ acao: 'abrir', aba: 7, endereco: 'https://8.8.8.8/4' });
  assert.equal((await abas.agir({ acao: 'ler' })).aba, 7);
  assert.ok(criadas.every(t => t.active === false) && alteradas.every(t => !('active' in t)));
});

test('a extensão não pede acesso ao depurador', () => {
  const manifest = JSON.parse(readFileSync(new URL('../extensao/manifest.json', import.meta.url), 'utf8'));
  assert.ok(!manifest.permissions.includes('debugger'));
});

test('sem quadros nativos, três rolagens atualizam a lista virtual e cruzam o limiar da raiz', t => {
  class Retangulo {
    left: number; top: number; width: number; height: number;
    constructor(x = 0, y = 0, w = 0, h = 0) { this.left = x; this.top = y; this.width = w; this.height = h; }
    get right() { return this.left + this.width; }
    get bottom() { return this.top + this.height; }
  }
  const lista = Object.assign(new EventTarget(), {
    clientHeight: 100, scrollHeight: 1000, scrollTop: 0, contains: () => true,
    getBoundingClientRect: () => new Retangulo(0, 0, 100, 100),
    scrollBy({ top }: { top: number }) { lista.scrollTop += top; },
  });
  class Nativo {
    root = lista;
    rootMargin = '0px 0px 10% 0px';
    thresholds = [0.5];
    observe() {} unobserve() {} disconnect() {}
  }
  const doc = Object.assign(new EventTarget(), { hidden: true, elementFromPoint: () => lista });
  const quadro = () => assert.fail('quadro nativo em aba oculta');
  const w = globalThis as any;
  const globais = { window: w, document: doc, location: new URL('https://example.com'), DOMRect: Retangulo,
    innerWidth: 200, innerHeight: 200, getComputedStyle: () => ({ overflowY: 'auto' }),
    requestAnimationFrame: quadro, cancelAnimationFrame() {}, IntersectionObserver: Nativo, darkLune: { marca: { remove() {} } } };
  Object.assign(w, globais);
  t.after(() => { for (const k of Object.keys(globais)) delete w[k]; });
  prepararRolagem();
  const virtuais: number[] = [], novos: number[] = [];
  let eventos = 0;
  doc.addEventListener('scroll', () => eventos++);
  lista.addEventListener('scroll', () => requestAnimationFrame(() => virtuais.push(lista.scrollTop)));
  const fim = { isConnected: true, getBoundingClientRect: () => new Retangulo(0, 180 + novos.length * 85 - lista.scrollTop, 10, 20) };
  const obs = new w.IntersectionObserver(([e]: IntersectionObserverEntry[]) => {
    if (e!.isIntersecting) requestAnimationFrame(() => novos.push(e!.intersectionRatio));
  });
  obs.observe(fim);
  cancelAnimationFrame(requestAnimationFrame(() => virtuais.push(-1)));
  for (let i = 1; i <= 3; i++) {
    prepararRolagem();
    pagina({ acao: 'rolar' });
    pagina({ acao: 'medir' });
    assert.equal(novos.length, i);
  }
  assert.deepEqual(virtuais, [85, 170, 255]);
  assert.deepEqual(novos, [0.75, 0.75, 0.75]);
  assert.equal(eventos, 3);
  obs.unobserve(fim);
  pagina({ acao: 'rolar' });
  pagina({ acao: 'medir' });
  assert.equal(novos.length, 3);
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(w.requestAnimationFrame, quadro);
  assert.equal(w.IntersectionObserver, Nativo);
  pagina({ acao: 'rolar' });
  assert.equal(eventos, 4);
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  pagina({ acao: 'soltar' });
  assert.equal(w.requestAnimationFrame, quadro);
  assert.equal(w.IntersectionObserver, Nativo);
});

test('espera a carga e continua rolando e lendo quando Joel abre a aba', async () => {
  let consultas = 0, ativa = false;
  const chamadas: string[] = [];
  const abas = new Abas({
    tabs: { get: async () => ({ groupId: 2, active: ativa, status: ++consultas === 1 ? 'loading' : 'complete' }) },
    scripting: { executeScript: async ({ target, world, injectImmediately, args }: any) => {
      assert.equal(target.tabId, 7);
      assert.ok(consultas >= 2);
      if (world === 'MAIN') {
        assert.equal(injectImmediately, true);
        assert.deepEqual(args ?? [], []);
        chamadas.push('preparar');
        return [];
      }
      const [d] = args;
      chamadas.push(d.acao);
      ativa = true;
      return [{ result: { ok: true, altura: d.acao === 'rolar' ? 100 : 200, texto: 'feito' } }];
    } },
  }, [7], 2);
  for (const acao of ['rolar', 'ler', 'rolar']) assert.equal((await abas.agir({ acao })).ok, true);
  assert.deepEqual(chamadas, ['preparar', 'rolar', 'medir', 'ler', 'preparar', 'rolar', 'medir']);
});

test('fechar solta a ativa, preserva o aviso no lote e fecha só a inativa', async () => {
  const chamadas: string[] = [];
  let ids: number[] = [];
  const abas = new Abas({
    tabs: {
      get: async (id: number) => ({ groupId: 2, active: id === 7 }),
      ungroup: async (lista: number[]) => chamadas.push('soltar ' + lista),
      remove: async (id: number) => chamadas.push('fechar ' + id),
    },
    scripting: { executeScript: async () => [] },
    storage: { session: { set: async (s: any) => { ids = s.ids; } } },
  }, [8, 7], 2);
  const c = new Chrome();
  const { espera, buscar } = await conectar(c);
  const lote = c.agir({ acoes: [{ acao: 'fechar' }, { acao: 'ver' }] }, sinal, async () => null);
  const fechar = await espera;
  const resposta = await abas.agir(fechar);
  assert.equal(resposta.ok, true);
  assert.deepEqual(ids, [8]);
  const ver = await buscar({ ...resposta, id: fechar.id });
  const proxima = buscar({ ...await abas.agir(ver), id: ver.id });
  assert.match(await lote, /ficou aberta.*você.*\nAbas DarkLune: 8/i);
  c.parar();
  await proxima;
  await abas.agir({ acao: 'fechar' });
  assert.deepEqual(chamadas, ['soltar 7', 'fechar 8']);
  assert.deepEqual(ids, []);
});

test('parar durante a consulta de _blank impede criar ou navegar', async () => {
  for (const cancelarNa of [2, 3]) {
    const fim = new AbortController();
    let consultas = 0, criadas = 0, navegacoes = 0;
    const abas = new Abas({
      tabs: {
        get: async () => {
          if (++consultas === cancelarNa) fim.abort();
          return { groupId: 2 };
        },
        create: async () => { criadas++; return { id: 9 }; },
        group: async () => 2, update: async () => { navegacoes++; },
      },
      storage: { session: { set() {} } },
      scripting: { executeScript: async () => [{ result: { ok: true, nova: 'https://8.8.8.8/' } }] },
    }, [7], 2);
    await assert.rejects(abas.agir({ acao: 'reagir' }, fim.signal), { name: 'AbortError' });
    assert.equal(criadas, cancelarNa === 2 ? 0 : 1);
    assert.equal(navegacoes, 0);
  }
});

test('lista reciclada traz novos itens e target=_blank é criado pelo worker sem clique nativo', async t => {
  const w = globalThis as any;
  let cliques = 0;
  const linha = { isConnected: true, getClientRects: () => [1], closest: (s: string) => s.startsWith('article') ? linha : null };
  const link = { ...linha, innerText: 'Outra', href: 'https://8.8.8.8/noticia', tagName: 'A',
    getAttribute: (s: string) => s === 'target' ? '_blank' : '', matches: () => false, click: () => cliques++ };
  const node = { parentElement: linha, textContent: 'Primeiro' };
  const document = { querySelectorAll: () => [link], getElementById: () => null, createTreeWalker: () => {
    let leu = false;
    return { currentNode: node, nextNode: () => { if (leu) return false; leu = true; return true; } };
  } };
  Object.assign(w, { location: new URL('https://8.8.8.8'), document, NodeFilter: { SHOW_TEXT: 4 }, getComputedStyle: () => ({ visibility: 'visible' }), darkLune: { aviso: {} } });
  t.after(() => { for (const k of ['location', 'document', 'NodeFilter', 'getComputedStyle', 'darkLune']) delete w[k]; });
  assert.match(pagina({ acao: 'ler' }).texto, /Primeiro/);
  assert.doesNotMatch(pagina({ acao: 'ler' }).texto, /Primeiro|Outra/);
  node.textContent = 'Segundo';
  assert.match(pagina({ acao: 'ler' }).texto, /Segundo/);
  const { alvo } = pagina({ acao: 'conferir', item: 1 });
  const abas = new Abas({
    tabs: {
      get: async () => ({ groupId: 2, windowId: 31 }),
      create: async (d: any) => { assert.deepEqual(d, { url: 'about:blank', active: false, windowId: 31 }); return { id: 9 }; },
      update: async (id: number, d: any) => { assert.equal(id, 9); assert.deepEqual(d, { url: link.href }); },
      group: async (d: any) => { assert.deepEqual(d, { tabIds: [9], groupId: 2 }); return 2; },
    },
    storage: { session: { set: async () => {} } },
    scripting: { executeScript: async ({ args: [d] }: any) => [{ result: pagina(d) }] },
  }, [7], 2);
  assert.equal((await abas.agir({ acao: 'clicar', item: 1, alvo, efeito: 'nenhum' })).aba, 9);
  assert.deepEqual([...abas.ids], [7, 9]);
  assert.equal(cliques, 0);
});

test('lote para no primeiro sim mesmo aprovado e bloqueia destinos internos antes do clique', async () => {
  for (const destino of ['https://8.8.8.8/auth', 'http://127.0.0.1/', 'http://192.168.0.1/']) {
    const c = new Chrome();
    const { espera, buscar } = await conectar(c);
    let sims = 0;
    const r = c.agir({ acoes: [{ acao: 'clicar', item: 1, efeito: 'nenhum' }, { acao: 'fechar' }] }, sinal, async () => { sims++; return null; });
    const conferir = await espera;
    const proxima = buscar({ id: conferir.id, texto: 'ok', nome: 'Entrar', url: 'https://8.8.8.8', destino, link: true, aba: 2, alvo: 'x' });
    let pendente = proxima;
    if (destino.startsWith('https')) {
      const clique = await proxima;
      assert.equal(clique.acao, 'clicar');
      assert.equal(sims, 1);
      pendente = buscar({ id: clique.id, texto: 'feito', ok: true });
      assert.equal(await r, 'feito');
    } else {
      assert.match(await r, /rede de casa/);
      assert.equal(sims, 0);
    }
    c.parar();
    assert.deepEqual(await pendente, {});
  }
});

test('porta reúne notas da tarefa com a fonte da aba e sem a consulta privada', async () => {
  let entrega = '';
  const c = await montarCasa(async ({ porta }) => {
    const usar = async (d: object) => (await porta.usar('chrome', d)).texto;
    await usar({ acoes: [{ acao: 'abrir', endereco: 'https://8.8.8.8/' }, { acao: 'ler' }, { acao: 'anotar', texto: 'Primeira notícia' }] });
    entrega = await usar({ acoes: [{ acao: 'anotar', texto: 'Outra notícia' }, { acao: 'terminar' }] });
    return fim('feito');
  }, [ficha('dr-night', { comanda: true })]);
  try {
    const { espera, buscar } = await conectar(c.casa.chrome);
    const conversa = c.conversar('bot:dr-night', 'pesquise');
    let proxima = espera;
    for (const acao of ['abrir', 'ler', 'anotar', 'anotar']) {
      const d = await proxima;
      assert.equal(d.acao, acao);
      proxima = buscar({ id: d.id, ok: true, texto: 'feito', url: 'https://8.8.8.8/status/1234567890123456789?privado=1#segredo' });
    }
    await conversa;
    assert.match(entrega, /Primeira notícia — https:\/\/8.8.8.8\/status\/1234567890123456789\nOutra notícia/);
    assert.doesNotMatch(entrega, /privado|segredo/);
    assert.deepEqual(await c.casa.store.notasAbertas(), {});
    c.casa.chrome.parar();
    await proxima;
  } finally { await c.fechar(); }
});

async function montarWorker(t: TestContext, sessao: any, instalada = versao) {
  const c = new Chrome();
  const { espera, par, transporte } = await conectar(c);
  const w = globalThis as any;
  let mensagem: any, alarme: any, atualizar: any;
  const injecoes: any[] = [];
  const estado = { ativa: true, ...par, porta: 1234 };
  const area = (s: any) => ({ get: async () => ({ ...s }), set: async (d: any) => { Object.assign(s, d); },
    remove: async (k: string) => { delete s[k]; } });
  const evento = { addListener() {} };
  const soltas: number[] = [];
  const original = w.fetch;
  w.fetch = transporte;
  w.location = { origin: origem, href: 'https://8.8.8.8/', protocol: 'https:', hostname: '8.8.8.8', pathname: '/' };
  w.chrome = {
    runtime: { getManifest: () => ({ version: instalada }), getURL: (s: string) => origem + '/' + s, onMessage: { addListener: (f: any) => { mensagem = f; } }, onStartup: evento },
    alarms: { create() {}, onAlarm: { addListener: (f: any) => { alarme = f; } } },
    storage: { local: area(estado), session: area(sessao) },
    tabs: { get: async () => ({ groupId: 2 }), onRemoved: evento, onUpdated: { addListener: (f: any) => { atualizar = f; } }, ungroup: async (ids: number[]) => soltas.push(...ids) },
    scripting: { executeScript: async (dados: any) => { injecoes.push(dados); return []; } },
  };
  const popup = (tipo: string) => new Promise(resolve => mensagem({ tipo }, { url: origem + '/popup.html' }, resolve));
  t.after(async () => {
    if (mensagem && estado.ativa) await popup('parar');
    c.parar(); w.fetch = original; delete w.chrome; delete w.location;
  });
  async function iniciar() {
    await import(`../extensao/worker.js?instancia=${crypto.randomUUID()}`);
    await espera;
  }
  const agir = (d: object) => c.agir({ ...d }, sinal, async () => null);
  return { c, iniciar, agir, popup, estado, soltas, injecoes, api: w.chrome, transporte,
    alarme: () => alarme(), atualizar: (...args: any[]) => atualizar(...args) };
}

test('extensão ociosa recarrega uma vez e religa sem a sessão', { timeout: 3000 }, async t => {
  assert.equal(versao, '0.3.2');
  const sessao: any = {};
  const w = await montarWorker(t, sessao, '0.3.1');
  let recargas = 0;
  const recarregou = Promise.withResolvers<void>();
  w.api.runtime.reload = () => {
    recargas++;
    for (const chave of Object.keys(sessao)) delete sessao[chave];
    recarregou.resolve();
  };
  await w.iniciar();
  await recarregou.promise;
  assert.equal(w.estado.ativa, true);
  w.c.parar();
  await w.iniciar(); // Pasta instalada ainda é a antiga.
  for (let i = 0; i < 100 && !w.c.ligada; i++) await new Promise(ok => setTimeout(ok, 5));
  assert.equal(w.c.ligada, true);
  assert.match(await w.agir({ acao: 'ver' }), /nenhuma/);
  assert.equal(recargas, 1);
});

test('worker não executa Enter ambíguo da casa antiga', { timeout: 3000 }, async t => {
  const w = await montarWorker(t, { ids: [7], grupo: 2 });
  await w.iniciar();
  const r = await (w.c as any).enviar({ acao: 'teclar', item: 1, tecla: 'Enter', efeito: 'nenhum', alvo: 'x' }, sinal);
  assert.match(r.texto, /Atualize/);
  assert.equal(w.injecoes.length, 0);
});

test('reinício do worker interrompe a regra salva antes de outra leitura', { timeout: 3000 }, async t => {
  // O worker abandonado ainda conta o prazo dele. Aqui isso não pode segurar o processo.
  const relogio = globalThis.setTimeout;
  t.mock.method(globalThis, 'setTimeout', (f: any, ms?: number) => { const x = relogio(f, ms); if (ms! >= 10_000) x.unref(); return x; });
  let cliques = 0;
  const p = paginaDinamica(t, [botao('Pular', { click: () => cliques++ })]);
  const sessao: any = { ids: [7, 8], grupo: 2 };
  const w = await montarWorker(t, sessao);
  const ordem: string[] = [];
  const armada = Promise.withResolvers<void>();
  (globalThis as any).fetch = (url: string, init: RequestInit) =>
    JSON.parse(String(init.body)).dados.tipo === 'vigiar' ? new Promise(() => {}) : w.transporte(url, init);
  w.api.scripting.executeScript = async ({ target, args: [d] }: any) => {
    ordem.push(d.acao + target.tabId);
    const result = pagina(d);
    // O worker original desapareceu. Apenas o documento continua executando.
    if (d.acao === 'reagir') { armada.resolve(); return new Promise(() => {}); }
    return [{ result: await result }];
  };
  await w.iniciar();
  const r = w.agir({ acao: 'reagir', aba: 7, regras: [{ quando: { texto: 'Vai' },
    fazer: { acao: 'clicar', item: 1, efeito: 'nenhum' } }] });
  await armada.promise;
  assert.deepEqual(sessao.longo, { id: (globalThis as any).darkLune.pedido, aba: 7 });
  await w.iniciar();
  assert.match(await r, /interrompido/);
  await w.agir({ acao: 'ler', aba: 8 });
  assert.deepEqual(ordem, ['conferir7', 'reagir7', 'interromper7', 'ler8']);
  assert.equal(sessao.longo, undefined);
  p.mudar('Vai');
  assert.equal(cliques, 0);
});

test('falha só no vigiar encerra o pedido e libera a casa', { timeout: 3000 }, async t => {
  const p = paginaDinamica(t);
  const sessao: any = { ids: [7], grupo: 2 };
  const w = await montarWorker(t, sessao);
  w.api.scripting.executeScript = async ({ args: [d] }: any) => [{ result: await pagina(d) }];
  (globalThis as any).fetch = async (url: string, init: RequestInit) => {
    if (JSON.parse(String(init.body)).dados.tipo === 'vigiar') throw Error('sem transporte');
    return w.transporte(url, init);
  };
  await w.iniciar();
  const r = await w.agir({ acao: 'esperar', texto: 'Pronto' });
  assert.match(r, /interrompido/);
  assert.equal(p.observando(), false);
  assert.equal(sessao.longo, undefined);
  assert.match(await w.agir({ acao: 'ver' }), /Abas DarkLune: 7/);
});

test('desligar pelo chat solta o grupo mesmo em campo privado, corta a reconexão e o popup religa', async t => {
  const sessao = { ids: [7], grupo: 2, dono: 7 };
  const { iniciar, c, estado, atualizar, alarme, injecoes, popup, soltas } = await montarWorker(t, sessao);
  await iniciar();
  await atualizar(8, { status: 'loading' }, { groupId: 2 });
  await atualizar(7, { status: 'loading' }, { groupId: 3 });
  await atualizar(7, { status: 'loading' }, { groupId: 2 });
  assert.deepEqual(injecoes, [{ target: { tabId: 7 }, world: 'MAIN', injectImmediately: true, func: prepararRolagem }]);
  const r = await c.agir({ acao: 'desligar' }, sinal, async () => null);
  assert.match(r, /desligada. Abas soltas/);
  assert.deepEqual(soltas, [7]);
  assert.equal(estado.ativa, false);
  assert.equal(sessao.dono, null);
  assert.deepEqual(sessao.ids, []);
  alarme();
  await new Promise(ok => setImmediate(ok));
  assert.equal(c.ligada, false);
  await popup('ligar');
  for (let i = 0; i < 100 && !c.ligada; i++) await new Promise(ok => setTimeout(ok, 5));
  assert.equal(c.ligada, true);
  assert.match(await c.agir({ acao: 'ver' }, sinal, async () => null), /nenhuma/);
  await popup('parar');
  assert.equal(c.ligada, false);
});

test('desligar interrompe o lote que está esperando o sim sem enviar o clique', async () => {
  const c = new Chrome();
  const { espera, buscar, par, transporte } = await conectar(c);
  const pediu = Promise.withResolvers<void>();
  const lote = c.agir({ acoes: [{ acao: 'clicar', item: 1, efeito: 'nenhum' }, { acao: 'fechar' }] }, sinal,
    async (_, __, fim) => new Promise(resolve => {
      fim.addEventListener('abort', () => resolve('Interrompido'), { once: true });
      pediu.resolve();
    }));
  const conferir = await espera;
  const proxima = buscar({ id: conferir.id, aba: 7, texto: 'ok', nome: 'Comprar agora', link: true, alvo: 'x', url: 'https://8.8.8.8' });
  await pediu.promise;
  const sair = c.agir({ acao: 'desligar' }, sinal, async () => null);
  assert.equal(await lote, 'Interrompido');
  const comando = await proxima;
  assert.equal(comando.acao, 'desligar');
  await enviar(par, { tipo: 'parar', id: comando.id }, sinal, origem, transporte);
  assert.match(await sair, /desligada/);
  assert.equal(c.ligada, false);
});

test('aba fechada à mão não prende o próximo abrir', async () => {
  const criadas: number[] = [];
  const abas = new Abas({
    tabs: {
      get: async (id: number) => { if (id !== 9) throw new Error('No tab with id: ' + id); return { groupId: 2, status: 'complete', url: 'https://8.8.8.8/' }; },
      create: async () => { criadas.push(9); return { id: 9, windowId: 1 }; }, group: async () => 2, update: async () => {},
    },
    tabGroups: { update() {} }, storage: { session: { set() {} } }, scripting: { executeScript: async () => [] },
  } as any, [5, 6], 2);
  const r = await abas.agir({ acao: 'abrir', endereco: 'https://8.8.8.8/' });
  assert.equal(r.aba, 9);
  assert.deepEqual(criadas, [9]);
  assert.deepEqual([...abas.ids], [9]);
});
