import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { Fabrica, Invalido, type OpcoesDaFabrica } from '../src/fabrica/fila.ts';

function bancada(t: TestContext, mais: Partial<OpcoesDaFabrica> = {}) {
  const pasta = mkdtempSync(path.join(tmpdir(), 'night-fabrica-'));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  let agora = Date.parse('2030-01-01T12:00:00Z'), mudancas = 0;
  const o: OpcoesDaFabrica = {
    arquivo: path.join(pasta, 'fabrica.json'), agora: () => agora, aoMudar: () => { mudancas++; },
    modelos: () => [{ id: 'conversa-2d', nome: 'Conversa', formatos: ['em-pe', 'deitado'] }, { id: 'stickman-2d', nome: 'Palito', formatos: ['em-pe', 'deitado'] }], ...mais,
  };
  return { o, f: new Fabrica(o), abrir: () => new Fabrica(o), passar: (s: number) => { agora += s * 1000; }, mudancas: () => mudancas };
}
const titulos = (f: Fabrica) => f.ver().videos.map((v) => v.titulo);

test('cria com número que nunca se repete, guarda no disco e abre igual', (t) => {
  const b = bancada(t);
  const a = b.f.criar({ titulo: '  Sacola  ', ideia: 'x', canal: 'Humor', nota: '12.34', link: 'https://exemplo.com/a' });
  assert.deepEqual([a.numero, a.titulo, a.nota, a.estado, a.etapa, a.modelo], [1, 'Sacola', 12.3, 'fila', 'ideia', 'conversa-2d']);
  assert.throws(() => b.f.criar({ titulo: ' ' }), Invalido);
  assert.throws(() => b.f.criar({ titulo: 'x', link: 'javascript:alert(1)' }), /http/);
  assert.throws(() => b.f.criar({ titulo: 'x', modelo: 'nada' }), /modelo/);
  assert.throws(() => b.f.criar({ titulo: 'x', segundos: 5 }), /15 a 180/);
  assert.equal(b.f.criar({ titulo: 'Dois' }).numero, 2);
  b.f.arquivar(a.id);
  assert.equal(b.f.criar({ titulo: 'Três' }).numero, 3);
  assert.deepEqual(b.abrir().ver(), b.f.ver());
  assert.equal(b.f.ver().arquivados.length, 1);
});

test('a ordem só mexe em quem está na fila', (t) => {
  const { f } = bancada(t);
  const [a, x, c, d] = [{ titulo: 'a' }, { titulo: 'x', nota: 2 }, { titulo: 'c', nota: 9 }, { titulo: 'd' }].map((e) => f.criar(e));
  f.comecar(x!.id, 't');
  f.mover(c!.id, 'cima');
  assert.deepEqual(titulos(f), ['c', 'x', 'a', 'd']);
  f.mover(c!.id, 'cima');
  f.mover(d!.id, 'cima');
  assert.deepEqual(titulos(f), ['c', 'x', 'd', 'a']);
  f.criar({ titulo: 'e', nota: 30 });
  f.ordenarPorNota();
  assert.deepEqual(titulos(f), ['e', 'x', 'c', 'd', 'a']);
  assert.throws(() => f.mover(x!.id, 'baixo'), /na fila/);
  assert.ok(a);
});

test('anda para a frente, conta o tempo de cada etapa e para na conferência', (t) => {
  const b = bancada(t); const { f } = b;
  const { id } = f.criar({ titulo: 'a' });
  f.comecar(id, 'job1');
  b.passar(10); f.avancar(id, 'voz');
  f.avancar(id, 'cenas');
  assert.equal(f.um(id).etapa, 'voz');
  b.passar(5); f.avancar(id, 'animacao');
  assert.throws(() => f.aprovar(id), /conferir/);
  b.passar(60); f.concluir(id, 'job1.mp4');
  const v = f.um(id);
  assert.deepEqual([v.estado, v.etapa, v.tempos], ['esperando', 'revisao', { roteiro: 10, voz: 5, animacao: 60 }]);
  assert.throws(() => f.tentarDeNovo(id), /conferir/);
  f.pausar(id);
  assert.equal(f.retomar(id).estado, 'esperando');
  assert.equal(f.aprovar(id).estado, 'pronto');
  assert.throws(() => f.pausar(id), Invalido);
});

