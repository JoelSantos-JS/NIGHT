import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { arquivoDaTela, paginaDoPainel, versaoDaTela } from '../src/app/tela.ts';

const PASTA = new URL('../src/app/tela/', import.meta.url);
const js = Object.fromEntries(readdirSync(PASTA).filter((n) => n.endsWith('.js')).map((n) => [n, readFileSync(new URL(n, PASTA), 'utf8')]));
const http = readFileSync(new URL('../src/casa/http.ts', import.meta.url), 'utf8');

test('guardar como habilidade só oferece ao dono e encaminha o ID da rodada pronta sem copiar a conversa', async () => {
  const app = { resumo: { pessoa: '', bots: [{ nome: 'lider', comanda: true }] }, ir() {} };
  const envios: any[] = [];
  const guardar = runInNewContext(js['conversa.js']!.match(/function guardarComoHabilidade\([\s\S]*?\n}/)![0] + '\nguardarComoHabilidade', {
    app, andando: () => false, fazer: async (acao: string, d: object) => envios.push({ acao, ...d }),
  });
  const m = { estado: 'feita', autor: 'arte', texto: 'privado', meta: { status: 'pronto', rodada: 'r123', passos: ['privado'] } };
  assert.ok(!guardar({ ...m, estado: 'falhou' }));
  await guardar(m).fn();
  assert.equal(envios[0].acao, 'enviar');
  assert.equal(envios[0].canal, 'bot:lider');
  assert.match(envios[0].texto, /habilidade_do_trabalho.*r123.*arte/);
  assert.doesNotMatch(envios[0].texto, /privado/);
  app.resumo.pessoa = 'visita';
  assert.ok(!guardar(m));
});

test('conclusão fora das últimas 60 busca só a mensagem e limpa o rascunho', async () => {
  const m = { id: 'antiga', seq: 1, estado: 'trabalhando', meta: {} };
  const novas = Array.from({ length: 60 }, (_, i) => ({ ...m, seq: i + 2, id: String(i), estado: 'feita' }));
  const pedidos: string[] = [];
  let exibida = '';
  const painel = runInNewContext(js['conversa.js']!.match(/function painel\([\s\S]*?\n}/)![0] + '\npainel', {
    app: { resumo: { pessoa: 'visitante' } }, h: () => ({ addEventListener() {}, querySelectorAll: () => [] }),
    document: { addEventListener() {} }, juntar() {}, trocar() {}, dia() {}, andando: () => false,
    setInterval() {}, compositor: () => ({}),
    linhaDeMensagem(x: typeof m, ctx: any) {
      if (x.id === m.id) exibida = ctx.vivos.get(x.id)?.rascunho || (x as any).texto;
    },
    async ler(rota: string, q: { id?: string }) {
      pedidos.push(rota + '/' + (q.id ?? ''));
      if (rota === 'mensagem') return { ...m, estado: 'feita', texto: 'Pronto.' };
      return { mensagens: pedidos.length === 1 ? [m] : novas, vivos: [], cursos: [{ id: m.id, rascunho: 'Parcial' }] };
    },
  })({}, { id: 'grupo' });
  await painel.carregar();
  await painel.carregar();
  assert.equal(exibida, 'Parcial');
  painel.ouvir({ tipo: 'mensagem', canal: 'grupo', id: m.id });
  await new Promise(ok => setImmediate(ok));
  assert.deepEqual(pedidos.slice(2), ['mensagem/antiga']);
  assert.equal(exibida, 'Pronto.');
});

test('o lote exige que cada tarefa continue parada no servidor', async () => {
  const fonte = js['tarefas.js']!.match(/const marcar = [\s\S]*?\n  }/)![0];
  const item = { id: 't', estado: 'blocked' };
  const envios: any[] = [];
  const todas = runInNewContext(fonte + '\ntodas', {
    fazer: async (_acao: string, d: object) => envios.push(d), confirmar: () => true,
    arvore: new Map([[item.id, item]]), atualizar() {},
  });
  await todas([item]);
  assert.equal(envios[0].estadoEsperado, 'blocked');
});

test('a pesquisa solta só altera a própria frente no Escritório', () => {
  const ouvir = js['escritorio.js']!.match(/ouvir\(e\) \{[\s\S]*?\n    }/)![0];
  const bot = 'arte', frente = 'a';
  const evento = { tipo: 'vivo', bot, frente, ferramenta: 'Read', ajuda: [{ id: 'b' }] };
  const principal = { bot, ferramenta: 'Write' };
  for (const outros of [[], [principal]]) {
    const dados = { vivos: [...outros, { bot, frente, desde: 'início' }, { bot, frente: 'b' }] };
    const vivos = runInNewContext('({' + ouvir + '}).ouvir(evento); dados.vivos', { dados, evento, sincronizar() {} });
    assert.equal(vivos.find((v: any) => !v.frente)?.ferramenta, outros[0]?.ferramenta);
    assert.equal(vivos.find((v: any) => v.frente === frente).ferramenta, 'Read');
    assert.equal(vivos.find((v: any) => v.frente === frente).desde, 'início');
    assert.equal(vivos.find((v: any) => v.frente === frente).ajuda, undefined);
    assert.equal(vivos.length, dados.vivos.length);
  }
});

