import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { carregarBots } from '../src/bots/registry.ts';
import { acervoDoBot } from '../src/bots/skills.ts';
// @ts-expect-error script da habilidade, sem tipos
import { medir, mmss } from '../skills/video-de-vendas/scripts/medir-roteiro.mjs';

const SCRIPT = join(import.meta.dirname, '..', 'skills/video-de-vendas/scripts/medir-roteiro.mjs');
const dez = 'um dois três quatro cinco seis sete oito nove dez.';
const ROTEIRO = `# Ficha
Preço R$ 47, isto não é falado.
# Fala
## Abertura
${dez}
> tela: este texto não conta
## Causa
Ela já gastou R$ 900 nisso. ${dez}
[falta: print da planilha em uso]
## Oferta
${dez} São R$ 47 hoje.
# Outras aberturas
${dez}
`;

test('mede só a fala, e o botão aparece quando o preço da oferta é dito', () => {
  const r = medir(ROTEIRO, 60);
  assert.deepEqual(r.blocos.map((b: { nome: string; palavras: number }) => [b.nome, b.palavras]), [['Abertura', 10], ['Causa', 16], ['Oferta', 14]]);
  assert.equal(r.segundos, 40);
  assert.equal(r.preco, 37, 'o que ela já gastou não conta como preço');
  assert.deepEqual(r.faltas, ['print da planilha em uso']);
  assert.equal(mmss(125.9), '02:05');
  assert.equal(medir('# Fala\n## Oferta\nCusta pouco.').preco, null);
  assert.equal(medir(`# Fala\n${'palavra '.repeat(26)}fim.`).longas.length, 1);
  assert.equal(medir('# Fala\r\n## Oferta\r\nQuarenta e sete reais.\r\n').palavras, 4, 'arquivo do Windows');
});

test('pelo terminal: compara com o tempo pedido e explica quando não há fala', () => {
  const d = mkdtempSync(join(tmpdir(), 'night-vendas-'));
  const roda = (...a: string[]) => spawnSync(process.execPath, [SCRIPT, ...a], { encoding: 'utf8' });
  try {
    const arq = join(d, 'roteiro.md');
    writeFileSync(arq, ROTEIRO);
    const certo = roda(arq, '--ritmo', '60', '--minutos', '0.7');
    assert.equal(certo.status, 0, certo.stderr);
    assert.match(certo.stdout, /Cabe nos 0\.7 min[\s\S]*Botão: aparece em 00:37[\s\S]*Falta \(1\)/);
    assert.match(roda(arq, '--minutos', '8').stdout, /FORA dos 8 min pedidos: \d+% a menos/);
    writeFileSync(arq, '# Ficha\nsó isso');
    assert.match(roda(arq).stderr, /não achei fala/);
    assert.equal(roda().status, 3);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('a busca local sugere as duas habilidades nos bots certos', () => {
  const origens = ['skills', 'openbot/skills'];
  const { bots, erros } = carregarBots('bots', origens);
  assert.deepEqual(erros, []);
  for (const [nome, donos] of [['video-de-vendas', ['video', 'marketing']], ['ideia-propria', ['produto']]] as const) {
    const { deve } = JSON.parse(readFileSync(`skills/${nome}/testes/gatilhos.json`, 'utf8')) as { deve: string[] };
    for (const bot of donos) for (const pedido of deve)
      assert.ok(acervoDoBot(origens, bots.get(bot)!.skills, '', pedido).skills.some((s) => s.nome === nome), `${bot}: ${pedido}`);
  }
});
