import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

test('a tela filtra a memória, abre as fontes sob demanda e avisa sem travar o envio', async t => {
  class Elemento {
    filhos: (Elemento | string)[] = [];
    eventos: Record<string, (...args: any[]) => void> = {};
    style = { setProperty() {} };
    classList = { add() {} };
    dataset = {};
    focus() {}
    value = '';
    href = '';
    isConnected = true;
    disabled = false;
    content = { firstChild: null };
    append(f: Elemento | string) { this.filhos.push(f); }
    replaceChildren() { this.filhos = []; }
    addEventListener(nome: string, f: () => void) { const antes = this.eventos[nome]; this.eventos[nome] = antes ? () => { antes(); f(); } : f; }
    setAttribute() {}
    toString(): string { return this.href + this.filhos.join(''); }
  }
  const dados = [{ texto: 'Fundo azul', canalId: 'bot:design', criadoEm: new Date().toISOString(), usadaEm: new Date().toISOString() },
    { texto: 'Entrega amanhã', criadoEm: new Date().toISOString() }];
  let leu = 0;
  const pendente = Promise.withResolvers<void>();
  Object.assign(globalThis, {
    Node: Elemento, location: { origin: 'http://localhost' }, localStorage: { getItem: () => 'pt' },
    document: { visibilityState: 'visible', querySelector: () => ({ content: 'teste' }), createElementNS: () => new Elemento(), createElement: () => new Elemento() },
    fetch: async (u: URL) => {
      leu++;
      if (u.pathname.endsWith('/gasto-semana')) await pendente.promise;
      return Response.json(u.pathname.endsWith('/contexto') ? { memorias: dados, regras: [], habilidades: [] } :
        { aviso: { janela: 'sessao', resta: 3, parte: 10, volta: new Date(Date.now() + 60000).toISOString() } });
    },
  });
  // @ts-expect-error Tela em JS puro.
  const { listaDeMemorias, contextoDaResposta } = await import('../src/app/tela/memorias.js');
  // @ts-expect-error Tela em JS puro.
  const { avisoDoPlano, consumoDasContas } = await import('../src/app/tela/consumo.js');
  const [, [busca, filtros, lista]] = listaDeMemorias(dados, 'design', () => {});
  assert.ok(String(lista).includes('#/conversa/bot%3Adesign'));
  busca.value = 'AZUL'; busca.eventos.input();
  assert.ok(String(lista).includes('Fundo azul') && !String(lista).includes('Entrega amanhã'));
  busca.value = ''; filtros.filhos[1].eventos.click();
  assert.ok(!String(lista).includes('Fundo azul') && String(lista).includes('Entrega amanhã'));
  const detalhe = contextoDaResposta('rodada');
  assert.equal(leu, 0);
  detalhe.abrir({ target: { open: true } });
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(String(detalhe.el).includes('Fundo azul'));
  // @ts-expect-error Tela em JS puro.
  const { h, trocar } = await import('../src/app/tela/nucleo.js');
  const js = readFileSync('src/app/tela/conversa.js', 'utf8');
  const compositor = runInNewContext(js.slice(js.indexOf('function compositor('), js.indexOf('function fotoDaTela(')) + '\ncompositor', {
    h, trocar, avisoDoPlano, app: { resumo: {} }, rascunhos: new Map(), matchMedia: () => ({ matches: true }),
    requestAnimationFrame() {}, ditado() {}, fotoDaTela() {}, icone() {}, erroDosAnexos: () => '', recado(texto: string) { throw new Error(texto); }, $: () => new Elemento(),
  });
  const enviados: string[] = [];
  const form = compositor({ tipo: 'direto', nome: 'design', id: 'bot:design' }, null, (d: any) => enviados.push(d.texto)).e;
  const campo = form.filhos[3].filhos.at(-2), mandar = form.filhos[3].filhos.at(-1);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const consulta = campo.eventos.focus();
  campo.value = 'Desenhe.';
  campo.eventos.input();
  assert.equal(leu, 2);
  assert.equal(campo.disabled, false);
  assert.equal(mandar.disabled, false);
  const envio = form.eventos.submit({ preventDefault() {} });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(enviados, ['Desenhe.']);
  pendente.resolve();
  await Promise.all([envio, consulta]);
  assert.ok(String(form).includes('3%'));
  assert.equal(leu, 2);

  const ciclo = () => new Promise(resolve => setImmediate(resolve));
  const espera = Promise.withResolvers<void>();
  let semanas = 0, contas = 0;
  Object.assign(globalThis, {
    requestAnimationFrame: (f: () => void) => f(),
    fetch: async (url: URL) => {
      if (url.pathname.endsWith('/consumo')) {
        contas++;
        return Response.json([{ nome: 'Teste', servico: 'codex', janelas: [], tokens: { contando: true } }]);
      }
      semanas++;
      await espera.promise;
      return Response.json({ maiores: [] });
    },
  });
  const secao = consumoDasContas();
  await ciclo();
  const atualizar = secao.filhos[0].filhos[1];
  t.mock.timers.tick(3000); await ciclo();
  assert.equal(contas, 2);
  assert.equal(semanas, 1);
  await atualizar.eventos.click();
  assert.equal(semanas, 1);
  espera.resolve(); await ciclo();
  t.mock.timers.tick(59000); await ciclo();
  assert.equal(semanas, 1);
  t.mock.timers.tick(1000); await ciclo();
  assert.equal(semanas, 2);
  await atualizar.eventos.click(); await ciclo();
  assert.equal(semanas, 3);
});
