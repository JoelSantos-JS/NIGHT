import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { setImmediate } from 'node:timers/promises';

const fonte = (nome: string) => readFileSync(new URL(`../src/app/tela/${nome}.js`, import.meta.url), 'utf8');
const trecho = (s: string, inicio: string, fim: string) => {
  const a = s.indexOf(inicio);
  const b = s.indexOf(fim, a + inicio.length);
  assert.ok(a >= 0 && b > a);
  return s.slice(a, b);
};

test('texto, Tab e senha mantêm a ordem mesmo com a foto pendente', async () => {
  const s = fonte('ferramentas');
  const eventos: Record<string, (e: any) => void> = {};
  const enviados: string[] = [];
  const primeiro = Promise.withResolvers<void>();
  const foto = Promise.withResolvers<void>();
  const contexto: any = {
    vivo: true, est: { assumido: true }, bot: 'teste',
    tela: { addEventListener: (tipo: string, f: (e: any) => void) => { eventos[tipo] = f; } },
    fazer: async (_: string, d: any) => {
      enviados.push(d.texto ?? d.tecla);
      if (enviados.length === 1) await primeiro.promise;
    },
    pega: () => foto.promise,
    recado: assert.fail, setTimeout, clearTimeout,
  };
  runInNewContext(
    trecho(s, '  let comandos = Promise.resolve();', '  const limparPendencias') +
    trecho(s, "  let fila = '';", '  const topoA =') +
    '\nglobalThis.soltar = solta;',
    contexto,
  );
  for (const key of ['a', 'b', 'Tab', 'x', 'y']) eventos.keydown!({ key, preventDefault() {} });
  contexto.soltar();
  await setImmediate();
  assert.deepEqual(enviados, ['ab']);
  primeiro.resolve();
  await setImmediate();
  assert.deepEqual(enviados, ['ab', 'Tab', 'xy']);
  foto.resolve();
});

test('salvar novamente depois de falhar o teste edita o mesmo id', async () => {
  const s = fonte('ajustes');
  const pedidos: { id: string; criar: boolean }[] = [];
  const nome = { value: 'Minha IA' };
  const contexto: any = {
    p: {}, nome, url: { value: '' }, modelo: { value: '' }, chave: { value: '' },
    reforca: { i: { checked: false } }, h: () => ({}), pinta: async () => {},
    fazer: async (_: string, d: any) => { pedidos.push({ id: d.id, criar: d.criar }); return {}; },
  };
  runInNewContext(
    trecho(s, "      const conta = h('p', { role: 'status' });", '      const j = janela(p.nome') +
    '\nglobalThis.salvar = salvar;',
    contexto,
  );
  await contexto.salvar();
  await assert.rejects(Promise.reject(new Error('teste falhou')), /falhou/);
  nome.value = 'Nome corrigido';
  await contexto.salvar();
  assert.deepEqual(pedidos, [{ id: 'minha-ia', criar: true }, { id: 'minha-ia', criar: false }]);
});

test('app pronto depois da abertura é conferido uma vez por versão', async () => {
  const s = fonte('ferramentas');
  let consultas = 0;
  const c = { id: 'app', pronto: false, ferramentas: null as number | null };
  const contexto: any = {
    ler: async () => { consultas++; },
    atualizar: () => {},
  };
  runInNewContext(
    'const conferidos = new Set();\n' +
    trecho(s, '  const confere = async (conectores)', '  const atualizar =') +
    '\nglobalThis.conferir = confere;',
    contexto,
  );
  const conferir = () => contexto.conferir([c]);
  await conferir();
  assert.equal(consultas, 0);
  c.pronto = true;
  await Promise.all([conferir(), conferir()]);
  await conferir();
  assert.equal(consultas, 1);
  c.pronto = false;
  await conferir();
  c.pronto = true;
  await conferir();
  assert.equal(consultas, 2);
  c.ferramentas = 3;
  await conferir();
  c.ferramentas = null;
  await conferir();
  assert.equal(consultas, 3);
});
