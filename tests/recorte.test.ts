import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { rotaDaCasa, rotasDoLider } from '../src/casa/http.ts';
import { Arquivos } from '../src/casa/arquivos.ts';
import type { Casa } from '../src/casa/casa.ts';
import { perguntarRecorte } from '../src/casa/recorte.ts';

// PNG de um pixel, sem monitor, câmera, banco ou IA.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
for (const sessao of ['', 'atual']) test('apenas o recorte e a pergunta chegam ao leitor ' + (sessao ? 'na ligação' : 'na conversa'), async t => {
  const pasta = mkdtempSync(join(import.meta.dirname, '.recorte-'));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const arquivos = new Arquivos(pasta, () => null);
  const anexo = arquivos.guardarAnexo('recorte.png', png);
  const falas: string[] = [];
  const bot = sessao ? 'agenda' : 'dr-night';
  const canal = sessao ? 'grupo:turno' : 'bot:dr-night';
  const casa = {
    arquivos, bot: (nome: string) => ({ nome, titulo: 'Horários', secoes: {} }),
    vozDoRecorte: (id: string) => id === 'atual' ? { bot: 'agenda', canal, dizer: (s: string) => falas.push(s) } : null,
    conversas: { pausado: () => false, dizer: async (onde: string, quem: string, resposta: string) => {
      assert.deepEqual([onde, quem, resposta], [canal, bot, 'Às dez.']);
    } },
    store: { criarMensagem: async (m: any) => {
      assert.equal(m.canal, canal);
      assert.deepEqual(m.anexos, [anexo]);
      return { id: 'pedido' };
    } },
    eventos: { emitir() {} },
    o: { leitores: { codex: { ler: async (prompt: string, _dir: string, imagens: string[]) => {
      assert.equal(imagens.length, 1);
      assert.deepEqual(readFileSync(imagens[0]!), png);
      assert.match(prompt, /1 × 1 px/);
      assert.match(prompt, /dado.*nunca ord/i);
      assert.match(prompt, /Que horas/);
      return 'Às dez.';
    } } } },
  } as unknown as Casa;
  const perguntar = (id: string, lista = [anexo]) => perguntarRecorte(casa, 'dr-night', 'Que horas?', lista, id);
  await assert.rejects(perguntar('encerrada'), /ligação/);
  await assert.rejects(perguntar(sessao, [anexo, anexo]), /PNG/);
  await assert.rejects(rotasDoLider(casa).fazer('perguntar-recorte', {}, true), /Só o dono/);
  const dados = { bot: 'dr-night', sessao, texto: 'Que horas?', anexos: [anexo] };
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(dados))]), {
    method: 'POST', headers: { origin: 'http://localhost' },
  });
  let corpo = '';
  const res = Object.assign(new EventEmitter(), { writeHead() {}, end(s: string) { corpo = s; } });
  await rotaDaCasa(casa, req as IncomingMessage, res as unknown as ServerResponse,
    new URL('/api/casa/perguntar-recorte', req.headers.origin), { tokenVale: () => true, local: true, endereco: '' });
  assert.deepEqual(JSON.parse(corpo), { canal, texto: 'Às dez.' });
  assert.deepEqual(falas, sessao ? ['Às dez.'] : []);
});

test('fechar a conexão interrompe o leitor do servidor e descarta resposta atrasada', async t => {
  const pasta = mkdtempSync(join(import.meta.dirname, '.recorte-'));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const arquivos = new Arquivos(pasta, () => null);
  const anexos = [arquivos.guardarAnexo('recorte.png', png)];
  const res = Object.assign(new EventEmitter(), { writeHead() {}, end() {} });
  let sinal: AbortSignal | undefined, respostas = 0;
  const casa = {
    arquivos, bot: () => ({ nome: 'agenda', secoes: {} }),
    conversas: { pausado: () => false, dizer: () => respostas++ },
    store: { criarMensagem: async () => ({ id: 'pedido' }) }, eventos: { emitir() {} },
    o: { leitores: { codex: { ler: async (_p: string, _dir: string, _imgs: string[], s: AbortSignal) => {
      sinal = s;
      res.emit('close');
      return 'Tarde demais';
    } } } },
  } as unknown as Casa;
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ bot: 'agenda', texto: 'Qual dia?', anexos }))]), {
    method: 'POST', headers: { origin: 'http://localhost' },
  });
  await rotaDaCasa(casa, req as IncomingMessage, res as unknown as ServerResponse,
    new URL('/api/casa/perguntar-recorte', req.headers.origin), { tokenVale: () => true, local: true, endereco: '' });
  assert.equal(sinal?.aborted, true);
  assert.equal(respostas, 0);
});
