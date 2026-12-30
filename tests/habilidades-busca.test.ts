import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { indiceDeSkills, sincronizarSkills } from '../src/bots/skills.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { BotRunner } from '../src/bots/runner.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';
import { lerJsonCodex } from '../src/bots/transcricao.ts';
import { PortaDeFerramentas } from '../src/casa/porta-de-ferramentas.ts';

// 20 operações próximas sobre 25 objetos. Cada pedido tem 19 concorrentes no mesmo assunto.
const operacoes = [
  ['agrupar', 'Separa por categoria', 'Separe em grupos'],
  ['comparar', 'Destaca diferenças entre versões', 'Queria uma comparação lado a lado'],
  ['revisar', 'Confere erros de preenchimento', 'Onde estão os erros? Verifique'],
  ['resumir', 'Resume os pontos principais', 'Dê um resumo curto'],
  ['traduzir', 'Adapta o conteúdo para outro idioma', 'Traduza para o inglês'],
  ['listar', 'Gera uma lista completa', 'Preciso da listagem'],
  ['ordenar', 'Organiza por data de criação', 'Coloque em ordem de data'],
  ['filtrar', 'Seleciona apenas itens pendentes', 'Filtre o que ficou pendente'],
  ['imprimir', 'Prepara uma cópia para impressão', 'Quero imprimir em papel'],
  ['exportar', 'Converte os dados para CSV', 'Monte um CSV'],
  ['prever', 'Estima a demanda futura', 'Faça a previsão de demanda'],
  ['arquivar', 'Move itens antigos para o arquivo', 'Arquive o que já venceu'],
  ['duplicar', 'Produz cópias para ensaio', 'Gere uma cópia de teste'],
  ['corrigir', 'Corrige campos incorretos', 'Preciso de correção dos campos'],
  ['contar', 'Calcula quantos registros existem', 'Diga quantos temos'],
  ['monitorar', 'Acompanha mudanças diárias', 'Monitore as mudanças'],
  ['grafico', 'Exibe a evolução em barras', 'Mostre um gráfico mensal'],
  ['unir', 'Consolida várias fontes', 'Junte tudo em uma só base'],
  ['conciliar', 'Cruza saldos e identifica divergências', 'Concilie os saldos'],
  ['localizar', 'Pesquisa por trechos de texto', 'Busque uma frase'],
] as const;
const temas = 'fatura contrato orçamento entrega reserva passagem matrícula boleto campanha anúncio pedido produto estoque fornecedor receita evento encomenda projeto devolução chamado roteiro consulta relatório visita ingresso'.split(' ');
const chave = (nome: string, tema: string) => nome + '-' + tema.normalize('NFD').replace(/\p{Diacritic}/gu, '');
const banco = temas.flatMap(tema => operacoes.map(([nome, acao]) => ({ nome: chave(nome, tema), descricao: acao + ' em registros de ' + tema })));

test('500 habilidades, 100 pedidos reformulados, com e sem histórico', t => {
  assert.equal(banco.length, 500);
  // Histórico sintético anterior ao teste. Dois procedimentos por trabalho, sem as frases da avaliação.
  const anteriores = ['agrupar por classe', 'ver o que mudou', 'validar tudo', 'sintetizar em tópicos',
    'trocar o idioma', 'montar uma relação', 'classificar cronologicamente', 'retirar itens prontos',
    'gerar versão em papel', 'baixar os dados', 'calcular a procura futura', 'guardar os antigos',
    'criar uma réplica', 'arrumar as incorreções', 'obter o total', 'acompanhar alterações',
    'desenhar um painel', 'juntar registros separados', 'bater os valores', 'buscar por uma frase específica'];
  const usos = temas.slice(0, 20).flatMap(tema => Array.from({ length: 10 }, (_, i) => ({
    pedido: 'Preciso ' + anteriores[i] + ' e depois ' + anteriores[i + 10] + ' para cada ' + tema,
    skillsLidas: [chave(operacoes[i]![0], tema), chave(operacoes[i + 10]![0], tema)],
  })));
  for (const historico of [[], usos]) {
    const buscar = indiceDeSkills(banco, historico);
    let acertos = 0;
    const falhas: string[] = [];
    for (let i = 0; i < 100; i++) {
      const tema = temas[i % 25]!, [nome, , frase] = operacoes[(i * 7 + Math.floor(i / 25)) % 20]!;
      const pedido = 'Sobre ' + tema + ', ' + frase;
      if (buscar(pedido).slice(0, 5).some(s => s.nome === chave(nome, tema))) acertos++;
      else falhas.push(pedido);
    }
    t.diagnostic('top 5 (' + historico.length + ' usos) = ' + acertos + '/100. Falhas: ' + falhas.join(' | '));
    assert.ok(acertos >= (historico.length ? 95 : 90));
  }
});

