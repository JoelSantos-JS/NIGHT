import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { join } from 'node:path';
import { test } from 'node:test';
import { testarClientes, relatorioDosClientes, perfis } from '../src/casa/clientes.ts';
import { destinoDosClientes, redeLocal } from '../src/casa/clientes-rede.ts';
import { Arquivos } from '../src/casa/arquivos.ts';
import { chromium, type Browser, type BrowserContext, type Route } from 'playwright-core';
import { visitar, type Prova } from '../src/casa/clientes-rodada.ts';
import { PortaDeFerramentas, type OpcoesDaPorta } from '../src/casa/porta-de-ferramentas.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { lerJsonCodex, lerStreamClaude } from '../src/bots/transcricao.ts';
import { conferirPorRegras } from '../src/bots/checagem.ts';
import { regrasDuras } from '../src/bots/runner.ts';
// @ts-expect-error o script da habilidade é JS
import { checarNavegador } from '../skills/verificar-design/scripts/verificar-pagina.mjs';

function pagina(html: string) {
  mkdirSync('data', { recursive: true });
  const pasta = mkdtempSync('data/clientes-');
  const arquivo = join(pasta, 'index.html');
  writeFileSync(arquivo, html);
  return { arquivo, pasta };
}

test('só a peça do bot e endereços da casa ou cadastrados para ela', () => {
  const { pasta } = pagina('a');
  const arquivos = new Arquivos(pasta, () => pasta);
  const site = { nome: 'loja', pasta: '', bot: 'design', url: 'https://loja.example' };
  const destino = (url: string) => destinoDosClientes('design', url, arquivos, [site], () => 'http://loja.localhost:9000/');
  for (const u of ['https://fora.example', 'https://loja.example.evil', 'http://loja.localhost:9001', 'file:///x', '../index.html', 'https://loja.example/checkout']) assert.throws(() => destino(u));
  for (const u of ['index.html', 'https://loja.example/', 'http://loja.localhost:9000/']) assert.equal(destino(u).arquivo, arquivos.doBot('design', 'index.html'));
});

test('intercepta inclusive GET, beacon, pixel local e socket sem encaminhar nenhuma requisição', async () => {
  const { arquivo } = pagina('ok');
  let tratar!: (r: Route) => Promise<void>, socket!: (s: object) => void;
  const ctx = { route: (_: string, f: typeof tratar) => tratar = f, routeWebSocket: (_: string, f: typeof socket) => socket = f, addInitScript() {} };
  const falhas: string[] = [];
  const origem = 'https://peca.invalid';
  const rede = await redeLocal(ctx as unknown as BrowserContext, arquivo, origem, 0, m => falhas.push(m));
  let enviados = 0, fechou = false;
  const enviar = () => enviados++;
  socket({ close() { fechou = true; }, connectToServer: enviar });
  for (const [url, metodo, status] of [
    ['/index.html', 'GET', 200], ['/checkout', 'GET', 204], ['/pixel.gif', 'GET', 204], ['/pedido', 'POST', 204],
    ['https://fora.example/x', 'GET', 204], ['https://fora.example/y', 'POST', 204], ['/quebrou.html', 'GET', 404],
  ] as const) {
    let resposta = 0;
    await tratar({ request: () => ({ method: () => metodo, url: () => new URL(url, origem).href, resourceType: () => 'document', isNavigationRequest: () => true }),
      continue: enviar, fetch: enviar, fallback: enviar, fulfill: ({ status = 200 }) => { resposta = status; } } as unknown as Route);
    assert.equal(resposta, status);
  }
  assert.deepEqual([fechou, enviados, rede.bloqueados], [true, 0, 6]);
  assert.match(falhas.join(' '), /Link quebrado.*quebrou/);
});

