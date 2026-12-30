import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { chromium } from 'playwright-core';
import { arquivoDaTela, paginaDoPainel } from '../src/app/tela.ts';

const oferta = {
  chave: 'guia', nome: 'Oficina', titulo: 'Guia de solda', lista: 'principal', nota: 9, dias: 41,
  preco: 97, moeda: 'R$', recorrente: false, ativos: 94, ativosTotal: true, variacoes: 4, planos: [47, 97], nicho: 'Solda', noNicho: 3,
  justificativa: '3+2+1+2+1 = 9. 94 anúncios ativos, 41 dias no ar, 3 anunciantes no nicho, origem R$ 97, entregável em PDF.',
  nova: false, expert: false, serve: true, pagina: 'VSL', angulo: 'Prática em casa', gancho: 'Faça sua primeira peça',
  paises: ['PT'], lingua: 'pt', tambemEm: ['BR'], brasileiro: true, pistas: ['Texto em português'], iguais: [],
  foto: '/api/casa/garimpo-foto?id=abc', img: '/anuncio.png', link: 'https://exemplo.test/', anuncioId: '42',
  gosto: 7.5, motivos: [['+', 'Material para imprimir']],
  conta: [
    { criterio: 'anuncios', pontos: 3, de: 3, texto: '94 anúncios ativos' },
    { criterio: 'dias', pontos: 2, de: 2, texto: '41 dias no ar' },
    { criterio: 'nicho', pontos: 1, de: 2, texto: '3 anunciantes no nicho' },
    { criterio: 'preco', pontos: 2, de: 2, texto: 'origem R$ 97' },
    { criterio: 'pdf', pontos: 1, de: 1, texto: 'entregável em PDF' },
  ],
};

const pequena = { ...oferta, chave: 'pack', titulo: 'Projetos de serralheria', lista: 'nicho', nota: 3, nicho: 'Serralheria',
  dias: 293, variacoes: 3, passou: false, ativos: 3, ativosTotal: false, serve: true, nova: true, expert: true, foto: '' };
const resposta = () => ({ ofertas: [...Array.from({ length: 61 }, (_, i) => ({ ...oferta, chave: String(i) })), pequena,
  { ...pequena, chave: 'texto', titulo: 'Moldes', img: '', preco: null, dias: null },
  { ...pequena, chave: 'crua', titulo: 'Crua', nicho: '', serve: null },
  { ...oferta, chave: 'loja', titulo: 'Loja', lista: 'resto', serve: false }], anuncios: 100, perguntas: [], pronto: true,
  andamento: { fase: 'novo' }, paises: [['BR', 'Brasil'], ['PT', 'Portugal']], palavras: [{ termo: 'acesso vitalício', pais: 'BR', boas: 1 }],
  mercado: { livre: [], repetido: [], precoDoMeio: 47, precosLidos: 12, mensais: 0 } });

