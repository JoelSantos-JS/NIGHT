import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { cookieDaSessao, enderecoDoServidor, Porta, sessaoDoCookie } from '../src/app/porta.ts';
import { startNightServer, type ServerDeps } from '../src/app/server.ts';
import { rotasDoLider } from '../src/casa/http.ts';

test('QR entra uma vez, vence em cinco minutos e cada aparelho pode sair sozinho', () => {
  let agora = Date.now();
  const pasta = mkdtempSync(join(tmpdir(), 'porta-qr-'));
  try {
    const porta = new Porta(join(pasta, 'dono.json'), () => agora);
    const vencido = porta.codigo();
    agora += 300_000;
    assert.equal(porta.parear(vencido, 'A'), null);
    const codigo = porta.codigo();
    agora += 299_999;
    const a = porta.parear(codigo, 'A')!;
    assert.ok(porta.sessaoVale(a));
    assert.equal(porta.parear(codigo, 'B'), null);
    const b = porta.parear(porta.codigo(), 'B')!;
    const lista = porta.aparelhos();
    assert.equal(lista.length, 2);
    porta.tirarAparelho(lista.find(x => x.nome === 'A')!.id);
    assert.equal(porta.quem(a), null);
    assert.equal(porta.quem(b), 'dono');
    assert.ok(!readFileSync(join(pasta, 'dono.json'), 'utf8').includes(codigo));
  } finally { rmSync(pasta, { recursive: true, force: true }); }
});

const novo = () => join(mkdtempSync(join(tmpdir(), 'night-porta-')), 'dono.json');
const SENHA = 'uma senha comprida';

