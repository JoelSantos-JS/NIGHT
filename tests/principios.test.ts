import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Principios } from '../src/bots/principios.ts';
import { Metas } from '../src/bots/metas.ts';
import { Decisoes, respostas, evidencia, cartao, escolhasDaTurma } from '../src/bots/decisoes.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { BotRunner } from '../src/bots/runner.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';
import { checarSkill } from '../src/bots/avaliar.ts';
import { Aprovacoes } from '../src/casa/aprovacoes.ts';
import { Eventos } from '../src/casa/eventos.ts';
import { CATALOGO } from '../src/casa/painel-do-lider.ts';
import type { Aprovacao, CasaStore } from '../src/casa/store.ts';
import { estudarEscolhas, trazerEscolhas } from '../src/casa/principios.ts';
import { RegrasDoDono } from '../src/bots/regras-do-dono.ts';
import type { Casa } from '../src/casa/casa.ts';
import type { Turma } from '../src/aprendizado/turma-tipos.ts';

const base = { frase: 'Prefira o caminho reversível.', motivo: 'Menor risco', exemplo: 'Cópia local', excecao: 'Quando a cópia perde dados' };
const meta = { indicador: 'Vendas', leitura: 'Relatório de pedidos', inicial: 0, alvo: 10, prazo: '2030-03-20' };
const ps = [{ pergunta: 'Cor?', opcoes: [{ texto: 'Azul' }, { texto: 'Verde' }] }];
const raiz = join(import.meta.dirname, '..');
function montar(t: TestContext) {
  const data = mkdtempSync(join(raiz, '.teste-principios-'));
  t.after(() => rmSync(data, { recursive: true, force: true }));
  return { data, principios: new Principios(data), decisoes: new Decisoes(data), metas: new Metas(data) };
}

test('só o dono ativa, edita e arquiva, no máximo 12 frases estáveis', async t => {
  const { data, principios } = montar(t);
  const fonte = { id: 'regra:r', texto: 'Testar em cópia' };
  await assert.rejects(principios.propor([fonte], async () => JSON.stringify({ ...base, fonte: 2 })), /fonte/);
  await principios.propor([fonte], async () => JSON.stringify({ ...base, fonte: 0 }));
  assert.equal(principios.prompt(), '');
  const p = principios.listar()[0]!;
  assert.throws(() => principios.salvar({ ...base, frase: 'Uma. Duas.' }));
  assert.throws(() => principios.salvar({ ...base, frase: '' }));
  principios.salvar({ ...p, fontes: [], frase: 'Teste em cópia.' });
  assert.deepEqual(principios.ativos()[0]!.fontes, [fonte]);
  for (let i = 1; i < 12; i++) principios.salvar({ ...base, frase: 'Critério ' + i });
  assert.equal(principios.prompt().split('\n').length, 13);
  assert.equal(new Principios(data).prompt(), principios.prompt());
  assert.doesNotMatch(principios.prompt(), /Menor risco|Cópia local/);
  assert.throws(() => principios.salvar(base), /12/);
  principios.salvar({ id: p.id, arquivar: true });
  principios.salvar(base);
  assert.doesNotMatch(principios.prompt(), /Teste em cópia/);
});

