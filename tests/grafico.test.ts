import assert from 'node:assert/strict';
import { test } from 'node:test';
import { graficosEmTexto, lerGrafico } from '../src/app/tela/grafico-dados.js';
import { conferirPorRegras, pareceFingir, type EntradaDaConferencia } from '../src/bots/checagem.ts';
import { mensagemDoPedido, type RelatorioDoPedido } from '../src/bots/orquestra.ts';
import { lerBlocoFinal } from '../src/bots/transcricao.ts';
import { paraVoz, resumoFalado } from '../src/app/voz-ao-vivo.ts';
import { rascunhoDaConversa, textoDaConversa } from '../src/casa/conversas.ts';

const dados = { tipo: 'linha', titulo: 'Vendas', formato: 'real', categorias: ['seg', 'ter', 'qua'],
  series: [{ nome: 'Loja', valores: ['1.240,50', -20] }], fonte: 'loja.csv' };
const bloco = (d: unknown) => '```grafico\n' + JSON.stringify(d) + '\n```';
const texto = bloco(dados);

test('a prévia, a voz e os avisos recebem números, mesmo com vários blocos ou um corte', () => {
  const dois = bloco({ tipo: 'numeros', itens: [{ nome: 'Margem', valor: '7,8%', formato: 'porcento', antes: 0 }] });
  const comum = '```js\nconst x = 1\n```';
  const resumo = graficosEmTexto([comum, texto, dois, 'Depois.'].join('\r\n'));
  assert.ok(resumo.startsWith(comum));
  for (const falar of [paraVoz, resumoFalado]) {
    assert.match(falar(texto), /1\.240,50/);
    assert.doesNotMatch(falar(texto), /[{}]|grafico|series/);
  }
  assert.match(resumo, /Vendas.*seg R\$ 1\.240,50.*ter -R\$ 20,00/);
  assert.match(resumo, /Margem 7,8% \(antes 0%\)\nDepois\./);
  assert.doesNotMatch(resumo, /grafico|series|itens|qua/);
  for (let n = 11; n <= texto.length; n++) assert.doesNotMatch(graficosEmTexto(texto.slice(0, n)), /[{}]|"tipo"/);
  assert.equal(graficosEmTexto('~~~grafico\n{ruim}\n~~~\nFim'), 'Gráfico indisponível\nFim');
});

test('o rascunho deixa passar os pontos já lidos sem expor Prova, mesmo com aspas e chaves no rótulo', () => {
  const t = bloco({ ...dados, titulo: 'Uma "}" e [,', series: [{ nome: 'A', valores: [2, 3, 4] }, { nome: 'B', valores: [1] }] });
  const inicio = t.indexOf('[2,') + 3;
  for (let i = inicio; i <= t.length; i++) {
    const bruto = rascunhoDaConversa(t.slice(0, i));
    const g = lerGrafico(bruto.slice(bruto.indexOf('\n') + 1).split('\n')[0]!, true);
    assert.ok(g?.tipo === 'linha', bruto);
    assert.equal(g.series[0]?.valores[0], 2);
  }
  assert.doesNotMatch(rascunhoDaConversa(t + '\nProva: {"oculto":1'), /oculto/);
  assert.equal(lerGrafico('{"tipo":"linha","categorias":['), null);
  for (const corte of ['2.', '2.5e-', '2.5e-3']) {
    const parcial = lerGrafico('{"tipo":"barra","categorias":["A"],"series":[{"valores":[' + corte, true);
    assert.ok(parcial?.tipo === 'barra');
    assert.equal(parcial.series[0]?.valores[0], parseFloat(corte));
  }
});

test('limites, valores não finitos, buracos e zero têm tratamentos distintos', () => {
  const ler = (valores: unknown[]) => lerGrafico(JSON.stringify({ ...dados, series: [{ valores }] }));
  const d = ler([0, '1e900']);
  assert.ok(d?.tipo === 'linha');
  assert.deepEqual(d.series[0]?.valores, [0, null, null]);
  assert.equal(ler([null, '', false]), null);
  const especial = lerGrafico('{"tipo":"barra","categorias":["NaN","B","C"],"series":[{"valores":[NaN,-Infinity,0]}]}');
  assert.ok(especial?.tipo === 'barra');
  assert.deepEqual(especial.series[0]?.valores, [null, null, 0]);
  assert.equal(especial.categorias[0], 'NaN');
  assert.equal(lerGrafico(JSON.stringify({ ...dados, series: Array(13).fill(dados.series[0]) })), null);
  assert.equal(lerGrafico(JSON.stringify({ ...dados, categorias: Array(401).fill('x') })), null);
});

