import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { Celular, type Tailscale } from '../src/casa/celular.ts';
import { qr } from '../src/casa/qr.ts';
import { fim, montarCasa } from './casa-ajuda.ts';
import { conectado, fora, host, tailscaleFalso } from './tailscale-falso.ts';

test('código QR: o mesmo desenho que um leitor de verdade já leu', () => {
  assert.equal(createHash('sha256').update(JSON.stringify(qr('http://100.64.0.1:4517/entrar?convite=abc'))).digest('hex'), 'c77cbd7d289b0cf13475df9f1671aab987af72afe556075b0c194b03fc433b1c');
  assert.equal(qr('x'.repeat(200)).length, 57); assert.throws(() => qr('x'.repeat(300)), /longo/);
});

function celular(cli: Tailscale) {
  return new Celular(mkdtempSync(join(tmpdir(), 'celular-')), async () => ({ numero: 38001, fechar: async () => {} }), cli);
}

test('o celular mostra a conta da voz e orienta a entrar pelo computador', () => {
  const js = readFileSync('src/app/tela/ajustes.js', 'utf8');
  const trecho = js.slice(js.indexOf('function vozesDoTime('), js.indexOf('const emDisco'));
  const tela = (local: boolean, direta = false) => JSON.stringify(runInNewContext(trecho + '; vozesDoTime(x)', {
    x: { local, direta, bots: [], vozes: [] }, h: (...a: unknown[]) => a, marca() {}, liga: () => ({}),
    acao: (_: string, nome: string) => nome,
  }));
  assert.doesNotMatch(tela(false), /Entrar com o ChatGPT/);
  assert.match(tela(false), /computador/);
  assert.match(tela(false, true), /Voz direta ligada/);
  assert.match(tela(true), /Entrar com o ChatGPT/);
});

test('Ajustes oferece a ação certa e permite testar de novo sem desligar', async () => {
  const tela = readFileSync(new URL('../src/app/tela/ajustes.js', import.meta.url), 'utf8');
  const trecho = tela.slice(tela.indexOf('function noCelular('), tela.indexOf('function pessoas('));
  for (const [erro, texto] of [['instalar', 'https://tailscale.com/download'], ['entrar', 'mesma conta'],
    ['https', 'https://console.tailscale.com/admin/dns'], [null, '5 minutos']] as const) {
    let tentar: (() => Promise<void>) | undefined;
    let ligou = false;
    const itens = runInNewContext(trecho + '; noCelular(c, pinta)', {
      c: { erro, ligado: true, endereco: erro ? null : fora, aparelhos: [] },
      h: (...args: unknown[]) => args, desenho() {}, pinta() {},
      acao(_classe: string, nome: string, fn: () => Promise<void>) { if (nome === 'Tentar de novo') tentar = fn; },
      fazer(acao: string, dados: { sim: boolean }) { ligou = acao === 'celular-ligar' && dados.sim; },
    });
    assert.ok(JSON.stringify(itens).includes(texto));
    assert.ok(tentar);
    await tentar();
    assert.ok(ligou);
  }
});

test('instalação, login, DNS e certificado têm diagnósticos distintos e não ligam o Serve', async () => {
  const f = tailscaleFalso();
  const ausente = celular(f.cli + '.ausente');
  await ausente.ligar(true);
  assert.equal(ausente.estado().erro, 'instalar');
  const c = celular(f.tailscale);
  for (const [estado, erro] of [
    [{ BackendState: 'NeedsLogin' }, 'entrar'],
    [{ ...conectado, CurrentTailnet: { MagicDNSEnabled: false } }, 'https'],
    [{ ...conectado, CertDomains: [] }, 'https'],
    [{ ...conectado, CertDomains: ['outro.rede.ts.net'] }, 'https'],
  ] as const) {
    f.escrever('status', estado);
    await c.ligar(true);
    assert.equal(c.estado().erro, erro);
    assert.equal(c.estado().abrir, null);
  }
  assert.deepEqual(f.ler('log'), Array(4).fill(['status', '--json']));
  f.escrever('status', conectado);
  f.escrever('serve', { ignorar: true });
  await c.ligar(true);
  assert.equal(c.estado().erro, 'serve', 'saída zero sem o proxy não é sucesso');
  await c.fechar();
});

