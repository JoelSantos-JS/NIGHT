import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { lerBlocoFinal, lerJsonCodex, lerStreamClaude } from '../src/bots/transcricao.ts';

const linha = (o: object) => JSON.stringify(o);

describe('gravação da rodada', () => {
  test('stream-json do Claude: mensagens, ferramentas, arquivos, skill e tokens', () => {
    const saida = [
      linha({ type: 'system', subtype: 'init', tools: ['Read', 'Skill'] }),
      linha({ type: 'assistant', message: { content: [{ type: 'text', text: 'Vou ver a skill.' }, { type: 'tool_use', name: 'Skill', input: { skill: 'frontend-design' } }] } }),
      linha({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: 'C:/NIGHT-data/bots/design/.claude/skills/ui-ux-pro-max/SKILL.md' } }] } }),
      linha({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: 'lp/index.html', content: '<html>' } }] } }),
      'aviso solto da CLI',
      linha({ type: 'result', subtype: 'success', is_error: false, result: 'Status: pronto\nResultado: lp/index.html\nProva: abri no celular', usage: { input_tokens: 100, cache_creation_input_tokens: 50, cache_read_input_tokens: 900, output_tokens: 40 } }),
    ].join('\n');
    const t = lerStreamClaude(saida);
    assert.deepEqual(t.mensagens, ['Vou ver a skill.']);
    assert.deepEqual(t.skillsLidas, ['frontend-design', 'ui-ux-pro-max']);
    assert.deepEqual(t.arquivosEscritos, ['lp/index.html']);
    assert.equal(t.arquivosLidos.length, 1);
    assert.deepEqual(t.tokens, { entrada: 150, saida: 40, cache: 900 });
    assert.equal(t.erro, false);
    assert.deepEqual(t.outros, ['aviso solto da CLI']);
    assert.deepEqual(lerBlocoFinal(t.resultado), { status: 'pronto', resultado: 'lp/index.html', prova: 'abri no celular', desbloqueia: '' });
  });

  test('resultado com erro marca erro', () => {
    assert.equal(lerStreamClaude(linha({ type: 'result', subtype: 'error_max_turns', is_error: true })).erro, true);
  });

  test('--json do Codex: comandos que leem SKILL.md, arquivos mudados e tokens somados', () => {
    const saida = [
      linha({ type: 'thread.started', thread_id: 'x' }),
      linha({ type: 'item.completed', item: { id: '1', type: 'command_execution', command: 'cat .agents/skills/copywriting/SKILL.md', exit_code: 0 } }),
      linha({ type: 'item.completed', item: { id: '2', type: 'file_change', changes: [{ path: 'oferta-2/briefing.md', kind: 'add' }] } }),
      linha({ type: 'item.completed', item: { id: '3', type: 'agent_message', text: 'Status: perguntar\nResultado: falta o preço\nProva: não conferi' } }),
      linha({ type: 'turn.completed', usage: { input_tokens: 1000, cached_input_tokens: 600, output_tokens: 80 } }),
    ].join('\n');
    const t = lerJsonCodex(saida);
    assert.deepEqual(t.skillsLidas, ['copywriting']);
    assert.deepEqual(t.arquivosLidos, ['.agents/skills/copywriting/SKILL.md']);
    assert.deepEqual(t.arquivosEscritos, ['oferta-2/briefing.md']);
    assert.deepEqual(t.tokens, { entrada: 400, saida: 80, cache: 600 });
    assert.equal(lerBlocoFinal(t.resultado).status, 'perguntar');
  });

  test('bloco final ausente ou copiado do modelo dá status null', () => {
    assert.equal(lerBlocoFinal('fiz tudo').status, null);
    assert.equal(lerBlocoFinal('Status: pronto | continuar | perguntar').status, null);
    assert.equal(lerBlocoFinal('**Status:** Bloqueado').status, 'bloqueado');
  });
});
