import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import type { SpawnOptions } from 'node:child_process';
import { Acordado, desligarPc } from '../src/casa/acordado.ts';

class Filho extends EventEmitter {
  morto = false;
  constructor(readonly bin: string, readonly args: string[], readonly stdin: PassThrough | null) { super(); }
  kill() { this.morto = true; return true; }
  unref() {}
}

function simular(plataforma: NodeJS.Platform) {
  const filhos: Filho[] = [];
  const spawn = (bin: string, args: string[], o: SpawnOptions) => {
    const filho = new Filho(bin, args, o.stdio?.[0] === 'pipe' ? new PassThrough() : null);
    filhos.push(filho);
    return filho;
  };
  return { plataforma, spawn, filhos };
}

test('Windows usa um PowerShell e solta pelo mesmo pipe que se fecha se o pai cair', () => {
  const o = simular('win32');
  const pc = new Acordado(o);
  pc.soltar();
  pc.ligar();
  pc.ligar();
  assert.equal(o.filhos.length, 1);
  const f = o.filhos[0]!;
  assert.equal(f.bin, 'powershell.exe');
  const script = Buffer.from(f.args.at(-1)!, 'base64').toString('utf16le');
  assert.ok(script.includes('SetThreadExecutionState(2147483649)'));
  assert.ok(script.includes('[Console]::In.ReadToEnd()'));
  assert.equal(f.stdin?.writableEnded, false);
  pc.soltar();
  pc.soltar();
  assert.equal(f.stdin?.writableEnded, true);
  pc.ligar();
  f.emit('exit', 0);
  pc.ligar();
  assert.equal(o.filhos.length, 2);
  pc.soltar();
});

test('Mac acompanha o processo pai, libera e aceita nova tentativa se o filho sair', () => {
  const o = simular('darwin');
  const pc = new Acordado(o);
  pc.ligar();
  assert.equal(o.filhos[0]!.bin, 'caffeinate');
  assert.deepEqual(o.filhos[0]!.args, ['-i', '-w', String(process.pid)]);
  o.filhos[0]!.emit('exit', 1);
  pc.ligar();
  pc.soltar();
  assert.equal(o.filhos[1]!.morto, true);
});

test('Linux tolera systemd-inhibit ausente e libera cat por EOF', () => {
  const o = simular('linux');
  const pc = new Acordado(o);
  pc.ligar();
  const f = o.filhos[0]!;
  assert.equal(f.bin, 'systemd-inhibit');
  assert.deepEqual(f.args, ['--what=sleep:idle', '--mode=block', 'cat']);
  f.emit('error', Error('ENOENT'));
  f.stdin!.emit('error', Error('EPIPE'));
  pc.ligar();
  pc.soltar();
  assert.equal(o.filhos[1]!.stdin?.writableEnded, true);
});

test('falha síncrona ao criar processo não interrompe o turno', () => {
  const o = { plataforma: 'win32' as const, spawn() { throw Error('indisponível'); } };
  const pc = new Acordado(o);
  pc.ligar();
  pc.soltar();
  desligarPc(10, o).cancelar();
});

test('Windows agenda em segundos e cancela uma vez, inclusive se o pedido de cancelar chegou antes', () => {
  for (const cedo of [false, true]) {
    const o = simular('win32');
    const agendado = desligarPc(75, o);
    const f = o.filhos[0]!;
    assert.equal(f.bin, 'shutdown.exe');
    assert.deepEqual(f.args, ['/s', '/t', '75']);
    if (cedo) agendado.cancelar();
    assert.equal(o.filhos.length, 1);
    f.emit('exit', 0);
    agendado.cancelar();
    agendado.cancelar();
    assert.equal(o.filhos.length, 2);
    assert.equal(o.filhos[1]!.bin, f.bin);
    assert.deepEqual(o.filhos[1]!.args, ['/a']);
  }
});

test('agenda recusada ou indisponível não cancela outro desligamento', () => {
  const o = simular('win32');
  const a = desligarPc(10, o);
  o.filhos[0]!.emit('exit', 1);
  a.cancelar();
  const b = desligarPc(10, o);
  o.filhos[1]!.emit('error', Error('ENOENT'));
  b.cancelar();
  assert.equal(o.filhos.length, 2);
});

test('Linux e Mac respeitam os segundos e o cancelamento com relógio e processos falsos', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const plataforma of ['linux', 'darwin'] as const) {
    const o = simular(plataforma);
    const a = desligarPc(15, o);
    desligarPc(16, o);
    a.cancelar();
    a.cancelar();
    t.mock.timers.tick(15_999);
    assert.equal(o.filhos.length, 0);
    t.mock.timers.tick(1);
    assert.equal(o.filhos.length, 1);
    assert.equal(o.filhos[0]!.bin, 'shutdown');
    assert.deepEqual(o.filhos[0]!.args, ['-h', 'now']);
  }
});
