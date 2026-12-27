// O Dr. Lune melhora o próprio código: numa cópia, com teste, com o sim do dono e com volta. Um programa pequeno de
// verdade (tipos, testes e tsx) faz o papel do DarkLune.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { diferencaDeTexto, Melhorias, paralelismo, testesQueTocam, type Rodar } from '../src/casa/melhorias.ts';
import { ficha, fim, montarCasa, type Roteiro } from './casa-ajuda.ts';

const REPO = path.resolve(import.meta.dirname, '..');
function programa(rodar?: Rodar) {
  const raiz = mkdtempSync(path.join(tmpdir(), 'mini-')); const por = (r: string, t: string, onde = raiz) => { mkdirSync(path.dirname(path.join(onde, r)), { recursive: true }); writeFileSync(path.join(onde, r), t); };
  symlinkSync(path.join(REPO, 'node_modules'), path.join(raiz, 'node_modules'), 'junction');
  por('package.json', '{"type":"module"}'); copyFileSync(path.join(REPO, 'tsconfig.json'), path.join(raiz, 'tsconfig.json'));
  por('src/conta.ts', 'export const meia = (n: number): number => n / 3;\n'); por('src/uso.ts', "import { meia } from './conta.ts';\nexport const dobroDaMeia = (n: number) => meia(n) * 2;\n");
  por('src/app/server-main.ts', "import { meia } from '../conta.ts';\nconsole.log('abriu', meia(4));\n"); por('src/casa/aprovacoes.ts', 'export const sim = false;\n');
  mkdirSync(path.join(raiz, 'src/app'), { recursive: true }); copyFileSync(path.join(REPO, 'src/app/melhoria-guarda.mjs'), path.join(raiz, 'src/app/melhoria-guarda.mjs'));
  por('tests/uso.test.ts', "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { dobroDaMeia } from '../src/uso.ts';\ntest('zero', () => assert.equal(dobroDaMeia(0), 0));\n");
  por('tests/outro.test.ts', "import { test } from 'node:test';\ntest('nada a ver', () => {});\n");
  por('data/segredo.txt', 'x'); por('.env', 'CHAVE=1');
  const oficina = mkdtempSync(path.join(tmpdir(), 'oficina-')); const m = new Melhorias({ raiz, oficina: () => oficina, rodar });
  const abrirPrograma = () => execFileSync(process.execPath, ['--import', 'tsx', '--import', './src/app/melhoria-guarda.mjs', 'src/app/server-main.ts'], { cwd: raiz, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH } });
  return { raiz, m, por, abrirPrograma, ler: (r: string) => readFileSync(path.join(raiz, r), 'utf8') };
}
const TESTE = "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { meia } from '../src/conta.ts';\ntest('metade de 4 é 2', () => assert.equal(meia(4), 2));\n";
const CERTO = 'export const meia = (n: number): number => n / 2;\n';

test('a tela só alcança seus consumidores e o núcleo alcança toda a bateria', () => {
  const { raiz, por } = programa();
  por('tests/painel.test.ts', "import '../src/app/tela/painel.js'");
  por('tests/menu.test.ts', "import '../src/app/tela/menu.js'");
  por('tests/tipo.test.ts', "import type { Conta } from '../src/conta.ts'");
  assert.deepEqual(testesQueTocam(raiz, ['src/app/tela/menu.js']), ['tests/menu.test.ts']);
  assert.deepEqual(testesQueTocam(raiz, ['src/conta.ts']), ['tests/uso.test.ts']);
  assert.equal(testesQueTocam(raiz, ['src/casa/aprovacoes.ts']).length, 5);
});

test('paralelismo respeita a memória livre e reserva um núcleo', () => {
  const gb = 2 ** 30;
  assert.deepEqual([1, 3.5, 4, 12].map(n => paralelismo(n * gb, 12)), [2, 3, 4, 4]);
  assert.equal(paralelismo(8 * gb, 3), 2);
  assert.equal(paralelismo(8 * gb, 4), 3);
});

