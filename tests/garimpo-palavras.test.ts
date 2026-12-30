import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { test, type TestContext } from 'node:test';
import type { Page } from 'playwright-core';
import { rotasDoLider } from '../src/casa/http.ts';
import { PainelDoLider } from '../src/casa/painel-do-lider.ts';
import { Garimpo } from '../src/garimpo/garimpo.ts';
import { doJson, precos, type Anuncio } from '../src/garimpo/ler.ts';
import { ofertas, PADRAO } from '../src/garimpo/nota.ts';
import { listar, marcar, propor, registrar } from '../src/garimpo/palavras.ts';
import { ficha, fim, montarCasa } from './casa-ajuda.ts';
import { respostaDaBiblioteca } from './garimpo-ajuda.ts';

const dia = 864e5;
const ritmo = { abrir: 0, rolagens: 0, entre: () => 0, queda: 0 };
const sugestao = { pais: 'BR', oferta: 'afiar.localhost', de: 'oficina', palavra: 'afiação' };
function biblioteca() {
  const pedidos: string[] = [];
  const b = { pedidos, resposta: respostaDaBiblioteca('oficina'), texto: '', quedas: 0 };
  const pagina = {
    on() {}, off() {},
    async goto(url: string) { if (b.quedas > 0) { b.quedas--; throw new Error('page.goto: net::ERR_NAME_NOT_RESOLVED at x'); } const q = new URL(url).searchParams; if (!q.has('view_all_page_id')) pedidos.push(q.get('country') + ':' + q.get('q')); },
    async evaluate(s: string) { return s.includes('document.body') ? b.texto : b.resposta; },
  } as unknown as Page;
  return Object.assign(b, { pagina });
}
function montar(t: TestContext, antigo?: object) {
  const pasta = mkdtempSync(join(tmpdir(), 'palavras-')); const arquivo = join(pasta, 'garimpo.json');
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  if (antigo) writeFileSync(arquivo, JSON.stringify(antigo));
  let agora = Date.now(); const b = biblioteca();
  const g = new Garimpo({ arquivo, agora: () => agora, ritmo, disponivel: () => true, permitido: async () => 'teste', usar: f => f(b.pagina) });
  const rodar = async (assunto = '', buscas = 1, paises = ['BR']) => {
    const a = g.comecar({ assunto, buscas, paises });
    while (g.andando) await new Promise(ok => setTimeout(ok, 2));
    assert.notEqual(g.ver().andamento.fase, 'erro', g.ver().andamento.texto);
    return a.fila;
  };
  const palavra = (busca: string) => g.ver().palavras.find(p => p.busca === busca)!;
  return { g, b, arquivo, rodar, palavra, passar: (dias: number) => { agora += dias * dia; } };
}

test('o retorno ao bot traz a origem e pede sugestões. A próxima busca usa afiação e o líder pode tirar e voltar', async t => {
  const b = biblioteca(); let retorno = ''; let salvo = '';
  const c = await montarCasa(async ({ porta, pedido }) => {
    if (pedido.includes('terminou')) {
      retorno = pedido;
      salvo = (await porta!.usar('garimpo_propor', { marcas: [{ oferta: sugestao.oferta, serve: true, nicho: 'afiação', expert: true }], sugestoes: [sugestao] })).texto;
    } else await porta!.usar('garimpo_comecar', { assunto: 'oficina', buscas: 1 });
    return fim('Certo.');
  }, [ficha('radar', { web: true })], { navegador: { binario: 'teste', permitido: async () => 'teste' }, garimpo: { ritmo } });
  try {
    t.mock.method(c.casa.navegadores!, 'disponivel', () => true);
    t.mock.method(c.casa.navegadores!, 'usar', (_id: string, f: (p: Page) => unknown) => f(b.pagina));
    await c.conversar('bot:radar', 'Procure oficina');
    await c.ate(() => salvo);
    assert.match(retorno, /garimpo_propor[\s\S]*nicho vizinho[\s\S]*Curso de afiação/);
    assert.match(retorno, /"oferta":"afiar.localhost","pais":"BR","de":"oficina"/);
    assert.match(salvo, /0 na lista principal e 1 na de nicho.*afiação/);
    const painel = new PainelDoLider(rotasDoLider(c.casa));
    await painel.fazer({ acao: 'garimpo-palavra', dados: { busca: 'afiação', acao: 'tirar' } });
    assert.equal((await c.ler('garimpo')).palavras.find((p: any) => p.busca === 'afiação').tirada, true);
    await c.fazer('garimpo-palavra', { busca: 'afiação', acao: 'voltar' });
    await c.fazer('garimpo-comecar', { buscas: 1 });
    await c.ate(() => !c.casa.garimpo.andando);
    assert.deepEqual(b.pedidos, ['BR:oficina', 'BR:afiação']);
    const [a, p] = (await c.casa.garimpo.ver()).palavras;
    assert.deepEqual([a!.boas, a!.novas, p!.boas, p!.novas, p!.origem], [1, 1, 1, 0, { oferta: sugestao.oferta, de: 'oficina' }]);
  } finally { await c.fechar(); }
});

