// Roda dentro do app empacotado (ELECTRON_RUN_AS_NODE): carrega o que só falha na máquina de quem compra.
// Uso: DarkLune.exe conferir-pacote.mjs <pasta resources/night> <pasta vazia>
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [, , programa, pasta] = process.argv;
process.chdir(programa);
const abrir = (rel) => import(pathToFileURL(path.join(programa, rel)).href);
// Estes ligam alguma coisa só de carregar.
const LIGAM = /^src\/app\/(cli|voice|voice-test|calibrate|server-main|melhoria-guarda|sempre-aberto)\.m?js$/;
let modulos = 0;
const andar = async (rel) => {
  for (const n of readdirSync(path.join(programa, rel))) {
    const c = `${rel}/${n}`;
    if (statSync(path.join(programa, c)).isDirectory()) { if (c !== 'src/app/tela') await andar(c); }
    else if (/\.m?js$/.test(n) && !LIGAM.test(c) && c !== 'src/bots/coletor.mjs') { await abrir(c); modulos++; }
  }
};
await andar('src');

const { default: baileys } = await import(pathToFileURL(path.join(programa, 'node_modules/baileys/lib/index.js')).href);
assert.equal(typeof baileys, 'function', 'WhatsApp');
await import('node:sqlite');

mkdirSync(pasta, { recursive: true });
const { abrirPool } = await abrir('src/memory/banco.js');
const banco = abrirPool(`pglite:${path.join(pasta, 'bd')}`, 1);
assert.equal((await banco.query('SELECT 1 AS um')).rows[0].um, 1, 'banco em segundo plano');
await banco.end();

// Um trabalho por arquivo que roda em segundo plano: o worker precisa nascer do .js do pacote.
const { lerSaidaDaCli } = await abrir('src/bots/transcricao.js');
const linha = `${JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'oi' } })}\n`;
const lida = await lerSaidaDaCli(false, linha.repeat(8000), false, false, '');
assert.equal(lida.t.resultado, 'oi', 'leitura da IA em segundo plano');
const { conferirArquivos } = await abrir('src/bots/conferir-arquivos.js');
writeFileSync(path.join(pasta, 'BOT.md'), '');
const c = { veredito: 'pronto', falta: [], por: 'conversa' };
const vazio = { ferramentas: [], arquivosEscritos: [], resultado: '', skillsLidas: [] };
assert.equal((await conferirArquivos({ arquivo: path.join(pasta, 'BOT.md'), autonomia: 'rascunho' }, pasta, vazio, c, 0)).veredito, 'pronto', 'conferência em segundo plano');
console.log(`${modulos} módulos carregados, WhatsApp, banco e segundo plano certos`);
process.exit(0);