test('troca de bot descarta a entrega anterior no detalhe', () => {
  const fonte = js['tarefas.js']!.match(/function mostrarDetalhe\(t\) \{[\s\S]*?\n  }/)![0];
  const painel = { dataset: {}, querySelector: () => ({ children: ['anterior'] }) };
  const copias: string[] = [];
  const consultas: string[] = [];
  const mostrar = runInNewContext(fonte + '\nmostrarDetalhe', {
    painel, dados: { mensagens: [] }, app: { resumo: { canais: ['a', 'b'].map(nome => ({ nome, tipo: 'direto' })) }, bot() {} },
    h: () => ({ append: (x: string) => copias.push(x) }),
    ler: async (_rota: string, q: any) => { consultas.push(q.tarefa); return { mensagens: [] }; },
    pedidoInteiro() {}, trocar() {}, icone() {}, fechar() {}, avatar() {}, nome() {}, data() {}, ESTADOS: {},
    literal() {}, principal() {}, acao() {}, arvore: new Map(),
  });
  for (const dono of ['a', 'a', 'b']) mostrar({ id: 't', dono, estado: 'done', partes: [] });
  assert.deepEqual(copias, ['anterior']);
  assert.deepEqual(consultas, ['t', 't', 't']);
});

test('responder sem iniciar mantém a janela e a nota digitada', async () => {
  const fonte = js['tarefas.js']!.match(/function principal\(t,[\s\S]*?\n  }/)![0];
  const nota = { value: 'Detalhes', focus() {} };
  let fechou = false, iniciou = false;
  let enviar: () => Promise<void>;
  const principal = runInNewContext(fonte + '\nprincipal', {
    EU: 'voce', h: () => ({}), literal() {}, campo() {}, area: () => nota, acao: (_c: string, _t: string, fn: Function) => fn,
    fazer: async () => ({ iniciou, texto: 'Aviso' }), atualizar() {}, trocar() {},
    janela(_titulo: string, itens: any[]) { enviar = itens.at(-1); return { fechar() { fechou = true; } }; },
  });
  principal({ id: 'a', estado: 'blocked', motivo: 'pergunta: Qual?' })();
  await enviar!();
  assert.equal(fechou, false);
  assert.equal(nota.value, 'Detalhes');
  iniciou = true;
  await enviar!();
  assert.equal(fechou, true);
});

