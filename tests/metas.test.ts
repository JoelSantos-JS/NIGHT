// A meta com número: guarda as leituras, diz se melhorou, e o bot só registra o que leu nesta rodada.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Ronda, type OpcoesDaRonda } from '../src/casa/ronda.ts';
import { test, type TestContext } from 'node:test';
import { emUmaLinha, Metas, situacao, type Meta } from '../src/bots/metas.ts';
import type { Bot } from '../src/bots/registry.ts';
import { PortaDeFerramentas, type OpcoesDaPorta } from '../src/casa/porta-de-ferramentas.ts';
import { ficha, fim, montarCasa } from './casa-ajuda.ts';

const custo = { indicador: 'Custo por compra', leitura: 'conta de anúncios', inicial: 30, alvo: 20, prazo: '2030-05-01' };
function pasta(t: TestContext) {
  const data = mkdtempSync(join(process.cwd(), '.teste-metas-'));
  t.after(() => rmSync(data, { recursive: true, force: true }));
  return data;
}

test('guarda o histórico e só julga quando sabe para que lado melhora', t => {
  const metas = new Metas(pasta(t));
  const { id } = metas.criar('', 'trafego', custo);
  const ler = (valor: number) => { metas.atualizar({ id, valor, fonte: 'conta' }); return situacao(metas.listar()[0]!); };
  assert.equal(situacao(metas.listar()[0]!).velha, true);
  assert.equal(ler(25).rumo, 'melhorou');
  assert.equal(ler(28).rumo, 'piorou');
  assert.equal(ler(28).rumo, 'igual');
  const s = ler(19);
  assert.deepEqual([s.rumo, s.chegou, s.velha, s.medidas.map(m => m.valor)], ['melhorou', true, false, [25, 28, 28, 19]]);
  assert.match(emUmaLinha(metas.listar()[0]!), /alvo alcançado · melhorou, era 28 · leituras 25 → 28 → 28 → 19/);
  assert.match(emUmaLinha(metas.listar()[0]!, Date.now() + 9 * 864e5), /não lido há 9 dias/);

  const solta = metas.criar('', '', { ...custo, inicial: null });
  metas.atualizar({ id: solta.id, valor: 15, fonte: 'conta' });
  const semLado = situacao(metas.listar()[1]!);
  assert.deepEqual([semLado.rumo, semLado.chegou], [null, false], 'sem valor inicial e sem direção, não chuta');
  const dita = metas.criar('', '', { ...custo, inicial: null, melhor: 'menor' });
  metas.atualizar({ id: dita.id, valor: 15, fonte: 'conta' });
  assert.equal(situacao(metas.listar()[2]!).chegou, true);
});

test('meta antiga, sem histórico guardado, continua valendo e não perde o número que tinha', () => {
  const velha: Meta = { id: 'a', canal: '', bot: '', ...custo, atual: { valor: 25, fonte: 'dono', em: new Date().toISOString() } };
  assert.equal(situacao(velha).rumo, 'melhorou');
});