test('pedir mudança guarda a versão e passa na frente', (t) => {
  const { f } = bancada(t);
  f.criar({ titulo: 'outro' });
  const { id } = f.criar({ titulo: 'a' });
  assert.throws(() => f.pedirMudanca(id, 'x'), /Ainda/);
  f.comecar(id, 'job1'); f.concluir(id, 'job1.mp4');
  assert.throws(() => f.pedirMudanca(id, ' '), /mudar/);
  const v = f.pedirMudanca(id, 'final mais curto');
  assert.deepEqual([v.estado, v.etapa, v.trabalho, v.arquivo, v.pedido], ['fila', 'ideia', undefined, undefined, 'final mais curto']);
  assert.equal(v.versoes[0]!.trabalho, 'job1');
  assert.equal(f.proximo()!.id, id);
});

test('falha tenta uma vez sozinha e depois espera por ele', (t) => {
  const { f } = bancada(t);
  const { id } = f.criar({ titulo: 'a' });
  f.comecar(id, 'j'); assert.equal(f.falhar(id, 'caiu'), true);
  assert.equal(f.um(id).estado, 'fila');
  f.comecar(id, 'j'); assert.equal(f.falhar(id, 'caiu'), false);
  assert.deepEqual([f.um(id).estado, f.um(id).erro], ['falhou', 'caiu']);
  assert.equal(f.tentarDeNovo(id).estado, 'fila');
  f.comecar(id, 'j'); f.perguntar(id, 'Falta a voz');
  assert.deepEqual([f.um(id).estado, f.um(id).pergunta], ['esperando', 'Falta a voz']);
  f.tentarDeNovo(id); f.comecar(id, 'j'); f.devolver(id, 'Conta no limite');
  assert.deepEqual([f.um(id).estado, f.um(id).tentativas], ['fila', 0]);
  f.pausar(id);
  assert.equal(f.proximo(), null);
});

test('reabrir devolve à fila o que a fábrica fazia, e não o que está com o bot', async (t) => {
  const b = bancada(t, { mandarAoBot: async () => undefined });
  const a = b.f.criar({ titulo: 'a' }), c = b.f.criar({ titulo: 'c' });
  b.f.comecar(a.id, 'j'); b.f.avancar(a.id, 'voz');
  await b.f.mandar(c.id);
  const de = b.abrir();
  assert.equal(de.retomarDepoisDeAbrir(), 1);
  assert.deepEqual([de.um(a.id).estado, de.um(a.id).etapa, de.um(a.id).trabalho], ['fila', 'voz', 'j']);
  assert.equal(de.um(c.id).estado, 'fazendo');
  assert.equal(de.aprovar(c.id).estado, 'pronto');
});

test('mandar ao bot: dois cliques enviam uma vez, e envio que falha não muda nada', async (t) => {
  let enviados = 0, soltar = () => {}, falha = true;
  const { f } = bancada(t, { mandarAoBot: async () => { if (falha) throw new Error('ocupado'); enviados++; await new Promise<void>((ok) => { soltar = ok; }); } });
  const { id } = f.criar({ titulo: 'a' });
  await assert.rejects(f.mandar(id), /ocupado/);
  assert.equal(f.um(id).estado, 'fila');
  falha = false;
  const um = f.mandar(id);
  await assert.rejects(f.mandar(id), /já está/);
  assert.equal(f.proximo(), null);
  soltar(); await um;
  assert.equal(enviados, 1);
  assert.equal(f.um(id).motor, 'bot');
});

test('o histórico tem teto, quem lê não mexe na fila e arquivo estragado não impede de abrir', (t) => {
  const b = bancada(t);
  const { id } = b.f.criar({ titulo: 'a' });
  for (let i = 0; i < 50; i++) { b.f.pausar(id); b.f.retomar(id); }
  assert.equal(b.f.um(id).historico.length, 60);
  b.f.ver().videos[0]!.titulo = 'mudado';
  assert.equal(b.f.um(id).titulo, 'a');
  assert.ok(b.mudancas() > 100);
  writeFileSync(b.o.arquivo, '{'); rmSync(b.o.arquivo + '.bak');
  const erro = console.error; console.error = () => {};
  try { assert.deepEqual(b.abrir().ver().videos, []); } finally { console.error = erro; }
});
