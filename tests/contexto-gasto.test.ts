import assert from 'node:assert/strict';
import { test } from 'node:test';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { rotaDoConvidado } from '../src/casa/convidado.ts';
import { rotasDoLider } from '../src/casa/http.ts';
import { sincronizarSkills } from '../src/bots/skills.ts';
import { ficha, fim, montarCasa, usou } from './casa-ajuda.ts';
import { paraComparar } from '../src/casa/store.ts';
import { contarUso } from '../src/agents/uso.ts';
import { clienteDeTeste } from './helpers.ts';
import type { ConsumoDaConta } from '../src/agents/consumo.ts';

test('o líder só vê os totais de hoje, inclusive na prévia', async t => {
  const c = await montarCasa(() => fim('Ok.'));
  t.after(() => c.fechar());
  await c.conversar('bot:escritor', 'Pedido particular');
  const { maiores, ...totais } = await c.ler('gasto-hoje');
  assert.equal(maiores[0].texto, 'Pedido particular');
  for (const previa of [false, true]) {
    assert.deepEqual(await rotasDoLider(c.casa).ler('gasto-hoje', new URLSearchParams(), previa), totais);
  }
});

test('uma tela antiga não sobrescreve nem tira a regra corrigida', async t => {
  const c = await montarCasa(() => fim('Ok.'));
  t.after(() => c.fechar());
  const bot = 'escritor';
  await c.fazer('regra-por', { bot, texto: 'Azul' });
  const versao = async () => {
    const [r] = (await c.ler('bot', { nome: bot })).regras;
    return { bot, id: r.id, original: r.texto, versao: r.editadaEm || r.em };
  };
  const antes = await versao();
  await c.fazer('regra-corrigir', { ...antes, texto: 'Verde' });
  await assert.rejects(c.fazer('regra-corrigir', { ...antes, texto: 'Rosa' }), /mudou/);
  assert.match((await c.fazer('licao-desfazer', antes)).texto, /mudou/);
  assert.equal((await c.post('licao-desfazer', { id: antes.id })).status, 409);
  const depois = await versao();
  assert.equal(depois.original, 'Verde');
  await c.fazer('licao-desfazer', depois);
  assert.equal(c.casa.o.regras.lista(bot).length, 0);
});

async function bancoComEscritor(t: import('node:test').TestContext) {
  const db = clienteDeTeste();
  t.after(() => db.end());
  await db.query("INSERT INTO bots(nome,titulo,motor,arquivo,hash) VALUES ('escritor','Teste','codex','teste','v')");
  return db;
}

test('medição sem conta entra no total do serviço dela: não apaga a estimativa nem exagera a parte do pedido', async t => {
  const c = await montarCasa(() => fim('Ok.'));
  t.after(() => c.fechar());
  const db = await bancoComEscritor(t);
  await db.query("INSERT INTO bots_rodadas(id,bot,bot_hash,motor,pedido) VALUES ('r','escritor','v','codex','Pedido')");
  await db.query(`INSERT INTO uso_tokens(conta_id,rodada_id,origem,modelo,entrada,saida,criado_em) VALUES
    (NULL,NULL,'teste','codex:juiz',79900,0,now()-interval '1 day'),(NULL,NULL,'transcricao','claude:haiku',900000,0,now()),('a','r','teste','codex',100,0,now())`);
  const conta = { id: 'a', servico: 'codex', nome: 'Teste', em: new Date().toISOString(),
    janelas: [10080, 300].map(minutos => ({ nome: String(minutos), minutos, usado: minutos === 300 ? 10 : 80,
      volta: new Date(Date.now() + 3600000).toISOString() })) } as ConsumoDaConta;
  const uso = c.casa.o.uso;
  let agora = Date.now();
  t.mock.method(Date, 'now', () => agora);
  assert.deepEqual((await uso.semana([conta])).maiores[0]!.parcelas.map(p => p.parte), [0.1, 10]);
  assert.equal((await uso.semana([conta], 'escritor')).aviso, undefined);
  await db.query("UPDATE uso_tokens SET criado_em=now()-interval '8 days' WHERE conta_id IS NULL");
  assert.deepEqual((await uso.semana([conta])).maiores[0]!.parcelas.map(p => p.parte), [80, 10]);
  agora += 59_999;
  assert.equal((await uso.semana([conta], 'escritor')).aviso, undefined);
  agora++;
  assert.equal((await uso.semana([conta], 'escritor')).aviso?.parte, 80);
});

