import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { cortar, Indice, termos } from '../src/casa/busca.ts';
import { habitos, repetidas } from '../src/casa/ronda.ts';
import { buscarPagina, linhasDaPagina, Vigias } from '../src/casa/vigias.ts';
import { ficha, fim, montarCasa, type Roteiro } from './casa-ajuda.ts';

const DIA = 864e5;
describe('vigia: olha de graça e só acorda com novidade', () => {
  const montar = (o: { impede?: string } = {}) => {
    let pagina = '<h1>Loja</h1><p>Curso A R$ 47</p><p>há 3 minutos</p><script>x=1</script>'; let agora = Date.parse('2026-12-01T12:00:00Z'); let cai = false; const acordou: string[] = []; const avisos: string[] = [];
    const v = new Vigias({ arquivo: join(mkdtempSync(join(tmpdir(), 'vigia-')), 'v.json'), pedir: async (b, _t, _p, d) => { acordou.push(`${b}|${d}`); }, impede: async () => o.impede ?? null, buscar: async () => { if (cai) throw new Error('fora do ar'); return { corpo: pagina, tipo: 'text/html' }; }, agora: () => agora, avisar: (_v, t) => avisos.push(t) });
    return { v, acordou, avisos, muda: (p: string) => { pagina = p; }, passa: (min: number) => { agora += min * 60_000; }, derruba: (x: boolean) => { cai = x; } };
  };
  test('o que já existia não conta; só a diferença chega; cedo demais não olha; a mesma novidade não repete', async () => {
    const m = montar(); await m.v.criar({ bot: 'radar', nome: 'loja', pedido: 'me diz o que mudou', url: 'https://loja.com', minutos: 60 });
    m.passa(30); assert.deepEqual(await m.v.tick(), []); m.passa(31); assert.deepEqual(await m.v.tick(), [], 'nada mudou');
    m.muda('<h1>Loja</h1><p>Curso A R$ 37</p><p>há 9 minutos</p>'); m.passa(60); assert.equal((await m.v.tick()).length, 1);
    assert.match(m.acordou[0]!, /^radar\|/); assert.match(m.acordou[0]!, /- Curso A R\$ 37/); assert.doesNotMatch(m.acordou[0]!, /Loja\n|minutos/);
    m.passa(60); assert.deepEqual(await m.v.tick(), []); assert.equal(m.v.listar()[0]!.acordou, 1); assert.equal(m.v.listar()[0]!.olhadas, 4);
  });
  test('só acorda com a palavra pedida; erro avisa uma vez e continua; pausa geral vale', async () => {
    const m = montar(); await m.v.criar({ bot: 'radar', nome: 'loja', pedido: 'me avisa', url: 'https://loja.com', soSe: ['promoção'] });
    m.muda('<p>Curso B</p>'); m.passa(60); assert.deepEqual(await m.v.tick(), []); m.muda('<p>PROMOCAO de Natal</p>'); m.passa(60); assert.equal((await m.v.tick()).length, 1);
    m.derruba(true); for (let i = 0; i < 7; i++) { m.passa(60); await m.v.tick(); } assert.equal(m.avisos.length, 1); m.derruba(false); m.passa(60); await m.v.tick(); assert.equal(m.v.listar()[0]!.erro, null);
    const p = montar({ impede: 'pausado' }); await p.v.criar({ bot: 'x', nome: 'a', pedido: 'olha isso', url: 'https://a.com' }); p.muda('<p>novo aqui</p>'); p.passa(60); assert.deepEqual(await p.v.tick(), []);
  });
  test('página vazia não vira vigia; endereço da rede de casa não entra, nem por redirecionamento', async () => {
    const m = montar(); m.muda('<div id="root"></div>'); await assert.rejects(m.v.criar({ bot: 'x', nome: 'a', pedido: 'olha isso', url: 'https://a.com' }), /vazia/);
    const achar = async (h: string) => [{ address: h === 'casa.com' ? '192.168.0.10' : '93.184.216.34' }];
    await assert.rejects(buscarPagina('https://casa.com', { achar }), /rede daqui/);
    await assert.rejects(buscarPagina('https://fora.com', { achar, pedir: (async () => new Response(null, { status: 302, headers: { location: 'https://casa.com/x' } })) as any }), /rede daqui/);
    assert.deepEqual(linhasDaPagina('<rss><item><title><![CDATA[Novo & bom]]></title></item></rss>', 'text/xml'), ['Novo & bom']);
    assert.deepEqual(linhasDaPagina('{"version":"0.179.0","itens":[{"p":1},{"p":2}]}', 'application/json'), ['version: 0.179.0', 'itens.p: 1', 'itens.p: 2']);
    assert.deepEqual(linhasDaPagina('<div>R$ <span>37,90</span></div><p>1.299,00</p><p>10:45</p><p>512</p>'), ['R$ 37,90', '1.299,00'], 'preço conta; relógio e contador não');
  });
});

