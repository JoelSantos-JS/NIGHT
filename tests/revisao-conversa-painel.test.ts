import assert from 'node:assert/strict';
import { test } from 'node:test';
import { promptDoBot } from '../src/bots/prompt.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { CATALOGO } from '../src/casa/painel-do-lider.ts';
import { dizQueEntregou } from '../src/bots/intencao.ts';

test('negar uma ação na resposta não esconde outra ação afirmada', () => {
  assert.equal(dizQueEntregou('Não parei a Agenda.'), false);
  assert.equal(dizQueEntregou('Não parei a Agenda. Parei o Radar.'), true);
});

test('só o dono pode liberar o Claude ou encerrar a captura pelo painel', () => {
  for (const nome of ['claude-uma-vez', 'tela-parar']) {
    assert.equal(CATALOGO.find(e => e.tipo === 'fazer' && e.nome === nome)?.trava, 'nunca', nome);
  }
});

test('o Dr. Lune sabe quando enviar o print e como confirmar o destino na voz e no chat', () => {
  const bot = carregarBots('bots', ['skills', 'openbot/skills']).bots.get('dr-night')!;
  for (const voz of [true, false]) {
    const texto = promptDoBot(bot, { voz, conversa: true, pasta: '.', skills: [] });
    assert.ok(texto.includes('tela_ver') && texto.includes('só a pedido do Joel'));
    assert.ok(texto.includes('mandar=true') && texto.includes('privado=true'));
    assert.ok(texto.includes('confirme o destino pelo resultado'));
  }
});
