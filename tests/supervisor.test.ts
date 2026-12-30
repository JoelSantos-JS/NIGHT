import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as esperar } from 'node:timers/promises';
// @ts-expect-error o supervisor é JS puro
import { Servidor, registrar, vigia } from '../src/app/sempre-aberto.mjs';
// @ts-expect-error módulos do Electron
import { atualizarQuandoLivre, conferirSaude } from '../desktop/lib/atualizar.mjs';
// @ts-expect-error módulos do Electron
import { conferirCopia } from '../desktop/lib/pasta.mjs';

function pasta(t: TestContext) {
  const dir = mkdtempSync(join(process.cwd(), '.supervisor-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('os dois modos usam a mesma guarda, inclusive ao congelar, cair antes de abrir e fechar durante a espera', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'] });
  const dir = pasta(t);
  let filho: any, n = 0;
  t.mock.method(childProcess, 'fork', (_arq: string, _args: string[], op: any) => {
    if (op.stdio === 'inherit') assert.ok(op.execArgv.includes('./src/app/melhoria-guarda.mjs'));
    n++;
    return filho = Object.assign(new EventEmitter(), {
      connected: true, kill: () => filho.emit('close', null),
      send: (m: string) => { if (m === 'fechar') filho.emit('close', 0); },
    });
  });
  for (const terminal of [true, false]) {
    n = 0;
    let motivo = '';
    const s = new Servidor({ programa: dir, terminal, ambiente: { NIGHT_DATA: dir }, cadaMs: 100, tempoMs: 300,
      aoMudar: (m: any) => { motivo = m.motivo; } });
    const pronto = () => filho.emit('message', { tipo: 'pronto', painelUrl: 'http://localhost/' });
    const abriu = s.iniciar();
    pronto(); await abriu;
    filho.emit('message', { tipo: 'vivo', depurando: true });
    t.mock.timers.tick(400);
    assert.ok(s.ligado);
    filho.emit('message', { tipo: 'vivo', depurando: false });
    for (let i = 0; i < 3; i++) t.mock.timers.tick(100);
    assert.equal(s.ligado, false);
    for (let i = 0; i < 4; i++) {
      t.mock.timers.tick(1000 * 2 ** i - 1);
      assert.equal(n, i + 1);
      t.mock.timers.tick(1);
      if (i === 1) pronto();
      filho.emit('close', i === 1 ? 75 : 1);
    }
    assert.match(motivo, /4 tentativas/);
    const deNovo = s.iniciar();
    pronto(); await deNovo;
    filho.emit('close', null);
    await s.parar();
    t.mock.timers.tick(10000);
    assert.equal(n, 6);
    const final = s.iniciar();
    pronto(); await final;
    await s.parar();
    t.mock.timers.tick(10000);
    assert.equal(n, 7);
    const parou = s.iniciar();
    filho.emit('close', 1);
    await s.parar();
    await assert.rejects(parou, /fechado/);
    t.mock.timers.tick(10000);
    assert.equal(n, 8);
  }
});

test('aberturas de 180 s com pulso esgotam as tentativas. Só pronto e estável devolve as quatro', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'] });
  let filho: EventEmitter, n = 0, motivo = '';
  t.mock.method(childProcess, 'fork', () => { n++; return filho = new EventEmitter(); });
  const s = new Servidor({ programa: pasta(t), ambiente: {}, cadaMs: 600_000, esperaMs: 0,
    aoMudar: (m: any) => { motivo = m.motivo; } });
  const cair = (codigo: number | null = null) => {
    t.mock.timers.tick(180_000);
    filho.emit('message', { tipo: 'vivo' });
    filho.emit('close', codigo);
    t.mock.timers.tick(1);
  };
  const abriu = s.iniciar();
  const pronto = () => filho.emit('message', { tipo: 'pronto', painelUrl: 'http://localhost/' });
  // Reinícios pedidos por melhorias depois de pronto continuam sujeitos à janela de 5 min.
  for (let i = 0; i < 5; i++) { pronto(); cair(75); }
  assert.equal(n, 6);
  for (let i = 0; i < 4; i++) cair();
  pronto();
  await abriu;
  t.mock.timers.tick(300_000);
  filho!.emit('message', { tipo: 'vivo' });
  filho!.emit('close', 1);
  t.mock.timers.tick(1);
  assert.equal(n, 11);
  for (let i = 0; i < 4; i++) cair();
  assert.equal(n, 14);
  assert.match(motivo, /4 tentativas/);
});

function falso(t: TestContext, script: string, mudanca = (_m: any) => {}) {
  const programa = pasta(t);
  mkdirSync(join(programa, 'src/app'), { recursive: true });
  writeFileSync(join(programa, 'src/app/server-main.js'), `
    import { appendFileSync, readFileSync } from 'node:fs';
    appendFileSync('vezes', process.env.NIGHT_QUEDA + ' ');
    const n = readFileSync('vezes', 'utf8').trim().split(' ').length;
    process.on('message', m => { if (m === 'fechar') process.exit(0); });
    process.send({ tipo: 'pronto', painelUrl: 'http://localhost/painel' }, () => { ${script} });`);
  const s = new Servidor({ programa, ambiente: { ...process.env, NIGHT_DATA: programa }, execPath: process.execPath,
    aoMudar: mudanca, cadaMs: 50, tempoMs: 500, esperaMs: 20 });
  t.after(() => s.parar(500));
  return { s, ler: (nome = 'servidor.log') => readFileSync(join(programa, nome), 'utf8') };
}

