import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Page } from 'playwright-core';
import { Casa } from '../src/casa/casa.ts';
import { rotaDaCasa, rotasDoLider } from '../src/casa/http.ts';
import { PortaDeFerramentas } from '../src/casa/porta-de-ferramentas.ts';
import { Garimpo } from '../src/garimpo/garimpo.ts';
import { totalDaPagina, trechosDePreco } from '../src/garimpo/ler.ts';

const dia = 864e5;
const inicio = Date.UTC(2026, 11, 29);
const jpeg = Buffer.from([255, 216, 255, 217]);
function simular(t: TestContext, n = 1, dias = 41, aoMudar?: () => void) {
  const pasta = mkdtempSync(join(tmpdir(), 'garimpo-'));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const arquivo = join(pasta, 'garimpo.json');
  const urls: URL[] = []; const tamanhos: object[] = []; const fotos: object[] = [];
  const estado = { agora: inicio, tela: '~94 resultados', barrarNa: 0, pagina: 'Planos R$ 97, R$ 127, R$ 97, R$ 147, R$ 167, R$ 197', pausas: 0, falhar: false, dialogo: '', resumo: '' };
  const anuncios = Array.from({ length: n }, (_, i) => ({
    ad_archive_id: String(i), page_id: String(i + 1), collation_count: 3, start_date: (inicio - (dias + i) * dia) / 1000,
    snapshot: { page_name: 'Oficina ' + i, title: 'Kit digital ' + i, body: { text: 'Pack de projetos' }, link_url: `https://kit${i}.example/quiz` },
  }));
  const pagina = {
    on() {}, off() {}, viewportSize: () => ({ width: 1280, height: 720 }),
    async setViewportSize(tamanho: object) { tamanhos.push(tamanho); },
    async goto(url: string) { urls.push(new URL(url)); if (estado.falhar && url.includes('/quiz')) throw Error('sem página'); },
    url: () => urls.at(-1)!.href,
    async evaluate(s: string) {
      if (s.includes('role="dialog"')) return ['/ads/library/', estado.dialogo];
      if (s.includes('hosts:')) return { lang: 'pt', hosts: [] };
      if (!s.includes('document.body')) return JSON.stringify(anuncios);
      const u = urls.at(-1)!;
      if (u.searchParams.has('view_all_page_id') && estado.pausas === estado.barrarNa) return 'Faça login para continuar';
      return u.searchParams.has('q') ? '' : u.searchParams.has('view_all_page_id') ? estado.tela : estado.pagina;
    },
    async screenshot(op: object) { fotos.push(op); return jpeg; },
  } as unknown as Page;
  const criar = () => new Garimpo({ arquivo, aoMudar, agora: () => estado.agora, disponivel: () => true, permitido: async () => null, usar: f => f(pagina),
    ritmo: { abrir: 0, pagina: 0, rolagens: 0, entre: () => { estado.pausas++; return 0; } }, aoTerminar: (_, r) => { estado.resumo = r; } });
  const g = criar();
  const esperar = async () => {
    while (g.andando) await new Promise(ok => setTimeout(ok, 2));
    const v = g.ver(); assert.notEqual(v.andamento.fase, 'erro', v.andamento.texto); return v;
  };
  const rodar = async () => { g.comecar({ assunto: 'projetos', buscas: 1 }); return esperar(); };
  return { g, criar, urls, tamanhos, fotos, pasta, estado, rodar, esperar, totais: () => urls.filter(u => u.searchParams.has('view_all_page_id')) };
}

test('agrupa o progresso, mas avisa na hora ao iniciar, mudar o perfil e terminar', async t => {
  const fases: string[] = [];
  const { g, esperar } = simular(t, 3, 41, () => fases.push(g.andamento.fase));
  t.mock.method(Date, 'now', () => inicio);
  g.comecar({ assunto: 'projetos', buscas: 1 });
  assert.deepEqual(fases, ['lendo']);
  g.mudarPerfil({ objetivo: 'modelar' });
  assert.deepEqual(fases, ['lendo', 'lendo']);
  await esperar();
  assert.deepEqual(fases, ['lendo', 'lendo', 'fim']);
});

test('lê o cabeçalho da Biblioteca em português e inglês, sem contar o texto do anúncio', () => {
  for (const [s, n] of [['~94 resultados', 94], ['94 results', 94], ['1 resultado', 1], ['~1.234 resultados', 1234], ['1,234 results', 1234], ['sem total', null], ['Library ID: 123\n50 results', null]] as const)
    assert.equal(totalDaPagina(s), n, s);
});

