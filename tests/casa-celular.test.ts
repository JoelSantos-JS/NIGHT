import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { doTailscale } from '../src/casa/celular.ts';
import { qr } from '../src/casa/qr.ts';
import { fim, montarCasa, redes } from './casa-ajuda.ts';

test('só a faixa do Tailscale conta', () => {
  for (const ip of ['100.64.0.1', '100.127.255.254']) assert.ok(doTailscale(ip), ip);
  for (const ip of ['192.168.0.10', '100.63.0.1', '100.128.0.1', '10.0.0.1']) assert.ok(!doTailscale(ip), ip);
});
test('código QR: o mesmo desenho que um leitor de verdade já leu', () => {
  assert.equal(createHash('sha256').update(JSON.stringify(qr('http://100.64.0.1:4517/entrar?convite=abc'))).digest('hex'), 'c77cbd7d289b0cf13475df9f1671aab987af72afe556075b0c194b03fc433b1c');
  assert.equal(qr('x'.repeat(200)).length, 57); assert.throws(() => qr('x'.repeat(300)), /longo/);
});

describe('DarkLune no celular', { skip: process.platform === 'darwin' ? 'o Mac só tem 127.0.0.1' : false }, () => {
  let c: Awaited<ReturnType<typeof montarCasa>>; let fora = '';
  before(async () => { redes.length = 0; c = await montarCasa(() => fim('oi do computador')); fora = c.base.replace('127.0.0.1', '127.0.0.2'); });
  after(async () => { redes.length = 0; await c.fechar(); });
  const pede = (url: string, o: RequestInit = {}) => fetch(url, { redirect: 'manual', ...o });
  const entrar = (d: Record<string, string>) => pede(`${fora}/entrar`, { method: 'POST', headers: { origin: fora }, body: new URLSearchParams(d) });

  test('desligado não atende; sem Tailscale diz por quê; ligado cria a senha pelo código, uma vez', async () => {
    await assert.rejects(pede(`${fora}/painel`)); let e = await c.fazer('celular-ligar', { sim: true }); assert.match(e.erro, /Tailscale/); assert.equal(e.abrir, null);
    redes.push('127.0.0.2'); e = await c.fazer('celular-ligar', { sim: true }); assert.equal(e.endereco, fora); assert.ok(e.desenho.length >= 21); assert.equal((await c.ler('celular')).abrir, e.abrir, 'reabrir a tela não troca o código');
    assert.equal((await pede(`${fora}/painel`)).status, 302); assert.equal((await pede(`${fora}/api/casa/resumo`)).status, 401); assert.equal((await pede(`${fora}/api/estado`)).status, 401);
    const convite = new URL(e.abrir).searchParams.get('convite')!; assert.match(await (await pede(e.abrir)).text(), /Repita a senha/); assert.equal((await entrar({ convite, senha: 'curta', repete: 'curta' })).status, 401);
    const r = await entrar({ convite, senha: 'uma senha boa', repete: 'uma senha boa' }); assert.equal(r.status, 303); assert.equal((await entrar({ convite, senha: 'outra senha boa', repete: 'outra senha boa' })).status, 401);
    const cookie = r.headers.get('set-cookie')!.split(';')[0]!; const pagina = await (await pede(`${fora}/painel`, { headers: { cookie } })).text(); const token = /night-token" content="([0-9a-f]+)"/.exec(pagina)![1]!; assert.match(pagina, /night-sair" content="1"/);
    const faz = (acao: string, d: object, h = {}) => pede(`${fora}/api/casa/${acao}`, { method: 'POST', headers: { cookie, origin: fora, 'x-night': token, 'content-type': 'application/json', ...h }, body: JSON.stringify(d) });
    assert.equal((await faz('enviar', { canal: 'bot:chefe', texto: 'oi do celular' })).status, 200); await c.ate(async () => (await c.ler('mensagens', { canal: 'bot:chefe' })).mensagens.some((m: any) => m.texto === 'oi do computador'));
    assert.equal((await faz('enviar', { canal: 'bot:chefe', texto: 'x' }, { origin: c.base })).status, 403); assert.equal((await faz('celular-senha', {})).status, 403, 'a senha só troca no computador');
    assert.equal((await pede(`${fora}/mcp`, { method: 'POST', body: '{}' })).status, 401); assert.equal((await pede(`${c.base}/painel`)).status, 200, 'no computador continua sem senha');
    const depois = await c.ler('celular'); assert.ok(depois.temSenha); assert.equal(depois.abrir, `${fora}/painel`);
    await c.fazer('celular-senha'); assert.equal((await pede(`${fora}/api/casa/resumo`, { headers: { cookie } })).status, 401, 'trocar a senha tira os aparelhos'); assert.match((await c.ler('celular')).abrir, /convite=/);
    await c.fazer('celular-ligar', { sim: false }); await c.ate(async () => pede(`${fora}/painel`).then(() => false, () => true));
  });
});