test('a previsão usa o motor que atende a conversa mesmo se a ficha indicar outro', async t => {
  const c = await montarCasa(() => fim('Ok.'), [ficha('olheiro', { motor: 'codex' }), ficha('escritor')],
    { contas: async () => ({ codex: false, claude: true }) });
  t.after(() => c.fechar());
  await c.fazer('bot-retomar', { bot: 'olheiro' });
  const previstos: string[] = [];
  Object.assign(c.casa.o, {
    contasDeIA: { escolher: (ia: string) => ({ id: ia }) },
    consumo: { previa: async ({ id }: { id: string }) => { previstos.push(id); return []; } },
  });
  for (const bot of ['olheiro', 'escritor']) {
    await c.ler('gasto-semana', { bot });
    const [m] = await c.conversar('bot:' + bot, 'Oi');
    assert.equal(previstos.at(-1), m.meta.motor);
  }
});

test('a semana reconhece os três formatos de rotina do diário', async t => {
  const c = await montarCasa(() => fim('Ok.'));
  t.after(() => c.fechar());
  const db = await bancoComEscritor(t);
  await db.query(`INSERT INTO bots_rodadas(id,bot,bot_hash,motor,pedido,tokens_entrada)
    SELECT pedido,'escritor','v','codex',pedido,10 FROM unnest($1::text[]) pedido`,
    [['Rotina "Fila"', '⚡ Vigia', '(Quem escreveu isto foi o bot)', 'Pedido']]);
  const { maiores } = await c.ler('gasto-semana');
  assert.equal(maiores.filter((g: any) => g.rotina).length, 3);
});

test('o filtro encontra uma rotina atrás de 30 pedidos maiores', async t => {
  const c = await montarCasa(() => fim('Ok.'));
  t.after(() => c.fechar());
  const db = await bancoComEscritor(t);
  await db.query(`INSERT INTO bots_rodadas(id,bot,bot_hash,motor,pedido,tokens_entrada,rotina)
    SELECT 'r'||n,'escritor','v','codex','Pedido',n,CASE WHEN n=1 THEN 'Fila' END FROM generate_series(1,31) n`);
  const { maiores } = await c.ler('gasto-semana', { filtro: 'rotinas' });
  assert.deepEqual(maiores.map((g: any) => g.texto), ['Fila']);
  assert.equal((await c.ler('gasto-semana', { filtro: 'pedidos' })).maiores.length, 30);
});

test('destaca versões incompatíveis sem escolher qual é a certa', () => {
  const pares = paraComparar(['A entrega é sexta', 'A entrega é sábado', 'Use papel branco'].map((texto, i) => ({ id: String(i), texto })));
  assert.equal(pares.get('0'), '1');
  assert.equal(pares.get('1'), '0');
  assert.equal(pares.has('2'), false);
});

