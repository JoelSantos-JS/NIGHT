import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { chromium } from 'playwright-core';
import { arquivoDaTela, ICONE_NIGHT, paginaDoPainel } from '../src/app/tela.ts';
// @ts-expect-error a tela é JS puro
import { acompanhar, destino, grupos, posicao, relogio } from '../src/app/tela/turno.js';

test('relógio e linha do tempo atravessam a meia-noite e param nas pontas', () => {
  const t = { inicio: '2030-01-01T23:00:00Z', ate: '2030-01-02T03:00:00Z' };
  assert.equal(posicao(t, Date.parse('2030-01-02T00:00:00Z')), .25);
  assert.equal(posicao(t, Date.parse(t.inicio) - 1), 0);
  assert.equal(posicao(t, Date.parse(t.ate) + 1), 1);
  assert.equal(relogio(-1), '00:00:00');
  assert.equal(relogio(3601000), '01:00:01');
});

test('a decisão vem primeiro mesmo com entrega e os títulos não determinam o estado', () => {
  const itens = ['pronto', 'esperando', 'travou', 'faltou tempo', 'fila', 'fazendo'].map(estado => ({ estado, titulo: 'Pronto' }));
  const pergunta = { estado: 'pronto', decisao: 'Qual cor?' };
  const g = grupos([...itens, pergunta]);
  assert.deepEqual(g.decidir, [itens[1], pergunta]);
  assert.deepEqual(g.faltou, itens.slice(2, 4));
  assert.deepEqual(g.prontos, [itens[0]]);
  assert.deepEqual(g.fazendo, [itens[5]]);
  assert.deepEqual(g.fila, [itens[4]]);
  assert.equal(destino({ tarefaId: 'a/b' }), '#/tarefas/a%2Fb');
  assert.equal(destino({ bot: 'arte' }), '#/conversa/bot%3Aarte');
});

const iso = (min: number) => new Date(Date.now() + min * 60000).toISOString();
const item = (id: string, titulo: string, estado = 'fila') => ({
  id, titulo, pronto: titulo, bot: 'arte', minutos: 25, tentativas: 1, estado,
});
const lista = [{ ...item('a', 'Criar capas'), tentativas: 3 }, item('b', 'Revisar a página')];
const pronto = { ...item('c', 'Preparar desenhos', 'pronto'), terminou: iso(-45), resumo: 'Desenhos revisados.',
  arquivos: [{ bot: 'arte', caminho: 'arte/capa #1.png' }] };
const pergunta = { ...item('d', 'Escolher capa', 'esperando'), decisao: 'Qual das capas você prefere?' };
const fazendo = { ...item('e', 'Conferir as cores', 'fazendo'), desde: iso(-5), tarefaId: 't1' };
const faltou = [item('f', 'Comparar tamanhos', 'travou'), item('g', 'Revisar os títulos', 'faltou tempo')];
const marcado = { id: 'n', inicio: iso(30), ate: iso(180), estado: 'marcado', desligar: false, itens: lista };
const andando = { ...marcado, inicio: iso(-90), estado: 'andando', itens: [pronto, fazendo, pergunta, ...lista] };
const fim = { ...andando, estado: 'terminou', relatorio: 'Uma capa para escolher.', itens: [pronto, pergunta, ...faltou] };
const anterior = { ...fim, id: 'antes', inicio: iso(-1440), ate: iso(-1200), relatorio: 'Resumo anterior.' };
type Turno = Omit<typeof marcado, 'itens'> & { itens: (ReturnType<typeof item> & { cartao?: boolean } & Partial<typeof pronto | typeof pergunta | typeof fazendo>)[]; relatorio?: string };

test('perguntas antigas aparecem uma vez e somem assim que o item volta à fila', () => {
  const agora = grupos(lista, [fim, anterior]);
  assert.deepEqual(agora.decidir, [pergunta]);
  const volta = item(pergunta.id, pergunta.titulo);
  const depois = grupos([volta], [fim, anterior]);
  assert.deepEqual(depois.decidir, []);
  assert.deepEqual(depois.fila, [volta]);
});

