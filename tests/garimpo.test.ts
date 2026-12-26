// O garimpo de ofertas: lê, junta, dá nota com motivo, e para quando a Meta pede. A Biblioteca aqui é de mentira.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { abreBusca, buscasFora, linguaDe, pareceBrasil, pistasDeBrasil, precoFora } from '../src/garimpo/fora.ts';
import { doJson, doTexto, precos, type Anuncio } from '../src/garimpo/ler.ts';
import { limpar, mercado, ofertas, termos } from '../src/garimpo/nota.ts';
import { ficha, fim, montarCasa, type Roteiro } from './casa-ajuda.ts';
import { biblioteca } from './garimpo-ajuda.ts';

const HOJE = Date.parse('2026-12-23T12:00:00Z');
const ad = (m: Partial<Anuncio>): Anuncio => ({ id: Math.random().toString(36), paginaId: '1', pagina: 'Loja', curtidas: null, inicio: HOJE - 90 * 864e5, variacoes: 12, titulo: 'Planilha pronta', texto: 'Planilha pronta para confeiteira por apenas R$ 47.', link: 'https://loja.com.br/x', dominio: 'loja.com.br', img: '', video: false, termos: ['bolo'], ...m });

test('a mesma oferta tem nota diferente para quem procura outra coisa, sempre com o motivo', () => {
  const l = [ad({}), ad({ paginaId: '2', pagina: 'Agenda', dominio: 'agenda.app', link: 'https://agenda.app', titulo: 'Sistema de agenda', texto: 'Aplicativo com assinatura mensal de R$ 49,90/mês. Teste grátis.' })];
  const caixa = ofertas(l, limpar({ objetivo: 'caixa', preco: '0-47' }), {}, HOJE); const mes = ofertas(l, limpar({ objetivo: 'recorrencia' }), {}, HOJE);
  const nota = (o: typeof mes, n: string) => o.find((x) => x.nome === n)!; assert.ok(nota(mes, 'Agenda').nota > nota(caixa, 'Agenda').nota); assert.equal(mes[0]!.nome, 'Agenda');
  assert.ok(nota(mes, 'Loja').motivos.some(([s, t]) => s === '-' && t === 'Cobra uma vez só')); assert.ok(nota(caixa, 'Loja').motivos.some(([s, t]) => s === '+' && /faixa de preço/.test(t)));
  assert.equal(nota(mes, 'Agenda').recorrente, true); assert.equal(nota(caixa, 'Loja').preco, 47);
});

test('número que não aparece fica sem número, e pouca prova fica embaixo', () => {
  const [o] = ofertas([ad({ inicio: null, texto: 'Kit digital.', titulo: '' })], limpar(), {}, HOJE); assert.equal(o!.dias, null); assert.equal(o!.preco, null); assert.equal(o!.passou, false);
  assert.ok(o!.motivos.some(([, t]) => /desde quando/.test(t))); assert.ok(o!.motivos.some(([, t]) => t === 'Não achei o preço'));
  assert.equal(precos('De R$ 197,00 por 12x de R$ 9,70 ou R$ 97,00 à vista').principal, 97); assert.equal(mercado([o!]), null, 'sem ofertas para comparar, não inventa mercado');
});

test('site dividido não junta vendedores diferentes; o que evitar derruba a nota', () => {
  const l = ofertas([ad({ paginaId: 'a', pagina: 'A', dominio: 'hotmart.com' }), ad({ paginaId: 'b', pagina: 'B', dominio: 'hotmart.com', texto: 'Planilha para emagrecer, com renda extra.' })], limpar({ evitar: ['saude', 'dinheiro'] }), {}, HOJE);
  assert.equal(l.length, 2); assert.equal(l.at(-1)!.nome, 'B'); assert.ok(l.at(-1)!.motivos.some(([, t]) => t === 'Faz promessa de saúde'));
  assert.deepEqual(limpar({ objetivo: 'hackear', tipos: ['<script>'], preco: 5 }), limpar());
});

