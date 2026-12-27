import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { Cofre } from '../src/casa/cofre.ts';
import { Conectores } from '../src/casa/conectores.ts';
import { OAuthMcp } from '../src/casa/oauth-mcp.ts';
import { Celular } from '../src/casa/celular.ts';
import { tailscaleFalso } from './tailscale-falso.ts';

function pasta(t: TestContext) {
  const dir = mkdtempSync(path.join(tmpdir(), 'darklune-espera-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return dir;
}

function montar(t: TestContext) {
  const dir = pasta(t);
  const c = new Conectores(dir, new Cofre(dir));
  const salvar = (url: string) => c.salvar({ id: 'app', nome: 'App', url, entrada: 'conta' });
  salvar('https://antigo.test/mcp');
  const espera = Promise.withResolvers<never[]>();
  const antigo = { listar: () => espera.promise, chamar: () => espera.promise, fechar() {} };
  let fechou = 0;
  const novo = { listar: async () => [], fechar: () => { fechou++; } };
  const clientes = (c as any).clientes;
  clientes.set('app', antigo);
  const trocar = () => {
    c.tirar('app');
    salvar('https://novo.test/mcp');
    clientes.set('app', novo);
  };
  return { c, espera, trocar, novo, clientes, fechou: () => fechou };
}

test('entrada antiga não inicia OAuth depois de recadastrar o mesmo id', async (t) => {
  const { c, espera, trocar, novo, clientes, fechou } = montar(t);
  const iniciar = t.mock.method(c.oauth, 'comecar', async () => 'invalido');
  const entrada = c.entrar('app', 'https://local.test/volta');
  trocar();
  espera.resolve([]);
  await assert.rejects(entrada, /cancelada/);
  assert.equal(iniciar.mock.callCount(), 0);
  assert.equal(clientes.get('app'), novo);
  assert.equal(fechou(), 0);
});

test('lista antiga não entra no cadastro novo', async (t) => {
  const { c, espera, trocar, novo, clientes } = montar(t);
  const lista = c.ferramentas('app');
  trocar();
  espera.resolve([]);
  await assert.rejects(lista, /encerrada/);
  assert.equal(c.listar()[0]!.ferramentas, null);
  assert.equal(clientes.get('app'), novo);
});

for (const operacao of ['listar', 'chamar']) {
  test(`erro antigo ao ${operacao} preserva o cliente e a lista novos`, async (t) => {
    const { c, espera, trocar, novo, clientes, fechou } = montar(t);
    const pedido = operacao === 'listar' ? c.ferramentas('app') : c.chamar('app', 'ler', {});
    trocar();
    await c.ferramentas('app');
    espera.reject(new Error('erro antigo'));
    await assert.rejects(pedido, /erro antigo/);
    assert.equal(clientes.get('app'), novo);
    assert.equal(fechou(), 0);
    assert.equal(c.listar()[0]!.ferramentas, 0);
    assert.equal((c as any).erros.has('app'), false);
  });
}

test('chamada antiga bem-sucedida preserva o erro do cliente novo', async (t) => {
  const { c, espera, trocar } = montar(t);
  const pedido = c.chamar('app', 'ler', {});
  trocar();
  (c as any).erros.set('app', 'erro novo');
  espera.resolve([]);
  await pedido;
  assert.equal((c as any).erros.get('app'), 'erro novo');
});

test('troca de código antiga não sobrescreve o login mais recente', async (t) => {
  const oauth = new OAuthMcp(new Cofre(pasta(t)));
  const antigo = Promise.withResolvers<Response>();
  const trocando = Promise.withResolvers<void>();
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/registrar')) return Response.json({ client_id: 'teste' });
    if (url.endsWith('/token')) {
      if (new URLSearchParams(String(init?.body)).get('code') === 'antigo') {
        trocando.resolve();
        return antigo.promise;
      }
      return Response.json({ access_token: 'novo' });
    }
    return Response.json({
      authorization_endpoint: 'https://app.test/entrar',
      token_endpoint: 'https://app.test/token',
      registration_endpoint: 'https://app.test/registrar',
    });
  });
  const iniciar = async () => new URL(await oauth.comecar('app', 'https://app.test/mcp', 'https://local.test/volta')).searchParams.get('state')!;
  const primeira = oauth.terminar(await iniciar(), 'antigo');
  await trocando.promise;
  await oauth.terminar(await iniciar(), 'novo');
  antigo.resolve(Response.json({ access_token: 'antigo' }));
  await assert.rejects(primeira, /encerrada/);
  assert.equal(await oauth.acesso('app'), 'novo');
});

test('ligar duas vezes, ou desligar e religar logo, termina ligado', async (t) => {
  let abertos = 0;
  const subir = async () => { if (abertos) throw new Error('porta ocupada'); abertos++; return { numero: 39182, fechar: async () => { abertos--; } }; };
  const celular = new Celular(pasta(t), subir, tailscaleFalso().tailscale);
  await Promise.all([celular.ligar(true), celular.ligar(true)]);
  assert.equal(abertos, 1); assert.ok(celular.entrada());
  await celular.ligar(false); await celular.ligar(true);
  assert.equal(abertos, 1); assert.ok(celular.entrada()); assert.equal(celular.estado().erro, null);
  await celular.fechar();
});

test('desligar durante a abertura fecha o servidor que acaba de subir', async (t) => {
  const espera = Promise.withResolvers<{ numero: number; fechar: () => Promise<void> }>();
  const subindo = Promise.withResolvers<void>();
  let fechou = 0;
  const celular = new Celular(pasta(t), () => { subindo.resolve(); return espera.promise; }, tailscaleFalso().tailscale);
  const abertura = celular.ligar(true);
  await subindo.promise;
  const fim = celular.ligar(false);
  espera.resolve({ numero: 39183, fechar: async () => { fechou++; } });
  await Promise.all([abertura, fim]);
  assert.equal(fechou, 1);
  assert.equal(celular.entrada(), null);
  assert.equal(celular.estado().ligado, false);
});