test('a rodada aceita o gráfico, mantém a prova separada e o cartão conserva as quebras do Markdown', () => {
  const grafico = bloco({ ...dados, categorias: ['Enviei', 'Abri', 'Recebi'] });
  const resultado = grafico + '\nStatus: pronto\nResultado: Vendas da semana.\nProva: loja.csv';
  const bot = { nome: 'loja', skills: [], secoes: { 'Pronto quando': '' } } as unknown as EntradaDaConferencia['bot'];
  const transcricao = { resultado, mensagens: [], ferramentas: [], arquivosLidos: [], arquivosEscritos: [], skillsLidas: [], tokens: null, outros: [], erro: false };
  const e: EntradaDaConferencia = { bot, pedido: 'Mostre as vendas', skills: [], transcricao, falhou: false, modo: 'conversa' };
  const conferencia = conferirPorRegras(e);
  assert.equal(conferencia.veredito, 'pronto');
  assert.equal(pareceFingir(e), false);
  assert.equal(pareceFingir({ ...e, transcricao: { ...transcricao, resultado: 'Enviei a mensagem.\n' + resultado } }), true);
  const fim = lerBlocoFinal(resultado);
  assert.deepEqual(fim, { status: 'pronto', resultado: 'Vendas da semana.', prova: 'loja.csv', desbloqueia: '' });
  assert.equal(textoDaConversa(resultado), grafico + '\nVendas da semana.');
  const rodada = { ...fim, transcricao, conferencia, rodada: { estado: 'terminou' } };
  const relatorio = { raiz: { bot: 'loja', rodada, filhos: [], recusados: [] } } as unknown as RelatorioDoPedido;
  const cartao = mensagemDoPedido(relatorio, () => bot);
  assert.ok(cartao.endsWith('\n' + grafico));
  assert.equal(cartao.split('grafico').length, 2);
});

let animacoes = 0;
class Elemento {
  tag = '';
  filhos: (Elemento | string)[] = [];
  attrs: Record<string, string> = {};
  eventos: Record<string, () => void> = {};
  textContent = '';
  style = { setProperty() {} };
  classList = { add() {}, remove() {} };
  onkeydown?: (e: { key: string; preventDefault(): void }) => void;
  constructor(tag: string) { this.tag = tag; }
  append(...xs: (Elemento | string)[]) { this.filhos.push(...xs); }
  replaceChildren(...xs: (Elemento | string)[]) { this.filhos = xs; }
  setAttribute(k: string, v: string) { this.attrs[k] = String(v); }
  addEventListener(k: string, fn: (e: { currentTarget: Elemento }) => void) { this.eventos[k] = () => fn({ currentTarget: this }); }
  animate() { animacoes++; }
  todos(tag: string): Elemento[] {
    return [...(this.tag === tag ? [this] : []), ...this.filhos.flatMap(f => typeof f === 'string' ? [] : f.todos(tag))];
  }
  toString(): string { return this.textContent + this.filhos.join(''); }
}

