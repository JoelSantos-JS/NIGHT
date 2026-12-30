import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { ficha, fim, linha, montarCasa, usou } from './casa-ajuda.ts';

test('primeiro uso guarda as respostas e retoma o mesmo pedido depois de perder a conta', async t => {
  const b = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => b.close());
  let conectada = false, plano = 'free', limite = false, tentativas = 0;
  const pesquisa = Promise.withResolvers<void>();
  const ideia = 'Um guia de revisão do carro para levar à oficina.';
  const c = await montarCasa(async ({ sair }) => {
    if (++tentativas === 1) {
      conectada = false;
      return JSON.stringify({ type: 'result', is_error: true, result: 'Not logged in' });
    }
    if (tentativas === 2) {
      limite = true;
      return JSON.stringify({ type: 'result', is_error: true, result: 'usage limit reached' });
    }
    sair(linha({ type: 'assistant', message: { content: [{ type: 'text', text: ideia }] } }));
    sair(usou('WebSearch', { query: 'guias de revisão do carro' }));
    await pesquisa.promise;
    return fim('Três ideias para a sua oficina');
  }, [ficha('radar'), ficha('produto')]);
  t.after(() => { pesquisa.resolve(); return c.fechar(); });
  const pg = await b.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  pg.setDefaultTimeout(6000);
  await pg.route('**/*', route => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== c.base) return route.abort();
    if (pathname === '/api/casa/contas') return route.fulfill({ json: { contas: [
      { id: 'codex-padrao', ia: 'codex', estado: 'nao-instalado', ligada: true },
      { id: 'claude-padrao', ia: 'claude', estado: conectada ? 'pronto' : 'sem-login', ligada: true, email: 'ana@example.test', plano,
        limiteAte: limite ? new Date(Date.now() + 60000).toISOString() : null },
    ] } });
    return route.continue();
  });
  const botao = (name: string) => pg.getByRole('button', { name, exact: true });
  const conferirLargura = async () => {
    for (const width of [390, 1280]) for (const tema of ['claro', 'escuro']) {
      await pg.setViewportSize({ width, height: 844 });
      await pg.evaluate(t => { document.documentElement.dataset.tema = t; }, tema);
      assert.ok(await pg.locator('.t-comeco').evaluate(el => el.scrollWidth <= el.clientWidth), `${width} px, ${tema}`);
    }
  };
  await pg.goto(c.base + '/painel');
  await pg.locator('.comeco input').fill('Ana');
  assert.equal(await pg.locator('#lado').isVisible(), false);
  await botao('Continuar').click();
  await pg.getByRole('button', { name: 'Instalar' }).waitFor();
  await botao('Voltar').click();
  assert.equal(await pg.locator('.comeco input').inputValue(), 'Ana');
  conectada = true;
  await botao('Continuar').click();
  // Plano que não serve: ela vê o aviso antes de seguir.
  await pg.getByText('Precisa de um plano pago do Claude').waitFor();
  plano = 'pro';
  await botao('Continuar').click();
  await pg.getByText('ana@example.test').first().waitFor();
  const produto = pg.locator('.trilha').first();
  await produto.click();
  const assunto = pg.locator('.comeco input').first();
  await assunto.fill('minha oficina');
  await botao('Voltar').click();
  await produto.click();
  assert.equal(await assunto.inputValue(), 'minha oficina');
  conectada = false;
  await botao('Começar').click();
  await pg.getByText('Precisa entrar').waitFor();
  assert.equal(tentativas, 0);
  conectada = true;
  await botao('Conferir de novo').click();
  assert.equal(await assunto.inputValue(), 'minha oficina');
  await botao('Começar').click();
  await pg.getByText('Seu pedido está guardado.').waitFor();
  await pg.reload();
  await pg.getByText('Seu pedido está guardado.').waitFor();
  assert.equal(await pg.locator('#lado').isVisible(), false);
  conectada = true;
  await botao('Conferir de novo').click();
  await botao('Continuar').click();
  await pg.getByText('O seu plano do Claude chegou no limite por agora.').waitFor();
  assert.equal(await botao('Continuar').count(), 0);
  limite = false;
  await botao('Conferir de novo').click();
  await botao('Continuar').click();
  await pg.getByText(ideia).waitFor();
  await pg.getByText('Procurando ofertas parecidas').waitFor();
  await conferirLargura();
  await pg.reload();
  await pg.getByText(ideia).waitFor();
  assert.equal(await botao('Fazer este passo').count(), 0);
  assert.equal(tentativas, 3);
  // O cartão aparece aqui mesmo: quem está começando não precisa caçar a conversa.
  const sim = c.casa.aprovacoes.pedir({ bot: 'radar', ferramenta: 'criar bot', resumo: 'Criar o bot da oficina', detalhe: '' });
  await pg.getByText('Criar o bot da oficina').waitFor();
  await pg.getByText('O bot precisa do seu sim para continuar.').waitFor();
  await conferirLargura();
  await botao('Aprovar').click();
  assert.equal(await sim, 'sim');
  await pg.getByText('Criar o bot da oficina').waitFor({ state: 'detached' });
  await pg.getByText('Procurando ofertas parecidas').waitFor();
  pesquisa.resolve();
  await pg.getByText('Três ideias para a sua oficina').waitFor();
  await botao('Fazer este passo').waitFor();
  await conferirLargura();
  assert.equal(await pg.getByText(ideia).count(), 0);
  assert.equal(await botao('Pular').count(), 0);
  await botao('Abrir conversa').click();
  await pg.setViewportSize({ width: 1280, height: 800 });
  await pg.locator('#lado .conv').first().waitFor();
  const grupos = (await c.ler('resumo')).canais.filter((x: any) => x.tipo === 'grupo');
  assert.equal(grupos.length, 1);
  const { mensagens } = await c.ler('mensagens', { canal: grupos[0].id });
  assert.equal(mensagens.filter((m: any) => m.autor === 'voce').length, 1);
  assert.equal(mensagens.at(-1).meta.pedido, mensagens[0].id);
  assert.equal(tentativas, 3);
});