describe('ronda: percebe sozinho', () => {
  const fala = (dias: number, texto: string, bot = 'radar', h = 9) => { const d = new Date(2026, 11, 21, h, 10); d.setDate(d.getDate() - dias); return { texto, quando: d.toISOString(), bot }; }; const agora = new Date(2026, 11, 21, 20).getTime();
  test('pedido parecido em 3 dias vira rotina no dia e na hora dele; correção, conversa solta e pedido de um dia só não', () => {
    const [s, ...resto] = habitos([fala(14, 'me traz os números das campanhas da semana'), fala(7, 'traz os numeros das campanhas dessa semana'), fala(0, 'números das campanhas da semana, por favor'), fala(1, 'nunca use emoji nas campanhas'), fala(2, 'quanto custa um domínio?')], agora);
    assert.equal(resto.length, 0); assert.equal(s!.rotina!.quando, 'seg'); assert.equal(s!.rotina!.hora, '09:00'); assert.match(s!.porque, /3 dias/);
    assert.equal(habitos([fala(0, 'números das campanhas'), fala(0, 'números das campanhas'), fala(0, 'números das campanhas')], agora).length, 0);
    const v = habitos([0, 1, 3].map((d) => fala(d, 'olha https://loja.com/preco e me diz se mudou')), agora)[0]!; assert.equal(v.vigia!.url, 'https://loja.com/preco'); assert.match(v.titulo, /loja\.com/);
  });
  test('memória repetida: fica a mais nova, e o que o dono ensinou nunca sai', () => {
    const m = (id: string, texto: string, em: string, origem = 'bot') => ({ id, bot: 'x', texto, origem, criadoEm: em, mudouEm: em });
    assert.deepEqual(repetidas([m('1', 'O público dele são mães de crianças pequenas', '2026-01-01'), m('2', 'O público são mães de crianças pequenas', '2026-02-01'), m('3', 'Ele vende por R$ 27', '2026-02-01')]).map((x) => x.id), ['1']);
    assert.deepEqual(repetidas([m('1', 'O público dele são mães de crianças pequenas', '2026-01-01', 'joel'), m('2', 'O público são mães de crianças pequenas', '2026-02-01')]).map((x) => x.id), ['2']);
    for (const [a, b] of [['O dono quer publicar a campanha de Natal amanhã', 'O dono não quer publicar a campanha de Natal amanhã'], ['Preço final do ebook novo de sobremesas geladas sem forno: R$ 19', 'Preço final do ebook novo de sobremesas geladas sem forno: R$ 27']] as const)
      assert.deepEqual(repetidas([m('1', a, '2026-01-01'), m('2', b, '2026-02-01')]), [], a);
  });
});

describe('procurar por assunto', () => {
  test('acha sem a frase exata, com fonte; texto grande é cortado', () => {
    const i = new Indice(); const q = new Date().toISOString();
    i.por({ id: '1', fonte: 'arquivo', onde: 'radar/ofertas.md, linha 1', texto: 'As campanhas de alfabetização infantil que mais vendem usam folhas para imprimir.', quando: q });
    i.por({ id: '2', fonte: 'conversa', onde: 'chefe', texto: 'Hoje choveu bastante na cidade.', quando: q });
    const r = i.procurar('qual campanha para alfabetizar criança vende mais?'); assert.equal(r[0]!.id, '1'); assert.equal(r.length, 1); assert.ok(r[0]!.cobre > 0.5);
    assert.deepEqual(termos('campanhas'), termos('campanha')); assert.deepEqual(termos('vendendo'), termos('vender'));
    const c = cortar(`${'linha de texto comum\n'.repeat(200)}`); assert.ok(c.length > 3 && c.every((x) => x.texto.length <= 950)); assert.equal(c[1]!.linha > 1, true);
    const g = new Indice(); const t0 = Date.now(); for (let k = 0; k < 5000; k++) g.por({ id: `${k}`, fonte: 'arquivo', onde: `a${k}`, texto: `trecho ${k} ${'sobre venda de curso e anúncio de página '.repeat(8)}`, quando: q }); g.procurar('venda de curso'); assert.ok(Date.now() - t0 < 3000);
  });
});