test('meta exige fonte e número de fato, aceita zero e respeita projeto e bot', t => {
  const { metas } = montar(t);
  assert.throws(() => metas.criar('', '', { ...meta, prazo: '2030-02-30' }));
  assert.throws(() => metas.criar('', '', { ...meta, alvo: null }));
  metas.criar('grupo:1', 'design', meta);
  metas.criar('grupo:1', '', { ...meta, indicador: 'Lucro', inicial: null });
  assert.equal(metas.prompt('design', 'grupo:2'), '');
  assert.equal(metas.prompt('outro', 'grupo:1'), '');
  assert.match(metas.prompt('dr-night', 'grupo:1'), /Lucro/);
  assert.doesNotMatch(metas.prompt('dr-night', 'grupo:1'), /Vendas/);
  const { id } = metas.listar()[0]!;
  assert.throws(() => metas.atualizar({ id, valor: 10, fonte: '  ' }));
  for (const valor of ['página pronta', Infinity, null]) assert.throws(() => metas.atualizar({ id, valor, fonte: 'arquivo' }));
  assert.match(metas.prompt('design', 'grupo:1'), /sem medida ainda/);
  metas.atualizar({ id, valor: 0, fonte: 'vendas.csv' });
  assert.match(metas.prompt('design', 'grupo:1'), /atual 0 \(vendas.csv\)/);
  metas.atualizar({ id, arquivar: true });
  assert.equal(metas.prompt('design', 'grupo:1'), '');
});

test('prova sem respostas, motivos, exemplos, casos lidos ou resposta livre, com placar persistente', async t => {
  const { decisoes, principios, data } = montar(t);
  const escolhas = ['Treino 1', 'Treino 2', 'Prova', 'Livre'].map((pergunta, i) => ({
    ...respostas(String(i), 'design', ps, ['Azul'], '2030')[0]!, pergunta, motivo: 'motivo secreto', resposta: i === 3 ? 'outra cor' : 'Azul',
  }));
  decisoes.registrar(escolhas);
  decisoes.registrar(escolhas);
  await principios.propor(escolhas.slice(0, 2).map(evidencia), async () => JSON.stringify({ ...base, fonte: 0 }));
  principios.salvar({ ...principios.listar()[0], vistos: [], frase: 'Prefira cores frias.' });
  await assert.rejects(decisoes.provar(principios, async () => '[3]'), /válidas/);
  assert.equal(decisoes.painel().placar.length, 0);
  t.mock.method(Math, 'random', () => 0);
  const provas: string[] = [];
  const resultado = await decisoes.provar(principios, async p => {
    assert.doesNotMatch(p, /Treino|Livre|outra cor|motivo secreto|Cópia local|resposta|Escolheu/);
    const { situacoes } = JSON.parse(p.split('\n').at(-1)!);
    assert.deepEqual(situacoes, [{ pergunta: 'Prova', opcoes: ['Verde', 'Azul'] }]);
    provas.push(p);
    return p.includes('cores frias') ? '[0]' : '[1]';
  });
  assert.equal(provas.length, 2);
  assert.equal(provas.filter(p => p.includes('cores frias')).length, 1);
  assert.equal(resultado.erros.length, 1);
  const painel = new Decisoes(data).painel();
  assert.deepEqual(painel.comparacao, { com: 0, sem: 1, total: 1 });
  assert.deepEqual(painel.placar, [{ assunto: 'design', total: 1, iguais: 0 }]);
  await assert.rejects(decisoes.provar(principios, async () => '[0]'), /inéditas/);
});

test('segunda resposta inválida não consome caso e provas antigas ficam fora da comparação', async t => {
  const { decisoes, principios } = montar(t);
  principios.salvar(base);
  decisoes.registrar([...respostas('1', 'design', ps, ['Azul'], '2030'),
    { ...respostas('2', 'arte', ps, ['Verde'], '2029')[0]!, prova: { palpite: 'Verde', principios: [] } }]);
  let n = 0;
  await assert.rejects(decisoes.provar(principios, async () => ++n === 1 ? '[0]' : '[-1]'), /válidas/);
  assert.equal(decisoes.listar()[0]!.prova, undefined);
  await decisoes.provar(principios, async () => '[0]');
  assert.equal(decisoes.painel().comparacao.total, 1);
  assert.equal(decisoes.painel().placar.length, 2);
});

