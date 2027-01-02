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

test('personagem, canal, agenda e números pela porta do painel; nada posta', async t => {
  const pasta = mkdtempSync(join(tmpdir(), 'night-fab2-')); t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminho = join(pasta, 'v.mp4'); writeFileSync(caminho, Buffer.alloc(50));
  const job = { id: 'j1', status: 'succeeded', error: null, waitingFor: null, params: {} } as unknown as Job;
  let pedido: any;
  const oficina: OficinaDeVideo = { criar: async (_, p) => { pedido = p; return { ...job, status: 'queued' }; }, ver: async () => job, rodar: async () => job, cancelar: async () => {}, saida: async () => ({ arquivo: 'v.mp4', caminho, previa: false, duracao: 20 }),
    roteiro: async () => ({ cenas: [{ cenario: 'sala', falas: [{ de: 'ro', texto: 'Oi' }] }] }), amostra: async p => Buffer.from(p.voz) };
  const b = await montarCasa(calado, [ficha('chefe'), ficha('video')], {
    oficina, lerNumeros: async () => ({ views: 321, curtidas: 4, comentarios: null }),
    lerCanal: async (_, tipo) => ({ nome: 'Canal', videos: tipo === 'longo' ? [] : Array.from({ length: 12 }, (_, i) => ({ id: `abcdef-${i}`, titulo: `Tema ${i}`, views: i ? 100 : 900, duracao: 20, tipo })) }),
  }); t.after(b.fechar);

  const { id: ro } = await b.fazer('fabrica-personagem', { nome: 'Rô', jeito: 'fala alto', vozes: { pt: 'pf_dora', en: 'af_heart' }, visual: { cabeca: 'pera', cabelo: 'coque', acessorio: 'nenhum', pele: '#E3B28B', corCabelo: '#6B3E26', roupa: '#8E5BA6' } });
  assert.equal(await (await fetch(`${b.base}/api/casa/fabrica-voz?id=${ro}&idioma=en`)).text(), 'af_heart');
  assert.equal((await fetch(`${b.base}/api/casa/fabrica-voz?id=ninguem`)).status, 404);

  await b.fazer('fabrica-canal', { link: '@canal' }); await b.fazer('fabrica-canais-ler', {});
  let c: any; for (let i = 0; i < 100; i++) { c = await b.ler('fabrica-canais'); if (!c.lendo) break; await new Promise(ok => setTimeout(ok, 10)); }
  assert.equal(c.achados[0].conta.nota, 9);
  const { id } = await b.fazer('fabrica-virar-ideia', { id: c.achados[0].id, titulo: 'Nosso título', elenco: [ro] });
  await b.fazer('fabrica-ligar', { ligada: true });
  let v: any; for (let i = 0; i < 100; i++) { v = (await b.ler('fabrica')).videos.find((x: any) => x.id === id); if (v.estado === 'esperando') break; await new Promise(ok => setTimeout(ok, 20)); }
  assert.deepEqual([v.titulo, v.nota, v.notaDe, v.duracao, v.resumo.quem, pedido.elenco.map((x: any) => x.id)], ['Nosso título', 9, 'Canal', 20, [ro], [ro]]);
  assert.equal((await b.ler('fabrica-elenco')).personagens.at(-1).total, 1);

  assert.deepEqual((await b.fazer('fabrica-agenda-propor', {})).propostas, []);
  await b.fazer('fabrica-aprovar', { id });
  const { propostas } = await b.fazer('fabrica-agenda-propor', {});
  assert.deepEqual(propostas.map((p: any) => [p.video, p.rede]), [[id, 'youtube']]);
  const { posts } = await b.fazer('fabrica-agenda-marcar', { posts: propostas });
  await assert.rejects(b.fazer('fabrica-numeros', { id: posts[0].id }));
  await assert.rejects(b.fazer('fabrica-agenda-postei', { id: posts[0].id, link: 'https://exemplo.com' }));
  await b.fazer('fabrica-agenda-postei', { id: posts[0].id, link: 'https://youtu.be/abc' });
  await b.fazer('fabrica-numeros', { id: posts[0].id });
  const a = await b.ler('fabrica-agenda');
  assert.deepEqual([a.posts[0].estado, a.desempenho[posts[0].id].views, a.posts[0].numeros[0].comentarios], ['postado', 321, null]);
});