test('serve booleano do arquivo anterior continua valendo ao marcar de novo, sem perder as palavras', async t => {
  const anuncios = doJson(respostaDaBiblioteca('oficina')).anuncios.map(a => ({ ...a, termos: ['oficina'] }));
  const palavras = { oficina: { vezes: 2, passaram: [], novas: [], semBoas: 1, fixada: true } };
  const { g, palavra } = montar(t, { anuncios, lidos: {}, palavras, vistas: [sugestao.oferta], perfil: PADRAO, paginas: {}, serve: { [sugestao.oferta]: false } });
  assert.equal(g.ver().ofertas[0]!.serve, false);
  assert.equal(g.ver().ofertas[0]!.lista, 'resto');
  assert.deepEqual(g.proporPalavras([sugestao], [{ oferta: sugestao.oferta, serve: true }]).novas, ['afiação']);
  assert.deepEqual([palavra('oficina').fixada, palavra('oficina').vezes, g.ver().ofertas[0]!.lista], [true, 2, 'nicho']);
  await g.parar(); // a marca dispara a contagem. Termine antes de remover a pasta de teste.
});

test('duas leituras fracas descansam 30 dias. Bloqueio e interrupção não contam', async t => {
  const { g, b, rodar, palavra, passar } = montar(t);
  b.resposta = respostaDaBiblioteca('fraca');
  await rodar('papel'); const antes = palavra('papel');
  assert.equal(antes.semBoas, 1);
  assert.deepEqual(g.proporPalavras([{ ...sugestao, oferta: g.ver().ofertas[0]!.chave, de: 'papel' }]).novas, []);
  b.texto = 'Faça login. Confirme que é você'; b.resposta = '';
  await rodar('papel'); assert.equal(g.ver().andamento.fase, 'bloqueado');
  assert.deepEqual(palavra('papel'), antes);
  g.comecar({ assunto: 'papel' }); await g.parar(); assert.deepEqual(palavra('papel'), antes);
  b.texto = ''; b.resposta = respostaDaBiblioteca('fraca');
  await rodar('papel'); assert.equal(palavra('papel').semBoas, 2);
  passar(29); assert.ok(palavra('papel').descanso); assert.ok(!(await rodar('', 3)).includes('papel'));
  passar(1); assert.equal(palavra('papel').descanso, null);
  assert.ok((await rodar('', 11)).includes('papel'));
  b.resposta = ''; await rodar('vazio', 5);
  assert.equal(g.ver().andamento.fase, 'bloqueado'); assert.equal(g.ver().andamento.feitas, 2);
  assert.equal(palavra(g.ver().andamento.fila[0]!), undefined);
});