test('o detalhe acompanha a rodada, a origem e o desfazer, mesmo após editar a regra', async t => {
  const c = await montarCasa(() => fim('Pronto.'));
  t.after(() => c.fechar());
  const bot = 'escritor', canal = 'bot:' + bot;
  const { memoria } = await c.casa.store.lembrar({ bot, texto: 'Fundo azul', origem: 'bot', canal });
  const regra = c.casa.o.regras.aprender(bot, { canal, texto: 'Preserve a margem.', correcao: 'Faltou margem.', confere: { onde: 'resposta', maxPalavras: 12 } });
  assert.ok(c.casa.o.regras.corrigir(regra.id, 'Preserve a margem.'));
  assert.ok(c.casa.o.regras.lista(bot)[0]?.confere);
  await c.fazer('regra-corrigir', { bot, id: regra.id, original: regra.texto, versao: regra.versao, texto: 'Use uma margem maior.' });
  assert.equal(c.casa.o.regras.lista(bot)[0]?.confere, undefined);
  assert.equal(c.casa.o.regras.lista(bot)[0]?.canal, canal);
  const aviso = await c.fazer('licao-desfazer', { id: regra.id, original: 'Preserve a margem.', versao: regra.versao });
  assert.match(aviso.texto, /mudou/);
  assert.equal(c.casa.o.regras.lista(bot)[0]?.texto, 'Use uma margem maior.');
  const corrigida = c.casa.o.regras.lista(bot)[0]!;
  await c.fazer('licao-desfazer', { id: regra.id, original: corrigida.texto, versao: corrigida.editadaEm });
  await c.fazer('habilidade-escrever', { nome: 'cores', texto: '---\nname: cores\ndescription: Escolhe a paleta\n---\nUse duas cores.' });
  const { ficha, memorias } = await c.ler('bot', { nome: bot });
  assert.equal(memorias, undefined);
  await c.fazer('bot-salvar', { ficha: { ...ficha, skills: ['cores'] } });
  await c.fazer('regra-por', { bot, texto: 'Sem rodapé' });
  const [m] = await c.conversar(canal, 'Monte o cartão.');
  const id = m.meta.rodada;
  const r = await c.botStore.rodada(id);
  assert.deepEqual(r?.contexto?.memorias, [memoria.id]);
  assert.ok(!JSON.stringify(r?.contexto).includes(memoria.texto));
  const ver = () => c.ler('contexto', { id });
  const x = await ver();
  assert.equal(x.memorias[0].canalId, canal);
  assert.equal(x.habilidades[0].nome, 'cores');
  assert.equal(x.habilidades[0].aberta, false);
  await c.fazer('habilidade-do-bot', { bot, nome: 'cores' });
  assert.equal((await ver()).habilidades[0].ligada, false);
  assert.equal(x.regras[0].texto, 'Sem rodapé');
  await c.fazer('regra-corrigir', { bot, id: x.regras[0].id, original: x.regras[0].texto, versao: x.regras[0].em, texto: 'Rodapé curto' });
  assert.equal((await ver()).regras[0].texto, 'Rodapé curto');
  c.casa.o.regras.aprender(bot, { troca: x.regras[0].id, texto: 'Agora com rodapé.', canal: 'bot:leitor', correcao: 'Mude.' });
  const [atual] = (await ver()).regras;
  assert.equal(atual.editadaEm, atual.em);
  assert.ok(atual.editadaEm > r!.inicio);
  const apague = await c.fazer('memoria-tirar', { id: memoria.id });
  assert.equal((await ver()).memorias[0].texto, undefined);
  await c.fazer('memoria-desfazer', { id: apague.desfazer });
  assert.equal((await c.ler('memorias', { bot }))[0].usadaEm, r!.inicio);
  assert.equal((await ver()).memorias[0].criadoEm, memoria.criadoEm);
  assert.equal((await c.post('memoria-desfazer', { id: apague.desfazer })).status, 409);
  const db = clienteDeTeste();
  await db.query('UPDATE bots_rodadas SET contexto=NULL WHERE id=$1', [id]);
  await db.end();
  assert.equal(await ver(), null);
  assert.equal((await c.ler('memorias', { bot }))[0].usadaEm, r!.inicio);
  await c.fazer('memoria-mudar', { id: memoria.id, texto: 'Fundo verde' });
  assert.match((await c.fazer('memoria-tirar', { id: memoria.id, original: memoria.texto })).texto, /mudou/);
  assert.equal((await c.casa.store.memoria(memoria.id))?.texto, 'Fundo verde');
});