test('histórico desempata sem expor o pedido, e busca sem sinal não inventa indicação', () => {
  const usos = [{ skillsLidas: ['unir-fatura'], pedido: 'Aglutine os lançamentos sigilosos' }];
  const buscar = indiceDeSkills(banco, usos);
  const achados = buscar('aglutine');
  assert.equal(achados[0]?.nome, 'unir-fatura');
  assert.doesNotMatch(JSON.stringify(achados), /sigilosos/);
  assert.equal(buscar('fatura')[0]?.nome, 'unir-fatura');
  assert.deepEqual(buscar('astronomia'), []);
});

test('opinião sem busca apresenta todas as 16 habilidades mesmo sem correspondência', async t => {
  const dir = mkdtempSync(join(process.cwd(), 'teste-acervo-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const registro = carregarBots('bots'), bot = registro.bots.get('produto')!;
  bot.motor = 'codex';
  bot.skills = banco.slice(0, 16).map(s => s.nome);
  for (const nome of bot.skills) {
    mkdirSync(join(dir, nome));
    writeFileSync(join(dir, nome, 'SKILL.md'), '---\ndescription: faturas\n---');
  }
  let prompt = '';
  const runner = new BotRunner({ registro, store: new MemoriaBotStore(), pastaSkills: dir, pastaTrabalho: dir, codexBin: 'falso',
    executar: async cmd => {
      prompt = cmd.args.find(a => a.startsWith('developer_instructions='))!;
      return { code: 0, stdout: JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Certo.' } }), stderr: '', morto: false };
    } });
  await runner.registrarTodos();
  await runner.rodar(bot.nome, 'Astronomia', { modo: 'opiniao' });
  assert.doesNotMatch(prompt, /habilidades_buscar/);
  for (const nome of bot.skills) assert.ok(prompt.includes('- ' + nome + ':'), nome);
});

test('troca de modelo na mesma sessão mantém a seleção original e a habilidade aberta', async t => {
  const dir = mkdtempSync(join(process.cwd(), 'teste-acervo-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const registro = carregarBots('bots'), bot = registro.bots.get('produto')!;
  bot.motor = 'claude';
  bot.auto = false;
  bot.skills = Array.from({ length: 16 }, (_, i) => 'tecnica-' + i);
  for (const nome of bot.skills) {
    mkdirSync(join(dir, nome));
    writeFileSync(join(dir, nome, 'SKILL.md'), '---\ndescription: ' + (nome === 'tecnica-15' ? 'jardinagem' : 'bordado') + '\n---');
  }
  const store = new MemoriaBotStore();
  await store.registrar(bot);
  const historico = t.mock.method(store, 'usosDeSkills');
  let abrir: (() => void) | undefined;
  const pastas: string[][] = [];
  const runner = new BotRunner({ registro, store, pastaSkills: dir, pastaTrabalho: dir, claudeBin: 'falso', codexBin: 'falso',
    juiz: () => null, maxVoltas: 0,
    casa: { porta: async (_, __, op) => {
      abrir = () => op!.buscarSkills!('', 0, 'tecnica-7');
      return { url: 'local', token: 'teste', ferramentas: [], fechar() {}, subiu: () => pastas.length === 1 };
    } },
    executar: async cmd => {
      pastas.push(bot.skills.filter(n => existsSync(join(cmd.cwd, '.claude/skills', n, 'SKILL.md'))));
      if (pastas.length === 1) abrir!();
      cmd.aoSair?.(JSON.stringify({ type: 'thread.started', thread_id: 'fio' }) + '\n');
      return { code: 0, stdout: JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Certo.' } }), stderr: '', morto: false };
    } });
  await runner.rodar(bot.nome, 'jardinagem', { modo: 'conversa', sessao: { id: null } });
  assert.deepEqual(pastas, [['tecnica-15'], ['tecnica-7', 'tecnica-15']]);
  assert.equal(historico.mock.callCount(), 1);
  await runner.rodar(bot.nome, 'bordado', { modo: 'conversa' });
  assert.equal(historico.mock.callCount(), 2);
  assert.ok(!pastas[2]!.includes('tecnica-15'));
});

test('runner, checagem e ferramenta compartilham a seleção e só abrem pastas ligadas', async t => {
  const dir = mkdtempSync(join(process.cwd(), 'teste-acervo-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const registro = carregarBots('bots'), bot = registro.bots.get('produto')!;
  bot.motor = 'claude';
  bot.auto = false;
  bot.skills = Array.from({ length: 20 }, (_, i) => 'metodo-' + i);
  for (const [i, nome] of bot.skills.entries()) {
    mkdirSync(join(dir, nome));
    writeFileSync(join(dir, nome, 'SKILL.md'), '---\nname: ' + nome + '\ndescription: ' +
      (i === 19 ? 'Poda de árvores' : 'Cuidados com flores') + '\n---\n');
  }
  const store = new MemoriaBotStore();
  await store.registrar(bot);
  const transcricao = lerJsonCodex('');
  transcricao.skillsLidas = ['metodo-19'];
  const r1 = await store.iniciarRodada({ bot, pedido: 'frutíferas em local privado' });
  await store.terminarRodada(r1.id, { estado: 'terminou', transcricao, resultado: 'ok', veredito: 'pronto' });
  const porta = new PortaDeFerramentas({ base: () => 'local', conectores: { listar: () => [] } } as any);
  let token = '', prompt = '', aberta = false;
  const usar = async (args: object) => (await porta.atender(token, { id: 1, method: 'tools/call', params: { name: 'habilidades_buscar', arguments: args } }) as any).result;
  const runner = new BotRunner({ registro, store, pastaSkills: dir, pastaTrabalho: dir, claudeBin: 'falso', codexBin: null,
    casa: { porta: async (b, id, op) => {
      const s = (await porta.abrir(b, id, op))!;
      token = s.token;
      return s;
    } },
    executar: async cmd => {
      prompt = readFileSync(cmd.args[cmd.args.indexOf('--append-system-prompt-file') + 1]!, 'utf8');
      const arquivo = join(cmd.cwd, '.agents', 'skills', 'metodo-0', 'SKILL.md');
      assert.equal(existsSync(arquivo), aberta);
      assert.match((await usar({ texto: 'flores' })).content[0].text, /metodo-0/);
      assert.match((await usar({ texto: 'frutíferas' })).content[0].text, /metodo-19/);
      assert.match((await usar({ inicio: 10 })).content[0].text, /metodo-19/);
      assert.ok((await usar({ abrir: '../outra' })).isError);
      const conteudo = (await usar({ abrir: 'metodo-0' })).content[0].text;
      assert.match(conteudo, /SKILL.md/);
      assert.ok(existsSync(arquivo));
      assert.ok(conteudo.includes(readFileSync(arquivo, 'utf8')));
      aberta = true;
      return { code: 0, stdout: JSON.stringify({ type: 'result', subtype: 'success', result: 'Status: pronto\nResultado: ok\nProva: conferido' }), stderr: '', morto: false };
    } });
  const r = await runner.rodar(bot.nome, 'Como podar árvores?');
  assert.match(prompt, /habilidades_buscar/);
  assert.match(prompt, /metodo-19/);
  assert.doesNotMatch(prompt, /metodo-0/);
  assert.doesNotMatch(prompt, /privado/);
  assert.deepEqual(r.transcricao.skillsLidas, ['metodo-0']);
  assert.equal(r.conferencia.skillIgnorada, null);
  const pasta = runner.pastaDoBot(bot);
  const extra = join(pasta, '.agents', 'skills', 'metodo-0', 'nota.md');
  writeFileSync(extra, 'anotação local');
  sincronizarSkills(dir, ['metodo-19'], pasta);
  assert.equal(readFileSync(extra, 'utf8'), 'anotação local');
  await store.corrigir(r1.id, 'não resolveu');
  assert.deepEqual(await store.usosDeSkills(bot.nome), []);
});