function simular(dados = resposta(), enviar?: () => Promise<void>, traduzir = (t: string) => t, ler: (rota: string, q: any) => unknown = () => dados) {
  const fonte = ['garimpo-filtro', 'garimpo-cartao', 'garimpo'].map(n => arquivoDaTela('/tela/' + n + '.js')!.corpo.toString()).join('\n');
  const partes = new Map<string, any[]>(), tela = {}, envios: any[] = [];
  let foco: any, dialogo: any, rota = '', abertas = 0, cru = false;
  function h(tag: string, ...filhos: any[]) {
    if (!cru) filhos = filhos.map(f => typeof f === 'string' ? traduzir(f) : f);
    const el = { tag, filhos, props: filhos[0], value: filhos[0]?.value ?? '', append(...mais: any[]) { filhos.push(...mais); },
      foco: undefined as FocusOptions | undefined, focus(op?: FocusOptions) { foco = el; el.foco = op; } };
    if (!partes.has(tag)) partes.set(tag, []);
    partes.get(tag)!.push(el);
    return el;
  }
  const garimpo = runInNewContext(fonte.replace(/^import .*$/gm, '').replaceAll('export ', '') + '\ngarimpo', {
    h, ler, cabeca: h, icone: h, vazio: h, semTraduzir(fn: Function) { cru = true; try { return fn(); } finally { cru = false; } }, setTimeout() {},
    idioma: () => 'pt', traduzir, document: { visibilityState: 'hidden', get activeElement() { return foco; } },
    app: { ir: (r: string) => { rota = r; } }, fazer(acao: string, d: any) { envios.push([acao, d]); return enviar?.(); },
    acao: (c: string, t: string, fn: Function) => h('button.' + c, { onclick: fn }, t),
    escolha: (value: string, op: any, p: any) => Object.assign(h('select', p, op), { value }),
    texto: (value: string, p: any) => Object.assign(h('input', p), { value }),
    trocar(el: any, ...filhos: any[]) {
      el.filhos = filhos;
      if (el.tag === 'select') el.value = filhos.flat().find(o => o.props.selected)?.props.value ?? '';
    },
    janela(titulo: string, corpo: object, op: any) {
      abertas++;
      dialogo = { titulo, corpo, larga: op.larga, open: true, fechar() { dialogo.open = false; op.aoFechar(); }, contains: () => true,
        querySelector: () => ({ after: (n: any) => { dialogo.nav = n; } }) };
      return { d: dialogo, fechar: dialogo.fechar };
    },
  });
  const ultimo = (tag: string) => partes.get(tag)!.at(-1);
  const campo = (tag: string, rotulo: string) => partes.get(tag)!.find(e => e.props['aria-label'] === rotulo);
  return { partes, tela, envios, ultimo, campo, abrir: () => garimpo(tela),
    get foco() { return foco; }, get dialogo() { return dialogo; }, get rota() { return rota; }, get abertas() { return abertas; } };
}

test('os grupos vêm do motor, a foto tem duas reservas e o detalhe separa nota e gosto', async () => {
  const s = simular(), { tela, partes } = s;
  const sessao = await s.abrir();
  const [principal, nicho] = partes.get('div.garimpo-mural')!;
  assert.equal(principal.filhos[0].length, 60);
  assert.equal(nicho.filhos[0].length, 2);
  const [guia] = principal.filhos[0], [pack, texto] = nicho.filhos[0];
  const dados = JSON.stringify(tela);
  assert.match(dados, /Combina com você.*Palavras de busca.*Nota 6 ou mais.*Nicho pequeno, há mais de 30 dias no ar.*Outras ofertas.*O que sobra nesse mercado/);
  assert.match(dados, /anúncios ativos, dias no ar, concorrentes no nicho, preço.*PDF/);
  assert.equal(partes.get('details.quadro')!.at(-1).filhos[0].open, false);
  assert.match(dados, /Outras ofertas.*Crua.*Ainda não conferida/);
  assert.match(JSON.stringify(guia), /Nota 9.*R\$ 97.*94 anúncios/);
  assert.doesNotMatch(JSON.stringify(guia), /Nova|famoso|conferida|ou mais/);
  for (const s of [oferta.img, pequena.titulo, '293 dias no ar', '3 ou mais anúncios', 'Nova', 'Depende de famoso']) assert.ok(JSON.stringify(pack).includes(s), s);
  assert.doesNotMatch(JSON.stringify(texto), /"tag":"img"|null dias/);
  assert.match(JSON.stringify(texto), /Moldes.*Preço não visível.*Tempo no ar não visível/);
  const img = guia.filhos[1].filhos[0].props;
  assert.equal(img.src, oferta.foto);
  assert.equal(img.loading, 'lazy');
  let removida = false;
  img.remove = () => { removida = true; };
  img.onerror({ currentTarget: img });
  assert.equal(img.src, oferta.img);
  img.onerror({ currentTarget: img });
  assert.ok(removida);
  guia.props.onclick();
  assert.ok(s.dialogo.larga);
  const dialogo = JSON.stringify(s.dialogo);
  assert.match(dialogo, /Prévia da oferta.*Prática em casa.*Nota 9\/10/);
  for (const c of oferta.conta) assert.ok(dialogo.includes(c.texto) && dialogo.includes(`${c.pontos}/${c.de}`), c.texto);
  for (const s of ['R$ 47', 'R$ 97', 'Solda', '3 anunciantes', 'VSL', oferta.angulo, oferta.gancho, 'Combina com você', '7,5', 'Material para imprimir',
    'Texto em português', 'Também em Brasil', oferta.justificativa, '4 variações', oferta.link, 'library/?id=42']) assert.ok(dialogo.includes(s), s);
  s.dialogo.fechar();
  assert.equal(s.foco, guia);
  sessao.sair();
});

