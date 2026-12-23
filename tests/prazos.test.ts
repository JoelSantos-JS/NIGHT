// Prazo citado na conversa: marca, acorda na hora, uma vez só.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Prazos } from '../src/casa/prazos.ts';
import { ficha, fim, montarCasa } from './casa-ajuda.ts';

test('acorda na hora, uma vez; pausado espera; atrasado avisa; velho demais some', async () => {
  let agora = new Date(2026, 11, 23, 12).getTime(); let imp: string | null = null; const p: string[][] = [];
  const x = new Prazos({ arquivo: join(mkdtempSync(join(tmpdir(), 'pz-')), 'p.json'), agora: () => agora, impede: async () => imp, pedir: async (...a) => { p.push(a); } });
  for (const q of ['amanhã', '2026-13-01 10:00', '2026-02-30 10:00', '2026-12-23 11:00', '2028-01-01 10:00']) assert.throws(() => x.marcar('chefe', q, 'conferir a entrega'), q);
  x.marcar('chefe', '2026-12-25 09:00', 'a página vai ao ar às 10h'); x.marcar('chefe', '2026-12-25 09:00', 'a página vai ao ar às 10h'); assert.equal(x.listar().length, 1);
  assert.equal(await x.tick(), 0); agora = new Date(2026, 11, 25, 9, 0, 30).getTime(); imp = 'pausado'; assert.equal(await x.tick(), 0); imp = null; assert.equal(await x.tick(), 1); assert.equal(await x.tick(), 0); assert.match(p[0]![3]!, /vai ao ar às 10h/); assert.doesNotMatch(p[0]![2]!, /desligado/);
  x.marcar('chefe', '2026-12-26 09:00', 'pagar o domínio'); agora = new Date(2026, 11, 26, 20).getTime(); await x.tick(); assert.match(p[1]![2]!, /desligado/);
  x.marcar('chefe', '2026-12-27 09:00', 'coisa velha'); agora = new Date(2027, 0, 5).getTime(); assert.equal(await x.tick(), 0); assert.equal(x.listar().length, 0);
});
test('na conversa ele marca, aparece em Rotinas, e dá para tirar', async () => {
  const c = await montarCasa(async ({ porta, sistema, pedido }) => { assert.match(`${sistema}\n${pedido}`, /prazo_marcar: .*Hoje é /); const d = new Date(Date.now() + 2 * 864e5).toLocaleDateString('sv'); const r = await porta!.usar('prazo_marcar', { quando: `${d} 09:00`, oque: 'a oferta entra no ar às 10h; falta a página' }); assert.equal(r.erro, false, r.texto); return fim('Marquei para conferir antes.'); }, [ficha('dr-night', { comanda: true })]);
  try { await c.conversar('bot:dr-night', 'a oferta entra no ar daqui a dois dias às 10'); const [p] = (await c.ler('rotinas')).prazos; assert.match(p.oque, /falta a página/); await c.fazer('prazo-tirar', { id: p.id }); assert.equal((await c.ler('rotinas')).prazos.length, 0); } finally { await c.fechar(); }
});