test('três regressões confirmadas param a fila; instável e antiga não contam', async () => {
  const chamadas: string[] = [];
  let ativos = 0;
  const { m, por, raiz } = programa(async (args, { cwd, env }) => {
    if (!args.includes('--test')) return { code: 0, saida: '' };
    const t = args.at(-1)!;
    const fase = path.basename(env.NIGHT_TEST_DATABASE_URL!)[0]!;
    if (fase !== 'b') assert.equal(ativos, 0);
    chamadas.push(fase + t);
    ativos++;
    await new Promise(resolve => setImmediate(resolve));
    ativos--;
    if ((cwd === raiz && !t.includes('01.')) || (fase === 'r' && t.includes('00.')) || t.includes('novo'))
      return { code: 0, saida: '# pass 1' };
    return { code: 1, saida: 'not ok 1 - conta' };
  });
  for (let i = 0; i < 20; i++) por(`tests/${String(i).padStart(2, '0')}.test.ts`, "import '../src/conta.ts'");
  const { id } = m.abrir('dr-night', 'metade');
  por('src/conta.ts', CERTO, m.copia(id));
  por('tests/novo.test.ts', TESTE, m.copia(id));
  const r = await m.conferir(id);
  assert.equal(chamadas[0], 'btests/novo.test.ts');
  assert.match(r.problemas.join(), /3 de 22 arquivos/);
  assert.doesNotMatch(r.problemas.join(), /00\.test|01\.test/);
  assert.equal(chamadas.filter(x => x.startsWith('r')).length, 5);
  assert.equal(chamadas.filter(x => x.startsWith('o')).length, 4);
  assert.ok(!chamadas.includes('btests/19.test.ts'));
});

test('entre testes igualmente próximos, a próxima volta chama o mais demorado primeiro', async () => {
  const ordem: string[] = [];
  const { m, por } = programa(async args => {
    if (args.includes('--test')) {
      const arquivo = args.at(-1)!;
      ordem.push(arquivo);
      if (arquivo === 'tests/z.test.ts') await new Promise(resolve => setTimeout(resolve, 80));
    }
    return { code: 0, saida: '# pass 1' };
  });
  const { id } = await m.abrirObra('dr-night', 'testes', new AbortController().signal);
  for (const n of [1, 2]) {
    ordem.length = 0;
    for (const nome of ['a', 'z']) por(`tests/${nome}.test.ts`, '// ' + n, m.copia(id));
    assert.ok((await m.conferir(id, true)).ok);
    assert.equal(ordem[0], n === 1 ? 'tests/a.test.ts' : 'tests/z.test.ts');
  }
});

test('cancelamento não inicia outros testes e remove o banco temporário', async () => {
  const controle = new AbortController();
  let banco = '';
  const { m, por } = programa(async (args, { env }) => {
    if (args.includes('--test')) {
      assert.equal(banco, '');
      banco = env.NIGHT_TEST_DATABASE_URL!.slice('pglite:'.length);
      mkdirSync(banco);
      controle.abort();
    }
    return { code: 0, saida: '' };
  });
  const { id } = m.abrir('dr-night', 'metade');
  por('src/conta.ts', CERTO, m.copia(id));
  por('tests/novo.test.ts', TESTE, m.copia(id));
  await assert.rejects(m.conferir(id, false, controle.signal), { name: 'AbortError' });
  assert.ok(banco && !existsSync(path.dirname(banco)));
});

test('a diferença mostra só o que mudou, e os testes certos rodam', () => {
  assert.equal(diferencaDeTexto('a\nb\nc\nd', 'a\nB\nc\nd'), ' a\n-b\n+B\n c\n d');
  const { raiz } = programa(); assert.deepEqual(testesQueTocam(raiz, ['src/conta.ts']), ['tests/uso.test.ts']);
});