test('lista, push e clique usam o mesmo destino dos avisos', () => {
  const app = js['app.js']!;
  const destino = runInNewContext(app.match(/function doAviso\(onde\)[\s\S]*?\n}/)![0] + '\ndoAviso');
  for (const [onde, rota] of Object.entries({ equipe: 'equipe', garimpo: 'garimpo', rotinas: 'ajustes/rotinas',
    'arquivo:a/b': 'arquivo/a/b', 'bot:arte': 'conversa/bot%3Aarte', '': 'inicio' })) assert.equal(destino(onde), '#/' + rota);
  assert.match(js['ajustes.js']!, /href: doAviso\(a.onde\)/);
  assert.match(app, /location.replace\(doAviso\(/);
  assert.match(app, /app.ir\(doAviso\(/);
});

test('um resumo atrasado não desfaz a parada mais recente', async () => {
  const fonte = js['app.js']!.split('let pedindo')[1]!.split('let avisou')[0]!;
  const app = { resumo: { vivos: ['arte'] } };
  const fila: ((r: object) => void)[] = [];
  const resumo = runInNewContext('let pedindo' + fonte.replace('export ', '') + '\nresumo', {
    app, ler: () => new Promise(ok => fila.push(ok)), setTimeout: (fn: Function) => fn(),
    pintarTime() {}, faixaDaTela() {}, lado() {}, atual: null,
  });
  const antigo = resumo();
  await Promise.resolve();
  const novo = resumo();
  await Promise.resolve();
  fila[1]!({ vivos: [] });
  await novo;
  fila[0]!({ vivos: ['arte'] });
  await antigo;
  assert.deepEqual(app.resumo.vivos, []);
});

function montarRotinas(dados: object, extras: object) {
  const fonte = js['rotinas.js']!.replace(/^import .*$/gm, '').replaceAll('export ', '');
  return runInNewContext(fonte + '\nrotinas', {
    ler: async () => ({ rotinas: [], vigias: [], gatilhos: [], paineis: [], prazos: [], ...dados }),
    app: { bot() {} }, h() {}, acao() {}, cabeca() {}, iconeBtn() {}, avatar() {}, trocar() {},
    document: { activeElement: { closest() {} } }, ...extras,
  });
}

test('Rotinas preserva o foco exato e a última resposta aberta ao atualizar', async () => {
  for (const alvo of ['summary', 'details details > summary', '.ib', '.rt-liga']) {
    let foco = '';
    function linha(open: boolean) {
      const detalhes = [{ open }, { open }];
      const controles = Object.fromEntries(['summary', 'details details > summary', '.ib', '.rt-liga'].map(s =>
        [s, { closest: (): object => l, focus: () => { foco = s; } }]));
      const l = { dataset: { rotina: 'r' }, querySelectorAll: () => detalhes,
        querySelector: (s: string) => s === 'details' ? detalhes[0] : controles[s] };
      return l;
    }
    const antes = linha(true), depois = linha(false);
    let atual = antes;
    const rotinas = montarRotinas({}, { document: { activeElement: antes.querySelector(alvo) }, trocar() { atual = depois; } });
    await rotinas({ querySelectorAll: () => [atual] });
    assert.equal(foco, alvo);
    assert.deepEqual(depois.querySelectorAll().map(d => d.open), [true, true]);
  }
});

test('Rotinas preserva os nomes e pedidos do usuário na tela em inglês', async () => {
  const g = { nome: 'Responder', pedido: 'Responder' };
  let cru = false;
  const vistos: string[] = [];
  const rotinas = montarRotinas({ vigias: [g], gatilhos: [g], paineis: [{ ...g, arquivo: 'a' }], prazos: [{ oque: g.pedido }] }, {
    semTraduzir(fn: Function) { cru = true; try { return fn(); } finally { cru = false; } },
    h(_tag: string, ...itens: unknown[]) {
      for (const x of itens) if (x === 'Responder') vistos.push(cru ? x : 'Reply');
    },
  });
  await rotinas({ querySelectorAll: () => [] });
  assert.deepEqual(vistos, Array(6).fill('Responder'));
});

test('a página sai com o token deste início, sem nenhum código dentro dela', () => {
  const p = paginaDoPainel('ab12', { sair: true });
  assert.match(p, /name="night-token" content="ab12"/); assert.match(p, /name="night-sair" content="1"/);
  assert.ok(!p.includes('{{')); assert.ok(!/<script(?![^>]*\bsrc=)/.test(p)); assert.ok(!/\son\w+=/.test(p)); assert.ok(!/style=/.test(p));
  assert.match(versaoDaTela(), /^[0-9a-f]{10}$/);
});

test('só sai arquivo da pasta da tela', () => {
  assert.match(arquivoDaTela('/tela/app.js')!.tipo, /javascript/); assert.match(arquivoDaTela('/tela/icone-512.png')!.tipo, /png/); assert.ok(arquivoDaTela('/sw.js')); assert.ok(arquivoDaTela('/night.webmanifest'));
  for (const r of ['/tela/../tela.ts', '/tela/%2e%2e/tela.ts', '/tela/nao-existe.js', '/tela/index.html', '/tela/', '/tela/a/b.js']) assert.equal(arquivoDaTela(r), null, r);
});

test('cada módulo importa só o que o outro exporta', () => {
  const exporta = (n: string) => new Set([...js[n]!.matchAll(/export (?:async )?(?:function\*?|const|let|class) ([\w$]+)/g)].map((m) => m[1]!).concat([...js[n]!.matchAll(/export \{([^}]*)\}/g)].flatMap((m) => m[1]!.split(',').map((x) => x.trim()))));
  for (const [n, c] of Object.entries(js)) for (const m of c.matchAll(/import \{([^}]*)\} from '\.\/([\w.-]+)'/g)) for (const x of m[1]!.split(',').map((y) => y.trim())) assert.ok(exporta(m[2]!).has(x), `${n}: ${x} não sai de ${m[2]}`);
});

// Em 26/12 a tela Mais parou de abrir: ela desenha na hora, não devolve promessa, e o app fazia fn(...).finally.
test('abrir uma tela não supõe que ela devolve promessa', () => {
  assert.match(js['app.js']!, /await fn\(palco, args\)/); assert.doesNotMatch(js['app.js']!, /\bfn\(palco, args\)\s*\./);
});

test('texto do servidor nunca entra como HTML', () => {
  for (const [n, c] of Object.entries(js)) assert.equal([...c.matchAll(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/g)].length, n === 'nucleo.js' ? 1 : 0, n);
  assert.match(js['nucleo.js']!, /t\.innerHTML = `<svg[^`]*\$\{I\[n\] \|\| ''\}<\/svg>`/);
});

test('tudo que a tela pede existe no servidor', () => {
  for (const [n, c] of Object.entries(js)) {
    for (const m of c.matchAll(/\b(?:ler|fazer)\('([\w-]+)'/g)) assert.ok(http.includes(`'${m[1]}'`) || new RegExp(`\\b${m[1]}[:(]`).test(http), `${n} pede ${m[1]}`);
  }
});

test('continuação de pesquisa só com referência ao que veio antes', async () => {
  const { FOLLOW_UP } = await import('../src/app/coordinator.ts'); const { normalize } = await import('../src/router/router.ts');
  assert.ok(FOLLOW_UP.test(normalize('Sim, quero que eu pegue os dados daí também'))); assert.ok(FOLLOW_UP.test(normalize('compara com a UTMify'))); assert.ok(!FOLLOW_UP.test(normalize('meus dados estão salvos?')));
});