test('mudar o gosto preserva a fila e o histórico. Conta a resposta desta leitura e só uma vez por oferta', async t => {
  const { g, b, rodar, palavra, passar } = montar(t);
  await rodar('oficina'); await rodar('oficina');
  const p = palavra('oficina');
  assert.deepEqual([p.vezes, p.passaram, p.novas, p.semBoas, p.boas], [2, 1, 1, 0, 1]);
  assert.ok(!(await rodar()).includes('oficina'));
  passar(1); g.mudarPerfil({ regua: 'firme' });
  assert.deepEqual(palavra('oficina'), p);
  assert.deepEqual(g.proporPalavras([sugestao]).novas, ['afiação']);
  assert.deepEqual(await rodar(), ['afiação']);
  g.mudarPerfil({ regua: 'normal' }); assert.equal(palavra('oficina').boas, 1);
  b.resposta = respostaDaBiblioteca('fraca');
  g.mudarPalavra('oficina', 'fixar'); assert.deepEqual(await rodar(), ['oficina']); assert.equal(palavra('oficina').semBoas, 1);
  g.limparTudo(); assert.deepEqual(g.ver().palavras, []);
});

test('país, origem, tamanho, repetição e limites. O dono tem prioridade', async t => {
  const { g, rodar, palavra, passar } = montar(t);
  await rodar('oficina', 2, ['BR', 'PT']);
  const pt = { ...sugestao, pais: 'PT', de: 'PT|oficina', oferta: 'PT|afiar.localhost' };
  assert.deepEqual(g.proporPalavras([sugestao, pt, { ...sugestao, palavra: ' AFIAÇÃO ' }]).novas, ['afiação', 'PT|afiação']);
  assert.deepEqual(g.proporPalavras([{ ...pt, pais: 'BR', palavra: 'outra' }, { ...pt, de: 'oficina', palavra: 'outra' },
    { ...pt, palavra: 'x' }, { ...pt, palavra: 'x'.repeat(81) }, { ...pt, oferta: 'inexistente' }]).novas, []);
  assert.deepEqual(g.proporPalavras([...Array(12).fill({ ...pt, palavra: '' }), pt]).novas, [], 'só as 12 primeiras contam');
  assert.deepEqual(g.proporPalavras(['faca', 'alicate', 'tesoura'].map(palavra => ({ ...sugestao, palavra }))).novas, ['faca', 'alicate']);
  g.mudarPalavra('afiação', 'tirar'); g.mudarPalavra('alicate', 'fixar');
  assert.equal(palavra('PT|afiação').tirada, false);
  assert.deepEqual(await rodar('outro'), ['outro']);
  assert.deepEqual(await rodar('', 2, ['BR', 'PT']), ['alicate', 'PT|afiação']);
  passar(1); const fila = await rodar('', 4);
  assert.ok(fila.includes('faca')); assert.ok(!fila.includes('afiação'));
  assert.deepEqual(fila, ['alicate', 'faca', 'apenas R$ 47', 'apenas R$ 67']);
  g.mudarPalavra('afiação', 'voltar'); assert.deepEqual(await rodar(), ['afiação']);
});

test('as sementes do guia e do formato vêm antes da releitura e voltam depois de 24 horas', async t => {
  const { rodar, passar, palavra } = montar(t);
  await rodar('oficina, corte, aço', 3); passar(1);
  const sementes = ['apenas R$ 47', 'apenas R$ 67', 'apenas R$ 97', 'de R$ 197 por R$ 67', 'acesso vitalício', 'curso completo passo a passo', 'método comprovado', 'garantia de 7 dias', 'moldes para imprimir', 'projetos prontos'];
  assert.deepEqual(await rodar('', 11), [...sementes, 'oficina']);
  assert.equal(palavra(sementes[0]!).fonte, 'lista');
  assert.deepEqual(await rodar('', 2), ['corte', 'aço']);
  passar(1); assert.deepEqual(await rodar('', 10), sementes);
});

test('fixadas vêm antes das aprendidas e respeitam o intervalo', async t => {
  const { g, rodar, passar } = montar(t);
  await rodar('oficina, corte, aço, tesoura', 4);
  for (const p of g.ver().palavras) g.mudarPalavra(p.busca, 'fixar');
  assert.ok(!(await rodar()).includes('oficina'));
  g.proporPalavras([sugestao, { ...sugestao, palavra: 'faca' }]);
  passar(1); const fila = await rodar('', 4);
  assert.deepEqual(fila, ['oficina', 'corte', 'aço', 'tesoura']);
  assert.deepEqual(await rodar('', 3), ['afiação', 'apenas R$ 47', 'faca']);
});