test('buscas: o assunto vem primeiro, e sem assunto varia as áreas sem repetir o que já leu', () => {
  assert.deepEqual(termos('Crochê, tricô', limpar({ tipos: ['arquivo'] }), 4), ['crochê', 'tricô', 'crochê pdf', 'tricô pdf']);
  const a = termos('', limpar(), 5); assert.equal(new Set(a).size, 5); assert.ok(!termos('', limpar(), 5, new Set(a)).some((t) => a.includes(t)));
});

test('resposta estranha da Meta não derruba, e o texto da tela serve de reserva', () => {
  assert.deepEqual(doJson('for (;;);{"collation_count":\n<html>has_next_page').anuncios, []); assert.equal(doJson('{"a":{"collation_count":2,"ad_archive_id":"1"}}').anuncios.length, 0);
  const j = doJson('for (;;);{"x":{"collation_count":null,"ad_archive_id":7,"start_date":1700000000,"snapshot":{"page_name":"P","link_url":"javascript:alert(1)","body":{"text":"{{product.brand}}"}}}}').anuncios[0]!; assert.equal(j.link, ''); assert.equal(j.texto, ''); assert.equal(j.variacoes, 1);
  assert.equal(doTexto('nada').length, 0);
});

const bin = process.env.NIGHT_BROWSER ?? ['/tmp/chromium', '/usr/bin/chromium', '/usr/bin/google-chrome'].find((x) => existsSync(x));
test('num navegador de verdade: garimpa, abre a página de venda, mostra ao vivo, para e é barrado', { skip: bin ? false : 'sem navegador' }, async () => {
  const lib = await biblioteca(); let roteiro: Roteiro = () => fim('oi');
  const c = await montarCasa((x) => roteiro(x), [ficha('dr-night', { comanda: true }), ficha('radar', { web: true }), ficha('escritor')], { navegador: { binario: bin!, permitido: async () => null }, garimpo: { biblioteca: `${lib.base}/ads/library/`, ritmo: { abrir: 150, rolar: 200, rolagens: 3, entre: () => 20, pagina: 50 } } });
  const fase = (f: string) => c.ate(async () => { const v = await c.ler('garimpo'); return v.andamento.fase === f ? v : null; }, 40_000);
  try {
    await c.fazer('garimpo-comecar', { assunto: 'bolo', buscas: 2 }); await assert.rejects(c.fazer('garimpo-comecar', { assunto: 'x' }), /já tem um garimpo/);
    const v = await fase('fim'); assert.equal(v.andamento.feitas, 2); assert.equal(v.anuncios, 29, 'os do script e os que vieram ao rolar, sem repetir');
    const o = (n: string) => v.ofertas.find((x: any) => x.nome === n); assert.equal(o('Bolo com Lucro').preco, 47); assert.equal(o('Bolo com Lucro').precoDe, 'página'); assert.equal(o('Agenda da Navalha').recorrente, true); assert.equal(o('Novato Kit').passou, false); assert.equal(o('Sono de Anjo').titulo, '');
    assert.equal(v.mercado.repetido[0].nome, 'Garantia e teste grátis'); assert.ok(v.mercado.livre.some((x: any) => x.nome === 'Prazo chegando')); assert.ok(!lib.pedidos.includes('venda:Novato Kit'), 'só abre a página das que têm prova');
    const r = await fetch(`${c.base}/api/casa/navegador-tela?bot=garimpo`); assert.equal(r.headers.get('content-type'), 'image/jpeg');
    await c.fazer('garimpo-perfil', { perfil: { objetivo: 'recorrencia' } }); assert.equal((await c.ler('garimpo')).ofertas[0].nome, 'Agenda da Navalha');

    await c.fazer('garimpo-comecar', { assunto: 'barrado', buscas: 3 }); const b = await fase('bloqueado'); assert.equal(b.andamento.feitas, 0); assert.equal(b.andamento.fila.length, 3); assert.equal(b.anuncios, 29, 'o que já tinha fica');
    const n = lib.pedidos.length; await new Promise((ok) => setTimeout(ok, 400)); assert.equal(lib.pedidos.length, n, 'não tenta de novo sozinho');
    await c.fazer('garimpo-limpar'); await c.fazer('garimpo-comecar', { assunto: 'vazio', buscas: 6 }); assert.match((await fase('bloqueado')).andamento.texto, /Três buscas/);
    await c.fazer('garimpo-comecar', { assunto: 'tela', buscas: 1 }); assert.equal((await fase('fim')).ofertas[0].nome, 'Loja da Tela');

    // O bot pede, segue a vida, e o resultado chega para ele.
    let r2: any; roteiro = async ({ porta, pedido }) => { if (/terminou/.test(pedido)) { r2 = pedido; return fim('Vale modelar a agenda.'); } const x = await porta!.usar('garimpo_comecar', { assunto: 'agenda', buscas: 1 }); assert.match(x.texto, /Começou: 1 buscas/); return fim('Garimpando.'); };
    await c.conversar('bot:radar', 'vê o que vende de agenda'); await c.ate(() => r2, 30_000); assert.match(r2, /Agenda da Navalha/); assert.match(r2, /Quase ninguém usa/);
    let nomes: string[] = []; roteiro = async ({ porta }) => { nomes = (await porta!.pedir('tools/list')).result.tools.map((t: any) => t.name); return fim('ok'); }; await c.conversar('bot:escritor', 'oi'); assert.ok(!nomes.includes('garimpo_comecar'), 'quem não pesquisa não garimpa');
  } finally { await c.fechar(); await lib.fechar(); }
});