test('o cartão abre com nicho e ângulo, tem cinco barras acessíveis e usa título e nome como reservas', async () => {
  const d = resposta();
  d.ofertas[0]!.titulo = '𝐏𝐚𝐠𝐮𝐞 hoje';
  d.ofertas[1]!.angulo = '';
  Object.assign(d.ofertas[2]!, { angulo: '', titulo: '', nome: '𝐎ficina' });
  const s = simular(d);
  await s.abrir();
  const [a, b, c] = s.partes.get('div.garimpo-mural')![0].filhos[0];
  assert.match(JSON.stringify(a), /Solda.*Prática em casa.*Pague hoje/);
  assert.doesNotMatch(JSON.stringify(a), /𝐏/);
  assert.match(JSON.stringify(b), /Solda.*Guia de solda/);
  assert.match(JSON.stringify(c), /Solda.*Oficina/);
  const barras = s.partes.get('span.medida')!.slice(0, 5);
  assert.equal(barras.length, 5);
  assert.deepEqual(barras.map(b => b.filhos[1].props.style.width), ['100%', '100%', '50%', '100%', '100%']);
  for (const [i, x] of oferta.conta.entries()) assert.ok(barras[i].props['aria-label'].includes(`${x.pontos}/${x.de}`));
  assert.match(JSON.stringify(s.partes.get('span.oferta-capa')!.at(-1)!.filhos), /Nova.*Depende de famoso/);
});

const mudou = { tipo: 'mudou', o: 'garimpo' };

test('o mural leve pede só os cartões visíveis, ignora a busca atrasada e conserva o detalhe aberto', async () => {
  const d = resposta(), lotes: string[][] = [], lenta = Promise.withResolvers<string[]>();
  d.ofertas = d.ofertas.slice(0, 61);
  const s = simular(d, undefined, undefined, (rota, q) => {
    if (rota === 'garimpo') return { ...d, parcial: true, ofertas: d.ofertas.map(o => ({ ...o, conta: undefined })) };
    if (rota === 'garimpo-busca') return q.busca === 'primeira' ? lenta.promise : ['60'];
    assert.equal(rota, 'garimpo-cartoes');
    const chaves = JSON.parse(q.chaves);
    lotes.push(chaves);
    return d.ofertas.filter(o => chaves.includes(o.chave));
  });
  const sessao = await s.abrir();
  assert.deepEqual(lotes.map(l => l.length), [60]);
  const busca = s.campo('input', 'Procurar nas ofertas lidas');
  busca.value = 'primeira'; const antiga = busca.oninput();
  busca.value = 'segunda'; await busca.oninput();
  lenta.resolve(['0']); await antiga;
  assert.deepEqual(lotes[1], ['60']);
  const principal = () => s.ultimo('div.garimpo-mural').filhos[0];
  assert.equal(principal().length, 1);
  principal()[0].props.onclick();
  assert.match(JSON.stringify(s.dialogo), /Justificativa/);
  d.ofertas[60]!.preco = 123;
  await sessao.ouvir(mudou);
  assert.match(JSON.stringify(s.dialogo), /R\$ 123/);
  await s.ultimo('button.b.forte').props.onclick();
  assert.equal(s.envios[0][1].chave, '60');
  sessao.sair();
});

test('a janela mantém a ordem, atualiza a oferta e fecha quando ela some', async () => {
  const d = resposta(), s = simular(d), sessao = await s.abrir();
  s.ultimo('div.garimpo-mural').filhos[0][0].props.onclick();
  d.ofertas = [{ ...pequena, chave: 'texto', titulo: 'Moldes novos', nota: 10 }, { ...pequena, preco: 81 }];
  await sessao.ouvir(mudou);
  assert.match(JSON.stringify(s.dialogo), /R\$ 81/);
  s.dialogo.nav.filhos[2].props.onclick();
  assert.match(JSON.stringify(s.dialogo), /Moldes novos/);
  d.ofertas.shift();
  await sessao.ouvir(mudou);
  assert.equal(s.dialogo.open, false);
});

