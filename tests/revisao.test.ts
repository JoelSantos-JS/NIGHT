import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test, type TestContext } from 'node:test';
import { Revisao, type Fala, type Item, type OpcoesDaRevisao } from '../src/casa/revisao.ts';
import { ficha, fim, montarCasa } from './casa-ajuda.ts';

const HORA = 3_600_000, agora = new Date('2026-12-30T15:00:00Z');
const antes = (horas: number) => new Date(agora.getTime() - horas * HORA).toISOString();
const fala = (id: string, horas: number, texto: string, bot = 'chefe'): Fala => ({ id, bot, quando: antes(horas), texto });
const regra = (id: string, texto: string, bot = 'chefe'): Item => ({ tipo: 'regra', id, bot, quando: antes(200), texto, dono: true });

function montar(t: TestContext, o: Partial<OpcoesDaRevisao> & { respostas?: (p: string) => object }) {
  const pasta = mkdtempSync(join(tmpdir(), 'night-revisao-')); t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const cartoes: any[] = [], pedidos: string[] = []; let hora = agora;
  const r = new Revisao({
    arquivo: join(pasta, 'revisao.json'), falas: async () => [], itens: async () => [], bots: () => [{ nome: 'chefe', skills: ['pagina'] }, { nome: 'design', skills: ['pagina', 'cor'] }],
    lerHabilidade: () => null, perguntar: async p => { pedidos.push(p); return JSON.stringify(o.respostas?.(p) ?? {}); },
    esperando: () => 0, sugerir: c => { cartoes.push(c); return true; }, impede: async () => null, ocupado: () => false, ligado: () => true, agora: () => hora, ...o,
  });
  return { r, cartoes, pedidos, passa: (h: number) => { hora = new Date(hora.getTime() + h * HORA); } };
}
const colher = (p: string) => p.includes('"ditos":[{"n"');
const conferir = (p: string) => p.includes('"trechos"');