test('retomar a contagem mantém o limite de dez anunciantes distintos, mesmo sem total visível', async t => {
  const { g, rodar, esperar, totais, estado } = simular(t, 12);
  estado.tela = ''; estado.barrarNa = 5;
  assert.equal((await rodar()).andamento.fase, 'bloqueado');
  assert.equal(totais().length, 5);
  g.continuar(); await esperar();
  const ids = () => totais().map(u => u.searchParams.get('view_all_page_id'));
  assert.equal(new Set(ids()).size, 10);
  const antes = ids().length;
  await rodar();
  assert.equal(ids().length - antes, 2);
  assert.equal(new Set(ids()).size, 12);
});

test('a palavra recebe crédito quando a página e a IA levam a nota a 6. Reclassificar não duplica o histórico', async t => {
  const { g, rodar, estado } = simular(t, 1, 12);
  estado.tela = '31 resultados';
  const v = await rodar();
  const marca = { oferta: v.ofertas[0]!.chave, serve: true };
  const saldo = () => {
    const p = g.ver().palavras[0]!;
    return [p.boas, p.novas, p.passaram, p.semBoas];
  };
  assert.deepEqual(saldo(), [1, 1, 1, 0]);
  g.proporPalavras([], [{ ...marca, pdf: false }]);
  assert.deepEqual(saldo(), [0, 0, 0, 1]);
  assert.equal(g.ver().andamento.texto, '0 ofertas boas');
  const r = g.proporPalavras([{ oferta: marca.oferta, pais: 'BR', de: 'projetos', palavra: 'solda' }], [{ ...marca, pdf: true }]);
  assert.deepEqual([r.principal, r.nicho, r.novas], [1, 0, ['solda']]);
  g.proporPalavras([], [marca]);
  assert.deepEqual(saldo(), [1, 1, 1, 0]);
});

test('janela, foto, planos, marcas parciais, resumo e rota protegida, sem servidor', async t => {
  const { g, rodar, fotos, tamanhos, estado, criar, totais, pasta } = simular(t);
  const dir = join(pasta, 'garimpo-fotos'); mkdirSync(dir);
  for (let i = 0; i < 600; i++) writeFileSync(join(dir, i.toString(16).padStart(64, '0') + '.jpg'), jpeg);
  const velha = '0'.repeat(64) + '.jpg'; utimesSync(join(dir, velha), 1, 1);
  const o = (await rodar()).ofertas[0]!;
  assert.deepEqual([o.nova, o.ativos, o.ativosTotal, o.lista, o.nota], [true, 94, true, 'principal', 8]);
  assert.deepEqual(o.planos, [97, 127, 147, 167]); assert.equal(o.preco, 97);
  assert.match(estado.resumo, /Kit digital 0.*Pack de projetos/);
  assert.equal(estado.pausas, 1);
  const q = totais()[0]!.searchParams;
  assert.deepEqual([q.get('view_all_page_id'), q.get('active_status'), q.get('country')], ['1', 'active', 'BR']);
  assert.deepEqual(tamanhos, [{ width: 390, height: 844 }, { width: 1280, height: 720 }]);
  assert.deepEqual(fotos, [{ type: 'jpeg', quality: 50, fullPage: false, timeout: 10_000 }]);
  assert.equal(readdirSync(dir).length, 600); assert.ok(!readdirSync(dir).includes(velha));
  assert.match(o.foto, /^\/api\/casa\/garimpo-foto\?id=[a-f0-9]{64}$/);
  const casa = { garimpo: g, o: { orquestra: { botsCompletos: () => [] } } } as unknown as Casa;
  const get = async (url: string) => {
    let codigo = 0, tipo = '', dados;
    const res = { writeHead(c: number, h: Record<string, string>) { codigo = c; tipo = h['Content-Type']!; }, end(b: Buffer) { dados = b; } };
    await rotaDaCasa(casa, { method: 'GET' } as IncomingMessage, res as unknown as ServerResponse, new URL(url, 'http://localhost'), { local: true, tokenVale: () => false, endereco: '' });
    return { codigo, tipo, dados };
  };
  assert.deepEqual(await get(o.foto), { codigo: 200, tipo: 'image/jpeg', dados: jpeg });
  assert.equal((await get('/api/casa/garimpo-foto?id=..%2Fgarimpo')).codigo, 404);
  assert.deepEqual(await rotasDoLider(casa).ler('garimpo-foto', new URL(o.foto, 'http://localhost').searchParams), { foto: o.foto });

  const marca = { oferta: o.chave, serve: true, pdf: false, pagina: 'quiz', angulo: 'Poupar tempo', expert: true, nicho: 'oficina mecânica' };
  const porta = Object.assign(Object.create(PortaDeFerramentas.prototype), { o: { garimpo: g } });
  const r = await porta.chamar({ bot: { nome: 'radar' }, lista: [{ name: 'garimpo_propor' }], mapa: new Map(), aprendizado: {} }, 'garimpo_propor', { marcas: [marca] });
  assert.match(r.content[0].text, /1 na lista principal e 0 na de nicho/);
  g.proporPalavras([], [{ oferta: o.chave, serve: true, pdf: 'sim', expert: 0, nicho: 'um dois três quatro', pagina: 42, angulo: 'x'.repeat(301) }]);
  const salvo = criar().ver().ofertas[0]!;
  assert.deepEqual([salvo.nota, salvo.pagina, salvo.angulo, salvo.expert, salvo.nicho], [7, 'quiz', 'Poupar tempo', true, 'oficina mecânica']);
  assert.match(g.resumo(), /3\+2\+0\+2\+0 = 7.*94 anúncios ativos, 41 dias no ar[\s\S]*oficina mecânica.*quiz.*Poupar tempo[\s\S]*R\$ 127/);
  estado.agora += 6 * dia;
  assert.equal((await rodar()).ofertas[0]!.nova, false); assert.equal(totais().length, 1); assert.equal(fotos.length, 1);
  assert.equal(estado.resumo, ''); // nada por separar nem completar
  estado.agora += dia; estado.tela = 'sem número';
  const minimo = (await rodar()).ofertas[0]!;
  assert.deepEqual([totais().length, minimo.ativosTotal, minimo.ativos, minimo.lista], [2, false, 1, 'nicho']);
  assert.match(g.resumo(), /pelo menos 1 anúncio ativo/);
  g.limparTudo(); assert.equal((await get(o.foto)).codigo, 404); assert.deepEqual(readdirSync(dir), []);
});

