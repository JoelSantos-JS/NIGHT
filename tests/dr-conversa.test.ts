import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { DrNight } from '../src/bots/dr/dr.ts';
import { MemoriaDrStore } from '../src/bots/dr/store.ts';
import { Orquestra } from '../src/bots/orquestra.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { BotRunner } from '../src/bots/runner.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';
import { semMarcaInterna } from '../src/casa/comprovantes.ts';
import { Conversas, rascunhoDaConversa, textoDaConversa } from '../src/casa/conversas.ts';
import { Eventos } from '../src/casa/eventos.ts';
import { CasaStore, type MensagemCasa } from '../src/casa/store.ts';

const bloco = (json: string) => '```dr_proposta\n' + json + '\n```';

test('a marca do Dr. não aparece nem durante a digitação nem com JSON inválido ou incompleto', () => {
  const bruto = 'Antes.\n' + bloco('{\n"problema": "x"\n}');
  for (let i = 6; i <= bruto.length; i++) assert.equal(rascunhoDaConversa(bruto.slice(0, i)), 'Antes.');
  for (const limpar of [semMarcaInterna, textoDaConversa]) {
    assert.equal(limpar('Antes.\n' + bloco('{') + '\nDepois.'), 'Antes.\n\nDepois.');
    assert.equal(limpar(bruto.slice(0, -4)), 'Antes.');
    assert.equal(limpar('```json\n{}\n```'), '```json\n{}\n```');
  }
});

test('a conversa registra uma proposta real com as travas do Dr. e preserva o texto de fora', { timeout: 30000 }, async t => {
  const pasta = mkdtempSync(join(process.cwd(), 'teste-dr-'));
  const store = await CasaStore.open('pglite:' + join(pasta, 'casa_test'));
  const bots = new MemoriaBotStore(), dr = new MemoriaDrStore();
  const medico = new DrNight({ bots, dr, raiz: process.cwd(), livre: true });
  let text = '', fim = Promise.withResolvers<MensagemCasa>();
  const runner = new BotRunner({ registro: carregarBots('bots'), store: bots, pastaTrabalho: pasta, pastaSkills: ['skills'],
    codexBin: 'simulado', juiz: () => null, maxVoltas: 0, executar: async () => ({
      code: 0, morto: false, stderr: '', stdout: JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text } }),
    }) });
  const c = new Conversas({ store, time: new Orquestra(runner, bots), eventos: new Eventos(), juntarMs: 0,
    propostaDr: medico.propostaDaConversa.bind(medico), aoResponder: (_, m) => fim.resolve(m) });
  t.after(async () => { c.parar(); await store.close(); await bots.close(); rmSync(pasta, { recursive: true, force: true }); });
  await runner.registrarTodos();
  await c.abrir();
  async function responder(json: string) {
    fim = Promise.withResolvers<MensagemCasa>();
    text = 'Status: pronto\nResultado: Conferi.\nProva: li a ficha\n' + bloco(json);
    await c.enviar('bot:dr-night', { texto: 'Revise a ficha.', digitou: true });
    const m = await fim.promise;
    assert.doesNotMatch(JSON.stringify(m), /dr_proposta/);
    return m;
  }
  const proposta = { tipo: 'regra_bot', problema: 'Falta conferir o desenho.', provas: ['a', 'b'],
    mudanca: { arquivo: 'bots/design/BOT.md', acao: 'acrescentar', secao: 'Nunca', texto: '- Entregar sem conferir a altura.' } };
  const m = await responder(JSON.stringify(proposta));
  assert.match(m.texto, /Conferi\.[\s\S]*Proposta 1/);
  const p = await dr.proposta(1);
  assert.equal(p?.estado, 'no_painel');
  assert.equal(p.bot, 'design');
  assert.deepEqual(p.casos, [m.meta.rodada]);
  assert.equal((await responder('null')).texto, 'Conferi.');
  assert.equal((await responder('{')).texto, 'Conferi.');
  assert.equal(await dr.proposta(2), null);
  proposta.mudanca.arquivo = '../fora';
  await responder(JSON.stringify(proposta));
  assert.equal((await dr.proposta(2))?.estado, 'recusada');
});