describe('revisão da semana', () => {
  test('o que ele repetiu vira um cartão com as falas; a semana seguinte só lê o que é novo', async t => {
    const falas = [fala('a', 50, 'de novo esse texto comprido, já falei'), fala('b', 49, 'faz uma página'), fala('c', 3, 'encurta isso, cara')];
    const m = montar(t, { falas: async d => falas.filter(f => f.quando >= d), respostas: p => colher(p) ? { ditos: [{ n: 1, diz: 'Responder curto' }, { n: 3, diz: 'Encurtar as respostas' }, { n: 9, diz: 'não existe esta mensagem' }] }
      : { repetidos: [{ ditos: ['D1', 'D2', 'D7'], para: 'chefe', regra: 'Responda em poucas linhas.' }], conflitos: [] } });
    assert.equal(await m.r.rodar(), 1);
    const [c] = m.cartoes; assert.equal(c.bot, 'chefe'); assert.equal(c.falas.length, 2); assert.match(c.falas[0], /já falei/);
    assert.deepEqual(c.acerto, { para: 'chefe', fica: 'Responda em poucas linhas.', correcao: 'encurta isso, cara', sai: [] });
    m.pedidos.length = 0; assert.equal(await m.r.rodar(), 0); assert.deepEqual(m.pedidos, [], 'nada novo não gasta nada');
  });
  test('uma repetição que atravessa semanas ainda é achada; uma fala partida em duas não conta', async t => {
    const falas = [fala('a', 1, 'nada de roxo'), fala('b', 0.95, 'roxo não')];
    const m = montar(t, { falas: async d => falas.filter(f => f.quando >= d), respostas: p => colher(p) ? { ditos: [1, 2].map(n => ({ n, diz: 'Não usar roxo' })) }
      : { repetidos: [{ ditos: [...p.matchAll(/^(D\d+) \|/gm)].map(x => x[1]), para: 'todos', regra: 'Nunca use roxo.' }] } });
    assert.equal(await m.r.rodar(), 0);
    falas.push({ id: 'c', bot: 'design', quando: new Date(agora.getTime() + 100 * HORA).toISOString(), texto: 'olha o roxo de novo' }); m.passa(200);
    assert.equal(await m.r.rodar(), 1); assert.equal(m.cartoes[0].bot, ''); assert.equal(m.cartoes[0].falas.length, 3);
  });
  test('contradição só entre anotações do mesmo dono, e o cartão mostra as duas', async t => {
    const itens = [regra('1', 'Sempre use emojis.'), regra('2', 'Nunca use emojis.'), regra('3', 'Nunca use emojis aqui.', 'design')];
    const m = montar(t, { itens: async () => itens, respostas: p => conferir(p) ? {} : { conflitos: [{ itens: ['R1', 'R3'], fica: 'Nunca use emojis.', porque: 'Uma manda e a outra proíbe.' }, { itens: ['R1', 'R2'], fica: 'Nunca use emojis.', porque: 'Uma manda e a outra proíbe.' }] } });
    assert.equal(await m.r.rodar(), 1); assert.deepEqual(m.cartoes[0].acerto.sai.map((i: Item) => i.id), ['1', '2']); assert.equal(m.cartoes[0].falas.length, 2);
  });
  test('habilidade contra a regra: só trecho que existe, e só relê se mudar', async t => {
    let texto = '# Página\n1. Use fundo roxo no topo.\n2. Confira no celular.';
    const m = montar(t, { itens: async () => [regra('1', 'Nunca use roxo.', '')], lerHabilidade: n => (n === 'pagina' ? texto : null),
      respostas: p => conferir(p) ? { trechos: [{ habilidade: 'pagina', regra: 'R1', de: '1. Use fundo roxo no topo.', para: '1. Use fundo claro no topo.', porque: 'A regra proíbe roxo.' }, { habilidade: 'pagina', regra: 'R1', de: 'isto não está lá', para: 'outra coisa qualquer', porque: 'Inventado agora.' }, { habilidade: 'pagina', regra: 'R1', de: 'Use fundo roxo no topo.', para: 'Use fundo claro no topo.', porque: 'Só um pedaço da linha.' }] } : {} });
    assert.equal(await m.r.rodar(), 1); assert.deepEqual(m.cartoes[0].acerto.habilidade, { nome: 'pagina', de: '1. Use fundo roxo no topo.', regra: { id: '1', texto: 'Nunca use roxo.' } });
    m.pedidos.length = 0; await m.r.rodar(); assert.equal(m.pedidos.filter(conferir).length, 0);
    texto += '\n3. Outra linha.'; await m.r.rodar(); assert.equal(m.pedidos.filter(conferir).length, 1);
  });
  test('regra de um bot não mexe na habilidade que outro também usa', async t => {
    const m = montar(t, { itens: async () => [regra('1', 'Nunca use roxo.')], lerHabilidade: () => 'Use roxo sempre que puder.' });
    await m.r.rodar(); assert.equal(m.pedidos.filter(conferir).length, 0);
  });
  test('caiu no meio: continua do lote seguinte, sem perder o que leu; nenhum pedido passa do limite do Windows', async t => {
    const falas = Array.from({ length: 80 }, (_, i) => fala('f' + i, 80 - i, `mensagem ${i} "com" \\ aspas ` + 'x'.repeat(900))); let quebra = true;
    const m = montar(t, { falas: async d => falas.filter(f => f.quando >= d), respostas: p => {
      if (colher(p) && p.includes('mensagem 40 ') && quebra) { quebra = false; throw new Error('sem conta'); }
      return colher(p) ? { ditos: [{ n: 1, diz: 'Uma preferência dele' }] } : {}; } });
    await assert.rejects(m.r.rodar()); const lidos = m.pedidos.length; m.pedidos.length = 0;
    await m.r.rodar(); assert.ok(lidos > 1); assert.ok(!m.pedidos.some(p => p.includes('mensagem 0 '))); assert.ok(m.pedidos.at(-1)!.split('\n').filter(l => /^D\d+ \|/.test(l)).length > lidos);
    for (const p of m.pedidos) assert.ok(JSON.stringify(p).length < 30_000);
  });
  test('uma vez por semana, com o PC livre, e sem encher o Início', async t => {
    let ocupado = true, esperando = 3; const falas = [fala('a', 50, 'para de usar roxo'), fala('b', 3, 'de novo roxo')];
    const m = montar(t, { ocupado: () => ocupado, esperando: () => esperando, falas: async d => falas.filter(f => f.quando >= d), respostas: p => colher(p) ? { ditos: [1, 2].map(n => ({ n, diz: 'Não usar roxo' })) } : { repetidos: [{ ditos: ['D1', 'D2'], para: 'chefe', regra: 'Nunca use roxo.' }] } });
    await m.r.tick(); assert.equal(m.pedidos.length, 0); ocupado = false; await m.r.tick(); assert.equal(m.pedidos.length, 2); assert.equal(m.cartoes.length, 0);
    esperando = 0; m.passa(1); await m.r.tick(); assert.equal(m.cartoes.length, 1); assert.equal(m.pedidos.length, 2, 'só mostrou o que estava na fila');
    m.passa(24 * 7); falas.push(fala('c', -160, 'outra coisa')); await m.r.tick(); assert.equal(m.pedidos.length, 3, "uma fala nova só pede uma leitura");
  });
});