test('tirar antes de continuar uma fila automática impede a busca pendente', async t => {
  const { g, b, rodar } = montar(t);
  await rodar('oficina'); g.proporPalavras([sugestao]);
  b.texto = 'Confirme que é você'; b.resposta = ''; await rodar('', 2);
  assert.equal(g.ver().andamento.fase, 'bloqueado');
  g.mudarPalavra('afiação', 'tirar'); b.texto = ''; b.resposta = respostaDaBiblioteca('oficina');
  g.continuar(); while (g.andando) await new Promise(ok => setTimeout(ok, 2));
  assert.equal(b.pedidos.filter(p => p === 'BR:afiação').length, 1);
  assert.equal(g.ver().andamento.feitas, 1);
});

test('tela mostra origem, prova e descanso, e os botões enviam a chave com o país', async () => {
  const js = readFileSync(new URL('../src/app/tela/garimpo.js', import.meta.url), 'utf8');
  const trecho = js.match(/const pintaPalavras = [\s\S]*?\n  };/)![0];
  const palavra = { termo: 'afiação', busca: 'PT|afiação', pais: 'PT', boas: 2, tirada: false, descanso: '2027-01-03', origem: { de: 'PT|oficina', oferta: 'PT|afiar.localhost' } };
  const botoes = new Map<string, () => Promise<void>>(); const envios: string[] = []; let tela = '';
  const pintar = runInNewContext(trecho + '\npintaPalavras', {
    palavras: {}, d: { palavras: [palavra], ofertas: [{ chave: palavra.origem.oferta, titulo: 'Curso de afiação' }] },
    h: (_tag: string, ...args: unknown[]) => args.join(''), trocar: (_e: unknown, ...args: unknown[]) => { tela = args.join(''); },
    semTraduzir: (f: () => string) => f(), nomeDoPais: () => 'Portugal', pega() {},
    acao: (_classe: string, nome: string, fn: () => Promise<void>) => { botoes.set(nome, fn); },
    fazer: (rota: string, d: { acao: string; busca: string }) => envios.push([rota, d.acao, d.busca].join('/')),
  });
  pintar(); assert.match(tela, /afiação.*Portugal.*2 ofertas boas.*oficina.*Curso de afiação.*Descansa até/);
  await botoes.get('Fixar')!(); await botoes.get('Tirar')!();
  palavra.tirada = true; pintar(); assert.match(tela, /Retirada/); await botoes.get('Voltar')!();
  assert.deepEqual(envios, ['fixar', 'tirar', 'voltar'].map(a => `garimpo-palavra/${a}/PT|afiação`));
});

test('arquivo antigo preserva dados e só atribui o que os anúncios e lidos comprovam', t => {
  const anuncios = doJson(respostaDaBiblioteca('oficina')).anuncios.map(a => ({ ...a, termos: ['oficina'] }));
  const em = new Date().toISOString(); const lidos = { oficina: { em, n: 2 }, vazio: { em, n: 0 } };
  const { palavra, arquivo } = montar(t, { lidos, anuncios });
  const p = palavra('oficina');
  assert.deepEqual([p.boas, p.vezes, p.passaram, p.novas, p.em, p.semBoas, p.origem], [1, null, null, null, em, null, null]);
  assert.equal(palavra('vazio').semBoas, null);
  const x = JSON.parse(readFileSync(arquivo, 'utf8'));
  assert.deepEqual(x.lidos, lidos); assert.deepEqual(x.anuncios, anuncios);
});

test('valor de bônus ou desconto não vira preço', () => {
  assert.equal(precos('De R$ 147 por apenas R$ 10,90. Compre hoje e ganhe R$153 em bônus. Premium R$ 39,00').principal, 10.9);
  assert.equal(precos('Economize R$ 100 hoje. Leve por R$ 47').principal, 47);
});