test('do erro ao conserto: cópia, travas, teste que prova, sim, e a volta', async () => {
  const { raiz, m, por, abrirPrograma, ler } = programa(); const x = m.abrir('dr-night', 'a metade sai errada'); const c = m.copia(x.id);
  assert.ok(existsSync(path.join(c, 'src/conta.ts'))); assert.equal(existsSync(path.join(c, 'data')), false); assert.equal(existsSync(path.join(c, '.env')), false);
  const falha = async (re: RegExp) => { const r = await m.conferir(x.id); assert.equal(r.ok, false); assert.match(r.problemas.join('\n'), re); };
  await falha(/nada mudou/);
  por('src/conta.ts', CERTO, c); await falha(/falta um teste novo/);
  por('tests/metade.test.ts', TESTE.replace('meia(4), 2', 'meia(0), 0'), c); await falha(/passa também sem a sua mudança/); assert.match(readFileSync(path.join(c, 'src/conta.ts'), 'utf8'), /\/ 2/, 'a cópia fica como estava');
  por('src/conta.ts', 'export const meia = (n: number): string => n / 2;\n', c); await falha(/verificador de tipos/);
  por('src/conta.ts', 'export const meia = (n: number): number => n / 2 + 1;\n', c); por('tests/metade.test.ts', TESTE, c); await falha(/arquivos de teste falharam/);
  por('src/conta.ts', CERTO, c);
  // As travas: o sim do dono, teste antigo, dependência e apagar.
  por('src/casa/aprovacoes.ts', 'export const sim = true;\n', c); await falha(/só ele muda/); copyFileSync(path.join(raiz, 'src/casa/aprovacoes.ts'), path.join(c, 'src/casa/aprovacoes.ts'));
  const velho = ler('tests/uso.test.ts'); por('tests/uso.test.ts', `${velho}// oi\n`, c); await falha(/já existia/); por('tests/uso.test.ts', velho, c);
  por('package.json', '{"type":"module","dependencies":{}}', c); await falha(/não muda por aqui/); copyFileSync(path.join(raiz, 'package.json'), path.join(c, 'package.json'));
  rmSync(path.join(c, 'tests/outro.test.ts')); await falha(/não se apaga/); copyFileSync(path.join(raiz, 'tests/outro.test.ts'), path.join(c, 'tests/outro.test.ts'));

  const r = await m.conferir(x.id); assert.deepEqual(r.problemas, []); assert.ok(r.ok); assert.match(r.diferenca, /-export const meia.*3;\n\+export const meia.*2;/); assert.match(ler('src/conta.ts'), /3;/, 'o programa não muda antes do sim');
  por('src/uso.ts', `${ler('src/uso.ts')}// depois do sim\n`, c); assert.throws(() => m.porNoLugar(x.id, r.chave, 'x'), /mudou depois do sim/); copyFileSync(path.join(raiz, 'src/uso.ts'), path.join(c, 'src/uso.ts'));
  m.porNoLugar(x.id, r.chave, 'A metade agora sai certa'); assert.match(ler('src/conta.ts'), /2;/); assert.ok(existsSync(path.join(raiz, 'tests/metade.test.ts'))); assert.equal(existsSync(c), false); assert.ok(existsSync(path.join(REPO, 'node_modules/tsx')), 'o atalho sai, as dependências ficam');
  assert.match(abrirPrograma(), /abriu 2/); m.abriuBem(); assert.equal(existsSync(path.join(raiz, '.melhorias/pendente.json')), false); assert.match(abrirPrograma(), /abriu 2/);
  await m.desfazer(x.id); assert.match(ler('src/conta.ts'), /3;/); assert.equal(existsSync(path.join(raiz, 'tests/metade.test.ts')), false); assert.equal(m.achar(x.id).estado, 'desfeita');
});

test('a melhoria não deixa o programa abrir: ele volta sozinho na abertura seguinte', async () => {
  const { m, por, abrirPrograma, ler } = programa(); const x = m.abrir('dr-night', 'a metade sai errada'); const c = m.copia(x.id);
  por('src/conta.ts', `${CERTO}if (process.argv[1]?.endsWith('server-main.ts')) throw new Error('quebrou');\n`, c); por('tests/metade.test.ts', TESTE, c);
  const r = await m.conferir(x.id); assert.ok(r.ok, r.problemas.join('\n')); m.porNoLugar(x.id, r.chave, 'A metade agora sai certa');
  assert.throws(abrirPrograma); const s = abrirPrograma(); assert.match(s, /Voltei ao que era antes/); assert.match(s, /abriu 1\.3/); assert.match(ler('src/conta.ts'), /3;/); assert.match(m.achar(x.id).motivo!, /não abriu/);
});

