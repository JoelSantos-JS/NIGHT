import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Job } from '../src/core/types.ts';
import type { OficinaDeVideo } from '../src/fabrica/trabalhador.ts';
import { ficha, montarCasa } from './casa-ajuda.ts';

const calado = async () => JSON.stringify({ type: 'result', result: 'ok' });

test('a fábrica pela porta do painel: cria, ordena, produz, toca por pedaços, baixa e aprova', async t => {
  const pasta = mkdtempSync(join(tmpdir(), 'night-fab-')); t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, 'v.mp4'); writeFileSync(caminho, Buffer.alloc(5000, 7));
  const job = { id: 'j1', status: 'succeeded', error: null, waitingFor: null, params: {} } as unknown as Job;
  const oficina: OficinaDeVideo = { criar: async () => ({ ...job, status: 'queued' }), ver: async () => job, rodar: async () => job, cancelar: async () => {}, roteiro: async () => null, saida: async () => ({ arquivo: 'j1/v.mp4', caminho, previa: false }) };
  const b = await montarCasa(calado, [ficha('chefe'), ficha('video')], { oficina }); t.after(b.fechar);

  const um = await b.fazer('fabrica-criar', { titulo: 'Fraca', nota: 2 });
  await b.fazer('fabrica-criar', { titulo: 'Forte', nota: 9 });
  await b.fazer('fabrica-ordenar', {});
  const antes = await b.ler('fabrica');
  assert.deepEqual([antes.videos.map((v: any) => v.titulo), antes.ligada, antes.trabalha, antes.modelos[0].id], [['Forte', 'Fraca'], false, true, 'conversa-2d']);
  assert.equal((await fetch(`${b.base}/api/casa/fabrica-video?id=${um.id}`)).status, 404);

  await b.fazer('fabrica-ligar', { ligada: true });
  let v: any;
  for (let i = 0; i < 100; i++) { void b.casa.trabalhador!.tick(); v = (await b.ler('fabrica')).videos.find((x: any) => x.estado === 'esperando'); if (v) break; await new Promise(ok => setTimeout(ok, 20)); }
  assert.equal(v.titulo, 'Forte');
  await b.fazer('fabrica-ligar', { ligada: false });
  const url = `${b.base}/api/casa/fabrica-video?id=${v.id}`;
  const pedaco = await fetch(url, { headers: { range: 'bytes=0-99' } });
  assert.deepEqual([pedaco.status, pedaco.headers.get('content-range'), (await pedaco.arrayBuffer()).byteLength, pedaco.headers.get('content-type')], [206, 'bytes 0-99/5000', 100, 'video/mp4']);
  const inteiro = await fetch(url + '&baixar=1');
  assert.match(inteiro.headers.get('content-disposition')!, /attachment/);
  assert.equal((await inteiro.arrayBuffer()).byteLength, 5000);
  await b.fazer('fabrica-aprovar', { id: v.id });
  assert.equal((await b.ler('fabrica')).resumo.pronto, 1);
});

test('sem oficina a fila funciona e não liga; pedido torto volta com explicação', async t => {
  const b = await montarCasa(calado, [ficha('chefe'), ficha('video')]); t.after(b.fechar);
  const { id } = await b.fazer('fabrica-criar', { titulo: 'x' });
  assert.equal((await b.ler('fabrica')).trabalha, false);
  await assert.rejects(b.fazer('fabrica-ligar', { ligada: true }));
  await assert.rejects(b.fazer('fabrica-criar', { titulo: '' }));
  await assert.rejects(b.fazer('fabrica-aprovar', { id: 'nao-existe' }));
  await b.fazer('fabrica-mandar', { id });
  const v = (await b.ler('fabrica')).videos[0];
  assert.deepEqual([v.estado, v.motor], ['fazendo', 'bot']);
});
