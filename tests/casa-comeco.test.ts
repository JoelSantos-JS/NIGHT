import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { comONome, definirDono } from '../src/core/dono.ts';
import { TRILHAS } from '../src/casa/comeco.ts';
import { ficha, fim, montarCasa, type Roteiro } from './casa-ajuda.ts';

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
    await assert.rejects(c.fazer('comecar', { trilha: 'nada' }), /não existe/); await assert.rejects(c.fazer('comecar', { trilha: 'produto', respostas: { publico: 'mães' } }), /Sobre o que/);
    let lido: any;
    roteiro = async (x) => { if (/Passo 1/.test(x.pedido)) x.sair(JSON.stringify({ type: 'assistant', message: { content: [] } })); return fim('Ideia 1'); };
    const { canal } = await c.fazer('comecar', { trilha: 'produto', respostas: { assunto: 'dinheiro' } });
    const espera = (n: number) => c.ate(async () => { const m = (await c.ler('mensagens', { canal })).mensagens; return m.length === n && m.every((x: any) => ['feita', 'falhou'].includes(x.estado)) ? m : null; });
    const m1 = await espera(2); assert.match(m1[0].texto, /^@radar Passo 1 de 6: Ver o que já vende/); assert.match(m1[0].texto, /Sobre o que você quer vender\? dinheiro/); assert.equal(m1[1].autor, 'radar');
    assert.ok(c.chamadas.at(-1)!.sistema.includes('Maria')); assert.doesNotMatch(c.chamadas.at(-1)!.sistema, /\bJoel\b/);
    e = await c.ler('comeco'); assert.equal(e.mostrar, false);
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
