import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { Biblioteca } from '../src/aprendizado/biblioteca.ts';
import type { NotaDeEspecialista } from '../src/aprendizado/turma-tipos.ts';

function pasta(t: TestContext) {
  const dir = mkdtempSync(join(process.cwd(), 'teste-biblioteca-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function nota(i: number): NotaDeEspecialista {
  return { id: 'N' + i, link: 'https://example.org/' + i, titulo: 'Aula ' + i, canal: 'Canal ' + (i % 25),
    assunto: 'Oficina', objetivo: 'Regular o equipamento', papel: 'professor', encaixe: 'Ensina a conferir', avisos: [],
    lidaEm: '2026-01-01', pontos: ['Verifique os níveis de pressão', 'Ajuste a pressão dos pneus', 'Meça a temperatura',
      'Evite vazamentos', 'Observe a formação de bolhas'].map((texto, j) =>
      ({ texto, id: 'P' + (j + 1), grau: 'dito', tipo: 'passo', onde: '1:00', citacao: 'Confira a regulagem' })) };
}

test('atualiza por fonte e objetivo, sem sobras no índice ou transcrição no disco', t => {
  const dir = pasta(t), b = new Biblioteca(dir), n = nota(1);
  b.guardar(n, 'palavras exclusivas da gravação integral que nunca devem aparecer no arquivo');
  assert.equal(b.buscar('temperatura').length, 1);
  b.guardar({ ...n, pontos: n.pontos.slice(0, 1) });
  assert.deepEqual(b.buscar('temperatura'), []);
  b.guardar({ ...n, objetivo: 'Manutenção', pontos: n.pontos.slice(1, 2) });
  const volta = new Biblioteca(dir);
  assert.deepEqual(volta.resumo(), [{ assunto: 'Oficina', especialistas: 1, pontos: 2 }]);
  assert.equal(volta.obter(n.link, n.objetivo)?.pontos.length, 1);
  const pastaDela = readdirSync(join(dir, 'biblioteca')), arquivos = pastaDela.filter(a => !a.endsWith('.bak'));
  assert.deepEqual(pastaDela.filter(a => a.endsWith('.bak')).sort(), arquivos.map(a => a + '.bak').sort());
  for (const a of arquivos) assert.equal(readFileSync(join(dir, 'biblioteca', a + '.bak'), 'utf8'), readFileSync(join(dir, 'biblioteca', a), 'utf8'), 'a cópia não guarda o que saiu');
  assert.equal(arquivos.length, 2);
  for (const nome of arquivos) {
    assert.match(nome, /\.json$/);
    assert.doesNotMatch(readFileSync(join(dir, 'biblioteca', nome), 'utf8'), /gravação integral/);
  }
});

test('busca em português com variedade de canais em 1.000 notas e 5.000 pontos', t => {
  const dir = pasta(t), b = new Biblioteca(dir);
  for (let i = 0; i < 1000; i++) b.guardar(nota(i));
  const volta = new Biblioteca(dir);
  const inicio = performance.now();
  const r = volta.buscar('como ajustar a pressao do pneu', 8);
  const ms = performance.now() - inicio;
  t.diagnostic('Busca em ' + ms.toFixed(2) + ' ms');
  assert.ok(ms < 100);
  assert.equal(new Set(r.map(a => a.canal)).size, 8);
  assert.ok(r.every(a => a.ponto.texto === 'Ajuste a pressão dos pneus'));
  assert.deepEqual(volta.buscar('inexistente'), []);
  assert.deepEqual(volta.buscar('pneu', 0), []);
});

test('importa canais sem dados embutidos, filtra e recompõe indicadores das notas ao reabrir', t => {
  const dir = pasta(t), b = new Biblioteca(dir);
  const url = 'https://www.youtube.com/@oficina';
  const dono = { nome: 'Oficina', url, forte: 'Pressão', origem: 'dono', estudados: 5000, mostrado: 5000 };
  b.importarCanais(JSON.stringify([dono, { nome: 'Novo', url: 'https://example.org/novo', forte: ['Cor'], origem: 'busca' }]));
  b.importarCanais([{ ...dono, origem: 'busca' }]);
  for (const url of ['file:///pasta', 'https://test:senha@example.org/', 'https://127.0.0.1/', 'https://youtu.be/AulaTeste03'])
    assert.throws(() => b.importarCanais([{ ...dono, url }]));
  assert.throws(() => b.importarCanais([{ ...dono, origem: 'outra' }]));
  assert.equal(b.canais('pressao')[0]?.estudados, 0);
  for (const i of [1, 2, 3]) {
    const n = nota(i);
    n.pontos[0]!.grau = 'mostrado';
    n.pontos[1]!.grau = 'folclore';
    b.guardar({ ...n, canal: dono.nome, link: 'https://youtu.be/AulaTeste0' + i, canalUrl: i < 3 ? url : undefined,
      interesse: 'Curso', lidaEm: '2026-04-0' + i, citacoesInvalidas: i }, '', 'youtube:' + (i < 3 ? 'abc' : 'xyz'));
  }
  const volta = new Biblioteca(dir);
  assert.equal(volta.canais().length, 3);
  assert.equal(volta.canais('cor')[0]!.videos.length, 0);
  const [c] = volta.canais('pressao');
  assert.ok(c);
  assert.equal(c.origem, 'dono');
  assert.deepEqual([c.estudados, c.mostrado, c.dito, c.folclore, c.citacoesInvalidas], [2, 2, 6, 2, 3]);
  assert.deepEqual(c.vende, ['Curso']);
  assert.equal(c.ultimo?.titulo, 'Aula 2');
  assert.equal(c.videos.length, 2);
  assert.equal(volta.canais().find(c => c.url.endsWith('/xyz'))?.origem, 'busca');
});