test('a semana separa contas, reúne a rotina e desconta o cache uma vez', async t => {
  const c = await montarCasa(() => fim('Pronto.'));
  t.after(() => c.fechar());
  c.casaDoBot.conta = () => ({ id: 'a', env: {} });
  await c.conversar('bot:escritor', 'Monte o cartão.');
  await c.orquestra.rodarRotina('escritor', 'Leia os pedidos.', 'Fila');
  await c.orquestra.rodarRotina('escritor', 'Leia os pedidos.', 'Fila');
  const db = clienteDeTeste();
  await db.query("INSERT INTO uso_tokens (conta_id,origem,modelo,entrada,saida,cache) VALUES ('b','teste','codex',500,0,0)");
  await db.end();
  const conta = { id: 'a', nome: 'Teste', em: new Date().toISOString(),
    janelas: [{ nome: 'sessao', minutos: 300, usado: 90, volta: new Date(Date.now() + 3600000).toISOString() }] } as ConsumoDaConta;
  const { maiores } = await c.casa.o.uso.semana([conta]);
  assert.deepEqual(maiores.map(g => [g.rotina, g.tokens, g.parcelas[0]?.parte]), [[true, 480, 72], [false, 120, 18]]);
  assert.equal((await c.casa.o.uso.semana([conta], 'escritor')).aviso?.resta, 10);
  contarUso({ origem: 'bot:escritor', modelo: 'codex', bot: 'escritor', rotina: 'Fila', contaId: 'a', entrada: 90, cache: 10, saida: 20 });
  const semana = await c.ler('gasto-semana');
  assert.equal(semana.maiores[0].tokens, 580);
  const hoje = await c.ler('gasto-hoje');
  assert.equal(hoje.maiores[0].tokens, 580);
  assert.equal(hoje.sozinho + hoje.conferencias, 580);
  conta.janelas[0]!.volta = new Date(0).toISOString();
  assert.equal((await c.casa.o.uso.semana([conta])).maiores[0]!.parcelas.length, 0);
});

test('a cópia mantém o verificador depois de sincronizar novamente nos dois motores', async t => {
  const bot = 'design';
  const c = await montarCasa(() => fim('ok'), [ficha(bot, { skills: ['verificar-design'],
    secoes: { 'Pronto quando': 'Use verificar-design.' } })], { habilidadesProntas: ['skills'] });
  t.after(() => c.fechar());
  const origem = 'verificar-design', nome = 'verificar-design-minha';
  const pasta = join(c.data, 'copia'), fontes = ['skills', c.casa.habilidades.minhas];
  sincronizarSkills(fontes, [origem], pasta);
  const texto = (await c.ler('habilidade', { nome: origem })).texto + '\nConfira também a margem.';
  await c.fazer('habilidade-escrever', { origem, nome, texto });
  await assert.rejects(c.fazer('habilidade-escrever', { origem, nome, texto }), /nome novo/);
  await c.fazer('habilidade-do-bot', { bot, nome: origem, nova: nome });
  const ligadas = (await c.ler('bot', { nome: bot })).ficha.skills;
  assert.deepEqual(ligadas, [nome]);
  sincronizarSkills(fontes, ligadas, pasta);
  for (const motor of ['.claude', '.agents']) {
    const destino = join(pasta, motor, 'skills', nome);
    const nova = readFileSync(join(destino, 'SKILL.md'), 'utf8');
    assert.ok(nova.includes(motor + '/skills/' + nome + '/scripts/'));
    assert.ok(nova.includes('name: ' + nome) && nova.includes('também a margem'));
    const script = 'scripts/verificar-pagina.mjs';
    assert.deepEqual(readFileSync(join(destino, script)), readFileSync(join('skills', origem, script)));
  }
});

test('a última tentativa conserva a consulta e a habilidade da primeira', async t => {
  let n = 0;
  const c = await montarCasa(({ sair }) => {
    if (n++) return fim('Pronto.');
    sair(usou('Read', { file_path: '.agents/skills/cores/SKILL.md' }));
    return fim('Uma resposta longa demais.');
  });
  t.after(() => c.fechar());
  const bot = 'escritor';
  c.casa.o.regras.aprender(bot, { texto: 'Responda em duas palavras.', correcao: 'Encurte.', confere: { onde: 'resposta', maxPalavras: 2 } });
  const { memoria } = await c.casa.store.lembrar({ bot, texto: 'Margem azul', origem: 'joel' });
  c.casaDoBot.memorias = async (_, ids) => { if (n) return []; ids!.push(memoria.id); return [memoria.texto]; };
  const [m] = await c.conversar('bot:' + bot, 'Escreva.');
  assert.equal(n, 2);
  const x = await c.ler('contexto', { id: m.meta.rodada });
  assert.deepEqual(x.memorias.map((m: any) => m.id), [memoria.id]);
  assert.ok(x.habilidades.some((h: any) => h.nome === 'cores' && h.aberta));
});

