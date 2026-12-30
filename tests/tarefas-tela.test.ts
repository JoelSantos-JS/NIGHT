import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error a tela é JS puro
import { agruparTarefas, motivoSimples, porDia, respostaDaTarefa, tituloCurto, pedidoInteiro } from '../src/app/tela/tarefas.js';

const tarefa = (id: string, estado: string, pai: string | null = null, dono = 'design', dia = 1) => ({
  id, estado, pai, dono, atualizadoEm: new Date(2026, 4, dia, 12).toISOString(),
});
type Item = ReturnType<typeof tarefa> & { partes: Item[] };
type Secao = { estado: string; itens: Item[] };

test('prioridade, datas, seções vazias e pedidos sem pai na mesma conversa', () => {
  const ts = [tarefa('a', 'done'), tarefa('b', 'review'), tarefa('c', 'working'),
    tarefa('d', 'todo'), tarefa('e', 'blocked'), tarefa('f', 'blocked', null, 'design', 4)];
  const secoes: Secao[] = agruparTarefas(ts);
  assert.deepEqual(secoes.map(s => s.estado), ['working', 'blocked', 'review', 'todo', 'done']);
  assert.deepEqual(secoes[1]!.itens.map(t => t.id), ['f', 'e']);
  assert.equal(agruparTarefas(ts.slice(0, 1)).length, 1);
  assert.deepEqual(agruparTarefas([]), []);
  assert.deepEqual(agruparTarefas(ts, 'outro'), []);
  assert.ok(!('partes' in ts[0]!));
});

test('só pai liga as partes, mesmo fora de ordem e com filtro por outro bot', () => {
  const ts = [tarefa('c', 'blocked', 'b', 'radar'), tarefa('b', 'done', 'a'), tarefa('a', 'working'),
    tarefa('d', 'done', 'ausente'), tarefa('e', 'todo', 'a')];
  const secoes: Secao[] = agruparTarefas(ts);
  assert.deepEqual(secoes.map(s => s.estado), ['working', 'blocked', 'todo', 'done']);
  assert.equal(secoes[0]!.itens[0]!.partes.length, 2);
  assert.equal(secoes[3]!.itens[0]!.id, 'd');
  const filtradas: Secao[] = agruparTarefas(ts, 'radar');
  assert.deepEqual(filtradas.map(s => s.estado), ['working', 'blocked']);
  assert.equal(filtradas[1]!.itens[0]!.id, 'c');
  assert.equal(filtradas[0]!.itens[0]!.partes.length, 1);
  assert.equal(filtradas[0]!.itens[0]!.partes[0]!.partes[0]!.id, 'c');
});

test('parte pendente aparece na própria seção, com a mãe, sem repetir a da mesma seção', () => {
  const ts = [{ ...tarefa('a', 'done'), titulo: 'Plano. Mais detalhes.' },
    { ...tarefa('b', 'todo', 'a'), titulo: 'Etapa' }, tarefa('c', 'todo', 'b', 'radar')];
  for (const filtro of ['', 'radar']) {
    const [pendentes] = agruparTarefas(ts, filtro);
    assert.equal(pendentes.estado, 'todo');
    assert.equal(pendentes.itens.length, 1);
    assert.equal(pendentes.itens[0].id, 'b');
    assert.equal(pendentes.itens[0].de, 'Plano');
    assert.equal(pendentes.itens[0].partes[0].id, 'c');
  }
});

test('um ciclo conserva as duas tarefas e os descendentes, mesmo quando o filho vem primeiro', () => {
  const ts = [tarefa('c', 'todo', 'b'), tarefa('a', 'todo', 'b'), tarefa('b', 'todo', 'a')];
  const ids = (t: Item): string[] => [t.id, ...t.partes.flatMap(ids)];
  const secoes: Secao[] = agruparTarefas(ts);
  assert.deepEqual(secoes.flatMap(s => s.itens.flatMap(ids)).sort(), ['a', 'b', 'c']);
  assert.equal(secoes[0]!.itens.length, 1);
});

test('feitas agrupadas pela data local, da mais recente para a mais antiga', () => {
  const [feitas] = agruparTarefas([tarefa('a', 'done'), tarefa('b', 'done', null, 'design', 3), tarefa('c', 'done')]);
  const dias: Item[][] = porDia(feitas.itens);
  assert.deepEqual(dias.map(d => d.map(t => t.id)), [['b'], ['a', 'c']]);
});

test('título curto sem perder o nome do arquivo nem alterar o pedido', () => {
  assert.equal(tituloCurto('Em segundo plano, sem pressa: revisar guia.md. Depois publicar.'), 'revisar guia.md');
  assert.equal(tituloCurto('Monte em segundo plano, sem pressa, o índice; use as notas.'), 'Monte o índice');
  assert.equal(tituloCurto('Separar imagens\nOrganizar pastas'), 'Separar imagens');
  assert.equal(tituloCurto('Sem pressa'), 'Sem pressa');
  const longo = tituloCurto('Uma atividade extensa '.repeat(15));
  assert.ok(longo.length <= 78 && longo.endsWith('…'));
});

test('motivo simples preserva a pergunta e esconde mensagens técnicas', () => {
  assert.match(motivoSimples('pergunta: qual formato?'), /resposta/);
  assert.match(motivoSimples('o relato não comprova a leitura'), /confirmar/);
  assert.match(motivoSimples('parada por você'), /interrompido/);
  assert.match(motivoSimples('ECONNRESET'), /conexão/);
  assert.match(motivoSimples('429'), /limite/);
  assert.doesNotMatch(motivoSimples('falha X123'), /X123/);
  assert.ok(motivoSimples(null));
});

test('só usa a última resposta explicitamente vinculada ao pedido e ao bot', () => {
  const t = tarefa('a', 'done');
  const mensagem = { autor: 'design', meta: { tarefa: 'a' }, texto: 'Primeira' };
  assert.equal(respostaDaTarefa(t, [mensagem, { ...mensagem, texto: 'Final' },
    { ...mensagem, autor: 'radar' }, { ...mensagem, meta: { tarefa: 'b' } }]), 'Final');
  assert.equal(respostaDaTarefa(t, [{ ...mensagem, meta: {} }]), undefined);
});

test('o detalhe mostra o pedido inteiro quando o título foi cortado', () => {
  const objetivo = 'Monte a página do curso. ' + 'Com texto claro. '.repeat(30);
  const ms = [{ corpo: { objetivo: 'Outra coisa' } }, { corpo: { objetivo } }];
  assert.equal(pedidoInteiro(objetivo.slice(0, 297) + '...', ms), objetivo);
  assert.equal(pedidoInteiro('Título solto', ms), 'Título solto');
});
test('o título curto não termina com vírgula antes das reticências', () => {
  assert.match(tituloCurto('Monte o sumário completo do livro de receitas que você conversou com o dono dele, respeitando tudo'), /[^,]…$/);
});
