import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, unlinkSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { inicioWindows, podeIniciar } from '../src/app/iniciar-com-windows.ts';
import { rotasDoLider } from '../src/casa/http.ts';
import { CATALOGO } from '../src/casa/painel-do-lider.ts';
// @ts-expect-error O supervisor é JS puro.
import { jaAberto } from '../src/app/sempre-aberto.mjs';

test('só o painel local do navegador no Windows', async () => {
  const env = { NIGHT_SUPERVISOR: 'navegador' };
  assert.equal(podeIniciar(true, 'win32', env), true);
  assert.equal(podeIniciar(false, 'win32', env), false);
  assert.equal(podeIniciar(true, 'linux', env), false);
  assert.equal(podeIniciar(true, 'win32', { ...env, ELECTRON_RUN_AS_NODE: '1' }), false);
  assert.equal(podeIniciar(true, 'win32', {}), false);
  const nome = 'iniciar-com-windows';
  assert.equal(CATALOGO.find(e => e.nome === nome)?.trava, 'nunca');
  await assert.rejects(rotasDoLider({} as never).fazer(nome, { ligar: true }), { status: 403 });
});

test('atalho minimizado e reversível, na pasta de teste com espaço e acento', { skip: process.platform !== 'win32' }, async t => {
  const pasta = mkdtempSync(join(process.cwd(), 'início do usuário '));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const inicio = (ligar?: boolean) => inicioWindows(ligar, pasta, pasta);
  assert.equal(await inicio(), 'off');
  assert.deepEqual(readdirSync(pasta), []);
  assert.equal(await inicio(true), 'on');
  assert.equal(await inicio(true), 'on');
  assert.equal(readdirSync(pasta).length, 1);
  const link = join(pasta, readdirSync(pasta)[0]!);
  const dados = readFileSync(link);
  assert.equal(dados.readUInt32LE(60), 7);
  assert.ok(dados.includes(Buffer.from('"' + join(pasta, 'src/app/sempre-aberto.mjs') + '" --inicializar ', 'utf16le')));
  assert.equal(await inicio(), 'on');
  unlinkSync(link);
  assert.equal(await inicio(), 'off', 'leu do Windows de novo');
  await inicio(true);
  assert.equal(await inicio(false), 'off');
  assert.deepEqual(readdirSync(pasta), []);
});

test('antes de iniciar consulta o DarkLune na porta escolhida, sem abrir servidor', async () => {
  let url = '';
  assert.ok(await jaAberto(4520, async (u: string) => { url = u; return Response.json({ app: 'night' }); }));
  assert.equal(url, 'http://127.0.0.1:4520/api/ola');
  assert.equal(await jaAberto(4520, async () => Response.json({ app: 'outra' })), false);
  assert.equal(await jaAberto(4520, async () => { throw Error(); }), false);
});

test('Ajustes abre sem esperar o Windows, usa a resposta dele e esconde a chave no app e no acesso remoto', async () => {
  const js = readFileSync('src/app/tela/ajustes.js', 'utf8');
  assert.match(js, /d\.inicio && !window\.aoRecorte && inicializacao\(\)/);
  const inicio = js.indexOf('function inicializacao()'), fim = js.indexOf('\nexport ', inicio);
  let acionou: [string, boolean] | undefined;
  const abrir = (resposta: Promise<{ inicio?: string }>, depois = 'off') => {
    const chave: { checked?: boolean; disabled?: boolean; onchange?: () => Promise<void> } = {}, nota = { texto: '' };
    runInNewContext(js.slice(inicio, fim) + '\ninicializacao()', {
      h: (tipo: string, ...itens: unknown[]) => { if (tipo !== 'p.sub') return itens; nota.texto = String(itens[1]); return nota; },
      trocar: (onde: typeof nota, texto: string) => { onde.texto = texto; }, recado: () => {},
      liga: (_: string, checked: boolean, props: object) => ({ e: chave, i: Object.assign(chave, { checked }, props) }),
      ler: () => resposta,
      fazer: async (acao: string, d: { ligar: boolean }) => { acionou = [acao, d.ligar]; return { inicio: depois }; },
    });
    return { chave, nota };
  };
  const espera = abrir(new Promise(() => {}));
  assert.equal(espera.chave.disabled, true);
  assert.match(espera.nota.texto, /Consultando/);
  const pronta = async (r: Promise<{ inicio?: string }>, depois?: string) => { const x = abrir(r, depois); await new Promise(ok => setImmediate(ok)); return x; };
  const ligada = await pronta(Promise.resolve({ inicio: 'on' }));
  assert.deepEqual([ligada.chave.checked, ligada.chave.disabled], [true, false]);
  assert.equal((await pronta(Promise.resolve({ inicio: 'erro' }))).chave.disabled, true);
  assert.match((await pronta(Promise.reject(Error('caiu')))).nota.texto, /Não consegui consultar/);
  const { chave, nota } = await pronta(Promise.resolve({ inicio: 'off' }), 'bloqueado');
  assert.equal(chave.checked, false);
  chave.checked = true;
  await chave.onchange!();
  assert.deepEqual(acionou, ['iniciar-com-windows', true]);
  assert.deepEqual([chave.checked, chave.disabled], [false, false]);
  assert.match(nota.texto, /desativou o atalho/);
});