test('limita por rodada a 10 contagens, 24 fotos e 50 candidatas para a IA, sem cortar a última', async t => {
  const { rodar, fotos, totais, estado } = simular(t, 52);
  estado.pagina = 'Pergunta 1 de 5 ' + 'x'.repeat(600);
  const v = await rodar();
  assert.equal(totais().length, 10); assert.equal(estado.pausas, 10); assert.equal(fotos.length, 24);
  assert.deepEqual(totais().map(u => u.searchParams.get('view_all_page_id')), Array.from({ length: 10 }, (_, i) => String(52 - i)));
  assert.equal(v.ofertas.filter(o => o.foto).length, 24);
  assert.ok(v.ofertas.every(o => o.preco === null && o.conta[3]!.texto === 'não visível' && !o.planos.length));
  assert.equal(estado.resumo.match(/"oferta":/g)?.length, 50);
  assert.match(estado.resumo, /Separe pelo anúncio[\s\S]*Kit digital 2 /); assert.ok(estado.resumo.length < 19_000);
  const pedidos: string[] = [];
  const casa = Object.assign(Object.create(Casa.prototype), { bot: () => true, conversas: {
    pausado: () => false, enviar: (_canal: string, m: { texto: string }) => pedidos.push(m.texto),
  } });
  casa.fimDoGarimpo({ ...v.andamento, para: 'radar' }, estado.resumo);
  assert.equal(pedidos.length, 1);
  assert.match(pedidos[0]!, /garimpo_propor[\s\S]*nicho vizinho[\s\S]*Kit digital 2 /);
  assert.ok(pedidos[0]!.length <= 20_000 && pedidos[0]!.endsWith(estado.resumo));
});

test('a trava para a contagem e a rodada. Só volta por pedido. Erro de página devolve o tamanho', async t => {
  const { g, rodar, esperar, fotos, tamanhos, totais, estado } = simular(t, 2);
  estado.tela = 'Faça login para continuar. Confirme que é você';
  assert.equal((await rodar()).andamento.fase, 'bloqueado');
  assert.equal(totais().length, 1); assert.equal(fotos.length, 0);
  estado.tela = '94 results'; estado.falhar = true; g.continuar();
  assert.equal((await esperar()).andamento.fase, 'fim'); assert.equal(totais().length, 3);
  assert.equal(fotos.length, 0); assert.deepEqual(tamanhos.at(-1), { width: 1280, height: 720 });
});

test('pela tela o Radar recebe a rodada, pausado passa ao principal e ambos pausados dão 409', async t => {
  const { g, esperar } = simular(t);
  const pausados = new Set<string>();
  const casa = { garimpo: g, o: {}, bot: () => true, principal: { bot: () => ({ nome: 'principal' }) }, conversas: { pausado: (b: string) => pausados.has(b) } } as unknown as Casa;
  const iniciar = () => rotasDoLider(casa).fazer('garimpo-comecar', { assunto: 'projetos', buscas: 1 });
  await iniciar(); assert.equal((await esperar()).andamento.para, 'radar');
  pausados.add('radar'); await iniciar(); assert.equal((await esperar()).andamento.para, 'principal');
  pausados.add('principal'); await assert.rejects(iniciar(), { status: 409 });
  assert.equal(pausados.size, 2);
});