describe('na casa', () => {
  let c: Awaited<ReturnType<typeof montarCasa>>; let roteiro: Roteiro = () => fim('oi'); let pagina = '<p>Preço R$ 47</p>';
  before(async () => { c = await montarCasa((x) => roteiro(x), [ficha('dr-night', { comanda: true, criaBots: true }), ficha('radar')], { buscarPagina: async () => ({ corpo: pagina, tipo: 'text/html' }) }); mkdirSync(join(c.data, 'bots', 'radar'), { recursive: true }); });
  after(() => c.fechar());
  test('"fica de olho" cria a vigia pela conversa; aparece em Rotinas e acorda o bot', async () => {
    let r: any; roteiro = async ({ porta }) => { r = await porta.usar('vigiar', { nome: 'preco', endereco: 'https://loja.com', pedido: 'me diz o preço novo', bot: 'radar' }); return fim('De olho.'); };
    await c.conversar('bot:dr-night', 'fica de olho no preço da loja'); assert.ok(!r.erro, r.texto);
    const [v] = (await c.ler('rotinas')).vigias; assert.equal(v.bot, 'radar'); pagina = '<p>Preço R$ 37</p>';
    const vistos: string[] = []; roteiro = ({ pedido }) => { vistos.push(pedido); return fim('Baixou para 37.'); };
    const agora = Date.now; Date.now = () => agora() + 2 * 3600_000; try { assert.equal((await c.casa.vigias.tick()).length, 1); } finally { Date.now = agora; }
    await c.ate(() => vistos.length > 0); assert.match(vistos[0]!, /Preço R\$ 37/); await c.fazer('vigia-tirar', { id: v.id });
  });
  test('procurar traz arquivo e conversa com a fonte, e o bot é avisado quando já existe algo', async () => {
    writeFileSync(join(c.data, 'bots', 'radar', 'pesquisa.md'), '# Concorrentes de planilha financeira\n\nA planilha do João custa R$ 29 e vende por medo de dívida.\n'); c.casa.acervo.velho();
    let r: any; let viu = ''; roteiro = async ({ porta, pedido }) => { viu = pedido; r = await porta.usar('procurar', { texto: 'planilhas financeiras concorrentes' }); return fim('Achei.'); };
    await c.conversar('bot:dr-night', 'quais concorrentes vendem planilha financeira?');
    assert.match(r.texto, /\[arquivo: radar\/pesquisa\.md, linha 1/); assert.match(r.texto, /R\$ 29/); assert.match(viu, /Já existe algo sobre isto: arquivo radar\/pesquisa\.md/);
  });
  test('ronda: sem nada, ninguém acorda; pedido que falhou acorda uma vez; sugestão aceita vira rotina ligada e a dispensada não volta', async () => {
    let rodou = 0; roteiro = () => { rodou++; return fim('Resolvi.'); };
    assert.deepEqual(await c.casa.ronda.rodar(), { sugestoes: 0, acordou: false, memorias: 0 }); assert.equal(rodou, 0);
    roteiro = () => { throw new Error('caiu'); }; await c.conversar('bot:radar', 'pesquisa os anúncios de hoje').catch(() => undefined);
    const vistos: string[] = []; roteiro = ({ pedido }) => { vistos.push(pedido); return fim('Destravei.'); };
    assert.equal((await c.casa.ronda.rodar()).acordou, true); await c.ate(() => vistos.length > 0); assert.match(vistos[0]!, /ficou parado/); assert.match(vistos[0]!, /pesquisa os anúncios de hoje/);
    assert.equal((await c.casa.ronda.rodar()).acordou, false, 'o mesmo item não acorda de novo');
    const s = { bot: 'radar', titulo: 'Olhar anúncios toda segunda', porque: 'você pede sempre', chave: 'k1', rotina: { nome: 'anuncios', quando: 'seg', hora: '09:00', pedido: 'Traga os anúncios novos.' } };
    assert.ok(c.casa.ronda.sugerir(s)); const [x] = (await c.ler('inicio')).sugestoes; assert.match((await c.fazer('sugestao', { id: x.id, aceita: true })).texto, /ligada/);
    assert.ok((await c.ler('rotinas')).rotinas.some((y: any) => y.id === 'radar/anuncios' && y.situacao === 'ligada')); assert.equal(c.casa.ronda.sugerir(s), false); assert.equal((await c.ler('inicio')).sugestoes.length, 0);
  });
});

test('vigia: marcas antigas de RSS não repetem notícia, e bot ocupado não segura as vigias dos outros', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'night-vigia-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  let agora = Date.parse('2026-12-28T10:00:00Z'), itens = ['um'], solta = () => {}; const pedidos: string[] = [];
  const feed = () => `<rss><channel>${itens.map(i => `<item><title>${i}</title><link>https://a.com/${i}</link></item>`).join('')}</channel></rss>`;
  const arquivo = join(dir, 'vigias.json');
  const v = new Vigias({ arquivo, agora: () => agora, impede: async () => null, buscar: async () => ({ corpo: feed(), tipo: 'text/xml' }),
    pedir: async bot => { pedidos.push(bot); if (bot === 'lento') await new Promise<void>(ok => { solta = ok; }); } });
  await v.criar({ bot: 'lento', nome: 'a', pedido: 'me conta o que há', url: 'https://a.com/rss', minutos: 30 });
  await v.criar({ bot: 'rapido', nome: 'b', pedido: 'me conta o que há', url: 'https://b.com/rss', minutos: 30 });
  const guardado = JSON.parse(readFileSync(arquivo, 'utf8'));
  for (const x of guardado.vigias) { delete x.porPublicacao; guardado.vistos[x.id] = ['marca-antiga']; }
  writeFileSync(arquivo, JSON.stringify(guardado));
  const w = new Vigias({ ...(v as any).o });
  agora += 3_600_000; await w.tick(); assert.deepEqual(pedidos, []);
  itens = ['dois', 'um']; agora += 3_600_000; const presa = w.tick();
  while (pedidos.length < 2) await new Promise(ok => setImmediate(ok));
  itens = ['três', 'dois', 'um']; agora += 3_600_000; await w.tick();
  assert.deepEqual(pedidos.filter(b => b === 'rapido').length, 2); assert.equal(pedidos.filter(b => b === 'lento').length, 1);
  solta(); await presa;
});