test('enquanto envia, atualização, setas e cliques não permitem outro pedido. Erro libera a janela', async () => {
  const espera = Promise.withResolvers<void>();
  const s = simular(resposta(), () => espera.promise), sessao = await s.abrir();
  s.ultimo('div.garimpo-mural').filhos[0][0].props.onclick();
  const proxima = s.dialogo.nav.filhos[2];
  const envio = s.ultimo('button.b.forte').props.onclick();
  await sessao.ouvir(mudou);
  proxima.props.onclick();
  s.dialogo.onkeydown({ key: 'ArrowRight', preventDefault() {} });
  void s.ultimo('button.b.forte').props.onclick();
  assert.equal(s.envios.length, 1);
  assert.ok(proxima.disabled);
  assert.match(JSON.stringify(s.dialogo), /Projetos de serralheria/);
  espera.reject(Error('sem conexão'));
  await assert.rejects(envio, /sem conexão/);
  assert.equal(proxima.disabled, false);
  proxima.props.onclick();
  assert.match(JSON.stringify(s.dialogo), /Moldes/);

  const lenta = Promise.withResolvers<void>();
  const outra = simular(resposta(), () => lenta.promise);
  await outra.abrir();
  const [a, b] = outra.ultimo('div.garimpo-mural').filhos[0];
  a.props.onclick();
  const pendente = outra.ultimo('button.b.forte').props.onclick();
  outra.dialogo.fechar();
  b.props.onclick();
  assert.equal(outra.abertas, 1);
  lenta.resolve();
  await pendente;
  assert.equal(outra.rota, '');
  b.props.onclick();
  assert.equal(outra.abertas, 2);
});

test('uma língua conhecida ainda permite excluir as ofertas sem língua', async () => {
  const d = resposta();
  d.ofertas = [{ ...oferta, lingua: '' }, pequena];
  const s = simular(d);
  await s.abrir();
  const lingua = s.campo('select', 'Língua');
  assert.equal(lingua.hidden, false);
  lingua.value = 'pt'; lingua.onchange();
  assert.doesNotMatch(JSON.stringify(s.ultimo('div.garimpo-achados')), /Guia de solda/);
});

test('a rodada restaura o foco por cartão, nicho e grupo de Ver mais, sem tocar na busca', async () => {
  const d = resposta(), s = simular(d), sessao = await s.abrir();
  const cartoes = () => s.partes.get('div.garimpo-mural')!.at(-2).filhos[0];
  const atalhos = () => s.ultimo('div.chips.garimpo-atalhos').filhos[0];
  cartoes()[59].focus();
  d.ofertas.unshift({ ...oferta, chave: 'nova', nota: 10 });
  await sessao.ouvir(mudou);
  assert.equal(s.foco, cartoes()[60]);
  assert.equal(s.foco.foco.preventScroll, true);
  atalhos()[1].focus();
  d.ofertas.push(...Array.from({ length: 61 }, (_, i) => ({ ...pequena, chave: 'n' + i, nicho: 'Outro' })));
  await sessao.ouvir(mudou);
  assert.equal(s.foco, atalhos()[2]);
  const mais = () => s.partes.get('button.b.p')!.at(-2);
  mais().focus();
  await sessao.ouvir(mudou);
  assert.equal(s.foco, mais());
  const busca = s.campo('input', 'Procurar nas ofertas lidas');
  busca.focus();
  await sessao.ouvir(mudou);
  assert.equal(s.foco, busca);
  assert.equal(busca.foco, undefined);
});