test('restaurante fica no resto, mas não conta para a palavra', () => {
  const agora = Date.UTC(2026, 11, 29);
  const ad = (id: string, titulo: string, dominio: string): Anuncio => ({ id, paginaId: id, pagina: id, curtidas: 0, inicio: agora - 90 * 864e5, variacoes: 20,
    titulo, texto: titulo, link: 'https://' + dominio + '/', dominio, img: '', termos: ['doces'], paises: ['BR'] }) as unknown as Anuncio;
  const anuncios = [ad('a', 'Ebook em PDF com 100 receitas de doces', 'doces.example'), ad('b', 'Restaurante com rodízio de sushi, peça sua mesa', 'sushi.example')];
  const x = { anuncios, perfil: { ...PADRAO }, paginas: {}, lidos: {}, palavras: {}, vistas: [] };
  registrar(x, 'doces', anuncios, agora, false);
  const l = ofertas(anuncios, x.perfil, {}, agora);
  assert.deepEqual(l.map(o => o.lista), ['nicho', 'resto']);
  assert.equal(listar(x, l, agora)[0]!.boas, 1);
  assert.equal(listar(x, l, agora)[0]!.passaram, 1);
});

test('a marca da IA vale mais que o palpite pelo texto e a palavra que só trouxe loja passa a contar como ruim', () => {
  const agora = Date.UTC(2026, 11, 29);
  const l = [{ id: 'a', paginaId: 'a', pagina: 'a', curtidas: 0, inicio: agora - 90 * dia, variacoes: 20, titulo: 'Ebook em PDF', texto: 'Ebook em PDF',
    link: 'https://loja.example/', dominio: 'loja.example', img: '', termos: ['lancheira'], paises: ['BR'] }] as unknown as Anuncio[];
  const x: Parameters<typeof registrar>[0] = { anuncios: l, perfil: { ...PADRAO }, paginas: {}, lidos: {}, palavras: {}, vistas: [] };
  registrar(x, 'lancheira', l, agora, false);
  const os = ofertas(l, x.perfil, {}, agora); const oferta = os[0]!.chave;
  assert.equal(listar(x, os, agora)[0]!.boas, 1);
  assert.equal(marcar(x, os, [{ oferta, serve: false }, { oferta: 'nao-existe', serve: true }, { oferta }]), 1);
  assert.deepEqual([listar(x, os, agora)[0]!.boas, listar(x, os, agora)[0]!.semBoas], [0, 1]);
  assert.deepEqual(propor(x, os, [{ oferta, pais: 'BR', de: 'lancheira', palavra: 'mochila' }]), []);
  marcar(x, os, [{ oferta, serve: true }]);
  assert.equal(listar(x, os, agora)[0]!.boas, 1);
  assert.deepEqual(propor(x, os, [{ oferta, pais: 'BR', de: 'lancheira', palavra: 'mochila' }]), ['mochila']);
  const nova = (palavra: string) => propor(x, os, [{ oferta, pais: 'BR', de: 'lancheira', palavra }]).length;
  assert.deepEqual([nova('estojo'), nova('caderno'), nova('agenda')], [1, 1, 0]);
  x.palavras.mochila!.tirada = true;
  assert.equal(nova('agenda'), 1, 'a retirada libera a vaga');
  marcar(x, os, [{ oferta, serve: false }]);
  assert.deepEqual(Object.keys(x.palavras), ['lancheira', 'mochila'], 'o que nasceu de loja sai da fila');
});

test('internet que cai não derruba o garimpo: tenta a mesma busca de novo, e desiste se não voltar', async t => {
  const { g, b, rodar } = montar(t);
  b.quedas = 3; await rodar('oficina');
  assert.deepEqual([g.ver().andamento.fase, b.pedidos], ['fim', ['BR:oficina']]);
  b.quedas = 99; await assert.rejects(rodar('solda'), /NAME_NOT_RESOLVED/);
  assert.deepEqual(g.ver().andamento.fila, ['solda']);
});

test('palavra a mais ou lista torta não derruba as marcas do mesmo pedido', () => {
  const x = { palavras: {}, vistas: [], lidos: {}, marcas: {} } as unknown as Parameters<typeof propor>[0];
  assert.deepEqual(propor(x, [], Array.from({ length: 13 }, () => ({}))), []);
  assert.deepEqual(propor(x, [], null), []);
});
