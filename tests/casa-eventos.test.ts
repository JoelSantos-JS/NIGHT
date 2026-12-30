import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import type { Casa } from '../src/casa/casa.ts';
import { Eventos, type Evento } from '../src/casa/eventos.ts';
import { abrirEventos } from '../src/casa/http.ts';

test('SSE compartilha o JSON, respeita filtros, retoma no drain e corta só a aba parada', t => {
  const eventos = new Eventos();
  function aba(passa?: (e: Evento) => boolean) {
    const req = new EventEmitter(), linhas: string[] = [];
    const res = Object.assign(new EventEmitter(), {
      linhas, livre: true, destroyed: false, writeHead() {},
      write(linha: string) { linhas.push(linha); return this.livre; },
      destroy() { this.destroyed = true; res.emit('close'); },
    });
    abrirEventos({ eventos } as Casa, req as IncomingMessage, res as unknown as ServerResponse, passa);
    t.after(() => { req.emit('close'); });
    return res;
  }
  const rapida = aba(), lenta = aba(), restrita = aba(() => false);
  let vezes = 0;
  const evento = { tipo: 'mudou' as const, o: 'avisos' as const, toJSON: () => ({ vez: ++vezes }) };
  lenta.livre = false;
  eventos.emitir(evento); eventos.emitir(evento);
  assert.equal(vezes, 2);
  assert.equal(lenta.linhas.length, 2);
  lenta.livre = true;
  lenta.emit('drain');
  assert.deepEqual(lenta.linhas, rapida.linhas);
  lenta.livre = false;
  eventos.emitir(evento);
  const grande = { tipo: 'mensagem' as const, canal: 'a', id: 'á'.repeat(70_000) };
  eventos.emitir(grande);
  assert.equal(lenta.destroyed, false);
  eventos.emitir(grande);
  assert.equal(lenta.destroyed, true);
  assert.equal(lenta.listenerCount('drain'), 0);
  eventos.emitir(evento);
  assert.equal(rapida.linhas.length, 7);
  assert.equal(restrita.linhas.length, 1);
  assert.equal(lenta.linhas.length, 4);
  assert.equal(vezes, 4);
});

test('a reconexão automática e a recriação do EventSource releem o resumo e redesenham a tela', async () => {
  const js = readFileSync('src/app/tela/app.js', 'utf8');
  const chamadas: string[] = [];
  let es: { onopen(): void; onerror(): void; readyState: number };
  runInNewContext(js.slice(js.indexOf('function ligarEventos('), js.indexOf("addEventListener('hashchange'")) + 'ligarEventos()', {
    EventSource: function () { return es = {} as typeof es; },
    document: { body: { classList: { add() {}, remove() {} } } },
    setTimeout: (f: () => void) => f(),
    resumo: async () => { chamadas.push('resumo'); }, desenhar: () => chamadas.push('tela'),
  });
  es!.onopen();
  for (const estado of [0, 2]) {
    es!.readyState = estado; es!.onerror(); es!.onopen();
    await Promise.resolve();
  }
  assert.deepEqual(chamadas, ['resumo', 'tela', 'resumo', 'tela']);
});
