import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { comONome, definirDono } from '../src/core/dono.ts';
import { Comeco, TRILHAS } from '../src/casa/comeco.ts';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ficha, fim, linha, montarCasa, usou, type Roteiro } from './casa-ajuda.ts';

function primeiroProjeto() {
  let grupos = 0, envios = 0;
  const pasta = mkdtempSync(join(tmpdir(), 'comeco-'));
  const abrir = () => new Comeco(pasta, {
    bots: () => ['radar'],
    criarGrupo: async () => ({ id: String(++grupos) }),
    enviar: async () => ({ mensagem: { id: String(++envios) } }),
  });
  return { abrir, contar: () => [grupos, envios] };
}

test('dois aparelhos iniciam um só primeiro projeto', async () => {
  const { abrir, contar } = primeiroProjeto();
  const c = abrir();
  const iniciar = () => c.comecar('produto', { assunto: 'A' }, false, 'codex');
  const [a, b] = await Promise.all([iniciar(), iniciar()]);
  assert.deepEqual(contar(), [1, 1]);
  assert.deepEqual(a, b);
});

test('corrigir substitui o pendente e retoma o novo mesmo após fechar', async () => {
  const { abrir } = primeiroProjeto();
  const c = abrir();
  const a = await c.comecar('produto', { assunto: 'A' }, false, 'codex');
  const corrigir = (assunto: string) => c.comecar('produto', { assunto }, true, 'codex', a.pedido);
  const b = await corrigir('B');
  assert.notEqual(b.pedido, a.pedido);
  assert.deepEqual(await corrigir('C'), b);
  assert.deepEqual(abrir().estado(true).primeiro, b);
});

