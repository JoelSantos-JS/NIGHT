import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ficha, fim, montarCasa } from './casa-ajuda.ts';

test('salvar pelo painel liga, salvar pausada desliga e WhatsApp só recebe a novidade uma vez', async t => {
  let resposta = 'Nada mudou desde a última vez.\nStatus: pronto\nResultado: SEM_NOVIDADE\nProva: conferido.';
  const c = await montarCasa(() => fim(resposta),
    [ficha('dr-night', { comanda: true, motor: 'auto' })]);
  t.after(c.fechar);
  const dados = { bot: 'dr-night', nome: 'minha-manha', titulo: 'Minha manhã', hora: '08:00', quando: 'todo-dia',
    pedido: 'Confira as pendências.', ligar: true, whatsapp: true, resumoManha: true };
  assert.equal((await c.ler('rotinas')).whatsapp, null);
  const envios: string[] = [];
  const wa = c.casa.whatsapp;
  Object.defineProperty(wa, 'pronto', { value: true });
  t.mock.method(wa, 'quer', () => true);
  t.mock.method(wa, 'mandar', async (texto: string) => { envios.push(texto); return true; });
  t.mock.method(wa, 'aviso', (_tipo: string, texto: string) => { envios.push(texto); return true; });
  await c.fazer('rotina-salvar', dados);
  const [r] = (await c.ler('rotinas')).rotinas;
  assert.equal(r.situacao, 'ligada');
  assert.equal(r.whatsapp, true);
  assert.equal(r.titulo, dados.titulo);
  assert.equal(r.pedido, dados.pedido);
  assert.equal((await c.ler('inicio')).resumoManha, true);
  await c.botStore.criarTarefa({ titulo: 'Conferir a proposta', dono: r.bot });
  assert.match(await c.casa.dadosDaManha(), /Conferir a proposta/);
  // Rotina quebrada volta em todo resumo, mesmo com o aviso dela já dado uma vez.
  assert.match(await c.casa.dadosDaManha(), /"rotinasSemRodar":\[\]/);
  const lista = await c.casa.o.agenda.listar();
  const listar = t.mock.method(c.casa.o.agenda, 'listar', async () => [...lista,
    { ...lista[0]!, id: 'quebrada', titulo: 'Ver vendas', resumoManha: undefined, problema: 'não rodou: sem conta', ultimaExecucao: null },
    { ...lista[0]!, id: 'parada', titulo: 'Parada de propósito', resumoManha: undefined, situacao: 'pausada' as const, problema: 'não rodou: sem conta' }]);
  assert.match(await c.casa.dadosDaManha(), /"rotinasSemRodar":\[\["dr-night","Ver vendas","não rodou: sem conta",null\]\]/);
  listar.mock.restore();
  const canal = 'bot:dr-night';
  const pedido = await c.casa.store.criarMensagem({ canal, autor: 'voce', texto: 'Compare.' });
  const entrega = await c.casa.store.criarMensagem({ canal, autor: r.bot, texto: 'A proposta caiu para 50.', meta: { pedido: pedido.id, status: 'pronto' } });
  const amanha = new Date(entrega.mudouEm);
  assert.doesNotMatch(await c.casa.dadosDaManha(amanha), /caiu para 50/);
  amanha.setDate(amanha.getDate() + 1);
  assert.match(await c.casa.dadosDaManha(amanha), /caiu para 50/);
  assert.equal(await c.orquestra.rodarRotina(r.bot, 'Compare os dados.', r.nome), 'SEM_NOVIDADE');
  resposta = 'Primeira entrega\nSegunda entrega\nStatus: pronto\nResultado: Duas entregas.\nProva: painel.';
  assert.equal(await c.orquestra.rodarRotina(r.bot, 'Quero o relatório completo.', r.nome),
    'Primeira entrega\nSegunda entrega\nDuas entregas.');
  await c.casa.contarFim(r.bot, 'Nova entrega', { rotina: r.id }, { whatsapp: r.whatsapp });
  await c.casa.contarFim(r.bot, 'Nada mudou desde a última vez.', { rotina: r.id }, { whatsapp: true, silenciosa: true });
  await c.casa.contarFim(r.bot, 'Só aqui', { rotina: r.id }, { whatsapp: false });
  await c.fazer('rotina-salvar', { ...dados, antiga: r.nome, ligar: false });
  assert.equal((await c.ler('rotinas')).rotinas[0].situacao, 'pausada');
  assert.equal((await c.ler('inicio')).resumoManha, true);
  // Quem edita sem falar do nome e do aviso não muda nenhum dos dois; null volta a seguir os Ajustes.
  const { titulo: _t, whatsapp: _w, resumoManha: _m, ...so } = dados;
  await c.fazer('rotina-salvar', { ...so, antiga: r.nome, pedido: 'Outro pedido.' });
  let [editada] = (await c.ler('rotinas')).rotinas;
  assert.deepEqual([editada.pedido, editada.titulo, editada.whatsapp, editada.resumoManha], ['Outro pedido.', dados.titulo, true, true]);
  await c.fazer('rotina-salvar', { ...so, antiga: r.nome, whatsapp: null });
  [editada] = (await c.ler('rotinas')).rotinas;
  assert.equal(editada.whatsapp, undefined);
  await new Promise(ok => setTimeout(ok, 4300));
  assert.deepEqual(envios, ['Nova entrega']);
  const { mensagens } = await c.ler('mensagens', { canal: 'bot:dr-night' });
  assert.deepEqual(mensagens.slice(-3).map((m: { texto: string }) => m.texto), ['Nova entrega', 'Nada mudou desde a última vez.', 'Só aqui']);
});
