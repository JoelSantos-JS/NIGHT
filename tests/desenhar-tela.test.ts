import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checarSkill } from '../src/bots/avaliar.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { BotRunner, type CasaDoBot, type Comando } from '../src/bots/runner.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';
import { promptDoBot } from '../src/bots/prompt.ts';

const origens = ['skills', 'openbot/skills'];
const ler = (nome: string) => readFileSync(`skills/${nome}/SKILL.md`, 'utf8');

test('desenhar antes de construir, verificar depois, inclusive no caminho do programa', () => {
  assert.deepEqual(checarSkill('skills/desenhar-tela'), []);
  assert.ok(ler('desenhar-tela').split('\n').length <= 90);
  const { bots } = carregarBots('bots', origens);
  for (const nome of ['dr-night', 'produto', 'design']) {
    const bot = bots.get(nome)!;
    for (const skill of ['desenhar-tela', 'verificar-design']) assert.ok(bot.skills.includes(skill), nome);
  }
  const design = bots.get('design')!;
  assert.ok(design.web && design.navegador);
  assert.match(design.secoes.Papel, /desenhar-tela/);
  for (const [nome, inicio] of [['montar-pagina', '## 2. As imagens'], ['transformar-em-webapp', 'Implemente o caminho']] as const) {
    const texto = ler(nome);
    assert.match(texto.slice(0, texto.indexOf(inicio)), /desenhar-tela/);
    assert.match(texto.slice(texto.indexOf(inicio)), /verificar-design/);
  }
  const p = promptDoBot(bots.get('produto')!, { pasta: '.', skills: [], ferramentas: ['parte_com: disponível'] });
  assert.match(p, /parte_com.*pagina.*desenhar-tela/);
});

function bancada(limite = false, casa: CasaDoBot = {}, eventos: object[] = []) {
  const chamadas: Comando[] = [];
  const registro = carregarBots('bots', origens);
  const runner = new BotRunner({
    registro, pastaSkills: origens, pastaTrabalho: mkdtempSync(join(tmpdir(), 'tela-')),
    store: new MemoriaBotStore(), maxVoltas: 0, juiz: () => null, codexBin: 'codex', claudeBin: 'claude',
    modelos: { de: () => 'gpt-6.2-sol', sobe: () => true },
    casa: { contas: async () => ({ claude: true, codex: true }), volta: m => limite && m === 'codex' ? Date.now() + 30000 : null, ...casa },
    executar: async cmd => {
      chamadas.push(cmd);
      const stdout = [...eventos, { type: 'agent_message', text: 'Status: pronto\nResultado: Opinião.\nProva: li.' }]
        .map(item => JSON.stringify({ type: 'item.completed', item })).join('\n');
      return { code: 0, stdout, stderr: '', morto: false };
    },
  });
  return { runner, chamadas };
}

test('parar durante a escolha da conta impede que a parte comece', async () => {
  for (const tipo of ['pdf', 'pagina', 'imagem', 'produto', 'pesquisa', 'oferta'] as const) {
    const espera = Promise.withResolvers<void>(), fim = new AbortController();
    const { runner, chamadas } = bancada(false, { contas: async () => { await espera.promise; return { codex: true, claude: true }; } });
    const parte = runner.parte('dr-night', tipo, 'Prepare a entrega.', fim.signal);
    fim.abort();
    espera.resolve();
    await assert.rejects(parte, { name: 'AbortError' });
    assert.equal(chamadas.length, 0, tipo);
  }
});

test('a porta da parte usa a tarefa que chamou, mesmo depois da escolha da conta', async () => {
  const ids: string[] = [];
  const { runner } = bancada(false, { porta: async (_, id) => { ids.push(id); return null; } });
  await runner.parte('dr-night', 'pagina', 'Prepare a página.', undefined, 'pedido-original');
  assert.deepEqual(ids, ['pedido-original']);
});

