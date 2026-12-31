import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { PGlite } from '@electric-sql/pglite';
import { arquivoDaTela, paginaDoPainel, versaoDaTela } from '../src/app/tela.ts';
import { CasaStore } from '../src/casa/store.ts';
import { rotaDaCasa } from '../src/casa/http.ts';
import { Eventos } from '../src/casa/eventos.ts';
import { Conversas } from '../src/casa/conversas.ts';

const appJs = readFileSync('src/app/tela/app.js', 'utf8');
const conversaJs = readFileSync('src/app/tela/conversa.js', 'utf8');
const turno = () => new Promise(ok => setImmediate(ok));
const nada = () => {};

// DOM mínimo para contar montagens do painel e simular uma página com altura fixa.
class Elemento {
  filhos: Elemento[] = [];
  pai?: Elemento;
  scrollTop = 0;
  clientHeight = 200;
  eventos: Record<string, Function> = {};
  detalhes = [{ open: false }, { open: false }];
  texto = '';
  fios = 0;
  constructor(public id: string) {}
  closest() { return null; }
  get firstChild(): Elemento | null { return this.filhos[0] ?? null; }
  get nextSibling(): Elemento | null {
    const irmaos = this.pai!.filhos;
    return irmaos[irmaos.indexOf(this) + 1] ?? null;
  }
  get scrollHeight(): number { return (this.firstChild?.filhos.length ?? 0) * 30; }
  addEventListener(k: string, f: Function) { this.eventos[k] = f; }
  querySelectorAll(s: string) { return s === 'details' ? this.detalhes : []; }
  querySelector() { return null; }
  contains(el: Elemento) { return this === el || this.filhos.includes(el); }
  getBoundingClientRect() {
    const top = this.pai ? this.pai.filhos.indexOf(this) * 30 - (this.pai.pai?.scrollTop ?? 0) : 0;
    return { top, bottom: top + 30, height: 30 };
  }
  remove() {
    if (this.pai) this.pai.filhos.splice(this.pai.filhos.indexOf(this), 1);
    this.pai = undefined;
  }
  replaceWith(el: Elemento) { this.pai!.insertBefore(el, this); this.remove(); }
  insertBefore(el: Elemento, ref: Elemento | null) {
    el.remove();
    this.filhos.splice(ref ? this.filhos.indexOf(ref) : this.filhos.length, 0, el);
    el.pai = this;
  }
  append(...els: Elemento[]) { for (const el of els) this.insertBefore(el, null); }
}