test('o inglês traduz o filtro mas preserva o nome do nicho', async () => {
  const js = ['en', 'idioma'].map(n => arquivoDaTela('/tela/' + n + '.js')!.corpo.toString()).join('\n');
  const traduzir = runInNewContext(js.replace(/^import .*$/gm, '').replaceAll('export ', '') + '\ntraduzir',
    { localStorage: { getItem: () => 'en' }, document: { documentElement: {} } });
  const d = resposta();
  d.ofertas = [oferta, pequena].map(o => ({ ...o, nicho: 'Curso de Solda' }));
  const s = simular(d, undefined, traduzir);
  await s.abrir();
  const opcoes = s.campo('select', 'Nicho').filhos.flat();
  assert.equal(opcoes[0].filhos[1], traduzir('Todos os nichos'));
  assert.equal(opcoes[1].filhos[1], 'Curso de Solda (2)');
});

test('atalhos contam ofertas, filtros só usam países e línguas presentes e a procura sobrevive à rodada', async () => {
  const d = resposta(), s = simular(d);
  const sessao = await s.abrir();
  const busca = s.campo('input', 'Procurar nas ofertas lidas'), ordem = s.campo('select', 'Ordenar por');
  const pais = s.campo('select', 'País'), lingua = s.campo('select', 'Língua'), nicho = s.campo('select', 'Nicho');
  assert.ok(pais.hidden && lingua.hidden);
  assert.match(JSON.stringify(nicho), /Solda \(62\).*Serralheria \(2\)/);
  const [primeiro, segundo] = s.ultimo('div.chips.garimpo-atalhos').filhos[0];
  assert.equal(primeiro.value, 'Solda');
  segundo.props.onclick();
  assert.equal(nicho.value, 'Serralheria');
  assert.equal(segundo.ariaPressed, 'true');
  assert.equal(s.ultimo('div.garimpo-mural').filhos[0].length, 2);
  segundo.props.onclick();
  assert.equal(nicho.value, '');
  d.ofertas.push({ ...oferta, chave: 'fora', paises: ['BR'], lingua: '' });
  const atualizar = () => sessao.ouvir({ tipo: 'mudou', o: 'garimpo' });
  await atualizar();
  assert.ok(!pais.hidden && !lingua.hidden);
  d.ofertas.at(-1)!.lingua = 'es';
  await atualizar();
  assert.ok(!lingua.hidden);
  nicho.value = 'Serralheria'; pais.value = 'PT'; lingua.value = 'pt'; ordem.value = 'dias';
  busca.value = ' PRATICA '; busca.oninput();
  const [pack] = s.ultimo('div.garimpo-mural').filhos[0];
  pack.props.onclick();
  const j = s.dialogo;
  const seta = (key: string) => j.onkeydown({ key, preventDefault() {} });
  assert.match(JSON.stringify(j), /Projetos de serralheria/);
  seta('ArrowRight');
  assert.match(JSON.stringify(j), /Moldes/);
  assert.ok(j.nav.filhos[2].disabled);
  Object.assign(d.andamento, { fase: 'paginas', fila: [], texto: 'Lendo', feitas: 1, total: 2, achados: 8 });
  await atualizar();
  assert.equal(s.dialogo, j);
  assert.equal(s.abertas, 1);
  assert.equal(s.campo('input', 'Procurar nas ofertas lidas'), busca);
  assert.deepEqual([busca.value, nicho.value, pais.value, lingua.value, ordem.value], [' PRATICA ', 'Serralheria', 'PT', 'pt', 'dias']);
  assert.match(JSON.stringify(s.tela), /Parar.*garimpo-tela/);
  assert.doesNotMatch(JSON.stringify(s.tela), /Esvaziar/);
  seta('ArrowLeft');
  assert.match(JSON.stringify(j), /Projetos de serralheria/);
  j.nav.filhos[2].props.onclick();
  j.fechar();
  assert.equal(s.foco, s.ultimo('div.garimpo-mural').filhos[0][1]);
  d.andamento.fase = 'parado';
  await atualizar();
  assert.match(JSON.stringify(s.tela), /Continuar de onde parou.*Esvaziar/);
  sessao.sair();
});

