import assert from 'node:assert/strict';
import { PERGUNTAS } from '../src/garimpo/nota.ts';
import { readdirSync, readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import { definirIdioma, noIdioma } from '../src/core/dono.ts';
import { TRILHAS } from '../src/casa/comeco.ts';

const PASTA = new URL('../src/app/tela/', import.meta.url);
after(() => definirIdioma('pt'));

test('a lista em inglês: nada vazio, nada repetido do português que mudou, partes no lugar', async () => {
  const g = globalThis as any; g.localStorage = { getItem: () => 'en' }; g.document = { documentElement: {} };
  // @ts-expect-error a tela é JS puro
  const { traduzir } = await import('../src/app/tela/idioma.js');
  // @ts-expect-error a tela é JS puro
  const { FRASES, MODELOS } = await import('../src/app/tela/en.js') as { FRASES: Record<string, string>; MODELOS: [string, string][] };
  const fontes = readdirSync(PASTA).filter((n) => n.endsWith('.js') && n !== 'en.js').map((n) => readFileSync(new URL(n, PASTA), 'utf8')).join('\n') + readFileSync(new URL('../src/casa/comeco.ts', import.meta.url), 'utf8')
    + ['garimpo/garimpo.ts', 'garimpo/nota.ts', 'garimpo/ler.ts', 'garimpo/fora.ts', 'app/voz-ao-vivo.ts', 'transcricao/visao.ts', 'casa/http.ts', 'casa/conversas.ts', 'casa/tela-ao-vivo.ts', 'casa/porta-de-ferramentas.ts', 'casa/conectores.ts', 'casa/celular.ts', 'casa/oauth-mcp.ts', 'agents/consumo.ts'].map((n) => readFileSync(new URL(`../src/${n}`, import.meta.url), 'utf8')).join('\n') + PERGUNTAS.flatMap((q) => q.opcoes.map(([, n, d]) => `${n}: ${d}`)).join('\n');
  for (const [pt, en] of Object.entries(FRASES)) { assert.ok(en.trim(), pt); assert.ok(fontes.includes(pt.replace(/'/g, "\\'")) || fontes.includes(pt), `não existe mais na tela: ${pt}`); }
  for (const [pt, en] of MODELOS) assert.equal(pt.split('¤').length, en.split(/¤|‹s?›/).length, pt);
  for (const t of TRILHAS) for (const x of [t.titulo, t.explica, ...t.perguntas.map((p) => p.rotulo), ...t.passos.flatMap((p) => [p.titulo, p.explica])]) assert.ok(Object.hasOwn(FRASES, x), x);
  assert.equal(traduzir('Passo 2 de 6'), 'Step 2 of 6'); assert.equal(traduzir('3 passos'), '3 steps'); assert.equal(traduzir('1 passo'), '1 step'); assert.equal(traduzir('2 coisas precisam de você'), '2 things need you'); assert.equal(traduzir('Bom dia, Maria'), 'Good morning, Maria');
  assert.equal(traduzir('Fala do cliente'), 'Fala do cliente'); assert.equal(traduzir('x'.repeat(700)), 'x'.repeat(700));
});
test('o bot escreve em inglês, e as palavras que o programa lê ficam', () => {
  assert.equal(noIdioma('a'), 'a'); definirIdioma('en'); assert.match(noIdioma('a'), /em inglês[\s\S]*Status/); definirIdioma('pt'); assert.equal(noIdioma('a'), 'a');
});
