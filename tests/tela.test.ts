import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { arquivoDaTela, paginaDoPainel, versaoDaTela } from '../src/app/tela.ts';

const PASTA = new URL('../src/app/tela/', import.meta.url);
const js = Object.fromEntries(readdirSync(PASTA).filter((n) => n.endsWith('.js')).map((n) => [n, readFileSync(new URL(n, PASTA), 'utf8')]));
const http = readFileSync(new URL('../src/casa/http.ts', import.meta.url), 'utf8');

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
  const exporta = (n: string) => new Set([...js[n]!.matchAll(/export (?:async )?(?:function|const|let|class) ([\w$]+)/g)].map((m) => m[1]!).concat([...js[n]!.matchAll(/export \{([^}]*)\}/g)].flatMap((m) => m[1]!.split(',').map((x) => x.trim()))));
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
