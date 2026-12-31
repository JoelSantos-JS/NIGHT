import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { chromium } from 'playwright-core';
import { arquivoDaTela, paginaDoPainel, ICONE_NIGHT } from '../src/app/tela.ts';
import { Arquivos } from '../src/casa/arquivos.ts';
import type { Casa } from '../src/casa/casa.ts';
import { rotaDaCasa, rotaDeFora } from '../src/casa/http.ts';
import { binFfmpeg } from '../src/transcricao/midia.ts';
import { acharNavegador } from '../src/casa/navegador.ts';

test('a prévia espera entrar na vista, inclusive antes de consultar o endereço da mostra', async () => {
  const js = arquivoDaTela('/tela/nucleo.js')!.corpo.toString();
  let avisar!: (entradas: unknown[]) => void;
  class Observador {
    constructor(fn: typeof avisar) { avisar = fn; }
    observe() {}
    unobserve() {}
  }
  const h = runInNewContext(js.slice(js.indexOf('let cru'), js.indexOf('const I =')).replaceAll('export ', '') + '\nh', {
    Node: class {}, traduzir: String, devicePixelRatio: 2, IntersectionObserver: Observador,
    document: { createElement: () => ({ isConnected: true, setAttribute(k: string, v: unknown) { Object.assign(this, { [k]: v }); } }) },
  });
  let consultas = 0;
  const img = h('img', { width: 280, height: 210, miniatura: true, src: async () => { consultas++; return '/peca/teste/estudio/print.jpg'; } });
  img.clientWidth = 280;
  const capa = h('img', { width: 300, height: 390, miniatura: true, src: '/api/casa/garimpo-foto?id=capa' });
  capa.clientWidth = 170;
  const entrada = (target: unknown, fracao: number) => ({ target, isIntersecting: fracao > 0, intersectionRatio: fracao });
  avisar([entrada(img, 0), entrada(capa, 1)]);
  assert.equal(img.src, undefined);
  assert.equal(consultas, 0);
  assert.equal(capa.src, '/api/casa/garimpo-foto?id=capa&largura=480');
  avisar([entrada(img, 0.5)]);
  await new Promise(ok => setImmediate(ok));
  assert.equal(consultas, 1);
  avisar([entrada(img, 0)]);
  assert.equal(img.src, undefined);
  avisar([entrada(img, 1)]);
  assert.equal(img.src, '/peca/teste/estudio/print.jpg?largura=640');
  assert.equal(img.loading, 'lazy');
  assert.equal(img.decoding, 'async');
});