test('na casa: o cartão aceito passa a valer, e um cartão vencido não mexe em nada', async t => {
  const c = await montarCasa(() => fim('ok'), [ficha('chefe'), ficha('design')]); t.after(() => c.fechar());
  const { ronda } = c.casa, { regras, store } = c.casa.o; let k = 0;
  const por = async (acerto: any, aceita = true) => {
    assert.ok(ronda.sugerir({ chave: 'v' + k++, titulo: 'x', porque: 'y', bot: acerto.para, falas: ['"z"'], acerto }));
    const s = (await c.ler('inicio')).sugestoes.at(-1); return c.fazer('sugestao', { id: s.id, aceita });
  };
  assert.match((await por({ para: 'design', fica: 'Nunca use roxo.', correcao: 'roxo não', sai: [] })).texto, /Guardei para/);
  assert.equal(regras.lista('design')[0]!.correcao, 'roxo não');
  assert.match((await por({ para: '', fica: 'Responda em português.', correcao: 'fala português', sai: [] })).texto, /para todos/); assert.equal(regras.lista('todos').length, 1);
  regras.adicionar('chefe', 'Sempre use emojis.'); regras.adicionar('chefe', 'Nunca use emojis.');
  const { memoria } = await store.lembrar({ bot: 'chefe', texto: 'Ele adora emojis no texto', origem: 'bot' });
  const sai = [...regras.lista('chefe').map(r => ({ tipo: 'regra', id: r.id, texto: r.texto })), { tipo: 'memoria', id: memoria.id, texto: memoria.texto }];
  await por({ para: 'chefe', fica: 'Nunca use emojis.', correcao: '', sai });
  assert.deepEqual(regras.lista('chefe').map(r => r.texto), ['Nunca use emojis.']); assert.equal(await store.memoria(memoria.id), null); assert.equal(ronda.guardadas()[0]!.memoria.id, memoria.id, 'dá para devolver');
  // Caiu depois de tirar a primeira: aceitar de novo termina o serviço.
  regras.adicionar('chefe', 'Sempre use emojis.'); const [, volta] = regras.lista('chefe');
  await por({ para: 'chefe', fica: 'Nunca use emojis.', correcao: '', sai: [...sai, { tipo: 'regra', id: volta!.id, texto: volta!.texto }] });
  assert.deepEqual(regras.lista('chefe').map(r => r.texto), ['Nunca use emojis.']);
  const [so] = regras.lista('chefe'); regras.corrigir(so!.id!, 'Use só um emoji.');
  await assert.rejects(por({ para: 'chefe', fica: 'Outra regra qualquer.', correcao: '', sai }), /já mudou/); regras.corrigir(so!.id!, 'Nunca use emojis.');
  const nova = (await store.lembrar({ bot: 'chefe', texto: 'Texto de antes', origem: 'bot' })).memoria; await store.mudarMemoria(nova.id, 'Texto que ele editou');
  assert.equal(await store.esquecer(nova.id, nova.texto), false, 'a edição dele não se perde'); assert.deepEqual(regras.lista('chefe').map(r => r.texto), ['Nunca use emojis.']);
});