test('histórico de 1000 mensagens, conclusão isolada e volta ao fim', async t => {
  const mensagens = Array.from({ length: 1000 }, (_, i) => ({
    seq: i + 1, id: String(i + 1), estado: [905, 995].includes(i) ? 'trabalhando' : 'feita',
    criadoEm: '2026-01-01T10:00:00Z', mudouEm: '2026-01-01T10:00:00Z', autor: 'a', meta: {},
  }));
  let montagens = 0, rola!: Elemento, lista!: Elemento;
  const timers = new Set<Function>();
  let selecao: Elemento | null = null;
  const eventos: Record<string, Function> = {};
  const document = {
    addEventListener(k: string, f: Function) { eventos[k] = f; },
    activeElement: null as Elemento | null,
    getSelection: () => ({ isCollapsed: !selecao, containsNode: (el: Elemento) => el.contains(selecao!) }),
  };
  const painel = runInNewContext(conversaJs.match(/function painel\([\s\S]*?\n}/)![0] + '\npainel', {
    app: { resumo: { pessoa: 'visitante' } }, guardarLeitura: () => nada, document, queueMicrotask,
    h(tag: string, filho: Elemento) {
      const el = new Elemento(tag);
      if (tag === 'div.msgs') lista = el;
      if (tag === 'div.rola') { rola = el; el.append(filho); }
      return el;
    },
    juntar: nada, trocar(el: Elemento, ...filhos: Elemento[]) { el.filhos = []; el.append(...filhos); },
    dia: nada, andando: () => false, setInterval: nada, compositor: () => ({}),
    setTimeout(f: Function) { timers.add(f); return f; }, clearTimeout(f: Function) { timers.delete(f); },
    linhaDeMensagem(m: { id: string; texto?: string }, ctx: any) {
      montagens++;
      const el = new Elemento('m-' + m.id);
      el.texto = ctx.vivos.get(m.id)?.rascunho ?? m.texto;
      el.fios = ctx.fios[m.id];
      return el;
    },
    async ler(rota: string, q: { antes?: number; id?: string }) {
      if (rota === 'mensagem') return { ...mensagens[Number(q.id) - 1], estado: 'feita', texto: 'Pronto', mudouEm: '2026-01-01T11:00:00Z' };
      const fim = (q.antes ?? 1001) - 1;
      const cursos = q.antes ? [{ id: '906', revisao: 1, rascunho: 'Escrevendo' }] : [];
      return { mensagens: mensagens.slice(Math.max(0, fim - 60), fim), vivos: [], cursos, fios: { '999': 3 } };
    },
  })({}, { id: 'grupo' });
  const linhas = () => lista.filhos.filter(el => el.id.startsWith('m-'));
  await painel.carregar(true);
  assert.equal(linhas().length, 60);
  const vizinha = linhas().at(-2)!;
  for (let i = 0; i < 16; i++) {
    rola.scrollTop = 0;
    const altura = rola.scrollHeight;
    await rola.eventos.scroll!();
    assert.equal(rola.scrollTop, rola.scrollHeight - altura);
  }
  assert.equal(linhas().length, 1000);
  const antiga = linhas()[905]!;
  assert.equal(antiga.texto, 'Escrevendo');
  antiga.detalhes[1]!.open = true;
  document.activeElement = vizinha;
  selecao = vizinha;
  const topo = rola.scrollTop;
  const antes = montagens;
  painel.ouvir({ tipo: 'mensagem', canal: 'grupo', id: '996' });
  await turno();
  const trocas = montagens - antes;
  assert.equal(rola.scrollTop, topo);
  assert.equal(linhas().at(-2), document.activeElement);
  assert.equal(vizinha.fios, 3);
  assert.equal(linhas()[995]!.texto, 'Pronto');
  selecao = antiga;
  await painel.reconectar();
  await turno();
  assert.equal(linhas()[905], selecao);
  selecao = null;
  eventos.selectionchange!();
  assert.equal(linhas()[905]!.texto, 'Pronto');
  assert.deepEqual(linhas()[905]!.detalhes.map(d => d.open), [false, true]);
  document.activeElement = linhas()[905]!;
  rola.scrollTop = rola.scrollHeight - rola.clientHeight;
  await rola.eventos.scroll!();
  for (const f of [...timers]) f();
  assert.equal(linhas().length, 1000, 'o foco ainda está no histórico');
  document.activeElement = null;
  lista.eventos.focusout!();
  await turno();
  for (const f of [...timers]) f();
  t.diagnostic('No fim: ' + linhas().length + ' mensagens. Montagens na conclusão: ' + trocas);
  assert.equal(linhas().length, 60);
  assert.equal(trocas, 1);
  assert.equal(linhas().at(-2), vizinha);
  rola.scrollTop = 0;
  await rola.eventos.scroll!();
  assert.deepEqual(linhas().find(x => x.id === 'm-906')!.detalhes.map(d => d.open), [false, true]);
});

function receptor(ler: Function, pessoa = '') {
  const textos: string[] = [];
  const montar = runInNewContext(conversaJs.match(/function recomporRascunhos\([\s\S]*?\n}/)![0] + '\nrecomporRascunhos', {
    app: { resumo: { pessoa } }, ler,
  });
  return { textos, ...montar((e: any) => textos.push(e.rascunho), 'c') };
}

test('8000 letras em 80 atualizações no SSE', t => {
  const eventos = new Eventos();
  const chat = new Conversas({ eventos } as ConstructorParameters<typeof Conversas>[0]);
  (chat as any).agora.set('a', { canal: 'c', id: 'm', falas: [], mostras: [], ajuda: [] });
  let bytes = 0, total = 0, acumulado = 0;
  const tela = receptor(() => assert.fail('sequência sem lacuna'));
  eventos.ouvir((e, dados) => {
    const { posicao, revisao, ...anterior } = e as any;
    acumulado += Buffer.byteLength('data: ' + JSON.stringify(anterior) + '\n\n');
    bytes += Buffer.byteLength(dados()); total++;
    tela.ouvir(JSON.parse(dados().slice(6)));
  });
  const texto = 'a'.repeat(8000);
  for (let i = 100; i <= texto.length; i += 100) {
    chat.aoVivo({ bot: 'a', tarefaId: 't', parcial: texto.slice(0, i), chamadas: 0, desde: '2026-01-01T00:00:00Z', ferramenta: null, texto: null } as Parameters<Conversas['aoVivo']>[0]);
  }
  t.diagnostic(total + ' eventos, ' + acumulado + ' → ' + bytes + ' bytes SSE');
  assert.ok(bytes < acumulado / 5);
  assert.equal(total, 80);
  assert.equal(tela.textos.length, total);
  assert.equal(tela.textos.at(-1), texto);
  assert.equal(chat.emCurso('a')?.rascunho, texto);
});