test('verificar-design abre as telas em paralelo e isola a rede em cada uma antes do primeiro print', async () => {
  const { pasta, arquivo } = pagina('<h1>Amostra</h1>');
  const abertas: string[] = [], prints: string[] = [];
  let fechou = 0;
  const browser = {
    newPage(opts: { offline: boolean; viewport: { width: number } }) {
      assert.ok(opts.offline);
      const largura = opts.viewport.width;
      let bloqueados = 0;
      const ctx = {
        route: (re: RegExp, tratar: (r: object) => void) => {
          assert.ok(re.test('https://fora.example/pixel'));
          tratar({ fulfill: () => bloqueados++ });
        },
        routeWebSocket: () => bloqueados++,
      };
      return {
        context: () => ctx, on() {},
        goto(url: string) {
          assert.equal(bloqueados, 2);
          abertas.push(url.split('/').at(-1) + '-' + largura);
        },
        evaluate: () => ({ pagina: largura, tela: largura, texto: 'Amostra', botao: true, imagem: true }),
        screenshot({ path }: { path?: string }) {
          if (!path) return Buffer.from('foto');
          assert.equal(abertas.length, fechou ? 3 : 4, 'todas já abriram antes do primeiro print');
          prints.push(path.split(/[\\/]/).at(-1)!);
        },
      };
    }, close() { fechou++; },
  };
  const pw = { chromium: { launch: () => browser } };
  await checarNavegador(null, pasta, '', pw, false, true);
  assert.deepEqual(abertas.sort(), ['a.html-1440', 'a.html-390', 'b.html-1440', 'b.html-390']);
  assert.deepEqual(prints.sort(), ['a-1440.png', 'a-390.png', 'b-1440.png', 'b-390.png']);
  abertas.length = prints.length = 0;
  const itens = await checarNavegador(arquivo, pasta, '', pw, true);
  assert.deepEqual(prints.sort(), ['primeira-tela-360.png', 'primeira-tela-pc.png', 'primeira-tela.png', 'print-1440.png', 'print-390.png']);
  assert.equal(itens.length, 10);
  assert.equal(fechou, 2);
});

test('porta, recibo e conferência com Playwright simulado — a correção é testada pelo caminho salvo', async t => {
  const { pasta, arquivo } = pagina('<button>Detalhes</button>');
  let corrigido = false, removido = false, cliques = 0, fechou = 0, chamados = 0;
  const eventos: any[] = [];
  const navegador = {
    newBrowserCDPSession: () => ({ send: () => ({ processInfo: [] }) }), close: async () => { fechou++; },
    newContext() {
      let estado = 'início';
      const clicar = () => { cliques++; if (corrigido) estado = 'aberto'; };
      const item = { id: '#botao', rotulo: 'Detalhes', tipo: 'button', risco: '', opcoes: [] };
      const page = { on() {}, setDefaultTimeout() {}, setDefaultNavigationTimeout() {}, screenshot: async () => Buffer.from('foto'),
        goto() {}, waitForTimeout() {}, goBack() {}, reload() {}, evaluate: () => ({ texto: 'Detalhes', estado, itens: removido ? [] : [item], cortes: [] }),
        locator: () => ({ click: clicar, press: clicar, dblclick: clicar, count: () => 0, evaluate: () => true, scrollIntoViewIfNeeded() {} }) };
      return { route() {}, routeWebSocket() {}, addInitScript() {}, newPage: () => page, close: async () => {} };
    },
  };
  t.mock.method(chromium, 'launch', async () => navegador);
  const arquivos = new Arquivos(pasta, () => pasta);
  const porta = new PortaDeFerramentas({ arquivos, base: () => 'local', conectores: { listar: () => [] }, eventos: { emitir(e: unknown) { eventos.push(e); } },
    perguntar: async () => { chamados++; return JSON.stringify(perfis.map(p => ({ perfil: p.nome, frase: 'Detalhes', duvida: '' }))); },
  } as unknown as OpcoesDaPorta);
  const bot = carregarBots('bots').bots.get('design')!;
  const s = (await porta.abrir(bot, 'teste', { partePagina: true }))!;
  t.after(() => s.fechar());
  const usar = async (arquivo: string) => (await porta.atender(s.token, { id: 1, method: 'tools/call', params: { name: 'testar_clientes', arguments: { arquivo } } }) as any).result;
  assert.equal((await usar('https://fora.example/')).isError, true);
  const result = await usar('index.html');
  assert.ok(result.structuredContent?.achados > 0, JSON.stringify(result));
  const codex = lerJsonCodex(JSON.stringify({ type: 'item.completed', item: { type: 'mcp_tool_call', server: 'night', tool: 'testar_clientes', result } }));
  const claude = lerStreamClaude([{ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'a', name: 'mcp__night__testar_clientes', input: {} }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'a', content: result.content }] } }].map(x => JSON.stringify(x)).join('\n'));
  for (const transcricao of [codex, claude]) {
    transcricao.resultado = 'Status: pronto\nResultado: página\nProva: tudo passou';
    assert.equal(conferirPorRegras({ transcricao, bot, skills: [], pedido: '', falhou: false }).veredito, 'perguntar');
  }
  const antes = cliques;
  corrigido = true;
  const b = (await usar('index.html')).structuredContent;
  assert.equal(b.passou, true);
  assert.equal(b.repetidos, result.structuredContent.achados);
  assert.equal(cliques, antes * 2 + b.repetidos);
  assert.deepEqual([chamados, fechou], [2, 2]);
  const conferir = () => regrasDuras(bot, pasta, { ...codex, arquivosEscritos: ['app.js'], resultado: '' },
    { veredito: 'pronto', falta: [], semProva: false, por: 'teste', skillIgnorada: null }, 0);
  await new Promise(ok => setTimeout(ok, 20));
  writeFileSync(join(pasta, 'app.js'), 'void 0');
  assert.match(conferir().falta.join(' '), /testar_clientes/);
  await usar('index.html');
  assert.doesNotMatch(conferir().falta.join(' '), /testar_clientes/);
  const parcial = await testarClientes({ arquivo, perguntar: async () => JSON.stringify([
    { perfil: 'com pressa', frase: 'Detalhes', duvida: 'Detalhes de quê?' },
    { perfil: 'desconfiado', frase: 'Inventada', duvida: 'Sem prova' },
  ]) });
  assert.equal(parcial.leituras.length, 1);
  assert.equal(parcial.passou, false, 'leitura incompleta não comprova');
  assert.match(parcial.aviso, /incompleta/);
  assert.equal(parcial.achados.length, 1);
  assert.match(parcial.achados[0]!.motivo, /Detalhes de quê/);
  assert.ok(relatorioDosClientes(arquivo, parcial.achados[0]!.print));
  assert.throws(() => relatorioDosClientes(arquivo, '../index.html'));
  removido = true;
  const semBotao = await testarClientes({ arquivo });
  assert.equal(semBotao.achados.length, 0);
  assert.ok(semBotao.passou && semBotao.historico.every(a => a.obsoleto || a.leitura));
  const proxima = await testarClientes({ arquivo });
  assert.equal(proxima.repetidos, 0);
  assert.equal(proxima.acoes, perfis.length, 'cada perfil abre só a página atual');
  assert.equal(eventos.at(-1).o, 'clientes');
});

