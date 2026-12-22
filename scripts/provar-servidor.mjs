// Prova o DarkLune num servidor já ligado: cria a senha pelo convite, entra, vê a equipe e conversa com o banco.
// Uso: node scripts/provar-servidor.mjs <link do convite> | node scripts/provar-servidor.mjs <https://endereço> <senha>
import assert from 'node:assert/strict';
const [alvo, senhaDada] = process.argv.slice(2); const u = new URL(alvo); const base = u.origin; const convite = u.searchParams.get('convite');
const senha = senhaDada ?? 'senha-longa-de-teste';
const pedir = (rota, o = {}) => fetch(base + rota, { redirect: 'manual', ...o });
assert.equal((await pedir('/painel')).status, 302, 'sem login, vai para a entrada');
assert.equal((await pedir('/entrar')).headers.get('referrer-policy'), 'same-origin', 'com no-referrer, o navegador não consegue mandar a senha');
assert.notEqual((await pedir('/api/casa/resumo')).status, 200, 'sem login, nada de dados');
const r = await pedir('/entrar', { method: 'POST', headers: { origin: base, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(convite ? { convite, senha, repete: senha } : { senha }) });
assert.equal(r.status, 303, await r.text()); const cookie = r.headers.get('set-cookie'); assert.match(cookie, /Secure/); assert.match(cookie, /HttpOnly/);
const h = { cookie: cookie.split(';')[0] };
const pagina = await (await pedir('/painel', { headers: h })).text(); const token = /night-token" content="([0-9a-f]+)/.exec(pagina)[1];
const ler = async (x) => (await pedir(`/api/casa/${x}`, { headers: h })).json();
const fazer = async (a, d) => { const x = await pedir(`/api/casa/${a}`, { method: 'POST', headers: { ...h, origin: base, 'x-night': token, 'content-type': 'application/json' }, body: JSON.stringify(d) }); assert.equal(x.status, 200, await x.clone().text()); return x.json(); };
const resumo = await ler('resumo'); assert.ok(resumo.bots.length >= 9, `a equipe veio: ${resumo.bots.length} bots`); assert.deepEqual(resumo.quebrados, []);
if (convite) { await fazer('doc-novo', { titulo: 'Prova do servidor', corpo: 'fica guardado' }); assert.ok((await ler('ajustes')).navegador, 'o navegador dos bots está no servidor'); }
assert.ok((await ler('docs')).some((d) => d.titulo === 'Prova do servidor'), 'o documento continua lá');
console.log(`Servidor certo: ${resumo.bots.length} bots, login e banco funcionando${convite ? '' : ', e tudo guardado depois de reiniciar'}.`);
