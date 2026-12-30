import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { runInNewContext } from 'node:vm';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { chromium } from 'playwright-core';
import { arquivoDaTela, paginaDoPainel } from '../src/app/tela.ts';
import { rotaDaCasa } from '../src/casa/http.ts';
import type { Casa } from '../src/casa/casa.ts';
import { Principios } from '../src/bots/principios.ts';
import { Decisoes } from '../src/bots/decisoes.ts';
import { Metas } from '../src/bots/metas.ts';

test('tela usa as rotas com token, mostra 12 ativos e as escolhas divergentes', async t => {
  const data = mkdtempSync(join(process.cwd(), '.teste-tela-'));
  t.after(() => rmSync(data, { recursive: true, force: true }));
  const principios = new Principios(data), metas = new Metas(data), decisoes = new Decisoes(data);
  const casa = { principios, metas, decisoes, o: { orquestra: { botsCompletos: () => [] } } } as unknown as Casa;
  async function chamar(rota: string, dados?: object, token = 'teste') {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(dados ?? {}))]),
      { method: dados ? 'POST' : 'GET', headers: { origin: 'http://painel.test', 'x-night': token } });
    let status = 0, body = '';
    const res = { writeHead(n: number) { status = n; }, end(s: string) { body = s; } };
    await rotaDaCasa(casa, req as unknown as IncomingMessage, res as unknown as ServerResponse, new URL('http://painel.test/api/casa/' + rota),
      { local: true, endereco: '', tokenVale: valor => valor === 'teste' });
    if (status !== 200) throw Error(body);
    return JSON.parse(body);
  }
  let tela = '';
  const fonte = arquivoDaTela('/tela/principios.js')!.corpo.toString().replace(/^import .*$/gm, '').replaceAll('export ', '');
  const abrir = runInNewContext(fonte + '\nprincipios', {
    ler: chamar, semTraduzir: (f: Function) => f(), h: (...args: unknown[]) => args, acao() {}, cabeca: String,
    trocar(...args: unknown[]) { tela = JSON.stringify(args); }, quando: String,
  });
  await abrir({}, { canais: [] });
  assert.match(tela, /0\/12/);
  await assert.rejects(chamar('principio-salvar', {}, 'falso'), /token/);
  await chamar('principio-salvar', { frase: 'Prefira testar primeiro.' });
  for (let i = 1; i < 12; i++) await chamar('principio-salvar', { frase: 'Caminho ' + i, motivo: 'Risco', exemplo: 'Cópia', excecao: 'Urgência' });
  await chamar('meta-criar', { indicador: 'Vendas', leitura: 'Pedidos', alvo: 10, prazo: '2030-03-20', atual: 10 });
  decisoes.registrar([{ id: 'abc', assunto: 'Preço', pergunta: 'Quanto?', opcoes: ['10', '20'], resposta: '10', em: '2030' }]);
  await decisoes.provar(principios, async p => {
    const opcoes = JSON.parse(p.split('\n').at(-1)!).situacoes[0].opcoes;
    return JSON.stringify([opcoes.indexOf(p.includes('Prefira testar') ? '20' : '10')]);
  });
  await abrir({}, { canais: [] });
  for (const frase of ['12/12', 'não disse', 'Sem medida ainda', 'Onde ele errou', 'Quanto?', 'Com os princípios 0 de 1, sem eles 1 de 1']) assert.ok(tela.includes(frase), frase);
  await chamar('meta-atualizar', { id: metas.listar()[0]!.id, valor: 0, fonte: 'pedidos.csv' });
  await abrir({}, { canais: [] });
  assert.match(tela, /pedidos.csv/);
  const p = principios.ativos()[0]!;
  await chamar('principio-salvar', { ...p, escolha: 'abc' });
  assert.ok(principios.ativos()[0]!.vistos.includes('abc'));
});

test('painel sem servidor, vazio e com 12 princípios, telefone e computador', async t => {
  const data = mkdtempSync(join(process.cwd(), '.teste-tela-'));
  t.after(() => rmSync(data, { recursive: true, force: true }));
  const principios = new Principios(data), metas = new Metas(data), decisoes = new Decisoes(data);
  const casa = { principios, metas, decisoes, o: { orquestra: { botsCompletos: () => [] } } } as unknown as Casa;
  const navegador = await chromium.launch({ channel: 'chrome', headless: true }).catch(e => {
    if (!/not found|spawn EPERM/.test(String(e))) throw e;
    t.skip('Chrome ausente ou execução bloqueada');
  });
  if (!navegador) return;
  t.after(() => navegador.close());
  const pg = await navegador.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  pg.setDefaultTimeout(5000);
  const erros: string[] = [];
  pg.on('pageerror', e => erros.push(e.message));
  await pg.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), rota = url.pathname;
    if (rota === '/painel') return route.fulfill({ contentType: 'text/html', body: paginaDoPainel('teste') });
    const arquivo = arquivoDaTela(rota);
    if (arquivo) return route.fulfill({ contentType: arquivo.tipo, body: arquivo.corpo });
    if (rota === '/api/casa/resumo') return route.fulfill({ json: { bots: [], canais: [], vivos: [], idioma: 'pt' } });
    if (!rota.startsWith('/api/casa/') || rota.endsWith('/eventos')) return route.abort();
    const entrada = Object.assign(Readable.from([Buffer.from(req.postData() ?? '')]), { method: req.method(), headers: req.headers() });
    let status = 0, body = '';
    const saida = { writeHead(n: number) { status = n; }, end(s: string) { body = s; } };
    await rotaDaCasa(casa, entrada as unknown as IncomingMessage, saida as unknown as ServerResponse, url,
      { local: true, endereco: '', tokenVale: token => token === 'teste' });
    await route.fulfill({ status, body, contentType: 'application/json' });
  });
  await pg.goto('http://painel.test/painel#/principios');
  const largura = async () => {
    await pg.locator('.t-principios h1').waitFor();
    assert.equal(await pg.evaluate(() => [...document.querySelectorAll('html, .vista, .palco, .quadro, dialog[open]')].every(e => e.scrollWidth <= e.clientWidth + 1)), true);
    assert.deepEqual(erros, []);
  };
  await largura();
  await pg.getByText('Escrever princípio').click();
  await largura();
  const valores = ['Prefira um teste curto.', 'Custo menor', 'Piloto da página', 'Medição lenta'];
  for (const [i, v] of valores.entries()) await pg.locator('dialog input, dialog textarea').nth(i).fill(v);
  await pg.getByText('Salvar').click();
  await pg.getByText(valores[0]!).waitFor();
  assert.equal(principios.ativos().length, 1);
  for (let i = 1; i <= 11; i++) principios.salvar({ frase: 'Caminho ' + i + ' ' + 'a'.repeat(140), motivo: 'Seguro', exemplo: 'Projeto', excecao: 'Urgência' });
  metas.criar('', '', { indicador: 'Compras', leitura: 'Pedidos', alvo: 5, prazo: '2030-05-01' });
  await pg.reload();
  await pg.getByText('Sem medida ainda').waitFor();
  assert.equal(await pg.locator('summary').count(), 12);
  await largura();
  await pg.getByText('Registrar medida').click();
  await pg.getByLabel('Valor atual').fill('0');
  await pg.locator('dialog input').last().fill('pedidos.csv');
  await pg.getByText('Salvar').click();
  await pg.getByText(/pedidos.csv/).waitFor();
  assert.equal(metas.listar()[0]!.atual?.valor, 0);
  await pg.setViewportSize({ width: 1280, height: 800 });
  await largura();
});