test('o relatório muda sem reconstruir a prévia nem perder a nota em edição', async () => {
  let iframes = 0, relatorios = 0;
  const nota = {};
  const fonte = readFileSync('src/app/tela/arquivos.js', 'utf8').replace(/^import .*$/gm, '').replaceAll('export ', '');
  const abrir = runInNewContext(fonte + '\narquivo', {
    document: { activeElement: nota }, area: () => nota, juntar() {}, trocar() {}, tamanho() {}, quando() {}, acao() {},
    h(tag: string, op: any) {
      if (tag === 'iframe') { iframes++; assert.match(op.sandbox, /allow-scripts allow-forms/); }
      if (op === 'Clientes de teste') relatorios++;
      return {};
    },
    ler: async () => ({ tipo: 'text/html', notas: [], versoes: [], clientes: { achados: [], historico: [], leituras: [] } }),
  });
  const tela = await abrir({}, 'design', 'index.html');
  tela.ouvir({ tipo: 'mudou', o: 'clientes', bot: 'design' });
  await new Promise(ok => setImmediate(ok));
  assert.deepEqual([iframes, relatorios], [1, 2]);
});

test('a página na subpasta alcança os recursos do projeto sem sair da raiz', async () => {
  const { pasta } = pagina('início');
  mkdirSync(join(pasta, 'site', 'oferta nova'), { recursive: true });
  mkdirSync(join(pasta, 'site', 'assets'));
  writeFileSync(join(pasta, 'site', 'assets', 'a.css'), 'body{}');
  writeFileSync(join(pasta, 'site', 'oferta nova', 'index.html'), '<link href="../assets/a.css">');
  const arquivos = new Arquivos(pasta, () => pasta);
  const site = { nome: 'loja', pasta: 'site', bot: 'design', url: 'https://loja.example' };
  let tratar!: (r: any) => Promise<any>, abriu = '';
  const page = { on() {}, setDefaultTimeout() {}, setDefaultNavigationTimeout() {}, screenshot() {}, waitForTimeout() {},
    goto(url: string) { abriu = url; }, evaluate: () => ({ itens: [], cortes: [] }) };
  const ctx = { newPage: () => page, route: (_: string, f: typeof tratar) => tratar = f, routeWebSocket() {}, addInitScript() {}, close: async () => {} };
  for (const alvo of ['oferta nova/index.html', 'site/oferta nova/index.html', site.url + '/oferta%20nova/']) {
    const local = new Arquivos(pasta, () => join(pasta, 'site'));
    const destino = alvo.startsWith('oferta') ? destinoDosClientes('design', alvo, local) : destinoDosClientes('design', alvo, arquivos, [site]);
    await visitar({ newContext: () => ctx } as unknown as Browser, { ...destino, origem: site.url, perfil: perfis[0]!, semente: 3,
      pausa: async () => {}, viu() {}, achou() {} });
    const pedir = (rel: string) => tratar({ request: () => ({ url: () => new URL(rel, abriu).href, method: () => 'GET', resourceType() {}, isNavigationRequest() {} }), fulfill: (v: unknown) => v });
    assert.equal(abriu, site.url + '/oferta%20nova/index.html');
    assert.equal((await pedir('../assets/a.css')).path, arquivos.doBot('design', 'site/assets/a.css'));
    assert.equal((await pedir('/index.html')).status, 404);
    assert.equal((await pedir('/%2e%2e%2findex.html')).status, 404);
  }
});

