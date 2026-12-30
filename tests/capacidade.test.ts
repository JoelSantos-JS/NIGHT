import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as turno } from 'node:timers/promises';
import { Capacidade } from '../src/bots/capacidade.ts';

const GiB = 1024 ** 3;
const sinal = new AbortController().signal;
const fundo = { conta: 'a', tipo: 'fundo' as const, sinal };

test('50 pedidos, duas contas, voz e dono entram com o fundo cheio e a fila esvazia', { timeout: 3000 }, async () => {
  const vagas = new Capacidade(() => 16 * GiB, 3, 5, () => 12);
  const liberar = Promise.withResolvers<void>();
  const ordem: number[] = [], ativos = new Set<number>(), motivos = new Set<string>();
  const controles = Array.from({ length: 50 }, () => new AbortController());
  let pico = 0, picoConta = 0;
  const pedidos = controles.map((c, i) => vagas.usar({
    conta: i < 30 || i >= 48 ? 'a' : 'b', sinal: c.signal, tipo: i === 48 ? 'voz' : i === 49 ? 'dono' : 'fundo',
    fila: motivo => { if (motivo) motivos.add(motivo); },
  }, async () => {
    ativos.add(i);
    ordem.push(i);
    pico = Math.max(pico, ativos.size);
    picoConta = Math.max(picoConta, [...ativos].filter(j => j < 30).length);
    try {
      await liberar.promise;
      if (i === 1) throw Error('processo morreu');
    } finally { ativos.delete(i); }
  }));
  const fim = Promise.allSettled(pedidos);
  await turno();
  assert.deepEqual(ordem, [0, 1, 2, 30, 31, 48, 49]);
  assert.deepEqual(motivos, new Set(['Na fila por vaga na conta de IA', 'Na fila por vaga no computador']));
  assert.equal(vagas.esperas().reduce((n, f) => n + f.quantidade, 0), 43);
  controles[4]!.abort();
  liberar.resolve();
  const resultados = await fim;
  assert.deepEqual(resultados.flatMap((r, i) => r.status === 'rejected' ? [i] : []), [1, 4]);
  assert.equal(pico, 7);
  assert.equal(picoConta, 3);
  assert.equal(ativos.size, 0);
  assert.deepEqual(vagas.esperas(), []);
  assert.deepEqual(ordem.filter(i => i < 30), Array.from({ length: 30 }, (_, i) => i).filter(i => i !== 4));
  assert.equal(ordem.length, 49);
  await Promise.all(Array.from({ length: 3 }, () => vagas.usar(fundo, async () => {})));
});

test('CPU apertada deixa só um no fundo e, ao liberar, chat e voz passam à frente', async () => {
  let nucleos = 3;
  const vagas = new Capacidade(() => 16 * GiB, 5, 8, () => nucleos);
  const trava = Promise.withResolvers<void>(), ordem: string[] = [];
  const entrar = (nome: string, tipo: 'fundo' | 'dono' | 'voz' = 'fundo') =>
    vagas.usar({ ...fundo, tipo }, async () => { ordem.push(nome); await trava.promise; });
  const todos = [entrar('primeiro'), entrar('segundo'), entrar('chat', 'dono'), entrar('voz', 'voz'),
    entrar('outra voz', 'voz'), entrar('outro chat', 'dono')];
  await turno();
  const antes = ordem.slice();
  nucleos = 5;
  todos.push(entrar('último'));
  await turno();
  const depois = ordem.slice();
  trava.resolve();
  await Promise.all(todos);
  assert.deepEqual(antes, ['primeiro', 'chat', 'voz']);
  assert.deepEqual(depois, [...antes, 'outra voz', 'outro chat']);
  assert.deepEqual(ordem.slice(-2), ['segundo', 'último']);
});

test('sem memória passa um de cada vez, memória volta sem outro pedido, cancelamento ativo libera até leitor travado', { timeout: 3500 }, async () => {
  let livre = 0, motivo = '';
  const vagas = new Capacidade(() => livre, 2, 8, () => 12);
  const primeiro = Promise.withResolvers<void>();
  let entrou = false;
  const unico = vagas.usar(fundo, () => { entrou = true; return primeiro.promise; });
  await turno();
  assert.equal(entrou, true);
  const c = new AbortController(), liberar = Promise.withResolvers<void>();
  const espera = vagas.usar({ ...fundo, sinal: c.signal, fila: m => { motivo = m ?? ''; } }, () => liberar.promise);
  assert.equal(motivo, 'Na fila por memória livre');
  await vagas.usar({ ...fundo, tipo: 'voz' }, async () => {});
  await vagas.usar({ ...fundo, tipo: 'dono' }, async () => {});
  livre = 2 * GiB;
  await new Promise(ok => setTimeout(ok, 1100));
  assert.equal(motivo, '');
  const seguinte = vagas.usar(fundo, async () => 1);
  c.abort();
  assert.equal(await seguinte, 1);
  liberar.resolve();
  primeiro.resolve();
  await Promise.all([espera, unico]);
});

test('pai cede a única vaga ao filho e a recupera, inclusive depois de falha', { timeout: 2000 }, async () => {
  const vagas = new Capacidade(() => 8 * GiB, 1, 1);
  const ordem: string[] = [];
  await vagas.usar(fundo, async () => {
    await assert.rejects(vagas.ceder(() => vagas.usar(fundo, async () => { ordem.push('filho'); throw Error('falhou'); })));
    void vagas.usar(fundo, async () => { ordem.push('próximo'); });
    await turno();
    ordem.push('pai');
  });
  await turno();
  assert.deepEqual(ordem, ['filho', 'pai', 'próximo']);
});

test('queda de memória durante o trabalho não consome as reservas de voz e dono', async () => {
  let livre = 8 * GiB;
  const vagas = new Capacidade(() => livre, 4, 8, () => 12);
  const liberar = Promise.withResolvers<void>();
  const ocupadas = Array.from({ length: 4 }, () => vagas.usar(fundo, () => liberar.promise));
  await turno();
  livre = 0;
  const pedidos = (['voz', 'dono'] as const).map(tipo => vagas.usar({ ...fundo, tipo }, () => liberar.promise));
  const fila = vagas.esperas();
  livre = 8 * GiB;
  liberar.resolve();
  await Promise.all([...ocupadas, ...pedidos]);
  assert.deepEqual(fila, []);
});
