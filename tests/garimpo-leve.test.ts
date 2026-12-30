import assert from 'node:assert/strict';
import fs, { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import type { Casa } from '../src/casa/casa.ts';
import { Guarda } from '../src/casa/guarda.ts';
import { rotaDaCasa, rotasDoLider } from '../src/casa/http.ts';
import { Acervo } from '../src/garimpo/acervo.ts';
import { parecidos } from '../src/garimpo/fora.ts';
import { Garimpo } from '../src/garimpo/garimpo.ts';
import { ofertas, PADRAO } from '../src/garimpo/nota.ts';
// @ts-expect-error a tela é JS puro
import { filtrarOfertas } from '../src/app/tela/garimpo-filtro.js';

const dia = 864e5, inicio = Date.UTC(2026, 11, 20, 15);
function anuncio(i: number) {
  const dominio = `kit${i}.example`;
  return { id: String(i), paginaId: String(i), pagina: 'Oficina ' + i, curtidas: null, inicio: inicio - i % 90 * dia, variacoes: 3 + i % 8,
    titulo: 'Projetos em PDF', texto: `Kit digital para imprimir por R$ ${47 + i % 30}. ` + 'Material de apoio. '.repeat(30) + '𝐌ódulo exclusivo ' + i + '.',
    link: 'https://' + dominio, dominio, img: '', video: false, termos: ['kit'], paises: ['BR'] };
}

function montar(t: TestContext, n: number) {
  const pasta = mkdtempSync(join(process.cwd(), 'teste-mural-'));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const arquivo = join(pasta, 'garimpo.json');
  const x = { anuncios: Array.from({ length: n }, (_, i) => anuncio(i)), perfil: PADRAO, palavras: {}, vistas: [], lidos: {},
    marcas: { 'kit0.example': { serve: true, nicho: 'Oficina', pagina: 'Quiz' } }, andamento: { fase: 'parado', fila: [] },
    paginas: { 'BR|https://kit0.example': { foto: '', em: new Date(inicio + 30 * dia + 1).toISOString(), texto: '', final: '', preco: 97, recorrente: false } } };
  const salvar = () => writeFileSync(arquivo, JSON.stringify(x));
  salvar();
  const tempo = { agora: inicio + 31 * dia - 1 };
  const g = new Garimpo({ arquivo, agora: () => tempo.agora, disponivel: () => true, permitido: async () => null, usar: async () => { throw Error(); } });
  const casa = { garimpo: g, o: { orquestra: { botsCompletos: () => [] } } } as unknown as Casa;
  async function get(rota = 'garimpo', q = {}) {
    const url = new URL('http://localhost/api/casa/' + rota + '?' + new URLSearchParams(q));
    let corpo = '', codigo = 0;
    const res = { writeHead(n: number) { codigo = n; }, end(s: string) { corpo = s; } };
    await rotaDaCasa(casa, { method: 'GET' } as IncomingMessage, res as unknown as ServerResponse, url, { local: true, tokenVale: () => false, endereco: '' });
    assert.equal(codigo, 200);
    return JSON.parse(corpo);
  }
  return { g, casa, get, tempo, x, salvar };
}

test('reutiliza a leitura, preserva os bots e isola as cópias. Expira na hora do anúncio e da foto', async t => {
  const { g, casa, get, tempo, x, salvar } = montar(t, 4);
  const calcular = () => ofertas(x.anuncios, x.perfil, x.paginas, tempo.agora, x);
  const original = calcular(), resumo = g.resumo();
  const ler = t.mock.method(Guarda.prototype, 'ler');
  const v = g.ver();
  assert.deepEqual(v.ofertas, original);
  v.ofertas[0]!.conta[0]!.texto = 'mudou'; v.ofertas.reverse(); v.perfil.tipos.length = 0;
  g.mural().ofertas[0]!.paises.length = 0;
  g.cartoes(['kit0.example'])[0]!.motivos.length = 0;
  assert.deepEqual(g.ver().ofertas, original);
  assert.equal(g.resumo(), resumo);
  const lider = await rotasDoLider(casa).ler('garimpo', new URLSearchParams()) as ReturnType<Garimpo['ver']>;
  assert.deepEqual(lider.ofertas, original);
  assert.equal(ler.mock.callCount(), 0);
  tempo.agora++;
  assert.deepEqual(g.ver().ofertas, calcular());
  assert.equal(g.ver().ofertas.find(o => o.chave === 'kit0.example')!.semFoto, true);
  tempo.agora++;
  assert.equal(g.ver().ofertas.find(o => o.chave === 'kit0.example')!.semFoto, false);
  x.anuncios.push(anuncio(4)); salvar();
  assert.deepEqual(g.ver().ofertas, calcular());
  assert.equal((await get()).ofertas.length, 5);
  g.mudarPerfil({ objetivo: 'recorrencia' });
  assert.deepEqual(g.ver().ofertas, ofertas(x.anuncios, g.ver().perfil, x.paginas, tempo.agora, x));
  g.proporPalavras([], [{ oferta: 'kit0.example', serve: false }]);
  assert.equal(g.cartoes(['kit0.example'])[0]!.serve, false);
  g.limparTudo(); assert.deepEqual((await get()).ofertas, []);
});

test('6.000 ofertas cabem no mural e a busca acha o fim do texto fora das primeiras 60', async t => {
  const { get, g } = montar(t, 6000);
  const mural = await get();
  const lista = g.ver().ofertas;
  assert.deepEqual(mural.ofertas.map((o: any) => o.chave), lista.map(o => o.chave));
  for (const ordem of ['nota', 'dias', 'ativos', 'preco', 'gosto']) {
    const ordenar = (l: unknown[]) => filtrarOfertas(l, 'BR', '', false, '', '', ordem).map((o: any) => o.chave);
    assert.deepEqual(ordenar(mural.ofertas), ordenar(lista), ordem);
  }
  assert.ok(Buffer.byteLength(JSON.stringify(mural)) < 1_500_000);
  assert.ok(mural.ofertas.every((o: any) => !('texto' in o) && !('conta' in o)));
  const alvo = lista.at(-1)!;
  const chaves = await get('garimpo-busca', { busca: ' MODULO EXCLUSIVO ' + alvo.anuncioId + '. ' });
  assert.deepEqual(chaves, [alvo.chave]);
  assert.deepEqual(await get('garimpo-busca', { busca: 'quiz' }), ['kit0.example']);
  const [cartao] = await get('garimpo-cartoes', { chaves: JSON.stringify(chaves) });
  assert.deepEqual(cartao.conta, alvo.conta);
  assert.equal(cartao.justificativa, alvo.justificativa);
  assert.equal(cartao.link, alvo.link);
  assert.equal(cartao.nicho, alvo.nicho);
  assert.equal(cartao.texto, undefined);
});

test('trechos em 60 anúncios ainda contam como parecidos, em 61 deixam de contar', () => {
  const l = Array.from({ length: 61 }, (_, i) => ({ chave: String(i), texto: 'Um kit com vários projetos para montar em casa' }));
  assert.equal(parecidos(l.slice(1)).get('1')!.length, 59);
  assert.equal(parecidos(l).size, 0);
});

test('JSON estragado que o Windows não deixa separar não apaga o que está no SQLite', t => {
  const dir = mkdtempSync(join(process.cwd(), 'teste-acervo-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  t.mock.method(console, 'error', () => {});
  const arquivo = join(dir, 'garimpo.json');
  const vazio = () => ({ anuncios: [], paginas: {}, andamento: null }) as never;
  const cheio = { anuncios: [anuncio(1)], paginas: {}, andamento: null } as never;
  new Acervo(arquivo, vazio).gravar(cheio);
  writeFileSync(arquivo, '{');
  const mover = t.mock.method(fs, 'renameSync', () => { throw Object.assign(new Error(), { code: 'EPERM' }); });
  syncBuiltinESMExports();
  try {
    const a = new Acervo(arquivo, vazio), x = a.ler();
    a.migrar(x);
    assert.equal(x.anuncios.length, 1);
    assert.equal(new Acervo(arquivo, vazio).ler().anuncios.length, 1);
  } finally { mover.mock.restore(); syncBuiltinESMExports(); }
});
