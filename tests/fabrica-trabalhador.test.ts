import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import type { Job } from '../src/core/types.ts';
import { Fabrica } from '../src/fabrica/fila.ts';
import { pedidoDoVideo, Trabalhador, type OficinaDeVideo } from '../src/fabrica/trabalhador.ts';
import { geradorDaAssinatura } from '../src/video/gerador-da-assinatura.ts';
import { GeradorIndisponivel } from '../src/video/script.ts';
import { vozSobDemanda } from '../src/video/voz-sob-demanda.ts';

type Fim = Partial<Job> & { status: Job['status'] };
function bancada(t: TestContext, ocupado = () => false) {
  const pasta = mkdtempSync(path.join(tmpdir(), 'night-trab-')); t.after(() => rmSync(pasta, { recursive: true, force: true }));
  let agora = Date.parse('2030-01-01T12:00:00Z');
  const o = { arquivo: path.join(pasta, 'f.json'), agora: () => agora, modelos: () => [{ id: 'conversa-2d', nome: 'C', formatos: ['em-pe' as const] }] };
  const jobs = new Map<string, Job>(), chaves = new Map<string, string>(), rodadas: string[] = [], cancelados: string[] = [], avisos: string[] = [];
  let soltar: (f: Fim) => void = () => {};
  let previa = false, semArquivo = false;
  const oficina: OficinaDeVideo = {
    criar: async (chave, params) => {
      const id = chaves.get(chave) ?? `job-${jobs.size + 1}`;
      chaves.set(chave, id);
      if (!jobs.has(id)) jobs.set(id, { id, status: 'queued', params, error: null, waitingFor: null } as Job);
      return jobs.get(id)!;
    },
    ver: async id => jobs.get(id) ?? null,
    rodar: id => { rodadas.push(id); return new Promise(ok => { soltar = f => { jobs.set(id, { ...jobs.get(id)!, error: null, ...f }); ok(jobs.get(id)!); }; }); },
    cancelar: async id => { cancelados.push(id); },
    roteiro: async id => (id === 'job-1' ? { cenas: [{ falas: [{ de: 'nilo', texto: 'Oi' }] }, { narracao: 'Fim' }] } : null),
    saida: async id => (semArquivo ? null : { arquivo: id + '.mp4', caminho: '/x/' + id + '.mp4', previa }),
  };
  const montar = () => { const f = new Fabrica(o); return { f, w: new Trabalhador({ fabrica: f, oficina, agora: () => agora, ocupado, avisar: (_, x) => avisos.push(x) }) }; };
  return { ...montar(), montar, jobs, rodadas, cancelados, avisos, passar: (min: number) => { agora += min * 60_000; }, fim: async (f: Fim, espera: Promise<void> | null) => { await ate(() => rodadas.length > 0); soltar(f); await espera; }, mudar: (x: { previa?: boolean; semArquivo?: boolean }) => { previa = x.previa ?? previa; semArquivo = x.semArquivo ?? semArquivo; } };
}
const ate = async (f: () => boolean) => { for (let i = 0; i < 200 && !f(); i++) await new Promise(ok => setImmediate(ok)); assert.ok(f()); };

test('desligada não começa; ligada faz um por vez, mostra a etapa e para na conferência', async t => {
  const b = bancada(t); const a = b.f.criar({ titulo: 'a', ideia: 'i' }), c = b.f.criar({ titulo: 'c' });
  assert.equal(b.w.tick(), null);
  b.f.ligar(true);
  const p = b.w.tick();
  await ate(() => b.rodadas.length === 1);
  assert.equal(b.w.tick(), p);
  for (const m of ['roteirizando', 'importando imagens', 'narrando', 'renderizando prévia']) b.w.andou('job-1', m);
  b.w.andou('outro', 'narrando');
  assert.equal(b.f.um(a.id).etapa, 'animacao');
  await b.fim({ status: 'succeeded' }, p);
  assert.deepEqual([b.f.um(a.id).estado, b.f.um(a.id).arquivo, b.f.um(c.id).estado, b.rodadas.length], ['esperando', 'job-1.mp4', 'fila', 1]);
  assert.match(b.avisos[0]!, /conferir/);
});

test('fechar no meio continua no mesmo trabalho', async t => {
  const b = bancada(t); const { id } = b.f.criar({ titulo: 'a' }); b.f.ligar(true);
  void b.w.tick(); await ate(() => b.rodadas.length === 1);
  b.jobs.set('job-1', { ...b.jobs.get('job-1')!, status: 'running' });
  const n = b.montar(); n.f.retomarDepoisDeAbrir();
  const p = n.w.tick(); await ate(() => b.rodadas.length === 2);
  await b.fim({ status: 'succeeded' }, p);
  assert.deepEqual([b.rodadas, b.jobs.size, n.f.um(id).estado], [['job-1', 'job-1'], 1, 'esperando']);
});

