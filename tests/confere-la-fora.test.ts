// Mudou algo num app de fora: o bot lê de volta antes de dizer que fez.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { paraLer } from '../src/casa/porta-de-ferramentas.ts';
import { ficha, fim, montarCasa, usou, type Roteiro } from './casa-ajuda.ts';

const le = { readOnlyHint: true };
const PROGRAMA = `
const m = (o) => process.stdout.write(JSON.stringify(o) + '\\n'); const l = [];
const tools = [{ name: 'list_events', annotations: { readOnlyHint: true }, inputSchema: { type: 'object' } }, { name: 'create_event', inputSchema: { type: 'object' } }, { name: 'delete_note', inputSchema: { type: 'object' } }];
require('readline').createInterface({ input: process.stdin }).on('line', (x) => { const q = JSON.parse(x); if (q.id === undefined) return;
  const r = q.method === 'initialize' ? { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'x' } } : q.method === 'tools/list' ? { tools } : null; if (r) return m({ jsonrpc: '2.0', id: q.id, result: r });
  if (q.params.name === 'create_event') l.push('15h'); m({ jsonrpc: '2.0', id: q.id, result: { content: [{ type: 'text', text: q.params.name === 'list_events' ? l.join(',') || 'vazia' : 'ok' }] } }); });
`;

test('acha a leitura que mostra a mesma coisa', () => {
  const todas = [{ name: 'getUser', annotations: le }, { name: 'list_events', annotations: le }, { name: 'getEvent', annotations: le }, { name: 'createEvent' }];
  assert.deepEqual(paraLer({ name: 'createEvent' }, todas), ['list_events', 'getEvent']); assert.deepEqual(paraLer({ name: 'delete_note' }, todas), []);
});

test('disse que marcou sem olhar: volta uma vez para conferir; quem olhou, ou não tem como olhar, passa direto', async () => {
  const app = join(mkdtempSync(join(tmpdir(), 'ag-')), 'a.cjs'); writeFileSync(app, PROGRAMA); let roteiro: Roteiro = () => fim('oi');
  const c = await montarCasa((x) => roteiro(x), [ficha('dr-night', { comanda: true, criaBots: true })]);
  try {
    await c.fazer('conector-salvar', { id: 'agenda', nome: 'Agenda', comando: process.execPath, args: [app], entrada: 'nenhuma', bots: [] });
    const usar = async (x: Parameters<Roteiro>[0], f: string) => {
      const p = x.porta.usar(`agenda__${f}`, {});
      if (f !== 'list_events') {
        const a = await c.ate(async () => (await c.ler('inicio')).aprovacoes[0]);
        await c.fazer('aprovar', { id: a.id, sim: true });
      }
      const r = await p;
      assert.equal(r.erro, false, r.texto);
      // A agenda responde no primeiro bloco. Os demais orientam o bot a conferir.
      return f === 'list_events' ? r.resposta.content[0].text : r.texto;
    };
    const pedidos: string[] = []; const feito = (t: string) => `${usou('mcp__night__agenda__create_event', {})}\n${fim(`${t}\n\nStatus: pronto\nProva: a resposta do app`)}`;
    roteiro = async (x) => { pedidos.push(x.pedido); if (pedidos.length === 1) { assert.match(await usar(x, 'create_event'), /olhe lá.*list_events/s); return feito('Marquei.'); } return feito(`Marcado às ${await usar(x, 'list_events')}, olhei na agenda.`); };
    const [m] = await c.conversar('bot:dr-night', 'marca às 15h'); assert.equal(pedidos.length, 2); assert.match(pedidos[1]!, /não olhou lá/); assert.match(m.texto, /15h, olhei/); assert.doesNotMatch(m.texto, /Ferramentas deste turno|Só confirme/);
    let n = 0; roteiro = async (x) => { n++; await usar(x, 'create_event'); await usar(x, 'list_events'); return feito('Marcado e conferido.'); }; await c.conversar('bot:dr-night', 'outra'); assert.equal(n, 1);
    n = 0; roteiro = async (x) => { n++; assert.doesNotMatch(await usar(x, 'delete_note'), /olhe lá/); return feito('Apaguei.'); }; await c.conversar('bot:dr-night', 'apaga'); assert.equal(n, 1);
  } finally { await c.fechar(); }
});