test('fora do Brasil: busca na língua, preço na moeda, pista com motivo e quem roda quase igual', () => {
  assert.deepEqual(buscasFora('IT', 'ricette, bambini', new Set()).slice(0, 3), ['IT|ricette', 'IT|bambini', 'IT|ricette pdf']); assert.deepEqual(abreBusca('IT|ricette'), { pais: 'IT', termo: 'ricette' }); assert.deepEqual(abreBusca('bolo'), { pais: 'BR', termo: 'bolo' });
  const a = buscasFora('FR', '', new Set()); assert.ok(!buscasFora('FR', '', new Set([a[0]!])).includes(a[0]!), 'sem assunto, não repete o que já leu');
  assert.equal(precoFora('Invece di 97,00 € solo 19,90 €', '€').principal, 19.9); assert.equal(precoFora('Was $197 now only $27.00', '$').principal, 27); assert.deepEqual(precoFora('9,99 € al mese', '€'), { principal: 9.99, recorrente: true }); assert.equal(precoFora('Solo $1.299,00', '$').principal, 1299); assert.equal(precoFora('Por apenas R$ 27,00', '$').principal, null, 'real não é dólar');
  assert.deepEqual(pistasDeBrasil({ texto: 'Ricette per bambini', dominio: 'ricette.it' }, 'IT'), []); assert.ok(pareceBrasil(pistasDeBrasil({ texto: 'Ricette', dominio: 'ricette.it', hosts: ['pay.kiwify.com.br'] }, 'IT')));
  assert.ok(!pareceBrasil(pistasDeBrasil({ texto: 'Ricette', dominio: 'ricette.it', hosts: ['pay.hotmart.com'] }, 'IT')), 'Hotmart sozinha não prova nada'); assert.equal(pistasDeBrasil({ texto: 'Você, por R$ 10', dominio: 'x.com.br' }, 'BR').length, 0);
  const t = 'Tuo figlio non mangia le verdure? Scopri 120 ricette facili e veloci per bambini, con lista della spesa pronta da stampare.';
  const l = ofertas([ad({ paginaId: 'a', pagina: 'Uno', dominio: 'uno.it', titulo: '', texto: t, paises: ['IT'] }), ad({ paginaId: 'b', pagina: 'Due', dominio: 'due.it', titulo: '', texto: t.replace('120', '300').replace('facili e veloci', 'facili'), paises: ['IT'] }), ad({ paginaId: 'c', pagina: 'Tre', dominio: 'tre.it', titulo: '', texto: 'Impara la chitarra in trenta giorni con un corso semplice, un accordo al giorno e nessuna teoria noiosa.', paises: ['IT'] })], limpar(), { 'uno.it': { texto: 'Prezzo 19,90 €', final: '', preco: 19.9, recorrente: false, hosts: ['pay.cakto.com.br'], lang: 'it' } }, HOJE);
  const o = (n: string) => l.find((x) => x.nome === n)!; assert.deepEqual(o('Uno').iguais.map((x) => x.nome), ['Due']); assert.equal(o('Tre').iguais.length, 0); assert.equal(o('Uno').brasileiro, true); assert.equal(o('Due').brasileiro, false); assert.equal(o('Uno').moeda, '€'); assert.equal(o('Uno').tipo, 'arquivo'); assert.equal(o('Tre').tipo, 'curso');
  assert.ok(o('Due').motivos.some(([s, x]) => s === '-' && /Mais 1 anunciante/.test(x))); assert.equal(mercado(l), null);
});

