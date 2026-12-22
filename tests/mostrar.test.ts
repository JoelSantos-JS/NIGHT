import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { ficha, fim, montarCasa, type Roteiro } from './casa-ajuda.ts';

describe('mostrar no meio do trabalho', () => {
  let c: Awaited<ReturnType<typeof montarCasa>>; let roteiro: Roteiro = () => fim('oi');
  before(async () => { c = await montarCasa((x) => roteiro(x), [ficha('dr-night', { comanda: true, criaBots: true, podeFalarCom: ["video"] }), ficha('video')]); for (const b of ['dr-night', 'video']) { mkdirSync(join(c.data, 'bots', b), { recursive: true }); writeFileSync(join(c.data, 'bots', b, 'jogo.html'), '<p>oi'); } });
  after(() => c.fechar());

  test('aparece na conversa enquanto ele ainda trabalha, avisa no sino e fica guardado na resposta', async () => {
    let solta!: () => void; const preso = new Promise<void>((ok) => { solta = ok; }); let r: any; let fora: any;
    roteiro = async ({ porta }) => { r = await porta.usar('mostrar', { texto: 'A primeira noite já roda.', arquivos: ['./jogo.html'] }); fora = await porta.usar('mostrar', { texto: 'x', arquivos: ['../../segredo.txt'] }); await preso; return fim('Pronto.'); };
    await c.fazer('enviar', { canal: 'bot:dr-night', texto: 'faz um jogo' });
    const curso = await c.ate(async () => { const x = (await c.ler('mensagens', { canal: 'bot:dr-night' })).cursos?.[0]; return x?.mostras?.length ? x : null; });
    assert.deepEqual(curso.mostras.map((m: any) => [m.bot, m.texto, m.arquivos]), [['dr-night', 'A primeira noite já roda.', ['jogo.html']]]);
    await c.ate(async () => fora); assert.match(r.texto, /já está vendo/); assert.ok(fora.erro, 'arquivo de fora da pasta não vai');
    assert.ok((await c.ler('avisos')).some((a: any) => /já dá para ver/.test(a.titulo)));
    solta();
    const m = await c.ate(async () => (await c.ler('mensagens', { canal: 'bot:dr-night' })).mensagens.find((x: any) => x.autor === 'dr-night' && x.estado === 'feita'));
    assert.equal(m.meta.mostras.length, 1); assert.equal(m.texto, 'Pronto.');
  });
});