test('na casa: só quem comanda tem as ferramentas, e o não do dono não muda nada; o que ele pediu entra direto e reabre', async () => {
  const { raiz, por, ler } = programa(); let roteiro: Roteiro = () => fim('oi');
  const c = await montarCasa((x) => roteiro(x), [ficha('dr-night', { comanda: true, criaBots: true }), ficha('design')], { raizDoPrograma: raiz, perguntar: async (p) => `{"pediu": ${/<acao>Mudar o código/.test(p) && /<dono>vai/.test(p)}}` });
  try {
    const usar = async (nome: string, args: Record<string, unknown>, dele = true) => { let saiu: { texto: string; erro: boolean } | null = null; roteiro = async (x) => { const r = await x.porta!.usar(nome, args); saiu = { texto: r.texto, erro: r.erro }; return fim('feito'); }; if (dele) await c.conversar('bot:dr-night', 'vai'); else { await c.casa.conversas.enviar('bot:dr-night', { texto: 'chegou um aviso' }); await c.ate(() => saiu !== null, 30_000); } return saiu as { texto: string; erro: boolean } | null; };
    const a = await usar('codigo_copiar', { pedido: 'a metade de um número sai errada' }); const id = /Cópia (m\w+) pronta em (\S+)\. /.exec(a!.texto)!;
    por('src/conta.ts', CERTO, id[2]!); por('tests/metade.test.ts', TESTE, id[2]!);
    const reabriu: string[] = []; c.casa.reabrir = (x) => { reabriu.push(x); return true; };
    const aviso = (estado: string) => c.ate(async () => (await c.casa.store.avisos()).find(a => a.titulo === `Cópia ${id[1]}: ${estado}`), 30_000);
    // Sem fala do dono (um aviso, uma rotina), a mudança mostra o cartão.
    const pedido = usar('codigo_entregar', { id: id[1], resumo: 'A metade sai certa', motivo: 'Dividia por 3' }, false);
    const cartao = await c.ate(async () => c.casa.aprovacoes.doBot('dr-night')[0]); assert.match(cartao!.detalhe, /Dividia por 3[\s\S]*passaram[\s\S]*\+export const meia/);
    await c.fazer('aprovar', { id: cartao!.id, sim: false });
    assert.match((await pedido)!.texto, /Entrega em andamento/);
    const recusa = await aviso('não terminou');
    assert.equal(recusa.tipo, 'falha'); assert.match(recusa.texto, /disse não/);
    assert.match(ler('src/conta.ts'), /3;/); assert.deepEqual(reabriu, []);
    // Pedido dele nesta conversa: entra sem cartão, e o programa é chamado para reabrir.
    // O aviso confirma que a entrega em segundo plano terminou.
    const outra = await usar('codigo_entregar', { id: id[1], resumo: 'A metade sai certa', motivo: 'Dividia por 3' });
    assert.match(outra!.texto, /Entrega em andamento/);
    const entrega = await aviso('entregue');
    assert.equal(entrega.tipo, 'resposta'); assert.match(entrega.texto, /O programa vai reabrir sozinho/);
    assert.deepEqual(reabriu, ['A metade sai certa']); assert.match(ler('src/conta.ts'), /2;/); assert.equal(c.casa.aprovacoes.doBot('dr-night').length, 0);
    const l = await c.ler('melhorias') as { lista: { id: string; estado: string }[] }; assert.equal(l.lista[0]!.estado, 'no-ar'); await c.fazer('melhoria-desfazer', { id: l.lista[0]!.id }); assert.match(ler('src/conta.ts'), /3;/);
    let negada = false;
    roteiro = async ({ porta }) => {
      const r = await porta.usar('codigo_copiar', { pedido: 'quero mudar o programa' });
      negada = r.erro;
      return fim('ok');
    };
    await c.conversar('bot:design', 'tenta');
    assert.ok(negada, 'quem não comanda não pode copiar o programa');
  } finally { await c.fechar(); }
});

test('conserto com arquivo novo prova pela falta dele; teste quebrado não prova', async () => {
  const { m, por } = programa();
  const { id } = m.abrir('dr-night', 'criar o dobro'); const c = m.copia(id);
  por('src/dobro.ts', 'export const dobro = (n: number): number => n * 2;\n', c);
  por('tests/dobro.test.ts', "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { dobro } from '../src/dobro.ts';\ntest('dobro', () => assert.equal(dobro(2), 4));\n", c);
  const certa = await m.conferir(id); assert.deepEqual(certa.problemas, []); assert.equal(certa.ok, true);
  // Falha sem a mudança por outro arquivo que não existe: não prova nada.
  por('src/conta.ts', CERTO, c); por('src/dobro.ts', "import './conta.ts';\nexport const dobro = (n: number): number => n * 2;\n", c);
  por('tests/dobro.test.ts', "import { test } from 'node:test';\nimport { readFileSync } from 'node:fs';\nif (readFileSync(new URL('../src/conta.ts', import.meta.url), 'utf8').includes('/ 3')) process.exit(1);\ntest('nada', () => {});\n", c);
  assert.match((await m.conferir(id)).problemas.join(), /precisa falhar num assert/);
});

test('falha que já existia ou que some sozinha não culpa o conserto; falha nova culpa', async () => {
  for (const nova of [true, false]) {
  const { m, por } = programa();
  por('tests/velho.test.ts', "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { meia } from '../src/conta.ts';\ntest('já quebrado', () => assert.equal(typeof meia, 'string'));\n");
  por('tests/lento.test.ts', "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { existsSync, writeFileSync } from 'node:fs';\nimport '../src/conta.ts';\ntest('instável', () => { const ja = existsSync('rodou'); writeFileSync('rodou', ''); assert.ok(ja); });\n");
  if (nova) por('tests/tres.test.ts', "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { meia } from '../src/conta.ts';\ntest('de seis', () => assert.equal(meia(6), 2));\n");
  const { id } = m.abrir('dr-night', 'consertar a metade'); const c = m.copia(id);
  por('src/conta.ts', CERTO, c); por('tests/conta.test.ts', TESTE, c);
  const r = await m.conferir(id); const problemas = r.problemas.join('\n');
  assert.equal(r.ok, !nova, problemas);
  if (nova) { assert.match(problemas, /1 de \d+ arquivos/); assert.match(problemas, /tres\.test\.ts/); assert.doesNotMatch(problemas, /velho|lento/); }
  else assert.match(r.testes, /Já falhava antes da mudança: tests\/velho\.test\.ts/);
  }
});