test('garimpo em dois países num navegador de verdade: reveza, pede o país certo e acha o brasileiro pela página', { skip: bin ? false : 'sem navegador' }, async () => {
  const lib = await biblioteca(); const perguntas: string[] = [];
  const c = await montarCasa(() => fim('oi'), [ficha('dr-night', { comanda: true })], { perguntar: async (p) => { perguntas.push(p); return 'it: ricette bambini'; }, navegador: { binario: bin!, permitido: async () => null }, garimpo: { biblioteca: `${lib.base}/ads/library/`, ritmo: { abrir: 150, rolar: 200, rolagens: 3, entre: () => 20, pagina: 50 } } });
  try {
    await assert.rejects(c.fazer('garimpo-comecar', { pais: 'XX' }), /não conheço o país/);
    await c.fazer('garimpo-comecar', { assunto: 'receitas', buscas: 2, pais: 'PT,IT' }); const v = await c.ate(async () => { const x = await c.ler('garimpo'); return x.andamento.fase === 'fim' ? x : null; }, 40_000);
    assert.deepEqual(lib.pedidos.filter((p) => !p.startsWith('venda:')), ['PT:receitas', 'IT:ricette bambini']); assert.equal(perguntas.length, 1);
    const o = (n: string) => v.ofertas.find((x: any) => x.nome === n); assert.deepEqual(o('Ricette Subito').paises, ['IT']); assert.equal(o('Ricette Subito').preco, 19.9); assert.equal(o('Ricette Subito').moeda, '€'); assert.equal(o('Ricette Subito').brasileiro, true); assert.match(o('Ricette Subito').pistas.join(), /cakto/);
    assert.equal(o('Mamma Facile').iguais[0].nome, 'Ricette Subito'); assert.equal(o('Mamma Facile').brasileiro, false);
  } finally { await c.fechar(); await lib.fechar(); }
});

test('anúncio em outra língua perde nota e não entra na conta do mercado', () => {
  assert.equal(linguaDe('Você ainda monta orçamento no papel e perde a noite? Aplicativo para eletricista, com garantia.'), 'pt'); assert.equal(linguaDe('Tu hijo no come verduras? Descubre las recetas fáciles para niños con la lista del mercado y sin estrés.'), 'es');
  assert.equal(linguaDe('Dein Kind isst nicht? Die besten Rezepte für die Familie, mit Einkaufsliste und ohne Stress.'), 'de'); assert.equal(linguaDe('Get the guide for your kids and cook without stress. This is the easy way to start.'), 'en'); assert.equal(linguaDe('Kit digital PDF'), '');
  const [o] = ofertas([ad({ titulo: '', texto: 'Dein Kind isst nicht? Die besten Rezepte für die Familie, mit Einkaufsliste und ohne Stress.' })], limpar(), {}, HOJE); assert.equal(o!.lingua, 'de'); assert.ok(o!.motivos.some(([s, t]) => s === '-' && /alemão/.test(t)));
});