test('a parte página exige as duas provas da versão entregue, inclusive para Dr. Night e Marketing', async () => {
  const escrita = { type: 'file_change', changes: [{ path: 'p/index.html' }] };
  const comando = (alvo: string) => ({ type: 'command_execution', command: 'node .agents/skills/verificar-design/scripts/verificar-pagina.mjs ' + alvo, exit_code: 0 });
  const clientes = (arquivo: string) => ({ type: 'mcp_tool_call', server: 'night', tool: 'testar_clientes',
    result: { structuredContent: { arquivo, passou: true, achados: 0, repetidos: 0 } } });
  const final = comando('p'), recibo = clientes('p/index.html');
  const parte = (bot: string, ...usos: object[]) => bancada(false, {}, [escrita, ...usos]).runner.parte(bot, 'pagina', 'Prepare a página.');
  assert.equal((await parte('dr-night', comando('estudo --aberturas'), recibo)).ok, false);
  assert.equal((await parte('dr-night', final)).ok, false);
  assert.equal((await parte('dr-night', final, clientes('outra/index.html'))).ok, false);
  assert.equal((await parte('dr-night', comando('outra'), recibo)).ok, false);
  assert.equal((await parte('dr-night', final, recibo, escrita)).ok, false);
  assert.equal((await parte('dr-night', final, recibo, escrita, final)).ok, false);
  assert.equal((await parte('dr-night', final, recibo, escrita, recibo)).ok, false);
  assert.equal((await parte('produto', { type: 'mcp_tool_call', server: 'night', tool: 'ver_pagina', arguments: { pasta: 'p' } }, recibo)).ok, true);
  assert.equal((await parte('marketing', recibo, final)).pagina, 'p');
});

test('Design e parte pagina recebem o roteiro e Astra alto, mesmo com os dois níveis leves', async () => {
  const { runner, chamadas } = bancada();
  await runner.rodar('design', 'Faça a primeira', { modo: 'conversa' });
  const copia = join(chamadas[0]!.cwd, '.agents/skills/desenhar-tela/SKILL.md');
  writeFileSync(copia, 'nota local');
  await runner.rodar('design', 'Continue');
  assert.equal(readFileSync(copia, 'utf8'), 'nota local', 'a cópia editada fica intacta, mas não vira instrução do sistema');
  await runner.parte('dr-night', 'pagina', 'Faça a segunda');
  await runner.parte('marketing', 'pagina', 'Faça a terceira');
  assert.equal(chamadas.length, 4);
  for (const { cwd } of chamadas.slice(2)) assert.ok(existsSync(join(cwd, '.agents/skills/montar-pagina/SKILL.md')));
  for (const { bin, args, cwd } of chamadas) {
    assert.equal(bin, 'codex');
    assert.equal(args[args.indexOf('--model') + 1], 'gpt-6.3-astra');
    assert.ok(args.includes('model_reasoning_effort="high"'));
    const prompt = JSON.parse(args.find(a => a.startsWith('developer_instructions='))!.split('=').slice(1).join('='));
    assert.ok(prompt.includes(ler('desenhar-tela').trim()));
    assert.doesNotMatch(prompt, /frentes próprias em paralelo/);
    assert.ok(existsSync(join(cwd, '.agents/skills/verificar-design/scripts/verificar-pagina.mjs')));
  }
});

test('sem Codex, desenho não troca de motor. Texto livre e PDF não viram desenho', async () => {
  const ocupado = bancada(true);
  await assert.rejects(ocupado.runner.rodar('design', 'Continue'), /limite/);
  assert.equal((await ocupado.runner.parte('produto', 'pagina', 'Faça')).ok, false);
  assert.equal(ocupado.chamadas.length, 0);
  const { runner, chamadas } = bancada();
  await runner.rodar('dr-night', 'O que é desenhar-tela? E página?', { modo: 'conversa' });
  await runner.parte('produto', 'pdf', 'Escreva sobre o design da página');
  assert.equal(chamadas.length, 2);
  for (const { args } of chamadas) assert.ok(args.includes('gpt-6.2-sol') && args.includes('model_reasoning_effort="medium"'));
});

test('a avaliação do Design sem o verificador não recebe a habilidade removida de volta', async () => {
  const { runner, chamadas } = bancada();
  const bot = runner.bot('design')!;
  bot.skills = bot.skills.filter(s => s !== 'verificar-design');
  await runner.rodar('design', 'Faça a primeira');
  assert.equal(existsSync(join(chamadas[0]!.cwd, '.agents/skills/verificar-design')), false);
});