test('placar da rodada sobrevive à falha da sugestão posterior', async t => {
  const { decisoes, principios } = montar(t);
  principios.salvar(base);
  for (let i = 0; i < 10; i++) decisoes.registrar([{ ...respostas(String(i), 'design', ps, ['Azul'], '2030')[0]!, pergunta: 'Cor ' + i }]);
  const leitor = async (p: string) => {
    const { situacoes } = JSON.parse(p.split('\n').at(-1)!);
    if (!situacoes) throw Error('Leitor indisponível');
    const acertos = p.includes(base.frase) ? 7 : 5;
    return JSON.stringify(situacoes.map(({ opcoes }: { opcoes: string[] }, i: number) => opcoes.indexOf(i < acertos ? 'Azul' : 'Verde')));
  };
  const resultado = await estudarEscolhas({ decisoes, principios, o: { leitor } } as unknown as Casa, true);
  assert.match(resultado.texto!, /Com os princípios 7 de 10, sem eles 5 de 10.*proposta.*Leitor indisponível/);
  assert.deepEqual(decisoes.painel().comparacao, { com: 7, sem: 5, total: 10 });
});

test('prova só a pedido, acerto por assunto e proposta do erro nunca ativa sozinha', async t => {
  const { decisoes, principios } = montar(t);
  principios.salvar(base);
  decisoes.registrar(escolhasDaTurma({ id: 'f', objetivo: 'Layout', assunto: 'arte' } as Turma, new Map([['p', 'Fundo claro']]), [{ id: 'p', usar: false, observacao: 'Muito brilho' }], '2030'));
  decisoes.registrar(respostas('1', 'design', ps, ['Azul'], '2029'));
  let n = 0;
  const leitor = async (p: string) => {
    if (++n <= 2) {
      assert.doesNotMatch(p, /Muito brilho/);
      const [a, b] = JSON.parse(p.split('\n').at(-1)!).situacoes;
      return JSON.stringify([a.opcoes.indexOf('Usar'), b.opcoes.indexOf('Azul')]);
    }
    assert.match(p, /Muito brilho/);
    return JSON.stringify({ ...base, frase: 'Prefira contraste suave.', fonte: 0 });
  };
  await estudarEscolhas({ decisoes, principios, o: { leitor } } as unknown as Casa, true);
  assert.equal(n, 3);
  assert.deepEqual(decisoes.painel().placar.map(x => x.iguais), [0, 1]);
  assert.equal(principios.ativos().length, 1);
  assert.match(principios.listar()[1]!.fontes[0]!.texto, /Muito brilho/);
  for (const rota of ['principio-salvar', 'decisoes-provar', 'meta-criar', 'meta-atualizar'])
    assert.equal(CATALOGO.find(e => e.nome === rota)?.trava, 'nunca');
});

test('importa respostas e turma sem duplicar e propõe com regra e correção citadas', async t => {
  const { data, principios, decisoes } = montar(t);
  const regras = new RegrasDoDono(join(data, 'bots-regras.json'));
  regras.aprender('design', { texto: 'Manter contraste', correcao: 'O fundo escondeu o texto' });
  regras.adicionar('todos', 'Verificar legibilidade');
  const pasta = join(data, 'pedidos-turma');
  mkdirSync(pasta);
  const arquivo = join(pasta, 'a'.repeat(64) + '.json');
  const leitor = async (pedido: string) => {
    assert.match(pedido, /O fundo escondeu o texto/);
    assert.match(pedido, /Verificar legibilidade/);
    assert.match(pedido, /Resposta livre/);
    return JSON.stringify({ ...base, fonte: 0 });
  };
  const mensagens = [{ id: 'p', autor: 'design', meta: { perguntas: [{ ...ps[0], assunto: 'Paleta' }], respondida: ['Resposta livre'] }, mudouEm: '2030' }];
  const casa = { principios, decisoes, store: { perguntasRespondidas: async () => mensagens },
    o: { data, regras, leitor, orquestra: { botsCompletos: () => [{ nome: 'design' }] } } } as unknown as Casa;
  for (const id of ['antes', 'depois']) {
    const turma = { id, assunto: 'Layout', objetivo: 'Compor', especialistas: [], destino: { tipo: 'habilidade' }, decisoes: [{ id: 'destino', usar: true }] };
    writeFileSync(arquivo, JSON.stringify({ turma }));
    await trazerEscolhas(casa);
  }
  assert.deepEqual(decisoes.listar().map(d => d.assunto).sort(), ['Layout', 'Paleta']);
  await estudarEscolhas(casa, false);
  assert.match(principios.listar()[0]!.fontes[0]!.id, /^regra:/);
  assert.equal(principios.ativos().length, 0);
});