test('abertura, pesquisa e síntese ficam no mesmo pedido mesmo se a tarefa mudar de dono', async t => {
  let n = 0;
  const c = await montarCasa(() => fim(n++ ? 'Resultado da busca.' :
    'Vou consultar.\n```night_mandar\n[{"tipo":"pesquisa","objetivo":"Procure a fonte"}]\n```'), [ficha('editor', { web: true }), ficha('leitor')]);
  t.after(() => c.fechar());
  const texto = 'Confira a fonte.', canal = 'bot:editor';
  await c.conversar(canal, texto);
  const rs = await c.ate(async () => {
    const rodadas = await c.botStore.rodadas({ limite: 10 });
    return rodadas.some(r => r.origem === 'sintese' && r.fim) && rodadas;
  });
  assert.ok(rs.some(r => r.origem === 'pesquisa'));
  const tarefa = (await c.botStore.tarefa(rs.at(-1)!.tarefaId!))!;
  assert.ok(await c.botStore.mudarTarefa(tarefa.id, { dono: 'leitor' }, tarefa.estado));
  const { maiores } = await c.ler('gasto-semana');
  for (const lista of [maiores, (await c.ler('gasto-hoje')).maiores]) {
    assert.deepEqual(lista.map((g: any) => [g.bot, g.texto, g.tokens]), [['editor', texto, 120 * rs.length]]);
  }
});

test('prévia da sessão, limite de 30 e leituras privadas do dono', async t => {
  const c = await montarCasa(() => fim('Tudo certo.'));
  t.after(() => c.fechar());
  const bot = 'escritor', canal = 'bot:' + bot;
  c.casaDoBot.conta = () => ({ id: 'a', env: {} });
  const [m] = await c.conversar(canal, 'Escreva o texto.');
  assert.equal(m.meta.sessao.motor, 'codex::a');
  await c.fazer('regra-por', { bot, texto: 'Regra privada do dono' });
  await c.fazer('memoria-por', { bot, texto: 'Memória privada do dono' });
  await c.orquestra.executar(bot, 'Oi', undefined, undefined, undefined, { convidado: true, modo: 'conversa' });
  assert.doesNotMatch(c.chamadas.at(-1)!.sistema, /privada do dono/);
  assert.match(c.chamadas.at(-1)!.sistema, /Quem escreve nesta conversa é um convidado/);
  const lidas: string[] = [];
  Object.assign(c.casa.o, {
    contasDeIA: { escolher: (_: string, id: string) => ({ id: id || 'b' }) },
    consumo: { previa: async ({ id }: { id: string }) => { lidas.push(id); return []; }, leituras: () => [] },
  });
  await c.ler('gasto-semana', { bot });
  await c.ler('gasto-semana', { bot, fio: 'outro' });
  assert.deepEqual(lidas, ['a','b']);
  const db = clienteDeTeste();
  await db.query("INSERT INTO bots_rodadas(id,bot,bot_hash,motor,pedido,tokens_entrada,tokens_saida) SELECT 'r'||n,'escritor','v','codex','t'||n,n,1 FROM generate_series(1,40) n");
  await db.end();
  const { maiores } = await c.ler('gasto-semana');
  assert.equal(maiores.length, 30);
  assert.equal(maiores[0].tokens, 120);
  const grupo = 'grupo:teste';
  await c.casa.store.garantirCanal({ id: grupo, nome: 'Teste', tipo: 'grupo', bots: [bot] });
  await c.casa.store.criarMensagem({ canal: grupo, autor: bot, texto: 'Visível', meta: { rodada: m.meta.rodada, guardou: [{ texto: 'Privado' }], tokens: 120 } });
  const convidado = async (acao: string) => {
    let status = 0, corpo = '';
    const res = { writeHead(n: number) { status = n; }, end(s: string) { corpo = s; } } as unknown as ServerResponse;
    await rotaDoConvidado(c.casa, { id: 'p', nome: 'Ana', canais: [grupo] }, { method: 'GET' } as IncomingMessage, res,
      new URL(c.base + '/api/casa/' + acao + '?bot=' + bot + '&canal=' + grupo + '&id=' + m.meta.rodada), () => true);
    return { status, corpo };
  };
  for (const acao of ['memorias', 'bot', 'contexto', 'habilidade', 'gasto-semana', 'gasto-hoje', 'gasto', 'consumo']) {
    assert.equal((await convidado(acao)).status, 403, acao);
  }
  const { mensagens } = JSON.parse((await convidado('mensagens')).corpo);
  assert.deepEqual(mensagens[0].meta, {});
});
