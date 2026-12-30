import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { carregarBots } from '../src/bots/registry.ts';
import { acervoDoBot } from '../src/bots/skills.ts';

const nome = 'raio-x-do-publico';
const ler = (arquivo: string) => readFileSync('skills/' + arquivo, 'utf8');

test('a busca local sugere o raio-x nos três bots, mesmo sem histórico', () => {
  const origens = ['skills', 'openbot/skills'];
  const { bots } = carregarBots('bots', origens);
  const { deve } = JSON.parse(ler(nome + '/testes/gatilhos.json'));
  for (const bot of ['produto', 'marketing', 'dr-night']) {
    for (const pedido of deve) {
      const { skills } = acervoDoBot(origens, bots.get(bot)!.skills, '', pedido);
      assert.ok(skills.some(s => s.nome === nome), bot + ' — ' + pedido);
    }
  }
});

test('o catálogo e as três habilidades de criação indicam o raio-x', () => {
  for (const arquivo of ['README.md', 'modelar-oferta/SKILL.md', 'modelar-criativo/SKILL.md', 'oferta-do-zero/SKILL.md'])
    assert.ok(ler(arquivo).includes(nome), arquivo);
});