test('morte, congelamento e código 75 reabrem com espera crescente. Fechar cancela', { timeout: 12000 }, async t => {
  const voltou = Promise.withResolvers<void>();
  let n = 0;
  const { s, ler } = falso(t, `
    if (n === 1) process.kill(process.pid, 'SIGKILL');
    if (n === 2) while (true) {}
    if (n === 3) process.exit(75);`, m => { if (m.ligado && ++n === 4) voltou.resolve(); });
  await s.iniciar();
  await voltou.promise;
  await s.parar();
  await esperar(200);
  assert.equal(ler('vezes'), '0 1 1 0 ');
  assert.match(ler(), /congelou/);
  assert.deepEqual([...ler().matchAll(/religando (\d+)/g)].map(m => m[1]), ['20', '40', '80']);
  assert.equal(s.ligado, false);
});

test('o quinto tombo para mesmo se anunciou pronto nas cinco vezes', { timeout: 8000 }, async t => {
  const fim = Promise.withResolvers<string>();
  const { s, ler } = falso(t, 'process.exit(3);', m => { if (m.motivo) fim.resolve(m.motivo); });
  await s.iniciar();
  assert.match(await fim.promise, /4 tentativas/);
  assert.equal(ler('vezes'), '0 1 1 1 1 ');
  assert.match(ler(), /limite/);
});

test('suspensão, PC pesado e resposta zeram o período de silêncio', () => {
  const venceu = vigia(100, 300, 0);
  for (const hora of [100, 200, 90000, 90100, 90200, 90300, 90400, 90500, 90600, 90700, 90800])
    assert.equal(venceu(hora === 90600, hora === 90300, hora), false);
  assert.ok(venceu(false, false, 90900));
});

test('depurador ativo protege a pausa. A última conferência pode recusar a atualização', async t => {
  const { s, ler } = falso(t, `
    process.send({ tipo:'vivo', depurando:true });
    let ocupado = true;
    process.on('message', m => {
      if (m !== 'atualizar') return;
      if (ocupado) { ocupado = false; process.send({tipo:'ocupado'}); }
      else process.send({tipo:'atualizar'}, () => process.exit(0));
    });`);
  await s.iniciar();
  await esperar(800);
  assert.equal(await s.pararSeLivre(), false);
  assert.ok(s.ligado);
  assert.equal(await s.pararSeLivre(), true);
  assert.equal(ler('vezes'), '0 ');
});

test('registro rotativo rejeita textos, chaves e nomes, mesmo misturados com sinais válidos', t => {
  const dir = pasta(t);
  const segredo = 'conversa privada, cliente de teste, token=TESTE';
  writeFileSync(join(dir, 'servidor.log'), ' '.repeat(256 * 1024 - 90));
  for (let i = 0; i < 3; i++) registrar(dir, 'atraso', 1234, [segredo, 'bots', 'ligação']);
  registrar(dir, segredo, 1234);
  registrar(dir, 'erro', segredo);
  assert.deepEqual(readdirSync(dir).sort(), ['servidor.log', 'servidor.log.1']);
  for (const nome of readdirSync(dir)) {
    assert.ok(statSync(join(dir, nome)).size <= 256 * 1024);
    const texto = readFileSync(join(dir, nome), 'utf8');
    assert.match(texto, /atraso 1234 ligação bots/);
    assert.doesNotMatch(texto, /privada|cliente|token|TESTE/);
  }
});

test('espera duas leituras livres e verifica os bytes antes de instalar', async t => {
  const dir = pasta(t);
  mkdirSync(join(dir, 'banco'));
  writeFileSync(join(dir, 'banco/a'), 'abc');
  const estados = [false, true, false, false];
  let instalou = false;
  const s = { ligado: true, pararSeLivre: async () => { assert.equal(estados.length, 0); return true; } };
  await atualizarQuandoLivre(s, dir, () => estados.shift(), () => true, () => { instalou = true; }, 1);
  assert.ok(instalou);
  const copias = join(dir, 'copias'), destino = join(copias, readdirSync(copias)[0]!);
  writeFileSync(join(destino, 'a'), 'abd');
  assert.throws(() => conferirCopia(join(dir, 'banco'), destino), /diferente/);
});

test('cópia impossível reabre a versão anterior e explica. A saúde exige confirmação do banco', async t => {
  const dir = pasta(t);
  mkdirSync(join(dir, 'banco'));
  writeFileSync(join(dir, 'banco.trava'), '1');
  let abriu = 0;
  const s = { ligado: true, pararSeLivre: async () => true, iniciar: async () => abriu++ };
  await assert.rejects(atualizarQuandoLivre(s, dir, () => false, () => true, assert.fail, 1), /banco ainda está aberto/);
  assert.equal(abriu, 1);
  for (const banco of [true, false]) assert.equal(await conferirSaude('http://127.0.0.1/painel',
    async (u: URL) => { assert.equal(u.pathname, '/api/casa/saude'); return Response.json({ vivo: true, banco }); }), banco);
});

test('o aplicativo sabe quando há trabalho, uma vez por mudança, e solta quando o servidor cai', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'] });
  let filho: any;
  t.mock.method(childProcess, 'fork', () => filho = Object.assign(new EventEmitter(), { connected: true, kill() {}, send: () => filho.emit('close', 0) }));
  const mudou: boolean[] = [];
  const s = new Servidor({ programa: pasta(t), ambiente: {}, aoTrabalhar: (sim: boolean) => mudou.push(sim) });
  const abriu = s.iniciar();
  filho.emit('message', { tipo: 'pronto', painelUrl: 'http://localhost/' });
  await abriu;
  for (const trabalhando of [false, true, true, false, false, true]) filho.emit('message', { tipo: 'vivo', trabalhando });
  await s.parar();
  assert.deepEqual(mudou, [true, false, true, false]);
});
