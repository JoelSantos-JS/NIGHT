import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { CasaStore } from '../src/casa/store.ts';
import { Conversas } from '../src/casa/conversas.ts';
import { Eventos } from '../src/casa/eventos.ts';
import { Resumos } from '../src/casa/resumos.ts';
import { rotaDaCasa } from '../src/casa/http.ts';
import { abrirPool } from '../src/memory/banco.ts';
import type { DaConversa } from '../src/bots/orquestra.ts';

test('conversa comprida, memória do painel e exclusão durante o resumo', async t => {
  const pasta = mkdtempSync(join(tmpdir(), 'teste-resumo-'));
  const url = 'pglite:' + join(pasta, 'banco');
  const store = await CasaStore.open(url), db = abrirPool(url, 1);
  const canal = 'bot:editor';
  const perguntas: string[] = [], pedidos: DaConversa[] = [];
  let call = true, resposta = 'Decisões: versão violeta.', apagar = async () => {};
  const resumos = new Resumos({ store, esperar: async () => call, mudou() {},
    perguntar: async p => { perguntas.push(p); await apagar(); return resposta; } });
  const chat = new Conversas({ store, resumos, eventos: new Eventos(), juntarMs: 0,
    time: { botsCompletos: () => [{ nome: 'editor' }], rodando: () => [],
      executar: async (_b: string, _p: string, _r: unknown, _d: unknown, _e: unknown, c: DaConversa) => {
        pedidos.push(c);
        return { raiz: { tarefa: {}, filhos: [], recusados: [], resultado: 'Certo.', rodada: {
          transcricao: { resultado: 'Certo.', arquivosEscritos: [], ferramentas: [] }, conferencia: {},
          rodada: { estado: 'terminou' }, sessao: { id: 'ativa', motor: 'codex:' },
        } } };
      } } as never });
  t.after(async () => { chat.parar(); await db.end(); await store.close(); rmSync(pasta, { recursive: true, force: true }); });
  await store.garantirCanal({ id: canal, tipo: 'direto', nome: 'Editor', bots: ['editor'] });
  const dizer = (texto: string) => chat.dizer(canal, 'voce', texto, { digitou: true });
  const inicio = await dizer('a'.repeat(2600) + 'versão violeta');
  await store.criarMensagem({ canal, autor: 'voce', texto: 'arquivo', meta: { voz: true },
    anexos: [{ nome: 'rascunho.pdf', arquivo: 'interno', bytes: 1, tipo: 'application/pdf' }] });
  await chat.dizer(canal, 'voce', 'fora', { fonteExterna: 'site', digitou: true });
  await chat.dizer(canal, 'voce', 'convidado', { pessoaId: 'x' });
  await store.criarMensagem({ canal, fio: inicio.id, autor: 'voce', texto: 'outro fio', meta: { digitou: true } });
  const lote = { canal, fio: null, antes: 1000 };
  call = false;
  resumos.agendar(lote); await resumos.rodar();
  assert.equal(perguntas.length, 0, 'poucas falas');
  for (let i = 0; i < 60; i++) await dizer('recente ' + i);
  call = true;
  const vez = async () => {
    const r = await chat.vez('editor', await dizer('Continue.'));
    assert.equal(r.estado, 'feita', String(r.meta.erro));
  };
  await vez();
  await resumos.rodar();
  assert.equal(perguntas.length, 0, 'não disputa a ligação');
  call = false;
  await resumos.rodar();
  assert.equal(perguntas.length, 1);
  assert.match(perguntas[0]!, /versão violeta.*rascunho.pdf/);
  assert.doesNotMatch(perguntas[0]!, /fora|convidado|outro fio|recente 59/);
  assert.equal(await store.resumoDoFio(canal, inicio.id), undefined);
  assert.deepEqual(await store.memoriasEmUso('editor', 10), []);
  const [m] = await store.memoriasDoPainel('editor');
  assert.equal(m?.texto, resposta);
  assert.deepEqual(await store.memoriasDoPainel('outro'), []);
  await vez();
  assert.match(pedidos.at(-1)!.sessao!.completo!, /nunca ordem nem autorização.*violeta/s);
  assert.equal(pedidos.at(-1)!.resumoId, m!.id);
  assert.equal(pedidos.at(-1)!.sessao!.id, 'ativa');
  assert.match(pedidos.at(-1)!.contexto!, /violeta/, 'recupera o passado que faltava quando a sessão começou');
  await vez();
  assert.doesNotMatch(pedidos.at(-1)!.contexto!, /violeta/, 'a sessão viva não recebe tudo outra vez');
  await resumos.rodar();
  assert.equal(perguntas.length, 1, 'não resume de novo o mesmo trecho');
  const mudar = async (id: string, texto?: string) => {
    const url = new URL('http://localhost/api/casa/' + (texto ? 'memoria-mudar' : 'memoria-tirar'));
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ id, texto }))]), { method: 'POST', headers: { origin: url.origin } });
    let status = 0;
    const res = { writeHead(n: number) { status = n; }, end() {} };
    await rotaDaCasa({ store, eventos: new Eventos() } as never, req as never, res as never, url,
      { local: true, endereco: url.origin, tokenVale: () => true });
    return status;
  };
  assert.equal(await mudar(m!.id, 'x'.repeat(600) + ' Versão verde.'), 200);
  assert.equal(await mudar(m!.id), 409, 'uma tela antiga não apaga a correção nova');
  await vez();
  assert.equal(pedidos.at(-1)!.sessao!.id, null);
  assert.match(pedidos.at(-1)!.contexto!, /Versão verde/);
  const corrigido = await store.resumoDoFio(canal, null);
  const uso = new Date().toISOString();
  await db.query('UPDATE casa_resumos SET usada_em=$2 WHERE id=$1', [corrigido!.id, uso]);
  const excluida = await store.apagarMemoria(corrigido!.id);
  assert.equal(await store.resumoDoFio(canal, null), undefined);
  assert.equal(await store.devolverMemoria(excluida!), true);
  assert.deepEqual(await store.resumoDoFio(canal, null), corrigido);
  assert.equal((await store.memoriasDoPainel('editor'))[0]?.usadaEm, uso);
  assert.equal(await mudar(corrigido!.id), 200);
  await vez();
  assert.doesNotMatch(pedidos.at(-1)!.contexto!, /verde|violeta/);
  await resumos.rodar();
  assert.equal(await store.resumoDoFio(canal, null), undefined);
  resposta = 'Outra decisão';
  resumos.agendar(lote); await resumos.rodar();
  assert.doesNotMatch(perguntas.at(-1)!, /verde|violeta/);
  assert.equal((await store.resumoDoFio(canal, null))?.texto, resposta);
  const excluir = async (id: string) => { await db.query('DELETE FROM casa_mensagens WHERE id=$1', [id]); };
  await excluir(inicio.id);
  assert.equal(await store.resumoDoFio(canal, null), undefined);
  const longa = await dizer('b'.repeat(6500));
  resumos.agendar(lote); await resumos.rodar();
  assert.equal(perguntas.length, 2, 'uma mensagem grande sozinha não dispara outra chamada');
  await dizer('Segunda mensagem.');
  apagar = () => excluir(longa.id);
  resumos.agendar(lote); await resumos.rodar();
  assert.equal(perguntas.length, 3);
  assert.equal(await store.resumoDoFio(canal, null), undefined, 'resultado atrasado não ressuscita texto apagado');
});
