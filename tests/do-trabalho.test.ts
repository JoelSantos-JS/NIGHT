import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { doTrabalho, passosDaRodada, prepararTrabalho, sugestaoDeHabilidade } from '../src/aprendizado/do-trabalho.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';
import { lerJsonCodex, lerStreamClaude } from '../src/bots/transcricao.ts';
import type { Bot } from '../src/bots/registry.ts';
import type { Trabalho } from '../src/bots/orquestra.ts';
import { Ronda, type OpcoesDaRonda } from '../src/casa/ronda.ts';

async function bancada() {
  const store = new MemoriaBotStore(), bot = { nome: 'oficina', hash: 'x' } as Bot;
  await store.registrar(bot);
  async function fazer(cliente: string, tarefaId: string, falhou = false) {
    const chamar = (tool: string, args: object, erro = false) => JSON.stringify({ type: 'item.completed', item: {
      type: 'mcp_tool_call', server: 'night', tool, arguments: args, result: { isError: erro },
    } });
    const transcricao = lerJsonCodex([
      chamar('arquivo_ler', { arquivo: cliente, senha: cliente, [cliente]: 'privado' }),
      chamar('navegador_abrir', { endereco: cliente }, true),
      chamar('navegador_senha', { nome: cliente }),
      chamar('conector__' + cliente, { token: cliente }),
      chamar('arquivo_escrever', { arquivo: cliente, texto: 'privado' }),
      chamar('documento_escrever', { texto: cliente.repeat(100) }),
      JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: cliente } }),
    ].join('\n'));
    const r = await store.iniciarRodada({ bot, pedido: cliente, tarefaId });
    return store.terminarRodada(r.id, { transcricao, resultado: cliente, estado: falhou ? 'falhou' : 'terminou', veredito: 'pronto' });
  }
  return { store, fazer };
}

test('duas gravações com valores diferentes geram o mesmo roteiro e reusam a variável do arquivo', async () => {
  const { store, fazer } = await bancada();
  const a = await fazer('privado@exemplo.invalid', 'a'), b = await fazer('sigiloso', 'b');
  const r = await doTrabalho(store, a.id);
  assert.equal(r.texto, (await doTrabalho(store, '', 'oficina')).texto);
  assert.equal(r.texto, '[L1] arquivo_ler arquivo={{arquivo_1}}\n[L2] arquivo_escrever arquivo={{arquivo_1}} texto={{texto_2}}\n[L3] documento_escrever {{parametros_3}}');
  const habilidade = prepararTrabalho(r, r.texto, 'Revise arquivos');
  assert.doesNotMatch(JSON.stringify(habilidade), /privado|sigiloso|senha|token|conector|navegador/);
  assert.throws(() => prepararTrabalho(r, r.texto + ' senha', 'teste'));
  assert.throws(() => prepararTrabalho(r, r.texto, 'teste', 'privado@exemplo.invalid'));
  assert.throws(() => prepararTrabalho(r, r.texto.replace('{{arquivo_1}}', 'cliente'), 'teste'));
  assert.throws(() => prepararTrabalho(r, r.texto.replace('[L1]', '[L2]'), 'teste'));
  assert.doesNotThrow(() => prepararTrabalho(r, r.texto.replace('[L2]', 'Confira {{arquivo_1}} antes de seguir.\n[L2]'), 'teste'));
  await store.corrigir(b.id, 'faltou uma parte');
  await assert.rejects(doTrabalho(store, b.id));
  await assert.rejects(doTrabalho(store, (await fazer('x', 'c', true)).id));
  await assert.rejects(doTrabalho(store, a.id, 'outro'));
  assert.deepEqual(passosDaRodada({ ...a, veredito: 'continuar' }), []);
});

test('a entrega reúne passos confirmados até a rodada escolhida, na ordem e com a mesma variável', async () => {
  const { store } = await bancada();
  const bot = { nome: 'oficina', hash: 'x' } as Bot;
  async function salvar(nome: string, falhou = false, tarefaId = 't', autor = bot) {
    const r = await store.iniciarRodada({ bot: autor, pedido: 'arquivo', tarefaId });
    const transcricao = lerJsonCodex('');
    transcricao.ferramentas.push({ nome, alvo: 'nota.md' }, { nome: 'Bash', alvo: '', erro: true });
    return store.terminarRodada(r.id, { transcricao, resultado: '', estado: falhou ? 'falhou' : 'terminou',
      veredito: nome === 'Write' ? 'continuar' : 'pronto' });
  }
  await salvar('Write');
  await salvar('Edit', true);
  await salvar('Edit', false, 'outra');
  const outro = { ...bot, nome: 'outro' };
  await store.registrar(outro);
  await salvar('Edit', false, 't', outro);
  const fim = await salvar('Read');
  await salvar('Edit');
  assert.equal((await doTrabalho(store, fim.id)).texto, '[L1] Write {{arquivo_1}}.md\n[L2] Read {{arquivo_1}}.md');
});

test('Claude pendente, lote sem confirmação, falha e comando com código de erro ficam fora', async () => {
  const { fazer } = await bancada(), r = await fazer('x', 'a');
  const transcricao = lerStreamClaude(JSON.stringify({ type: 'assistant', message: {
    content: [{ type: 'tool_use', id: 'pendente', name: 'Write', input: { file_path: 'privado' } }],
  } }));
  transcricao.ferramentas.push({ nome: 'Edit', alvo: 'x', alteracaoNaoConfirmada: true },
    { nome: 'Bash', alvo: 'x', codigo: 1 }, { nome: 'Read', alvo: 'x', erro: true },
    { nome: 'mcp__night__chrome', alvo: '', feitos: [{ acao: 'ler', efeito: 'nenhum', ok: true }, { acao: 'clicar', efeito: 'nenhum', ok: false }] });
  assert.deepEqual(passosDaRodada({ ...r, transcricao }), ['chrome ler {{parametros_1}}']);
  assert.deepEqual(passosDaRodada({ ...r, transcricao: { ferramentas: [
    { nome: 'Write', alvo: 'privado.ts' }, { nome: 'comando', alvo: 'node --test privado.ts' },
  ] } }), ['Write {{arquivo_1}}.ts', 'comando node --test {{argumentos_2}}']);
});

test('só trabalhos distintos geram cartão e a dispensa sobrevive a reinício', async t => {
  const { store, fazer } = await bancada();
  const dir = mkdtempSync(join(process.cwd(), 'teste-sugestao-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const ronda = () => new Ronda({ arquivo: join(dir, 'ronda.json') } as OpcoesDaRonda);
  const sugerir = async (id: string) => {
    const rodada = await fazer('privado', id);
    const trabalho = { rodada: { rodada }, tarefa: { estado: 'done' }, status: 'pronto', recusados: [] } as unknown as Trabalho;
    return sugestaoDeHabilidade(trabalho, store, 'lider');
  };
  assert.equal(await sugerir('a'), undefined);
  assert.equal(await sugerir('a'), undefined);
  const s = (await sugerir('b'))!;
  assert.doesNotMatch(JSON.stringify(s), /privado/);
  assert.ok(ronda().sugerir(s));
  await ronda().decidir(ronda().sugestoes()[0]!.id, false);
  assert.ok(!ronda().sugerir((await sugerir('c'))!));
});