test('Transformar envia a oferta escolhida uma vez e abre a conversa do Dr. Lune', async () => {
  const s = simular();
  await s.abrir();
  const [pack] = s.ultimo('div.garimpo-mural').filhos[0];
  pack.props.onclick();
  s.dialogo.nav.filhos[2].props.onclick();
  assert.equal(s.envios.length, 0);
  const acao = s.ultimo('button.b.forte');
  assert.equal(acao.filhos[1], 'Transformar em web app');
  await acao.props.onclick();
  assert.equal(s.envios.length, 1);
  const [nome, dados] = s.envios[0];
  assert.equal(nome, 'garimpo-webapp');
  assert.deepEqual({ ...dados }, { chave: 'texto' });
  assert.equal(s.rota, '#/conversa/bot%3Adr-night');
});

test('Ver mais e filtro de brasileiro preservam os grupos e o foco mesmo com oferta nova no início', async () => {
  const d = resposta(), s = simular(d);
  d.ofertas[0]!.brasileiro = false;
  d.ofertas[59]!.titulo = 'Guia em foco';
  const sessao = await s.abrir();
  const principal = () => s.partes.get('div.garimpo-mural')!.at(-2).filhos[0];
  principal()[59].props.onclick();
  d.ofertas.unshift({ ...oferta, chave: 'nova', nota: 10 });
  d.ofertas.push({ ...oferta, chave: 'nova-br', paises: ['BR'], nota: 7 });
  await sessao.ouvir({ tipo: 'mudou', o: 'garimpo' });
  s.dialogo.fechar();
  assert.match(JSON.stringify(s.foco), /Guia em foco/);
  assert.equal(s.foco, principal()[60]);
  const mais = s.ultimo('button.b.p');
  assert.equal(mais.filhos[1], 'Ver mais 1');
  mais.props.onclick();
  assert.equal(principal().length, 63);
  assert.equal(s.foco, principal()[61]);
  s.ultimo('button.chip').props.onclick();
  assert.match(JSON.stringify(s.ultimo('div.garimpo-achados')), /Ver todas.*Nota 6 ou mais.*"62"/);
});