test('não ocupa nem desliga a regra de outro serviço, inclusive se trocada depois', async () => {
  const f = tailscaleFalso();
  const c = celular(f.tailscale);
  const alheia = { Web: { [host + ':443']: { Handlers: { '/': { Proxy: 'http://127.0.0.1:380010' } } } } };
  for (const s of [alheia, { TCP: { 443: { TCPForward: 'localhost:80' } } }, { AllowFunnel: { [host + ':443']: true } }, { Foreground: { outro: alheia } }]) {
    f.escrever('serve', s);
    await c.ligar(true);
    assert.equal(c.estado().erro, 'ocupado');
    await c.ligar(false);
    assert.deepEqual(f.ler('serve'), s);
  }
  f.escrever('serve', {});
  await c.ligar(true);
  assert.equal(c.estado().endereco, fora);
  f.escrever('serve', alheia);
  await c.ligar(false);
  assert.deepEqual(f.ler('serve'), alheia);
  assert.deepEqual(f.ler('log').filter((args: string[]) => !args.includes('status')), [['serve', '--bg', '--https=443', 'http://127.0.0.1:38001']]);
});

test('Serve de 127.0.0.1 exige HTTPS e sessão, nunca libera ações locais e revoga só o aparelho escolhido', async t => {
  const f = tailscaleFalso();
  const { pede } = f;
  const c = await montarCasa(() => fim('oi do computador'), undefined, {}, { tailscale: f.tailscale });
  t.after(() => c.fechar());
  assert.equal((await c.ler('celular')).abrir, null);
  const outra = { TCP: { 8443: { HTTPS: true } }, Web: { [host + ':8443']: { Handlers: { '/': { Proxy: 'http://127.0.0.1:3000' } } } } };
  f.escrever('serve', outra);
  const e = await c.fazer('celular-ligar', { sim: true });
  assert.equal(e.endereco, fora);
  assert.notEqual(f.alvo(), c.base);
  assert.equal(new URL(f.alvo()).hostname, '127.0.0.1');
  assert.equal((await c.ler('celular')).abrir, e.abrir);
  assert.deepEqual(e.desenho, qr(e.abrir).map(l => l.map(Number).join('')));
  const codigo = new URL(e.abrir).hash.slice(1);
  assert.ok(codigo && codigo.length <= 24);
  const html = await (await pede(e.abrir)).text();
  assert.ok(!html.includes(codigo));
  const form = { elements: { codigo: { value: '' } }, submit() { enviado = this.elements.codigo.value; } };
  let enviado = '';
  runInNewContext(/<script[^>]*>([\s\S]+?)<\/script>/.exec(html)![1]!, {
    document: { forms: [form] }, location: new URL(e.abrir), history: { replaceState() {} },
  });
  assert.equal(enviado, codigo);
  assert.equal((await pede('/painel')).status, 302);
  for (const p of ['/api/estado', '/api/casa/eventos', '/api/casa/resumo', '/mcp']) assert.equal((await pede(p)).status, 401, p);
  const entrar = (d: Record<string, string>, origin = fora) => pede('/entrar', { method: 'POST', headers: { origin, 'user-agent': 'Teste (Android)' }, body: new URLSearchParams(d) });
  assert.equal((await entrar({ codigo }, c.base)).status, 403);
  assert.equal((await pede('/entrar', { method: 'POST', body: new URLSearchParams({ codigo }) })).status, 403);
  const dupla = await Promise.all([entrar({ codigo }), entrar({ codigo })]);
  assert.deepEqual(dupla.map(r => r.status).sort(), [303, 401]);
  const r = dupla.find(x => x.status === 303)!;
  assert.match(r.headers.get('set-cookie')!, /HttpOnly; SameSite=Strict.*Secure/);
  const cookie = r.headers.get('set-cookie')!.split(';')[0]!;
  const pagina = await (await pede('/painel', { headers: { cookie } })).text();
  const token = /night-token" content="([0-9a-f]+)"/.exec(pagina)![1]!;
  assert.match(pagina, /night-sair" content="1"/);
  const headers = { cookie, origin: fora, 'x-night': token, 'content-type': 'application/json', 'x-forwarded-for': '127.0.0.1', 'x-forwarded-host': 'localhost' };
  const faz = (acao: string, d = {}) => pede('/api/casa/' + acao, { method: 'POST', headers, body: JSON.stringify(d) });
  for (const p of ['/mcp-bot', '/chrome']) assert.equal((await pede(p, { method: 'POST', headers: { cookie }, body: '{}' })).status, 403, p);
  for (const p of ['/painel', '/sw.js', '/api/ola', '/api/casa/eventos']) {
    for (const falso of [{ host: new URL(c.base).host }, { host: host + ':8443' }, { host: 'outro.rede.ts.net' }, { origin: c.base }, { origin: 'http://' + host }] as Record<string, string>[]) {
      assert.equal((await pede(p, { headers: { ...headers, ...falso } })).status, 403, p);
    }
  }
  for (const acao of ['chrome-olhar', 'conta-entrar', 'voz-entrar', 'celular-senha', 'celular-ligar', 'celular-tirar']) assert.equal((await faz(acao, { confirmou: true })).status, 403, acao);
  assert.equal(await (await pede('/api/casa/celular', { headers })).json(), null);
  assert.equal((await pede('/sw.js', { headers })).status, 200);
  const voz = await pede('/api/voz/eventos', { method: 'POST', headers, body: JSON.stringify({ token }) });
  assert.equal(voz.status, 200);
  assert.equal((await voz.json() as { ativa: boolean }).ativa, false);
  assert.equal((await faz('enviar', { canal: 'bot:chefe', texto: 'oi do celular' })).status, 200);
  await c.ate(async () => (await c.ler('mensagens', { canal: 'bot:chefe' })).mensagens.some((m: any) => m.texto === 'oi do computador'));
  const aparelho = (await c.ler('celular')).aparelhos[0];
  assert.equal(aparelho.nome, 'Android');
  const convite = new URL((await c.fazer('celular-senha')).link).searchParams.get('convite')!;
  const senha = 'uma senha boa';
  assert.equal((await entrar({ convite, senha, repete: senha })).status, 303);
  assert.equal((await entrar({ convite, senha, repete: senha })).status, 401);
  const outro = (await entrar({ senha })).headers.get('set-cookie')!.split(';')[0]!;
  assert.equal((await c.post('celular-senha', {})).status, 403, 'trocar a senha exige confirmação');
  const novo = new URL((await c.ler('celular')).abrir).hash.slice(1);
  assert.equal((await entrar({ codigo: novo })).status, 303, 'QR também funciona com senha cadastrada');
  const fluxo = await pede('/api/casa/eventos', { headers });
  assert.match(fluxo.headers.get('content-type')!, /event-stream/);
  const inscricao = { endpoint: 'https://push.apple.com/falso', keys: { auth: Buffer.alloc(16).toString('base64url'), p256dh: Buffer.alloc(65).toString('base64url') } };
  assert.equal((await faz('push-ligar', { inscricao })).status, 200);
  assert.equal((await c.casa.store.aparelhos())[0]!.inscricao.aparelho, aparelho.id);
  await c.fazer('celular-tirar', { id: aparelho.id });
  assert.match(await fluxo.text(), /: oi/);
  const envio = t.mock.method(globalThis, 'fetch', async () => new Response());
  try {
    await c.casa.avisar({ tipo: 'teste', titulo: 'teste' });
    assert.equal(envio.mock.callCount(), 0);
    assert.equal((await c.casa.store.aparelhos()).length, 0);
  } finally { envio.mock.restore(); }
  assert.equal((await pede('/api/casa/resumo', { headers })).status, 401);
  const resumo = () => pede('/api/casa/resumo', { headers: { cookie: outro } });
  assert.equal((await resumo()).status, 200);
  await c.fazer('celular-senha', { confirmou: true });
  assert.equal((await resumo()).status, 401);
  const alvo = f.alvo();
  await c.fazer('celular-ligar', { sim: false });
  assert.deepEqual(f.ler('serve'), outra);
  await assert.rejects(fetch(alvo + '/painel'));
  assert.equal((await fetch(c.base + '/painel')).status, 200);
});