test('conta no limite espera dez minutos sem contar erro; falta de voz vira pergunta', async t => {
  const b = bancada(t); const { id } = b.f.criar({ titulo: 'a' }); b.f.ligar(true);
  await b.fim({ status: 'waiting', waitingFor: 'conta' }, b.w.tick());
  assert.deepEqual([b.f.um(id).estado, b.f.um(id).tentativas], ['fila', 0]);
  assert.equal(b.w.tick(), null);
  b.passar(11);
  const p = b.w.tick(); await ate(() => b.rodadas.length === 2);
  await b.fim({ status: 'waiting', waitingFor: 'voz' }, p);
  assert.match(b.f.um(id).pergunta!, /voz/);
  b.f.tentarDeNovo(id);
  const q = b.w.tick(); await ate(() => b.rodadas.length === 3);
  await b.fim({ status: 'succeeded' }, q);
  assert.deepEqual(b.rodadas, ['job-1', 'job-1', 'job-1']);
});

test('falhou: tenta outra vez com o roteiro que já existe e depois para', async t => {
  const b = bancada(t); const { id } = b.f.criar({ titulo: 'a' }); b.f.ligar(true);
  await b.fim({ status: 'failed', error: 'render caiu' }, b.w.tick());
  const p = b.w.tick(); await ate(() => b.rodadas.length === 2);
  assert.equal(b.jobs.get('job-2')!.params.roteiroDe, 'job-1');
  await b.fim({ status: 'failed', error: 'render caiu' }, p);
  assert.deepEqual([b.f.um(id).estado, b.f.um(id).erro], ['falhou', 'render caiu']);
  assert.equal(b.w.tick(), null);
});

test('trabalho longo continua sendo o mesmo; pausar cancela e não conclui', async t => {
  const b = bancada(t); const { id } = b.f.criar({ titulo: 'a' }); b.f.ligar(true);
  const p = b.w.tick();
  await ate(() => b.rodadas.length === 1);
  const passo = b.fim({ status: 'retryable', error: 'tempo esgotado esperando o trabalhador' }, null);
  await passo; await ate(() => b.rodadas.length === 2);
  b.f.pausar(id); b.w.tick();
  assert.deepEqual(b.cancelados, ['job-1']);
  await b.fim({ status: 'cancelled' }, p);
  assert.equal(b.f.um(id).estado, 'pausado');
});

test('computador ocupado não começa; final barrado entrega a prévia com o aviso; sem arquivo é falha', async t => {
  let ocupado = true;
  const b = bancada(t, () => ocupado); const { id } = b.f.criar({ titulo: 'a' }); b.f.ligar(true);
  assert.equal(b.w.tick(), null);
  ocupado = false; b.mudar({ previa: true });
  await b.fim({ status: 'succeeded' }, b.w.tick());
  assert.match(b.f.um(id).pergunta!, /prévia/);
  b.f.pedirMudanca(id, 'mais curto');
  b.mudar({ semArquivo: true });
  const p = b.w.tick(); await ate(() => b.rodadas.length === 2);
  assert.match(String(b.jobs.get('job-2')!.params.topic), /mais curto[^]*nilo: Oi\nFim/);
  await b.fim({ status: 'succeeded' }, p);
  assert.match(b.f.um(id).erro!, /sem o arquivo/);
});

test('o pedido leva modelo, formato e duração para o briefing', t => {
  const { f } = bancada(t);
  assert.deepEqual(pedidoDoVideo(f.criar({ titulo: 'T', ideia: 'I', formato: 'deitado', idioma: 'en', segundos: 60 })), {
    topic: 'T\n\nI', brief: { idioma: 'en', formato: 'horizontal', plataforma: 'youtube', duracaoAlvoSeg: 60, estilo: 'conversa-2d' } });
});

test('gerador: usa a segunda conta quando a primeira cai, espera quando nenhuma está livre, e defeito é defeito', async () => {
  const ia = (nome: string, livre: boolean, f: () => Promise<string>, volta: number | null = null) => ({ nome, livre: () => livre, volta: () => volta, perguntar: f });
  const m = [{ role: 'system' as const, content: 'regras' }, { role: 'user' as const, content: 'tema' }];
  const ruim = async () => { throw new Error('caiu'); };
  assert.equal(await geradorDaAssinatura([ia('codex', true, ruim), ia('claude', true, async () => 'ok')])(m), 'ok');
  await assert.rejects(geradorDaAssinatura([ia('codex', false, ruim, 9), ia('claude', false, ruim, 5)])(m), (e: unknown) => e instanceof GeradorIndisponivel && e.volta === 5);
  await assert.rejects(geradorDaAssinatura([ia('codex', true, ruim)])(m), /codex: caiu/);
});

test('voz sob demanda: um processo para várias falas, fecha parado e sobe de novo depois de cair', async () => {
  let subiu = 0, fechou = 0, caiu = false;
  const voz = vozSobDemanda(() => ({
    start: async () => { subiu++; }, close: async () => { fechou++; },
    synthesizeToFile: async () => { if (caiu) { caiu = false; throw new Error('serviço de voz não está rodando'); } return { audioSeconds: 1 }; },
  }), 20);
  await Promise.all([voz.synth('a', 'pt-BR', 'x'), voz.synth('b', 'pt-BR', 'y')]);
  assert.equal(subiu, 1);
  caiu = true;
  await assert.rejects(voz.synth('c', 'pt-BR', 'z'));
  await voz.synth('d', 'pt-BR', 'z');
  assert.equal(subiu, 2);
  await new Promise(ok => setTimeout(ok, 60));
  assert.ok(fechou >= 1);
  await voz.fechar();
});