test('o Início mostra só turnos ativos ou relatórios ainda não abertos', () => {
  const fonte = arquivoDaTela('/tela/inicio.js')!.corpo.toString();
  const cartao = runInNewContext(fonte.slice(fonte.indexOf('const TURNO_LIDO'), fonte.indexOf('const DIAS')) + '\ncartaoDoTurno', {
    localStorage: { getItem: () => fim.id }, icone: String, hora: String, h: (...partes: unknown[]) => partes,
  });
  assert.equal(cartao(null), null);
  assert.equal(cartao(fim), null);
  assert.equal(cartao({ ...marcado, estado: 'parado' }), null);
  for (const t of [marcado, andando, anterior]) assert.ok(JSON.stringify(cartao(t)).includes('#/turno'));
  assert.ok(JSON.stringify(cartao(anterior)).includes('Para você decidir'));
});

test('evento do turno, ação durante leitura e saída da tela', async () => {
  const leituras: string[] = [], telas: string[] = [];
  const antiga = Promise.withResolvers<{ turno: Turno; anteriores: Turno[] }>();
  const api = acompanhar((nome: string) => {
    leituras.push(nome);
    return leituras.length === 1 ? antiga.promise : { turno: fim, anteriores: [anterior] };
  }, (nome: string, dados: object) => {
    assert.equal(nome, 'turno-horario');
    assert.deepEqual(dados, { ate: '07:00' });
    return andando;
  }, (t: Turno) => telas.push(t.estado), assert.fail);
  const inicial = api.atualizar();
  await api.ouvir({ tipo: 'mudou', o: 'tarefas' });
  await api.agir('turno-horario', { ate: '07:00' });
  antiga.resolve({ turno: marcado, anteriores: [] });
  await inicial;
  assert.deepEqual(telas, ['andando']);
  assert.deepEqual(leituras, ['turno']);
  await api.ouvir({ tipo: 'mudou', o: 'turno' });
  const ultima = api.atualizar();
  api.sair();
  await ultima;
  assert.deepEqual(telas, ['andando', 'terminou']);
});

test('evento antes da resposta do botão usa a leitura final e permite repetir uma leitura com erro', async () => {
  const resposta = Promise.withResolvers<Turno>();
  const telas: string[] = [];
  let falhou = false;
  const api = acompanhar(async () => {
    if (falhou) throw Error('Sem conexão');
    return { turno: fim, anteriores: [] };
  }, () => resposta.promise, (t: Turno) => telas.push(t.estado), (e: Error) => telas.push(e.message));
  const parar = api.agir('turno-parar', {});
  await api.ouvir({ tipo: 'mudou', o: 'turno' });
  resposta.resolve({ ...andando, estado: 'parado' });
  await parar;
  falhou = true;
  await api.atualizar();
  falhou = false;
  await api.atualizar();
  assert.deepEqual(telas, ['terminou', 'terminou', 'Sem conexão', 'terminou']);
});