test('a tarefa repetida, depois do primeiro exemplo, vira rotina com o que a pessoa escreveu', async t => {
  const b = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => b.close());
  const c = await montarCasa(() => fim('Um exemplo do relatório pronto.'), [ficha('chefe')]);
  t.after(() => c.fechar());
  const pg = await b.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  pg.setDefaultTimeout(8000);
  await pg.route('**/api/casa/contas*', r => r.fulfill({ json: { contas: [{ id: 'claude-padrao', ia: 'claude', estado: 'pronto', ligada: true, plano: 'pro' }] } }));
  const botao = (name: string) => pg.getByRole('button', { name, exact: true });
  await pg.goto(c.base + '/painel');
  await pg.locator('.comeco input').fill('Ana');
  await botao('Continuar').click();
  await pg.getByText('Ter ajuda com uma tarefa repetitiva').click();
  await pg.locator('.comeco input').nth(0).fill('Resumir os pedidos da loja');
  await pg.locator('.comeco input').nth(1).fill('Uma lista por cliente');
  await botao('Começar').click();
  const convite = botao('Receber isso pronto toda semana');
  await convite.waitFor();
  assert.ok(await pg.locator('.t-comeco').evaluate(el => el.scrollWidth <= el.clientWidth));
  await convite.click();
  const janela = pg.getByRole('dialog');
  assert.equal(await janela.locator('textarea').inputValue(), 'Resumir os pedidos da loja\nEntregue: Uma lista por cliente');
  assert.equal(await janela.locator('select').first().inputValue(), 'chefe');
  assert.match(await janela.locator('.rt-previa').innerText(), /^Toda segunda às 8h/);
  if (process.env.FOTO) await pg.screenshot({ path: process.env.FOTO });
  await janela.getByRole('button', { name: 'Salvar e ligar' }).click();
  await convite.waitFor({ state: 'detached' });
  const { rotinas } = await c.ler('rotinas');
  assert.deepEqual(rotinas.map((r: any) => [r.bot, r.situacao]), [['chefe', 'ligada']]);
});