test('Markdown ao vivo, histórico, teclado, agrupamento visual e tabela sem perda', async () => {
  let largura = 290;
  class Tamanho {
    atualizar: (entradas: unknown[]) => void;
    constructor(fn: (entradas: unknown[]) => void) { this.atualizar = fn; }
    observe() { this.atualizar([{ contentRect: { width: largura } }]); }
  }
  Object.assign(globalThis, { Node: Elemento, ResizeObserver: Tamanho, localStorage: { getItem: () => 'pt' }, matchMedia: () => ({ matches: false }),
    document: { querySelector: () => ({ content: '' }), createElement: (t: string) => new Elemento(t), createElementNS: (_: string, t: string) => new Elemento(t) } });
  // @ts-expect-error A tela é JS puro.
  const { markdown } = await import('../src/app/tela/nucleo.js');
  const mostrar = (s: string, parcial = false, id = 'um'): Elemento => markdown(s, { parcial, id });
  const tabela = '| Nome | Preço |\n|---|---|\n| A | 10 |\n| B | [loja](https://exemplo.te';
  assert.doesNotMatch(String(mostrar(tabela, true)), /loja/);
  assert.equal(mostrar(tabela, true).todos('tr').length, 2);
  assert.match(String(mostrar(tabela)), /loja/);
  const inicio = texto.slice(0, texto.indexOf('1.240'));
  assert.doesNotMatch(String(mostrar(inicio, true)), /tipo|erro|desenhar/);
  const primeiro = mostrar(texto.slice(0, texto.indexOf('-20')), true);
  assert.equal(primeiro.todos('circle').length, 1);
  const final = mostrar(texto);
  assert.match(final.todos('svg')[0]!.attrs.viewBox!, /^0 0 290 /);
  assert.equal(final.todos('circle').length, 2);
  assert.equal(animacoes, 1);
  const area = final.todos('div').find(el => el.attrs.role === 'slider')!;
  area.onkeydown!({ key: 'ArrowRight', preventDefault() {} });
  assert.match(area.attrs['aria-valuetext']!, /ter.*-R\$ 20,00/);
  assert.match(String(mostrar(inicio)), /Não deu para desenhar.*tipo/s);
  const categorias = ['a', 'b', 'c', 'd', 'e', '<script>'];
  const rosca = mostrar(bloco({ tipo: 'rosca', categorias, series: [{ nome: 'A', valores: [6, 5, 4, 3, 2, 1] }] }));
  assert.equal(rosca.todos('circle').length, 5);
  assert.match(String(rosca), /Outros/);
  rosca.todos('button')[0]!.eventos.click!();
  assert.equal(rosca.todos('tbody')[0]!.todos('tr').length, 6);
  assert.match(String(rosca), /<script>/);
  assert.equal(rosca.todos('script').length, 0);
  const negativos = mostrar(bloco({ ...dados, tipo: 'rosca', series: [{ nome: 'Loja', valores: [-2, 0, 5] }] }));
  assert.equal(negativos.todos('circle').length, 0);
  assert.equal(negativos.todos('path').length, 3);
  const destaques = mostrar(bloco({ tipo: 'numeros', itens: [{ nome: 'Vendas', valor: '1.240,50', formato: 'real', antes: 980 }] }), false, 'valores');
  assert.match(String(destaques), /R\$ 1\.240,50.*↑ Antes R\$ 980,00/);
  const destaque = destaques.todos('div').find(el => el.attrs.role === 'slider')!;
  assert.match(destaque.attrs['aria-valuetext']!, /Vendas, Valor R\$ 1\.240,50, Antes R\$ 980,00/);
  largura = 760;
  const series = Array.from({ length: 8 }, (_, i) => ({ nome: 'Loja ' + i, valores: [i + 1] }));
  const barras = mostrar(bloco({ tipo: 'barra', categorias: ['Uma categoria bem longa para celular'], series }), false, 'dois');
  assert.match(barras.todos('svg')[0]!.attrs.viewBox!, /^0 0 760 /);
  assert.match(String(barras), /Outras/);
  assert.deepEqual(barras.todos('path').map(p => p.attrs.fill), Array.from({ length: 6 }, (_, i) => 'var(--g' + (i + 1) + ')'));
  let copiado = '';
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (s: string) => { copiado = s; } } });
  barras.todos('button')[1]!.eventos.click!();
  assert.match(copiado, /Loja 0\t1\n/);
  assert.match(copiado, /Loja 7\t8$/);
  assert.doesNotMatch(copiado, /Outras/);
  assert.equal(barras.todos('path').length, 6);
  barras.todos('button')[0]!.eventos.click!();
  assert.equal(barras.todos('tbody')[0]!.todos('tr').length, 8);
  for (const op of [{ formato: 'porcento' }, { titulo: 'Taxa de conversão' }, { titulo: 'Receita média', formato: 'real' },
    { series: series.map(s => ({ ...s, nome: s.nome + ' (média)' })) }]) {
    const taxas = mostrar(bloco({ tipo: 'barra', categorias: ['Hoje'], series, ...op }), false, '');
    assert.doesNotMatch(String(taxas), /Outras|Loja 6|Loja 7/);
    assert.match(String(taxas), /Loja 0.*Loja 5.*demais séries estão na tabela/s);
    assert.equal(taxas.todos('path').length, 6);
    taxas.todos('button')[0]!.eventos.click!();
    assert.equal(taxas.todos('tbody')[0]!.todos('tr').length, 8);
    assert.match(String(taxas.todos('tbody')[0]), /Loja 7/);
  }
});