describe('primeiro uso', () => {
  let c: Awaited<ReturnType<typeof montarCasa>>; let roteiro: Roteiro = () => fim('feito');
  before(async () => { c = await montarCasa((x) => roteiro(x), [ficha('chefe', { autonomia: 'investigar' }), ficha('radar'), ficha('produto'), ficha('marketing'), ficha('design'), ficha('revisor')]); });
  after(async () => { await c.fechar(); definirDono(''); });

  test('o nome de quem usa entra nos textos, sem "do" nem "o" sobrando', () => {
    assert.equal(comONome('O sim do Joel. Pergunte ao Joel; o Joel decide, pelo Joel.', 'Maria'), 'O sim de Maria. Pergunte a Maria; Maria decide, por Maria.');
    assert.equal(comONome('O Joel aprova. Joel: oi. No Joel.', 'Ana Lu'), 'Ana Lu aprova. Ana Lu: oi. Em Ana Lu.');
    assert.equal(comONome('o Joel', ''), 'o Joel'); assert.equal(comONome('do Joel', "D'Ávila $&"), "de D'Ávila $&");
  });

  test('todo caminho tem pergunta obrigatória, palavras explicadas e bots que vêm com o DarkLune', () => {
    for (const t of TRILHAS) { assert.ok(t.perguntas.some((p) => !p.opcional), t.id); assert.ok(t.palavras.length, t.id); for (const p of t.passos) assert.ok(p.bots.some((b) => ['radar', 'produto', 'marketing', 'design', 'revisor', 'video', 'chefe'].includes(b)), p.titulo); }
  });

  test('nome, caminho, um passo por vez, pular e fechar; um bot lê o que o outro entregou', async () => {
    let e = await c.ler('comeco'); assert.equal(e.mostrar, true); assert.equal(e.nome, '');
    await assert.rejects(c.fazer('comeco-nome', { nome: '  <>  ' }), /como quer ser chamado/);
    assert.equal((await c.fazer('comeco-nome', { nome: ' Maria <b> ' })).nome, 'Maria b'); await c.fazer('comeco-nome', { nome: 'Maria' });
    await assert.rejects(c.fazer('comecar', { trilha: 'nada' }), /não existe/); await assert.rejects(c.fazer('comecar', { trilha: 'produto', respostas: { publico: 'mães' } }), /O que você gostaria de ensinar/);
    let lido: any;
    const primeira = 'Uma planilha para separar as contas da casa das contas do trabalho.';
    const terminar = Promise.withResolvers<void>();
    roteiro = async ({ sair }) => {
      sair(linha({ type: 'assistant', message: { content: [{ type: 'text', text: primeira }] } }));
      sair(usou('WebSearch', { query: 'planilhas de orçamento' }));
      await terminar.promise;
      return fim('Ideia 1');
    };
    assert.equal((await c.ler('resumo')).primeiroUso, true);
    const { canal, pedido } = await c.fazer('comecar', { trilha: 'produto', ia: 'claude', respostas: { assunto: 'dinheiro' } });
    try {
      const r = await c.ate(async () => {
        const dados = await c.ler('mensagens', { canal });
        return dados.cursos[0]?.falas.length && dados.vivos[0]?.ferramenta ? dados : null;
      });
      assert.equal(r.mensagens.at(-1).estado, 'trabalhando');
      assert.equal(r.cursos[0].id, r.mensagens.at(-1).id);
      assert.equal(r.cursos[0].falas[0], primeira);
      assert.ok(r.vivos[0].ferramenta.startsWith('WebSearch'));
      assert.equal((await c.ler('comeco')).primeiro.pedido, pedido);
      assert.equal(c.chamadas.length, 1);
    } finally { terminar.resolve(); }
    const espera = (n: number) => c.ate(async () => { const m = (await c.ler('mensagens', { canal })).mensagens; return m.length === n && m.every((x: any) => ['feita', 'falhou'].includes(x.estado)) ? m : null; });
    const m1 = await espera(2); assert.match(m1[0].texto, /^@radar Passo 1 de 6: Ideias de produto/); assert.match(m1[0].texto, /O que você gostaria de ensinar\? dinheiro/); assert.equal(m1[1].autor, 'radar');
    assert.ok(c.chamadas.at(-1)!.sistema.includes('Maria')); assert.doesNotMatch(c.chamadas.at(-1)!.sistema, /\bJoel\b/);
    e = await c.ler('comeco'); assert.equal(e.mostrar, false);
    assert.equal(pedido, m1[0].id);
    assert.equal(c.chamadas.at(-1)!.cmd.bin, 'c', 'o projeto com Claude respeita a conta da abertura');
    assert.deepEqual(e.primeiro, { canal, pedido, trilha: 'produto', ia: 'claude' });
    assert.deepEqual(await c.fazer('comecar', { trilha: 'produto', ia: 'claude', respostas: { assunto: 'dinheiro' } }), e.primeiro);
    await c.fazer('comeco-pular');
    assert.equal((await c.ler('resumo')).primeiroUso, false);
    assert.equal((await c.ler('comeco')).primeiro, undefined);
    assert.deepEqual((({ feitos, total, proximo }) => [feitos, total, proximo.bot])(await c.ler('projeto', { canal })), [1, 6, 'produto']);
    await c.fazer('projeto-proximo', { canal, pular: true }); assert.equal((await c.ler('mensagens', { canal })).mensagens.length, 2, 'pular não manda nada');
    roteiro = async ({ porta }) => { await porta.usar('documento_escrever', { titulo: 'x', texto: 'y' }); lido = [await porta.usar('arquivos_da_equipe'), await porta.usar('arquivo_ler', { bot: 'produto', arquivo: 'plano/produto.md' }), await porta.usar('arquivo_ler', { bot: 'produto', arquivo: '../../comeco.json' })]; return fim('página'); };
    const { mkdirSync, writeFileSync } = await import('node:fs'); mkdirSync(`${c.data}/bots/produto/plano`, { recursive: true }); writeFileSync(`${c.data}/bots/produto/plano/produto.md`, '# Planilha\nR$ 19');
    await c.fazer('projeto-proximo', { canal }); const m2 = await espera(4); assert.equal(m2[3].autor, 'marketing', 'sem bot de copy, o marketing escreve');
    assert.match(lido[0].texto, /produto · plano\/produto\.md/); assert.match(lido[1].texto, /R\$ 19/); assert.ok(lido[2].erro);
    for (let i = 0; i < 3; i++) await c.fazer('projeto-proximo', { canal, pular: true });
    assert.equal((await c.ler('projeto', { canal })).proximo, null); await assert.rejects(c.fazer('projeto-proximo', { canal }), /todos os passos/);
    await c.fazer('projeto-fechar', { canal }); assert.equal(await c.ler('projeto', { canal }), null);
  });

  test('bot para o meu trabalho: vai direto para o chefe, sem grupo e sem barra', async () => {
    roteiro = () => fim('Vou criar.'); const { canal } = await c.fazer('comecar', { trilha: 'bot', respostas: { trabalho: 'responder cliente' } });
    assert.equal(canal, 'bot:chefe'); assert.equal(await c.ler('projeto', { canal }), null);
    const m = await c.ate(async () => (await c.ler('mensagens', { canal })).mensagens.find((x: any) => x.autor === 'chefe' && x.estado === 'feita')); assert.equal((m as any).texto, 'Vou criar.');
  });
});

test('a barra fica completa para quem só tem conversa arquivada', async t => {
  const c = await montarCasa(() => fim('ok'));
  t.after(() => c.fechar());
  const { id } = await c.fazer('grupo-novo', { nome: 'Anterior', bots: ['chefe'] });
  await c.conversar(id, '@chefe oi');
  await c.fazer('grupo-mudar', { id, arquivado: true });
  assert.equal((await c.ler('comeco')).mostrar, false);
  assert.equal((await c.ler('resumo')).primeiroUso, false);
});