test('o perfil que erra corrige o campo e registra erro JS, corte e rolagem com o passo exato', async () => {
  const { arquivo } = pagina('teste');
  const entradas: string[] = [];
  let erro!: (e: Error) => void;
  const page = {
    setDefaultTimeout() {}, setDefaultNavigationTimeout() {}, goto() {}, waitForTimeout() {},
    on(nome: string, f: typeof erro) { if (nome === 'pageerror') erro = f; },
    screenshot: async () => Buffer.from('tela'),
    evaluate: () => ({ texto: 'Contato', itens: [{ tipo: 'email', rotulo: 'Contato', id: 'email', risco: '' }],
      cortes: entradas.length === 1 ? ['Título'] : [], excesso: entradas.length === 1 ? 20 : 0 }),
    locator: () => ({ scrollIntoViewIfNeeded() {}, fill(v: string) { entradas.push(v); if (v === 'x@') erro(Error('inválido')); } }),
  };
  const ctx = { newPage: () => page, route() {}, routeWebSocket() {}, addInitScript() {}, close: async () => {} };
  const provas = new Map<string, Prova>();
  await visitar({ newContext: () => ctx } as unknown as Browser, {
    arquivo, perfil: perfis.find(p => p.nome === 'digita errado')!, origem: 'https://peca.invalid', semente: 19,
    pausa: async () => {}, viu() {}, achou: (m, p) => provas.set(m, p),
  });
  assert.deepEqual(entradas, ['x@', 'teste@example.invalid']);
  assert.deepEqual([...provas.keys()], ['JavaScript — inválido', 'Rolagem lateral de 20 px', 'Texto cortado — Título']);
  for (const p of provas.values()) {
    assert.equal(p.roteiro.at(-1)?.valor, 'x@');
    assert.equal(p.foto.toString(), 'tela');
  }
});

test('Edge real — botão sem efeito reprova com prova; repete os passos na versão nova mesmo trocando a semente', async () => {
  const { arquivo } = pagina('<button id="mais">Detalhes</button>');
  const a = await testarClientes({ arquivo, semente: 73 });
  assert.equal(a.passou, false);
  const f = a.achados[0]!;
  assert.match(f.motivo, /sem efeito/i);
  assert.match(f.passos.join(' '), /1\. .*2\. .*Detalhes/);
  assert.ok(f.perfil && f.semente === 73 && relatorioDosClientes(arquivo, f.print));
  writeFileSync(arquivo, '<button id="mais" onclick="this.textContent=42">Detalhes</button>');
  const b = await testarClientes({ arquivo, semente: 74 });
  assert.equal(b.repetidos, a.achados.length);
  assert.equal(b.passou, true, JSON.stringify(b.achados));
  assert.equal(b.historico.length, a.achados.length);
  assert.ok(existsSync(arquivo));
});

test('Edge real — navegador isolado, pagamento intocado e leitura única com prova literal', async () => {
  const { arquivo } = pagina(`<p>Prazo a combinar</p><button onclick="throw Error('comprou')">Comprar</button>
    <a href="/checkout">Continuar</a><a href="https://pagamento.example/">Assinar</a>
    <button onclick="this.innerText='OK';fetch('/pedido',{method:'POST'});navigator.sendBeacon('https://fora.example/compra','x')">Mostrar</button>
    <img src="https://fora.example/pixel.gif"><script>fetch('https://fora.example/x',{method:'POST'})</script>`);
  let chamadas = 0;
  const r = await testarClientes({ arquivo, perguntar: async p => {
    chamadas++; assert.match(p, /Prazo a combinar/);
    return JSON.stringify(perfis.map(({ nome }, i) => ({ perfil: nome, frase: 'Prazo a combinar', duvida: i ? '' : 'Quando chega?' })));
  } });
  assert.equal(chamadas, 1);
  assert.equal(r.leituras.length, 10);
  assert.equal(r.achados.length, 1, JSON.stringify(r.achados));
  assert.match(r.achados[0]!.motivo, /Quando chega/);
  assert.equal(r.passou, true, 'dúvida de leitor não reprova');
  assert.ok(r.bloqueados >= 40);
  assert.ok(r.paradas >= 20);
});

test('ligação consome o prazo sem abrir o navegador', async () => {
  const { arquivo } = pagina('ok');
  await assert.rejects(testarClientes({ arquivo, emLigacao: () => true, prazoMs: 50 }), /prazo|aborted|timeout/i);
});