test('painel sem rede, quatro fases nos dois tamanhos e temas, ações e rascunhos', async t => {
  const navegador = await chromium.launch({ channel: 'chrome', headless: true }).catch(e => {
    if (!String(e).includes('not found') && !String(e).includes('spawn EPERM')) throw e;
    t.skip(String(e).includes('spawn EPERM') ? 'Chrome bloqueado (spawn EPERM)' : 'Chrome ausente');
  });
  if (!navegador) return;
  t.after(() => navegador.close());
  const pg = await navegador.newPage({ serviceWorkers: 'block', reducedMotion: 'reduce' });
  pg.setDefaultTimeout(3500);
  const erros: string[] = [];
  pg.on('pageerror', e => erros.push(e.message));
  pg.on('console', m => { if (m.type() === 'error') erros.push(m.text()); });
  let turno: Turno | null = null;
  let idioma = 'pt';
  const posts: { nome: string; dados: Record<string, unknown> }[] = [];
  // O tsx embrulha funções com __name, que não existe dentro da página.
  await pg.addInitScript('globalThis.__name = f => f');
  await pg.addInitScript(() => {
    Object.defineProperty(window, 'EventSource', { value: class {
      constructor() {
        window.addEventListener('mudou-turno', () => this.onmessage({ data: JSON.stringify({ tipo: 'mudou', o: 'turno' }) }));
      }
      onmessage(_: { data: string }) {}
    } });
  });
  await pg.route('**/*', async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    if (path === '/painel') return route.fulfill({ contentType: 'text/html', body: paginaDoPainel('teste') });
    if (path === '/icone.svg') return route.fulfill({ contentType: 'image/svg+xml', body: ICONE_NIGHT });
    const arq = arquivoDaTela(path);
    if (arq) return route.fulfill({ contentType: arq.tipo, body: arq.corpo });
    const nome = path.slice('/api/casa/'.length);
    if (nome === 'resumo') return route.fulfill({ json: {
      bots: [{ nome: 'lider', comanda: true }, { nome: 'arte' }], vivos: [], canais: [], idioma,
    } });
    if (nome === 'inicio') return route.fulfill({ json: { rotinas: [], aprovacoes: [], vivos: [], pendencias: [], problemas: [], avisos: [], tarefas: {} } });
    if (path === '/api/estado') return route.fulfill({ json: { decisoes: [] } });
    if (nome === 'tarefas') return route.fulfill({ json: { tarefas: [], mensagens: [] } });
    if (nome === 'turno') return route.fulfill({ json: { turno, anteriores: [anterior] } });
    if (req.method() === 'POST') {
      const dados = req.postDataJSON();
      posts.push({ nome, dados });
      if (nome === 'turno-marcar') turno = structuredClone(marcado);
      if (turno && nome === 'turno-horario') {
        if (dados.desligar !== undefined) turno.desligar = dados.desligar;
        for (const chave of ['inicio', 'ate'] as const) if (dados[chave]) {
          const [h, m] = dados[chave].split(':').map(Number);
          const instante = new Date(turno[chave]);
          instante.setHours(h, m, 0, 0);
          turno[chave] = instante.toISOString();
        }
      }
      if (turno && nome === 'turno-subir') turno.itens.reverse();
      if (turno && nome === 'turno-tirar') turno.itens = turno.itens.filter(i => i.id !== dados.id);
      if (turno && nome === 'turno-item') {
        if (dados.id) Object.assign(turno.itens.find(i => i.id === dados.id)!, dados);
        else turno.itens.push({ ...dados, estado: 'fila', id: 'novo' });
      }
      if (turno && nome === 'turno-de-novo') turno.itens.find(i => i.id === dados.id)!.estado = 'fila';
      if (turno && nome === 'turno-responder') turno = { ...marcado, id: 'retomada', itens: [item(dados.id, pergunta.titulo)] };
      if (turno && nome === 'turno-parar') turno.estado = 'parado';
      if (nome.startsWith('turno-')) return route.fulfill({ json: turno });
    }
    if (nome === 'mensagens') return route.fulfill({ json: { mensagens: [], canal: { tipo: 'direto', id: 'bot:lider', nome: 'lider', bots: ['lider'] } } });
    if (nome === 'obras') return route.fulfill({ json: { obras: [] } });
    return route.fulfill({ json: {} });
  });
  const abrir = (onde = 'turno') => pg.goto('http://painel.test/painel#/' + onde);
  const mudou = async (valor: Turno | null) => {
    turno = structuredClone(valor);
    await pg.evaluate(() => { window.dispatchEvent(new Event('mudou-turno')); });
  };
  const ver = (s: string) => pg.getByText(s, { exact: true }).first().waitFor();
  const largura = async (fase: string) => {
    if (process.env.FOTOS) await pg.screenshot({ path: `${process.env.FOTOS}/${fase}-${pg.viewportSize()!.width}.png`, fullPage: true });
    await pg.evaluate(() => document.fonts.ready);
    const problemas = await pg.evaluate(() => [...document.querySelectorAll('html, .vista, .palco, .tn-corpo, .tn-frente, article, dialog[open], .janela-corpo, .escreve')]
      .filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 1).map(el => [el.className, el.scrollWidth - el.clientWidth]));
    assert.deepEqual(problemas, [], fase);
    assert.deepEqual(erros, [], fase);
  };
  const botao = (name: string) => pg.getByRole('button', { name, exact: true }).first();
  const campo = (s: string) => pg.getByLabel(s, { exact: true }).first();
  await abrir();
  await ver('Montar à mão');
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    await pg.setViewportSize(viewport);
    for (const tema of ['claro', 'escuro']) {
      await pg.evaluate(tema => { document.documentElement.dataset.tema = tema; }, tema);
      await mudou(null); await ver('Montar à mão');
      await largura(tema + '-vazio');
      await mudou(marcado); await ver('Começa em');
      await largura(tema + '-marcado');
      await mudou(andando); await ver('Tempo restante');
      assert.equal(await pg.locator('.tn-tempo').count(), 1);
      assert.equal(await pg.locator('.tn-frente a').first().getAttribute('href'), '#/tarefas/t1');
      await largura(tema + '-andando');
      await campo('Sua resposta').fill('Capa azul');
      await mudou(fim); await ver('Relatório da manhã');
      assert.equal(await campo('Sua resposta').inputValue(), 'Capa azul');
      assert.equal(await campo('Sua resposta').evaluate(el => el === document.activeElement), true);
      assert.deepEqual(await pg.locator('.tn-corpo h2:visible').allTextContents(), ['Relatório da manhã', 'Para você decidir', 'O que ficou pronto1', 'O que faltou2']);
      assert.equal(await pg.locator('.tn-arquivo').first().getAttribute('href'), '#/arquivo/arte/arte/capa%20%231.png');
      await largura(tema + '-fim');
      await campo('Sua resposta').fill('');
    }
  }
  await campo('Sua resposta').fill('A segunda');
  await mudou({ ...fim, itens: [{ ...pergunta, cartao: true }] });
  await ver('Ver o cartão');
  assert.equal(await pg.getByText('Ver o cartão').getAttribute('href'), '#/inicio');
  assert.equal(await pg.locator('.tn-decisoes textarea').count(), 0);
  await mudou(fim);
  await campo('Sua resposta').waitFor();
  assert.equal(await campo('Sua resposta').inputValue(), 'A segunda');
  await botao('Responder').click();
  await pg.locator('.tn-linha[data-estado=fila]').filter({ hasText: pergunta.titulo }).waitFor();
  await pg.locator('.tn-decisoes article').waitFor({ state: 'detached' });
  assert.deepEqual(posts.at(-1), { nome: 'turno-responder', dados: { id: pergunta.id, resposta: 'A segunda' } });
  await mudou(fim);
  await botao('Tentar de novo').click();
  await pg.locator('.tn-linha[data-estado=fila]').waitFor();
  assert.deepEqual(posts.at(-1), { nome: 'turno-de-novo', dados: { id: 'f' } });
  await pg.locator('.tn-anteriores > summary').click();
  await pg.locator('.tn-anteriores details summary').click();
  await ver('Resumo anterior.');
  await mudou({ ...fim, itens: [{ ...pronto, titulo: 'x'.repeat(500), resumo: 'y'.repeat(500) }] });
  await ver('x'.repeat(500));
  await largura('longo');
  const muitos = ['pagina.html', 'LEIA.md', 'capa.png', 'estudo/a.html', 'estudo/b.html'].map(n => ({ bot: 'arte', caminho: 'turno-1/final/' + n }));
  await mudou({ ...fim, itens: [{ ...pronto, arquivos: muitos }] });
  await ver('Mais 2 arquivos');
  assert.deepEqual(await pg.locator('.tn-linha', { hasText: 'Mais 2 arquivos' }).locator('> .tn-arquivo').allInnerTexts(), ['pagina.html', 'LEIA.md', 'capa.png']);
  await largura('arquivos');

  await mudou(null); await ver('Montar à mão');
  await botao('Montar à mão').click();
  await pg.locator('dialog input[type=time]').last().fill('06:30');
  await campo('Título').fill('Criar capas');
  await pg.locator('dialog summary').click();
  await campo('3 versões').check();
  await largura('editar');
  await botao('Mais um item').click();
  await pg.locator('dialog textarea:visible').last().fill('Revisar a página');
  await botao('Marcar turno').click();
  await ver('Começa em');
  const dados = posts.at(-1)!.dados;
  assert.equal(dados.ate, '06:30');
  assert.equal(Object.hasOwn(dados, 'inicio'), false);
  assert.deepEqual((dados.itens as typeof lista).map(i => i.tentativas), [3, 1]);
  await botao('Mudar horário').click();
  await pg.locator('dialog input[type=time]').first().fill('23:30');
  await pg.locator('dialog input[type=time]').last().fill('06:45');
  await botao('Salvar').click();
  await pg.locator('.tn-horas').filter({ hasText: '06:45' }).waitFor();
  assert.deepEqual(posts.at(-1), { nome: 'turno-horario', dados: { inicio: '23:30', ate: '06:45', desligar: false } });
  await botao('Subir').click();
  await pg.locator('.tn-secao .tn-frente strong').first().filter({ hasText: 'Revisar a página' }).waitFor();
  await botao('Tirar').click();
  await pg.getByText('Revisar a página').waitFor({ state: 'hidden' });
  await botao('Mudar').click();
  await campo('Título').fill('Novas capas');
  await mudou({ ...marcado, itens: [lista[0]!], desligar: true });
  await pg.locator('.tn-ajustes input:checked').waitFor();
  assert.equal(await campo('Título').inputValue(), 'Novas capas');
  await botao('Salvar').click(); await ver('Novas capas');
  await botao('Adicionar item').click();
  await campo('Título').fill('Rever o texto');
  await pg.locator('dialog button.forte').click(); await ver('Rever o texto');
  await Promise.all([pg.waitForResponse(r => r.url().endsWith('/turno-horario')), campo('Desligar o computador no fim').uncheck()]);
  assert.deepEqual(posts.at(-1), { nome: 'turno-horario', dados: { desligar: false } });
  await botao('Parar turno').click(); await ver('Turno parado');
  await abrir('tarefas'); await pg.locator('.t-tarefas a[href="#/turno"]').waitFor();
  await abrir('mais'); await pg.locator('.t-mais a[href="#/turno"]').click();
  await ver('Turno parado');
  turno = { ...fim, id: 'novo' };
  await abrir('inicio'); await pg.locator('.tn-cartao').click();
  await pg.locator('.tn-manha').waitFor();
  await abrir('inicio'); await pg.locator('.pedir textarea').fill('Uma ideia');
  await mudou(marcado); await pg.locator('.tn-cartao').waitFor();
  await mudou({ ...fim, id: 'novo' }); await pg.locator('.tn-cartao').waitFor({ state: 'detached' });
  assert.equal(await pg.locator('.pedir textarea').inputValue(), 'Uma ideia');
  turno = null;
  await abrir(); await ver('Montar à mão');
  await campo('Lista da noite').fill('Página\nCapas');
  await mudou(null);
  await botao('Pedir ao Dr. Lune').click();
  await pg.waitForURL(url => url.hash === '#/conversa/bot%3Alider');
  const pedido = posts.findLast(p => p.nome === 'enviar')!.dados;
  assert.equal(pedido.canal, 'bot:lider');
  assert.ok(String(pedido.texto).endsWith('Página\nCapas'));
  idioma = 'en';
  await pg.evaluate(() => localStorage.setItem('night-idioma', 'en'));
  turno = fim;
  await pg.reload();
  await abrir();
  await ver('Morning report');
  assert.deepEqual(erros, []);
});