test('revisões perdidas, duplicadas, reinício e atualização durante a busca do estado', async () => {
  const pedidos: string[] = [];
  const tela = receptor(async (rota: string) => {
    pedidos.push(rota);
    return { id: 'm', revisao: 3, rascunho: 'olá🌙' };
  });
  const evento = { tipo: 'vivo', canal: 'c', bot: 'a', id: 'm' };
  const trecho = (revisao: number, posicao: number, trecho: string) => tela.ouvir({ ...evento, revisao, posicao, trecho });
  trecho(1, 0, 'ol');
  trecho(1, 0, 'ol');
  trecho(3, 3, '🌙');
  trecho(4, 5, '!');
  await turno();
  tela.ouvir({ ...evento, revisao: 4, ferramenta: 'atividade' });
  trecho(5, 0, '');
  trecho(6, 0, 'novo');
  tela.sincronizar([{ id: 'm', revisao: 8, rascunho: 'outra' }]);
  trecho(9, 5, ' vez');
  assert.deepEqual(pedidos, ['rascunho']);
  assert.deepEqual(tela.textos, ['ol', 'olá🌙', 'olá🌙!', 'olá🌙!', '', 'novo', 'outra vez']);
});

test('oito bots intercalados, ferramenta e limpeza do texto sem repetir o rascunho', () => {
  const eventos = new Eventos();
  const chat = new Conversas({ eventos } as ConstructorParameters<typeof Conversas>[0]);
  const tela = receptor(() => assert.fail('as revisões são individuais'));
  const ids = Array.from({ length: 8 }, (_, i) => 'bot' + i);
  for (const id of ids) chat['agora'].set(id, {
    canal: 'c', id, fio: null, pessoaId: null, usou: false, falas: [], ajuda: [], guardou: [],
    perguntas: [], mudancas: [], partes: [], mostras: [], aprendeu: [],
  });
  const linhas: string[] = [];
  eventos.ouvir((_, dados) => linhas.push(dados()));
  for (const trecho of ['olá', 'olá 🌙', undefined, '', 'fim']) {
    for (const bot of ids) {
      const parcial = trecho ? bot + ' ' + trecho : trecho;
      chat.aoVivo({ bot, tarefaId: bot, parcial, chamadas: 1, desde: '2026-01-01T00:00:00Z',
        ferramenta: null, texto: null } as Parameters<Conversas['aoVivo']>[0]);
      const e = JSON.parse(linhas.shift()!.slice(6));
      assert.ok(!('rascunho' in e));
      if (trecho === undefined) assert.ok(!('trecho' in e));
      if (trecho === 'olá 🌙') assert.equal(e.trecho, ' 🌙');
      tela.ouvir(e);
      assert.equal(tela.textos.at(-1), chat.emCurso(bot, bot)?.rascunho);
    }
  }
});

test('posição inválida do convidado recupera somente pelo canal permitido', async () => {
  const pedidos: string[] = [];
  const tela = receptor(async (rota: string) => {
    pedidos.push(rota);
    return { cursos: [{ id: 'm', rascunho: 'completo' }] };
  }, 'visitante');
  tela.ouvir({ tipo: 'vivo', id: 'm', canal: 'c', revisao: 1, posicao: 3, trecho: 'pleto' });
  await turno();
  assert.deepEqual(pedidos, ['mensagens']);
  assert.deepEqual(tela.textos, ['completo']);
});

test('100 eventos em dez intervalos de agrupamento com o resumo ainda em andamento', async t => {
  let consultas = 0, ativas = 0, pico = 0;
  const timers: Function[] = [], respostas: Function[] = [];
  const resumo = runInNewContext(appJs.slice(appJs.indexOf('let pedindo ='), appJs.indexOf('let avisou =')).replace('export ', '') + '\nresumo', {
    app: { resumo: {} }, atual: null, pintarTime: nada, faixaDaTela: nada, lado: nada,
    setTimeout: (f: Function) => timers.push(f),
    ler: async () => {
      consultas++; pico = Math.max(pico, ++ativas);
      await new Promise(ok => respostas.push(ok));
      ativas--; return {};
    },
  });
  const pedidos = [];
  for (let i = 0; i < 10; i++) {
    for (let j = 0; j < 10; j++) pedidos.push(resumo());
    timers.splice(0).forEach(f => f());
    await turno();
  }
  for (let i = 0; i < 4; i++) {
    [...respostas.splice(0), ...timers.splice(0)].forEach(f => f());
    await turno();
  }
  await Promise.all(pedidos);
  t.diagnostic(consultas + ' consultas, pico de ' + pico + ' em paralelo');
  assert.equal(pico, 1);
  assert.equal(consultas, 2);
});

