import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { conferirReforco, pedidoDeReforco } from '../src/casa/reforco.ts';
import { ficha, fim, montarCasa } from './casa-ajuda.ts';

test('marca o que a outra IA inventou e deixa passar o que era fato', () => {
  const fatos = 'Planilha de R$ 19,90 com 12 abas. Garantia de 7 dias.';
  assert.deepEqual(conferirReforco('1. Cansou de caderno? 12 abas por R$ 19,90.\n**Versão 2:** Garantia de 7 dias.\n3) Abra e use.', fatos), []);
  const a = conferirReforco('1. Mais de 3.000 clientes já usam. Resultado garantido em 24 horas. Últimas vagas!', fatos).join(' | ');
  for (const x of [/3\.000/, /24/, /outros já usam/, /certeza/, /escassez/]) assert.match(a, x);
});

test('reforçar copy: desligado por padrão, só sai o que foi mandado, e a chave não aparece', async () => {
  const chegou: { corpo: any; chave: unknown }[] = []; let status = 200;
  const api = createServer((q, r) => { let b = ''; q.on('data', (x) => { b += x; }); q.on('end', () => { chegou.push({ corpo: JSON.parse(b), chave: q.headers['x-api-key'] }); r.writeHead(status, { 'Content-Type': 'application/json' }); r.end(JSON.stringify({ content: [{ type: 'text', text: '1. Pare de perder venda no caderno.\n2. 500 lojas já usam.' }] })); }); });
  await new Promise<void>((ok) => api.listen(0, '127.0.0.1', ok)); const url = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
  const vistos: { tem: boolean; r?: { texto: string; erro: boolean } }[] = []; let vezes = 1; let decide: object | null = null; let decidiu: { texto: string; erro: boolean } | null = null;
  const c = await montarCasa(async ({ porta }) => {
    const l = await porta.pedir('tools/list'); const tem = l.result.tools.some((x: any) => x.name === 'copy_reforcar'); let r;
    if (decide) { decidiu = await porta.usar('copy_decidiu', decide); vistos.push({ tem }); return fim('ok'); }
    for (let i = 0; tem && i < vezes; i++) r = await porta.usar('copy_reforcar', { copy: 'Organize sua loja com a planilha.', para_quem: 'dono de loja pequena', fatos: 'Planilha com 12 abas' });
    vistos.push({ tem, ...(r ? { r } : {}) }); return fim('ok');
  }, [ficha('dr-night', { comanda: true })]);
  try {
    const falar = async () => { const n = vistos.length; await c.fazer('enviar', { canal: 'bot:dr-night', texto: 'faz' }); for (let i = 0; i < 100 && vistos.length === n; i++) await new Promise((ok) => setTimeout(ok, 50)); await new Promise((ok) => setTimeout(ok, 200)); return vistos.at(-1)!; };
    const ia = { id: 'deepseek', nome: 'DeepSeek', url, modelo: 'deepseek-flash', chave: 'sk-segredo-do-teste' };
    await c.fazer('ia-salvar', ia); assert.equal((await falar()).tem, false, 'chave guardada não basta: a pessoa liga'); assert.equal(chegou.length, 0);
    await c.fazer('ia-salvar', { ...ia, chave: '', reforca: true }); const x = await falar();
    assert.equal(x.tem, true); assert.match(x.r!.texto, /Sem fonte[\s\S]*500[\s\S]*Pare de perder venda/); assert.equal(chegou[0]!.chave, 'sk-segredo-do-teste'); assert.equal(chegou[0]!.corpo.model, 'deepseek-flash');
    assert.equal(chegou[0]!.corpo.messages.length, 1); assert.ok(!('system' in chegou[0]!.corpo));
    const pasta = join(c.data, 'bots', 'dr-night', 'copys'); assert.ok(existsSync(pasta)); assert.ok(readFileSync(join(pasta, readdirSync(pasta)[0]!), 'utf8').startsWith('1. Pare de perder venda no caderno.\n2. 500 lojas já usam.'), 'o texto chega inteiro, como a IA escreveu');
    assert.match((await c.fazer('ia-testar', { id: 'deepseek' })).texto, /respondeu/);
    // Ele escolhe, corrige ou recusa: o próximo pedido parte disso.
    const id = /número (\w+)/.exec(x.r!.texto)![1]!; decide = { numero: id, decisao: 'corrigiu', texto_final: 'Caderno é coisa de falido.', porque: 'mais na cara' }; await falar(); decide = null; assert.ok(!decidiu!.erro, decidiu!.texto);
    await falar(); assert.match(chegou.at(-1)!.corpo.messages[0].content, /corrigiu e ficou: "Caderno é coisa de falido\."/);
    status = 401; const erro = await falar(); assert.ok(erro.r!.erro); assert.match(erro.r!.texto, /não aceitou a chave/); assert.doesNotMatch(erro.r!.texto, /segredo/);
    status = 200; vezes = 6; const antes = chegou.length; const muitas = await falar(); assert.equal(chegou.length - antes, 4, 'cada uma é paga: tem limite por resposta'); assert.match(muitas.r!.texto, /já foram 4/);
    await c.fazer('ia-salvar', { ...ia, chave: '', reforca: false }); assert.equal((await falar()).tem, false);
  } finally { await c.fechar(); api.close(); }
});

test('o pedido não segura o tom e não manda inventar', () => { const p = pedidoDeReforco('oi', 'x', 'y'); assert.match(p, /agressiva/); assert.match(p, /\[PROVA\]/); });