test('com um bot, primeiro separa pelo anúncio; foto e contagem só do que serve; depois completa pela página', async t => {
  const { g, esperar, fotos, totais, estado } = simular(t, 3);
  g.comecar({ assunto: 'projetos', buscas: 1, para: 'radar' }); let v = await esperar();
  assert.deepEqual([fotos.length, totais().length], [0, 0]);
  assert.match(estado.resumo, /^Separe pelo anúncio/);
  const [a, b, c] = v.ofertas.map(o => o.chave);
  const r = g.proporPalavras([], [{ oferta: a, serve: true }, { oferta: b, serve: false }]);
  assert.equal(r.faltam, 1); assert.ok(r.leva.includes(c!));
  v = await esperar();
  assert.deepEqual([fotos.length, totais().length, v.andamento.fase], [1, 1, 'fim']);
  g.proporPalavras([], [{ oferta: c, serve: false }]);
  const x = g.proporPalavras([], [{ oferta: a, serve: true }]);
  assert.equal(x.faltam, 1); assert.match(x.leva, /^Estas servem[\s\S]*Preços na página: .*R\$ 97.*\nPágina: Planos/);
  assert.equal(g.proporPalavras([], [{ oferta: a, serve: true, pagina: 'texto' }]).faltam, 0);
});

test('palavra de bloqueio dentro de um anúncio não para a contagem quando o total está na tela', async t => {
  const { rodar, totais, estado } = simular(t, 2);
  estado.tela = '~200 resultados\nIdentificação da biblioteca: 1\nErrou a prova? Tente novamente mais tarde não funciona';
  const v = await rodar();
  assert.equal(v.andamento.fase, 'fim'); assert.equal(totais().length, 2);
  assert.ok(v.ofertas.every(o => o.ativos === 200 && o.ativosTotal));
});

test('bloqueio de verdade para tudo, mesmo com anúncio na tela, e só volta por pedido. Marca durante a rodada não perde a foto', async t => {
  const { g, esperar, fotos, totais, estado } = simular(t, 3);
  g.comecar({ assunto: 'projetos', buscas: 1, para: 'radar' }); let v = await esperar();
  estado.dialogo = 'Faça login para continuar';
  g.proporPalavras([], v.ofertas.slice(0, 2).map(o => ({ oferta: o.chave, serve: true })));
  v = await esperar(); await new Promise(ok => setTimeout(ok, 30));
  assert.deepEqual([g.andando, v.andamento.fase, totais().length, fotos.length], [false, 'bloqueado', 1, 2]);
  g.proporPalavras([], [{ oferta: v.ofertas[2]!.chave, serve: true }]);
  assert.equal(g.andando, false); // marca não passa por cima do bloqueio
  estado.dialogo = ''; g.continuar(); v = await esperar();
  assert.deepEqual([v.andamento.fase, fotos.length, v.ofertas.filter(o => o.ativosTotal).length], ['fim', 3, 3]);
});

test('com o limite de fotos cheio, cada oferta é tentada uma vez e a rodada acaba', async t => {
  const { g, esperar, fotos, pasta } = simular(t, 30);
  const dir = join(pasta, 'garimpo-fotos'); mkdirSync(dir, { recursive: true });
  g.comecar({ assunto: 'projetos', buscas: 1, para: 'radar' }); const v = await esperar();
  // 600 fotos mais novas: cada foto tirada agora é a mais velha e sai na hora
  const depois = Date.now() / 1000 + 9999;
  for (let i = 0; i < 600; i++) { const f = join(dir, i.toString(16).padStart(64, '0') + '.jpg'); writeFileSync(f, jpeg); utimesSync(f, depois, depois); }
  g.proporPalavras([], v.ofertas.map(o => ({ oferta: o.chave, serve: true }))); await esperar();
  assert.equal(fotos.length, 30);
});

test('o preço chega à IA com o que está escrito em volta, mesmo no fim da página', () => {
  const t = 'Fature R$ 500 por dia. ' + 'texto '.repeat(2000) + 'De R$ 97 por apenas R$ 27,90 à vista';
  const l = trechosDePreco(t); assert.equal(l.length, 2);
  assert.match(l[0]!, /Fature R\$ 500 por dia/); assert.match(l[1]!, /De R\$ 97 por apenas R\$ 27,90/);
  assert.deepEqual(trechosDePreco('sem número'), []);
});