test('mesmos bytes estáticos em memória, página personalizada por abertura', () => {
  const arquivo = arquivoDaTela('/tela/app.js')!;
  assert.equal(arquivo.corpo, arquivoDaTela('/tela/app.js')!.corpo);
  assert.equal(arquivo.corpo.toString(), appJs);
  assert.ok(arquivo.extra.ETag?.includes(versaoDaTela()));
  assert.ok(paginaDoPainel('teste-a', { sair: true }).includes('content="teste-a"'));
  const segunda = paginaDoPainel('teste-b');
  assert.ok(segunda.includes('content="teste-b"') && !segunda.includes('teste-a'));
  for (const m of appJs.matchAll(/import\('\.\/([\w-]+\.js)'\), \(m, v.*?=> (.*)/g)) {
    const fonte = arquivoDaTela('/tela/' + m[1])!.corpo.toString();
    for (const [, nome] of m[2]!.matchAll(/m\.(\w+)\(/g)) assert.ok(fonte.includes('function ' + nome + '('));
  }
});

test('prévia em memória, não lidas, fios, arquivadas e recuperação por id', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const sql = readFileSync('src/memory/migrations/024_casa.sql', 'utf8');
  await db.exec(sql.slice(0, sql.indexOf('CREATE TABLE casa_avisos')));
  const store: CasaStore = Object.assign(Object.create(CasaStore.prototype), {
    pool: db, aprovacoes: async () => [], avisosNovos: async () => 0,
  });
  for (const id of ['c', 'vazio', 'arquivo']) await store.garantirCanal({ id, nome: id, tipo: 'grupo', bots: [] });
  await store.mudarCanal('arquivo', { arquivado: true });
  const base = { canal: 'c', autor: 'a', texto: 'texto' };
  await store.criarMensagem(base, 'lida');
  await store.lerCanal('c');
  await store.criarMensagem({ ...base, autor: 'voce' }, 'minha');
  await store.criarMensagem({ ...base, texto: 'z'.repeat(8000), meta: { passos: ['x'.repeat(8000)] } }, 'principal');
  await store.criarMensagem({ ...base, fio: 'principal', estado: 'falhou' }, 'resposta');
  await store.criarMensagem({ ...base, estado: 'parada', meta: { semNovidade: true } }, 'oculta');
  await store.criarMensagem({ ...base, estado: 'fila', meta: { refaz: true } }, 'refazer');
  await store.criarMensagem(base, 'apagada');
  await db.query("DELETE FROM casa_mensagens WHERE id='apagada'");
  const canais = await store.canais(), c = canais.find(x => x.id === 'c')!;
  assert.equal(c.ultima?.id, 'principal');
  assert.equal(c.ultima?.texto.length, 120);
  assert.ok(!('meta' in c.ultima!));
  assert.equal(c.novas, 2);
  assert.equal(canais.find(x => x.id === 'vazio')?.ultima, null);
  const curso = { canal: 'c', id: 'm', rascunho: 'parcial', revisao: 4 };
  const casa = {
    store, o: { orquestra: { botsCompletos: () => [], aoVivo: () => [{ bot: 'a' }] }, erros: () => [] },
    conversas: { emCurso: () => curso }, telaAoVivo: {}, emLigacao: nada,
    comeco: { primeiroUso: nada, nome: nada, idioma: nada },
  };
  async function pedir(rota: string) {
    let retorno;
    const res = { writeHead: nada, end: (s: string) => { retorno = JSON.parse(s); } };
    await rotaDaCasa(casa as any, { method: 'GET' } as any, res as any,
      new URL('http://local.test/api/casa/' + rota), { tokenVale: () => false, local: true, endereco: '' });
    return retorno as any;
  }
  const resumo = await pedir('resumo');
  assert.equal(resumo.canais.length, 2);
  assert.equal(resumo.vivos[0].curso.rascunho, undefined);
  assert.equal((await pedir('resumo?arquivados=1')).canais.length, 3);
  assert.deepEqual(await pedir('rascunho?canal=c&id=m&bot=a'), curso);
  assert.equal(await pedir('rascunho?canal=vazio&id=m&bot=a'), null);
  await store.lerCanal('c');
  assert.equal((await store.canais()).find(x => x.id === 'c')?.novas, 0);
});