describe('porta do modo servidor', () => {
  test('dono nasce uma vez, pelo convite; nada em claro no disco', async () => {
    const f = novo(); const p = new Porta(f);
    const c1 = p.convidar()!; const c2 = p.convidar()!;
    assert.equal((await p.criarDono(c1, SENHA)).ok, false, 'o convite de antes não vale');
    assert.equal((await p.criarDono(c2, 'curta')).ok, false);
    const [a, b] = await Promise.all([p.criarDono(c2, SENHA), p.criarDono(c2, 'outra senha grande')]);
    assert.equal([a, b].filter((x) => x.ok).length, 1, 'dois ao mesmo tempo: só um vira dono');
    assert.equal(p.convidar(), null);
    const disco = readFileSync(f, 'utf8');
    for (const s of [SENHA, c2, a.ok ? a.sessao : 'x']) assert.ok(!disco.includes(s));
  });

  test('arquivar o grupo renova o fluxo do convidado sem retirar o convite', async () => {
    const porta = new Porta(novo());
    await porta.criarDono(porta.convidar()!, SENHA);
    const { convite } = porta.convidarPessoa('Visitante', ['a']);
    const r = await porta.aceitar(convite, SENHA);
    assert.ok(r.ok);
    let fechados = 0;
    porta.aoSair(r.sessao, () => fechados++);
    const rotas = rotasDoLider({ entrada: () => ({ porta }), eventos: { emitir() {} },
      store: { canal: async () => ({ id: 'a', tipo: 'grupo', arquivado: false }), mudarCanal() {} },
    } as unknown as Parameters<typeof rotasDoLider>[0]);
    await rotas.fazer('grupo-mudar', { id: 'a', arquivado: true });
    assert.equal(fechados, 1);
    assert.deepEqual(porta.pessoas()[0]?.canais, ['a']);
  });

  test('tirar o acesso ao grupo encerra o fluxo de eventos aberto do convidado', async () => {
    const p = new Porta(novo());
    const dono = await p.criarDono(p.convidar()!, SENHA);
    const { convite, pessoa } = p.convidarPessoa('Visitante', ['a', 'b']);
    const r = await p.aceitar(convite, SENHA);
    assert.ok(dono.ok && r.ok);
    const fechados: string[] = [];
    p.aoSair(dono.sessao, () => fechados.push('dono'));
    p.aoSair(r.sessao, () => fechados.push('visitante'));
    p.mudarPessoa(pessoa.id, ['b']);
    assert.deepEqual(fechados, ['visitante']);
  });

  test('senha errada demora cada vez mais; certa entra; sessão vence e sai', async () => {
    let t = Date.now(); const p = new Porta(novo(), () => t);
    await p.criarDono(p.convidar()!, SENHA);
    for (let i = 0; i < 5; i++) assert.equal((await p.entrar('errada')).ok, false);
    const preso = await p.entrar(SENHA);
    assert.match(preso.ok ? '' : preso.motivo, /Espere 30 segundos/);
    t += 31_000;
    const r = await p.entrar(SENHA); assert.ok(r.ok);
    assert.ok(p.sessaoVale(r.sessao));
    assert.equal(p.sessaoVale('x'.repeat(43)), false);
    p.sair(r.sessao); assert.equal(p.sessaoVale(r.sessao), false);
    const r2 = await p.entrar(SENHA); assert.ok(r2.ok);
    t += 31 * 86_400_000; assert.equal(p.sessaoVale(r2.sessao), false);
  });

  test('endereço: https, este PC ou Tailscale; cookie', () => {
    assert.equal(enderecoDoServidor(''), null);
    assert.equal(enderecoDoServidor('https://night.exemplo.com/x')!.origin, 'https://night.exemplo.com');
    assert.equal(enderecoDoServidor('http://100.100.1.2:4517')!.host, '100.100.1.2:4517');
    assert.throws(() => enderecoDoServidor('http://night.exemplo.com'), /https/);
    assert.throws(() => enderecoDoServidor('http://192.168.0.5:4517'), /https/);
    assert.match(cookieDaSessao('a', true), /HttpOnly; SameSite=Strict.*Secure/);
    assert.equal(sessaoDoCookie(`a=1; night_sessao=${'k'.repeat(30)}`), 'k'.repeat(30));
  });

  test('servidor: sem sessão só se vê a entrada; com ela, o painel; MCP pede token', async () => {
    const porta = new Porta(novo()); const convite = porta.convidar()!;
    const deps = { memory: { listPendingApprovals: async () => [], listTasks: async () => [], listJobs: async () => [] }, criarCoordenador: () => ({}) } as unknown as ServerDeps;
    const endereco = new URL('https://night.exemplo.com');
    const s = await startNightServer(deps, { port: 0, publico: { endereco, porta, tokenMcp: 't'.repeat(40) } });
    const http = (method: string, path: string, o: { corpo?: string; h?: Record<string, string>; host?: string } = {}) => new Promise<{ status: number; body: string; h: Record<string, unknown> }>((ok, erro) => {
      const r = request({ host: '127.0.0.1', port: s.port, method, path, headers: { host: o.host ?? endereco.host, ...o.h } }, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => ok({ status: res.statusCode!, body: b, h: res.headers })); });
      r.on('error', erro); r.end(o.corpo);
    });
    try {
      assert.deepEqual(JSON.parse((await http('GET', '/api/ola')).body), { app: 'night', entrar: true });
      assert.equal((await http('GET', '/painel', { host: `127.0.0.1:${s.port}` })).status, 403, 'nem por 127.0.0.1');
      const p = await http('GET', '/painel');
      assert.equal(p.status, 302); assert.equal(p.h.location, '/entrar');
      assert.equal((await http('GET', '/api/estado')).status, 401);
      assert.equal((await http('POST', '/api/pedir', { corpo: '{}', h: { origin: endereco.origin } })).status, 401);
      assert.equal((await http('POST', '/mcp', { corpo: '{}' })).status, 401);
      const init = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
      assert.equal((await http('POST', '/mcp', { corpo: init, h: { authorization: `Bearer ${'t'.repeat(40)}` } })).status, 200);
      assert.match((await http('GET', `/entrar?convite=${convite}`)).body, /Crie a sua senha/);
      assert.equal((await http('GET', '/entrar')).h['referrer-policy'], 'same-origin', 'com no-referrer o navegador manda Origin: null no formulário e ninguém consegue entrar');
      assert.match((await http('GET', '/entrar?convite=%22%3E%3Cscript%3E')).body, /não vale mais/);
      const corpo = new URLSearchParams({ convite, senha: SENHA, repete: SENHA }).toString();
      assert.equal((await http('POST', '/entrar', { corpo })).status, 403, 'sem Origin');
      assert.equal((await http('POST', '/entrar', { corpo, h: { origin: 'https://outro.com' } })).status, 403);
      assert.match((await http('POST', '/entrar', { corpo: new URLSearchParams({ convite, senha: SENHA, repete: 'x' }).toString(), h: { origin: endereco.origin } })).body, /não são iguais/);
      const r = await http('POST', '/entrar', { corpo, h: { origin: endereco.origin } });
      assert.equal(r.status, 303);
      const cookie = (r.h['set-cookie'] as string[])[0]!.split(';')[0]!;
      assert.equal((await http('GET', '/painel', { h: { cookie } })).status, 200);
      await http('POST', '/sair', { h: { cookie, origin: endereco.origin } });
      assert.equal((await http('GET', '/painel', { h: { cookie } })).status, 302);
    } finally { await s.close(); }
  });
});
