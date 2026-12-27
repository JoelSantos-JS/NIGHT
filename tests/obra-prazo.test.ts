import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Casa } from '../src/casa/casa.ts';
import { rotasDoLider } from '../src/casa/http.ts';
import { Obras } from '../src/casa/obras.ts';

function fila() {
  mkdirSync('.tmp', { recursive: true });
  const pasta = mkdtempSync('.tmp/prazo-');
  const ativa = { id: 'a', pedido: 'Busca', etapa: 'testando', tamanho: 'pequena', criada: 0, inicio: 60000 };
  const proxima = { id: 'b', pedido: 'Menu', etapa: 'fila', tamanho: 'pequena', criada: 0, voltas: 0 };
  const parada = { id: 'c', pedido: 'Fonte', tamanho: 'media', motivo: 'Parada pelo dono.' };
  return async (decorrido: number, voltas: number) => {
    writeFileSync(join(pasta, 'obras.json'), JSON.stringify({
      fila: [{ ...ativa, voltas }, proxima], tempos: { pequena: [9, 6] }, historico: [parada],
    }));
    const obras = new Obras({ melhorias: { pasta }, agora: () => ativa.inicio + decorrido } as ConstructorParameters<typeof Obras>[0]);
    const casa = { obras, o: { data: pasta, orquestra: { botsCompletos: () => [] } } } as unknown as Casa;
    return rotasDoLider(casa).ler('obras', new URLSearchParams());
  };
}

test('no celular em inglês, a linha passa da contagem à volta atual sem perder a fila nem a parada', async t => {
  class Elemento {
    isConnected = true;
    className = '';
    filhos: (Elemento | string)[] = [];
    append(f: Elemento | string) { this.filhos.push(f); }
    replaceChildren() { this.filhos = []; }
    setAttribute() {}
    addEventListener() {}
    toString(): string { return this.filhos.join(' '); }
  }
  Object.assign(globalThis, {
    Node: Elemento, localStorage: { getItem: () => 'en' }, location: { origin: 'http://localhost' },
    innerWidth: 320, matchMedia: () => ({ matches: true }),
    document: { documentElement: {}, querySelector: () => ({ content: 'teste' }), createElement: () => new Elemento() },
  });
  const ler = fila();
  // A mediana é 7 min e 30 s. O minuto exibido é 7 dos dois lados do prazo.
  const prazo = 450000;
  let dados = await ler(prazo - 1, 0);
  let atualizar!: () => void;
  t.mock.method(globalThis, 'fetch', async () => Response.json(dados));
  t.mock.method(globalThis, 'setInterval', (fn: () => void) => { atualizar = fn; return 1; });
  // @ts-expect-error A tela é JS puro.
  const { linhaDaObra } = await import('../src/app/tela/nucleo.js');
  const linha: Elemento = linhaDaObra();
  const pintar = () => new Promise(ok => setImmediate(ok));
  await pintar();
  assert.match(String(linha.filhos[0]), /7 min elapsed · about 1 min left/);
  for (const [atraso, voltas] of [[1, 0], [1, 1], [30 * 60000, 1]] as const) {
    dados = await ler(prazo + atraso, voltas);
    atualizar();
    await pintar();
    const atual = linha.filhos[0] as Elemento;
    const minutos = atraso === 1 ? 7 : 37;
    assert.equal(String(atual), `Busca Testing ${minutos} min elapsed · Taking longer than expected · round ${voltas + 1} Stop`);
    const coluna = atual.filhos[0] as Elemento;
    const aviso = coluna.filhos.at(-1) as Elemento;
    assert.match(String(aviso), /round/);
    // No celular, .lin .dir fica oculto e .uma corta o texto em uma linha.
    assert.doesNotMatch([atual, coluna, aviso].map(e => e.className).join(' '), /\b(uma|dir)\b/);
    assert.match(String(linha.filhos[1]), /Menu .*about 9 min left/);
    assert.equal(String(linha.filhos[2]), 'Stopped improvement Fonte Stopped by the owner. Continue');
  }
});
