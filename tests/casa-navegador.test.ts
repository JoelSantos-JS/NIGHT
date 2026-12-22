// O navegador do bot num navegador de verdade (Edge no Windows, Chrome ou Chromium no resto). Sem navegador, pula.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { acharNavegador, enderecoInterno, enderecoPermitido, Navegadores } from '../src/casa/navegador.ts';
import { docEmPdf } from '../src/casa/exportar.ts';

test('endereço deste computador e da rede de casa não abre', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.1', '172.20.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']) assert.ok(enderecoInterno(ip), ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '2606:4700::1111']) assert.ok(!enderecoInterno(ip), ip);
  const r = async (h: string) => (h === 'rebind.com' ? ['93.184.216.34', '127.0.0.1'] : ['93.184.216.34']);
  assert.equal(await enderecoPermitido('https://exemplo.com', r), null);
  for (const u of ['http://localhost:4517/painel', 'http://127.1/', 'http://[::1]/', 'http://2130706433/', 'https://rebind.com', 'file:///etc/passwd', 'javascript:alert(1)', 'http://roteador.local']) assert.ok(await enderecoPermitido(u, r), u);
});

describe('navegador de verdade', { skip: acharNavegador() ? false : 'sem navegador neste computador' }, () => {
  let nav: Navegadores; let base = ''; const pedidos: string[] = []; const enviados: string[] = []; let resposta: 'sim' | 'nao' = 'sim';
  const s = createServer((req, res) => { if (req.method === 'POST') { let b = ''; req.on('data', (d) => { b += d; }).on('end', () => { enviados.push(b); res.end('<title>Feito</title>Obrigado'); }); return; } res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(req.url === '/dois' ? '<title>Dois</title><p>Segunda página</p>' : `<title>Loja</title><p>Preço R$ 19</p><a href="/dois">Ver mais</a><form method="post"><label>E-mail <input name="email"></label><input type="password" name="senha" aria-label="Senha"><select name="t" aria-label="Tamanho"><option>P</option><option>G</option></select><button>Entrar</button></form><button onclick="document.title='apagado'">Apagar conta</button><img src="http://127.0.0.1:1/x">`); });
  before(async () => {
    await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok)); base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
    nav = new Navegadores({ pasta: mkdtempSync(join(tmpdir(), 'night-nav-')), aprovar: async (p) => { pedidos.push(p.resumo); return resposta; }, segredo: (b, n) => (b === 'loja' && n === 'Loja' ? { valor: 'abc', site: '127.0.0.1' } : b === 'loja' && n === 'Outra' ? { valor: 'z', site: 'outra.com' } : null), permitido: async (u) => (u.startsWith(base) ? null : 'fora') });
  });
  after(async () => { await nav.fecharTudo(); s.closeAllConnections(); s.close(); });
  const n = (t: string, rot: string) => Number(new RegExp(`\\[(\\d+)\\] [^\\n]*${rot}`).exec(t)![1]);

  test('abre, lê, escreve, escolhe e usa a senha do cofre sem o bot ver; enviar espera o sim', async () => {
    const t = await nav.irPara('loja', base); assert.match(t, /Preço R\$ 19/); assert.match(t, /campo password: Senha/);
    await nav.escrever('loja', n(t, 'E-mail'), 'a@b.c', false); let v = await nav.ver('loja'); await assert.rejects(nav.escrever('loja', n(v, 'Senha'), 'chute', false), /navegador_senha/);
    v = await nav.escrever('loja', n(v, 'Tamanho'), 'G', false); await assert.rejects(nav.senha('loja', n(v, 'Senha'), 'Outra'), /só pode ser usada em outra\.com/); await nav.senha('loja', n(v, 'Senha'), 'Loja'); v = await nav.ver('loja'); assert.doesNotMatch(v, /abc/);
    resposta = 'nao'; await assert.rejects(nav.clicar('loja', n(v, 'Entrar')), /disse não/); assert.equal(enviados.length, 0);
    resposta = 'sim'; assert.match(await nav.clicar('loja', n(v, 'Entrar')), /Obrigado/); assert.equal(enviados[0], 'email=a%40b.c&senha=abc&t=G'); assert.equal(pedidos.length, 2);
  });
  test('link comum passa sem perguntar; botão que apaga pergunta; endereço de fora não abre', async () => {
    pedidos.length = 0; let t = await nav.irPara('loja', base); assert.match(await nav.clicar('loja', n(t, 'Ver mais')), /Segunda página/); assert.equal(pedidos.length, 0); assert.match(await nav.voltar('loja'), /Preço/);
    t = await nav.ver('loja'); await nav.clicar('loja', n(t, 'Apagar conta')); assert.deepEqual(pedidos, ['Clicar em "Apagar conta"']); await assert.rejects(nav.irPara('loja', 'http://127.0.0.1:1/'), /fora/); assert.equal((await nav.foto('loja', false)).subarray(1, 4).toString(), 'PNG');
  });
  test('você assume: o bot espera, você clica, devolve e ele continua', async () => {
    await nav.irPara('loja', base); await assert.rejects(nav.agir('loja', { tipo: 'texto', texto: 'x' }), /assuma/); await nav.assumir('loja', true); assert.ok(nav.estado('loja').assumido); let voltou = false; const bot = nav.ver('loja').then((x) => { voltou = true; return x; });
    await nav.agir('loja', { tipo: 'ir', url: `${base}/dois` }); await new Promise((ok) => setTimeout(ok, 200)); assert.ok(!voltou); await nav.assumir('loja', false); assert.match(await bot, /Segunda página/); assert.equal((await nav.tela('loja'))!.subarray(0, 2).toString('hex'), 'ffd8');
  });
  test('documento vira PDF', async () => { assert.equal((await docEmPdf('Oferta', '# Oi\n\ntexto')).subarray(0, 4).toString(), '%PDF'); });
});