test('o bot registra o número que leu, na própria meta, e nada além disso', async t => {
  const metas = new Metas(pasta(t));
  const minha = metas.criar('', 'trafego', custo), alheia = metas.criar('', 'video', custo);
  const porta = new PortaDeFerramentas({
    store: { doc: async () => ({ titulo: 'Conta', id: 'd', versao: 1, corpo: 'Custo por compra R$ 24,50' }) },
    base: () => 'local', conectores: { listar: () => [] }, metas,
  } as unknown as OpcoesDaPorta);
  const abrir = async (nome: string, lido?: string) => {
    const s = (await porta.abrir({ nome, conectores: [] } as unknown as Bot, 'teste', { aprendizado: { fontes: new Set(), lido } }))!;
    t.after(() => s.fechar());
    const rpc = async (method: string, params = {}) => (await porta.atender(s.token, { id: 1, method, params }) as any).result;
    return { usar: (name: string, args: object) => rpc('tools/call', { name, arguments: args }), lista: (await rpc('tools/list')).tools.map((f: any) => f.name) as string[] };
  };
  assert.ok(!(await abrir('design')).lista.includes('meta_medir'), 'quem não tem meta não ganha ferramenta a mais');
  const bot = await abrir('trafego', 'Ontem: gasto 73,50, 3 compras, custo 24,50');
  assert.ok(bot.lista.includes('meta_medir'));
  const medir = (id: string, valor: number, fonte: string) => bot.usar('meta_medir', { id, valor, fonte });
  assert.equal((await medir(minha.id, 12, 'dados do pedido')).isError, true, 'número que ninguém leu');
  assert.equal((await medir(minha.id, 24.5, 'documento_ler')).isError, true, 'fonte que ele não abriu');
  assert.equal((await medir(alheia.id, 24.5, 'dados do pedido')).isError, true, 'meta de outro bot');
  assert.match((await medir(minha.id, 24.5, 'dados do pedido')).content[0].text, /atual 24.5 .*melhorou, era 30/);
  await bot.usar('documento_ler', { id: 'd' });
  assert.ok(!(await medir(minha.id, 24.5, 'documento_ler')).isError);
  assert.deepEqual(metas.listar().map(m => m.medidas?.length ?? 0), [2, 0]);
});

test('na casa: número que piora acorda a ronda uma vez e entra no estudo; bot parado pelo dono fica quieto', async t => {
  const pedidos: string[] = [];
  const c = await montarCasa((x) => { pedidos.push(x.pedido); return fim('Status: pronto\nResultado: feito\nProva: li'); }, [ficha('dr-night', { comanda: true })]);
  t.after(() => c.fechar());
  await c.fazer('habilidade-escrever', { nome: 'pagina', texto: '---\nname: pagina\ndescription: Monta páginas.\n---\n1. Confira o título.' });
  await c.fazer('bot-salvar', { ficha: ficha('design', { skills: ['pagina'] }) });
  const m = c.casa.metas.criar('', 'design', custo);
  const parados = () => (c.casa.ronda as any).o.parados() as Promise<{ id: string; texto: string }[]>;
  assert.match((await parados())[0]!.texto, /sem leitura nova.*sem medida ainda/);
  c.casa.metas.atualizar({ id: m.id, valor: 22, fonte: 'conta' });
  assert.deepEqual(await parados(), []);
  c.casa.metas.atualizar({ id: m.id, valor: 35, fonte: 'conta' });
  assert.match((await parados())[0]!.texto, /meta do design piorou.*atual 35.*piorou, era 22/);
  assert.equal((await c.casa.ronda.rodar()).acordou, true);
  assert.equal((await c.casa.ronda.rodar()).acordou, false, 'a mesma leitura não acorda duas vezes');
  await c.casa.estudo.estudar('design');
  for (let i = 0; i < 100 && !pedidos.some(p => p.includes('Suas metas')); i++) await new Promise(r => setTimeout(r, 50));
  assert.ok(pedidos.some(p => p.includes('Suas metas, com o que foi lido') && p.includes('piorou, era 22')));
  await c.fazer('bot-parar', { bot: 'design' });
  c.casa.metas.atualizar({ id: m.id, valor: 40, fonte: 'conta' });
  assert.deepEqual(await parados(), []);
});

test('a ronda entrega até 12 itens e guarda os outros para a próxima', async t => {
  const pasta = mkdtempSync(join(tmpdir(), 'ronda-'));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const vistas: string[] = [];
  const r = new Ronda({ arquivo: join(pasta, 'ronda.json'), falas: async () => [], memorias: async () => [], impede: async () => null, avisar: () => {},
    parados: async () => Array.from({ length: 13 }, (_, i) => ({ id: 'n:' + i, texto: 'item ' + i })),
    acordar: async (_: string, dados: string) => { vistas.push(dados); } } as unknown as OpcoesDaRonda);
  await r.rodar(); await r.rodar(); await r.rodar();
  assert.equal(vistas.length, 2);
  assert.ok(!vistas[0]!.includes('item 12') && vistas[1]!.includes('item 12'));
});