test('mural do Garimpo sem servidor, do celular ao monitor', async t => {
  const navegador = await chromium.launch({ channel: 'chrome', headless: true }).catch(e => {
    if (!/not found|spawn EPERM/.test(String(e))) throw e;
    t.skip('Chrome ausente ou execução bloqueada');
  });
  if (!navegador) return;
  t.after(() => navegador.close());
  const pg = await navegador.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  pg.setDefaultTimeout(4000);
  const dados = resposta();
  Object.assign(dados.andamento, { fase: 'fim', fila: [], texto: '61 ofertas boas', feitas: 14, total: 14, achados: 1357 });
  dados.ofertas.at(-1)!.paises = ['BR'];
  dados.ofertas[0]!.angulo = 'Escolher uma atividade para cada etapa e montar um calendário de trabalho para a equipe';
  dados.ofertas[0]!.titulo = 'Guia de solda ' + 'a'.repeat(150);
  dados.ofertas[1]!.preco = 755.99;
  dados.ofertas[1]!.recorrente = true;
  dados.ofertas[1]!.nova = true;
  const erros: string[] = [];
  pg.on('pageerror', e => erros.push(e.message));
  await pg.route('**/*', route => {
    const rota = new URL(route.request().url()).pathname;
    if (rota === '/painel') return route.fulfill({ contentType: 'text/html', body: paginaDoPainel('teste') });
    if (rota === '/api/casa/resumo') return route.fulfill({ json: { bots: [], canais: [], vivos: [], idioma: 'pt' } });
    if (rota === '/api/casa/garimpo') return route.fulfill({ json: dados });
    const arquivo = arquivoDaTela(['/api/casa/garimpo-foto', '/anuncio.png'].includes(rota) ? '/tela/icone-192.png' : rota);
    return arquivo ? route.fulfill({ contentType: arquivo.tipo, body: arquivo.corpo }) : route.abort();
  });
  await pg.goto('http://painel.test/painel#/garimpo');
  const mural = pg.locator('.garimpo-mural'), guia = mural.first().getByRole('button').first();
  const largura = async () => {
    assert.deepEqual(await pg.locator('.palco, .garimpo-mural, .oferta, .oferta-dados, dialog[open], .janela-corpo, .garimpo-mais, .garimpo-acoes').evaluateAll(
      els => els.filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.className)), []);
    assert.deepEqual(erros, []);
  };
  await pg.getByText('Nota 6 ou mais', { exact: true }).waitFor();
  assert.equal(await mural.count(), 2);
  assert.equal(await mural.first().evaluate(e => getComputedStyle(e).gridTemplateColumns.split(' ').length), 2);
  const foto = guia.locator('img');
  assert.ok(await foto.evaluate(e => Math.abs(e.clientHeight / e.clientWidth - 1.3) < .02 && getComputedStyle(e).objectPosition.endsWith(' 0%')));
  assert.equal(await pg.getByText(/Loja/).isVisible(), false);
  assert.ok(await foto.evaluate(e => e.getBoundingClientRect().bottom < innerHeight - 58));
  assert.equal(await pg.getByLabel('Língua', { exact: true }).isVisible(), false);
  assert.equal(await pg.locator('.garimpo-resumo').count(), 1);
  assert.deepEqual(await pg.locator('.t-garimpo :is(input, select, .b, .chip, summary):visible').evaluateAll(
    els => els.filter(e => e.getBoundingClientRect().height < 44).map(e => e.className)), []);
  for (const [width, colunas] of [[390, 2], [600, 3], [820, 3], [1100, 4], [1366, 5], [1600, 6], [1920, 7]] as const) {
    await pg.setViewportSize({ width, height: 844 });
    await largura();
    assert.equal(await mural.first().evaluate(e => getComputedStyle(e).gridTemplateColumns.split(' ').length), colunas);
    const y = await mural.first().locator('.oferta-dados').evaluateAll((els, n) => els.slice(0, n).map(e => e.getBoundingClientRect().top), colunas);
    assert.ok(Math.max(...y) - Math.min(...y) < 1, `rodapé desalinhado em ${width}`);
  }
  await pg.setViewportSize({ width: 390, height: 844 });
  await guia.press('Enter');
  const janela = pg.getByRole('dialog');
  assert.ok(await janela.evaluate(d => d.contains(document.activeElement)));
  assert.equal(await janela.getByText('Ver a página').getAttribute('href'), oferta.link);
  assert.match((await janela.getByText('Ver o anúncio').getAttribute('href'))!, /id=42$/);
  assert.ok(await janela.locator('img').evaluate(e => e.clientHeight <= innerHeight * .25));
  const acao = janela.getByRole('button', { name: 'Transformar em web app' });
  await janela.locator('.garimpo-mais').evaluate(e => { e.scrollTop = e.scrollHeight; });
  assert.ok(await acao.evaluate(e => e.getBoundingClientRect().bottom <= innerHeight));
  await largura();
  await pg.keyboard.press('ArrowRight');
  await janela.getByText('R$ 755,99/mês').waitFor();
  await janela.getByText('Anterior', { exact: true }).click();
  await janela.getByText('Próxima', { exact: true }).click();
  await pg.setViewportSize({ width: 820, height: 900 });
  assert.ok(await janela.locator('.garimpo-mais').evaluate(e => e.children[0]!.getBoundingClientRect().right <= e.children[1]!.getBoundingClientRect().left));
  await largura();
  await pg.keyboard.press('Escape');
  await mural.first().locator('button:nth-child(2):focus').waitFor();
  await pg.setViewportSize({ width: 1600, height: 900 });
  await pg.evaluate(() => { document.documentElement.dataset.tema = 'claro'; });
  assert.equal(await mural.first().evaluate(e => getComputedStyle(e).gridTemplateColumns.split(' ').length), 6);
  await largura();
  await pg.getByText('Ver mais 1', { exact: true }).click();
  assert.equal(await mural.first().getByRole('button').count(), 61);
  await pg.getByLabel('Nicho', { exact: true }).selectOption('Serralheria');
  assert.equal(await mural.getByRole('button').count(), 2);
  await pg.getByLabel('País', { exact: true }).selectOption('BR');
  assert.equal(await mural.getByRole('button').count(), 0);
  dados.ofertas.length = 0;
  dados.andamento.fase = 'novo';
  await pg.reload();
  await pg.locator('.vazio').getByText(/Sem assunto, ele busca frases de venda/).waitFor();
});