test('painel local a 390 × 844, densidade 2, sem rolar e sem cache do cliente', async t => {
  const executablePath = acharNavegador();
  if (!executablePath) return t.skip('Chrome ou Edge ausente');
  const nav = await chromium.launch({ executablePath, headless: true }).catch(e => {
    if (!String(e).includes('spawn EPERM')) throw e;
    t.skip('O ambiente bloqueou o navegador');
  });
  if (!nav) return;
  t.after(() => nav.close());
  const data = mkdtempSync(join(process.cwd(), '.teste-imagens-'));
  t.after(() => rmSync(data, { recursive: true, force: true }));
  const exemplo = join(data, 'exemplo.jpg');
  execFileSync(binFfmpeg(), ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1920x1280', '-frames:v', '1', '-q:v', '2', '-threads', '1', exemplo],
    { windowsHide: true, stdio: 'inherit', timeout: 10000 });
  const jpg = readFileSync(exemplo);
  const arquivos = new Arquivos(data, () => data);
  const casa = { arquivos, o: { data }, pecaVale: (s: string) => s === 'teste', garimpo: { foto: () => jpg } } as unknown as Casa;
  const canal = { id: 'amostra', nome: 'estudio', tipo: 'direto', bots: ['estudio'], novas: 0 };
  const em = '2026-01-01T12:00:00Z';
  const mensagens = Array.from({ length: 8 }, (_, i) => {
    const caminho = 'print-' + i + '.jpg';
    writeFileSync(join(data, caminho), jpg);
    return { autor: 'estudio', texto: '', reacoes: [], criadoEm: em, mudouEm: em, seq: i + 1, id: String(i), estado: 'feita',
      anexos: [arquivos.guardarAnexo('anexo-' + i + '.jpg', jpg)],
      meta: { mostras: [{ bot: 'estudio', print: true, arquivos: [caminho] }] } };
  });
  const ofertas = Array.from({ length: 20 }, (_, i) => ({ chave: String(i), nome: 'Exemplo ' + i, nota: 8, lista: 'principal',
    serve: true, paises: ['BR'], planos: [], conta: [], gosto: 8, foto: '/api/casa/garimpo-foto?id=' + String(i).padStart(64, '0') }));
  const arquivo = { bot: 'estudio', caminho: 'print-0.jpg', tipo: 'image/jpeg', bytes: jpg.length, mudouEm: em };
  const dados: Record<string, unknown> = {
    resumo: { bots: [{ nome: 'estudio', titulo: 'Arte' }], canais: [canal], vivos: [], idioma: 'pt' },
    inicio: { avisos: [], aprovacoes: [], tarefas: {}, pendencias: [], problemas: [], rotinas: [], vivos: [] },
    comeco: {}, estado: { decisoes: [] }, tarefas: { tarefas: [], mensagens: [] }, avisos: [], 'bots-guardados': [],
    mensagens: { canal, mensagens, vivos: [], cursos: [], fios: {} },
    arquivos: { arquivos: [arquivo], notas: {}, links: [] },
    garimpo: { ofertas, anuncios: 20, palavras: [], paises: [['BR', 'Brasil']], perguntas: [], pronto: true, andamento: { fase: 'novo' } },
  };
  // Para medir a revisão anterior no mesmo servidor, indique seu hash em NIGHT_TELA_ANTES.
  const base = process.env.NIGHT_TELA_ANTES;
  const antes = new Map<string, Buffer>();
  if (base) {
    assert.match(base, /^[0-9a-f]{7,40}$/);
    for (const f of ['nucleo.js', 'conversa.js', 'estilo.css', 'garimpo.js', 'garimpo-cartao.js', 'ferramentas.js']) {
      const rota = '/tela/' + f;
      antes.set(rota, execFileSync('git', ['show', base + ':src/app' + rota], { windowsHide: true }));
    }
  }
  let anterior = false;
  const servidor = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://127.0.0.1');
    const rota = url.pathname, nome = rota.split('/').at(-1)!;
    const tela = arquivoDaTela(rota);
    if (rota === '/painel') res.end(paginaDoPainel('teste'));
    else if (tela) res.writeHead(200, { 'Content-Type': tela.tipo }).end(anterior ? antes.get(rota) ?? tela.corpo : tela.corpo);
    else if (rota === '/icone.svg') res.writeHead(200, { 'Content-Type': 'image/svg+xml' }).end(ICONE_NIGHT);
    else if (nome === 'arquivo') res.end(JSON.stringify({ ...arquivo, url: '/peca/teste/estudio/' + url.searchParams.get('caminho'), notas: [], versoes: [] }));
    else if (Object.hasOwn(dados, nome)) res.end(JSON.stringify(dados[nome]));
    else if (rota.startsWith('/peca/')) await rotaDeFora(casa, req, res, url, () => '');
    else if (['anexo', 'garimpo-foto'].includes(nome)) await rotaDaCasa(casa, req, res, url, { local: true, endereco: '', tokenVale: () => false });
    else res.writeHead(404).end();
  });
  await new Promise<void>(ok => servidor.listen(0, '127.0.0.1', ok));
  t.after(() => { servidor.close(); servidor.closeAllConnections(); });
  const endereco = servidor.address();
  assert.ok(endereco && typeof endereco === 'object');
  const origem = 'http://127.0.0.1:' + endereco.port;
  for (const [tela, seletor] of [
    ['inicio', '.pedir'], ['conversas', '.lin-conv'], ['tarefas', 'h1'], ['avisos', 'h1'], ['mais', 'h1'],
    ['equipe', '.cartao'], ['arquivos', '.lin-a'], ['arquivo/estudio/print-0.jpg', '.imagem img'],
    ['conversa/amostra', '.mostra img'], ['garimpo', '.oferta-capa img'],
  ] as const) for (anterior of base ? [true, false] : [false]) {
    const p = await nav.newPage({ locale: 'pt-BR', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, serviceWorkers: 'block' });
    await p.route('**/*', r => new URL(r.request().url()).origin === origem ? r.continue() : r.abort());
    const erros: string[] = [];
    p.on('pageerror', e => erros.push(e.message));
    const imagens: Promise<[string, number]>[] = [];
    p.on('response', r => {
      if (r.request().resourceType() !== 'image') return;
      if (!r.ok()) erros.push(String(r.status()) + ' ' + r.url());
      const u = new URL(r.url());
      const nome = u.searchParams.get('arquivo')?.split('/').at(-1) || (u.searchParams.has('id') ? 'capa-' + Number(u.searchParams.get('id')) : u.pathname.split('/').at(-1)!);
      imagens.push(r.body().then(b => [nome, b.length]));
    });
    await p.goto(origem + '/painel#/' + tela);
    await p.locator('.palco ' + seletor).first().waitFor({ timeout: 3500 }).catch(async e => assert.fail(await p.locator('.palco').innerText() + erros + e));
    await p.waitForLoadState('networkidle');
    const lista = await Promise.all(imagens);
    t.diagnostic((anterior ? 'antes ' : 'depois ') + tela + ' ' + lista.length + ' pedidos, ' + lista.reduce((s, [, n]) => s + n, 0) + ' bytes. >100 KB ' + JSON.stringify(lista.filter(([, n]) => n > 100000)));
    assert.deepEqual(erros, []);
    if (!anterior && (tela === 'conversa/amostra' || tela === 'garimpo')) {
      const fotos = p.locator('.palco img');
      assert.ok(lista.some(([, n]) => n > 1000));
      assert.ok(lista.every(([, n]) => n < 100000));
      assert.ok(await fotos.evaluateAll(els => els.some(e => !e.hasAttribute('src'))));
      const distante = tela === 'garimpo' ? fotos.last() : fotos.first();
      await distante.scrollIntoViewIfNeeded();
      await p.waitForFunction(el => !!(el as HTMLImageElement)?.naturalWidth, await distante.elementHandle(), { timeout: 5000 });
      assert.ok((await distante.getAttribute('src'))?.includes('largura='));
    }
    await p.close();
  }
});