test('cartão anota motivo e não atribui liberação automática ou cancelamento ao dono', async t => {
  const { decisoes } = montar(t);
  let i = 0;
  const pedido = { ferramenta: 'serviço/ação', resumo: 'Enviar arquivo?', detalhe: '', bot: 'design' };
  const store = { lerAvisos: async () => {}, pedirAprovacao: async () => ({ ...pedido, id: String(++i) }),
    decidirAprovacao: async (id: string, estado: string) => ({ ...pedido, id, estado, decididoEm: '2030' }) } as unknown as CasaStore;
  const a = new Aprovacoes(store, new Eventos());
  a.aoDecidir = (x: Aprovacao, nota) => decisoes.registrar([cartao(x, nota)]);
  const sinal = new AbortController().signal;
  const aprovar = a.pedir(pedido, sinal);
  await Promise.resolve();
  await a.decidir('1', true, '', undefined, true);
  assert.equal(await aprovar, 'sim');
  assert.equal(await a.pedir(pedido, sinal), 'sim');
  const recusar = a.pedir(pedido);
  await Promise.resolve();
  await a.decidir('3', false, 'Aguardando revisão');
  await recusar;
  const cancelar = a.pedir(pedido);
  await Promise.resolve();
  await a.decidir('4', false, '', undefined, false, false);
  await cancelar;
  assert.deepEqual(decisoes.listar().map(d => d.motivo), ['', 'Aguardando revisão']);
});

test('Dr. Lune recebe as três habilidades e cada rodada lê os critérios atuais', async t => {
  const { data, principios, metas } = montar(t);
  const pastaSkills = [join(raiz, 'skills'), join(raiz, 'openbot', 'skills')];
  const registro = carregarBots(join(raiz, 'bots'), pastaSkills);
  for (const nome of ['principios', 'metas', 'pesquisa-testada']) {
    const guia = readFileSync(join(raiz, 'skills', nome, 'SKILL.md'), 'utf8');
    assert.match(guia, /principios_metas/);
    assert.match(guia, /Princípios e metas/);
    assert.deepEqual(checarSkill(join(raiz, 'skills', nome)), []);
    assert.ok(registro.bots.get('dr-night')?.skills.includes(nome));
  }
  const prompts: string[] = [];
  const runner = new BotRunner({ registro, store: new MemoriaBotStore(), pastaSkills, pastaTrabalho: data, codexBin: 'x', juiz: () => null,
    casa: { principiosEMetas: bot => principios.prompt() + metas.prompt(bot, null) },
    executar: async cmd => {
      prompts.push(JSON.parse(cmd.args.find(x => x.startsWith('developer_instructions='))!.split('developer_instructions=')[1]!));
      return { stdout: JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Tudo certo.' } }), stderr: '', morto: false, code: 0 };
    } });
  await runner.rodar('dr-night', 'Oi', { modo: 'conversa' });
  principios.salvar(base);
  metas.criar('', '', meta);
  await runner.rodar('dr-night', 'Oi', { modo: 'conversa' });
  assert.ok(!prompts[0]!.includes(base.frase));
  assert.ok(prompts.at(-1)!.includes(base.frase));
  assert.ok(prompts.at(-1)!.includes(meta.leitura));
});
