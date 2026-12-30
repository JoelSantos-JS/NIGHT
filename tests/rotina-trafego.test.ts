import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';
import { LeituraDoTrafego } from '../src/ads/leitura-trafego.ts';
import { Orquestra } from '../src/bots/orquestra.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { AgendaDosBots, MemoriaRotinaStore } from '../src/bots/rotinas.ts';
import { BotRunner } from '../src/bots/runner.ts';
import { Metas } from '../src/bots/metas.ts';
import { ScriptsDeRotina } from '../src/bots/scripts-rotina.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';

async function montar(t: TestContext, nome = 'trafego') {
  mkdirSync('.tmp', { recursive: true });
  const pastaTrabalho = mkdtempSync(resolve('.tmp/relatorio-'));
  t.after(() => rmSync(pastaTrabalho, { recursive: true, force: true }));
  const arquivo = join(pastaTrabalho, 'scripts.json');
  const agora = new Date(2027, 1, 1, 6);
  const registro = carregarBots('bots'), store = new MemoriaBotStore();
  const b = registro.bots.get(nome)!;
  b.motor = 'codex'; b.auto = false;
  if (nome !== 'trafego') b.secoes.Rotinas = '- manha: todo-dia 07:30 | Leia o relatório.';
  const id = nome + '/manha';
  const x = { leituras: 0, periodos: 0, erro: false, ferramenta: false as boolean | string, daMeta: undefined as unknown, aceita: true, resposta: 'Gasto de R$ 48,50.',
    normais: [] as string[], curtas: [] as string[], emParalelo: [] as boolean[], conferidas: 0 };
  const meta = new LeituraDoTrafego({ conta: 'teste', arquivoVendas: '', agora: () => agora, leitor: {
    async conta(_, periodo) {
      x.periodos++;
      if (x.erro) throw Error('indisponível');
      return { periodo, lidoEm: agora.toISOString(), anuncios: [{ id: 'abc', nome: 'Teste', campanha: 'Teste',
        status: 'ACTIVE', gastoBRL: 48.5, impressoes: 500, cliques: 20, ctr: 4, compras: 2, frequencia: 1.2 }] };
    },
  } });
  const runner = new BotRunner({ registro, store, pastaTrabalho, pastaSkills: ['skills', 'openbot/skills'],
    juiz: () => null, codexBin: 'falso', maxVoltas: 0,
    casa: { conta: () => ({ id: 'teste', env: {}, reserva: async () => ({ limite: 0, ate: 0 }) }) },
    executar: async cmd => {
      const curta = cmd.args.includes('features.shell_tool=false');
      const pedido = cmd.args.find(a => a.startsWith('developer_instructions=')) + '\n' + cmd.args.at(-1);
      (curta ? x.curtas : x.normais).push(pedido);
      const eventos: unknown[] = [];
      if (!curta && x.ferramenta) eventos.push({ type: 'item.completed',
        item: { type: 'mcp_tool_call', server: 'night', tool: x.ferramenta === true ? 'registrar_meta' : x.ferramenta, arguments: {} } });
      const text = curta ? JSON.stringify({ resultado: x.resposta, metas: x.daMeta }) :
        'Relatório da conta.\nStatus: pronto\nResultado: ' + (x.erro ? 'Não li.' : 'Normal.') + '\nProva: tabela da conta';
      eventos.push({ type: 'item.completed', item: { type: 'agent_message', text } },
        { type: 'turn.completed', usage: { input_tokens: Math.ceil(pedido.length / 4), output_tokens: 20 } });
      return { code: 0, stdout: eventos.map(e => JSON.stringify(e)).join('\n'), stderr: '', morto: false };
    },
  });
  const time = new Orquestra(runner, store, { dados: async (_, pedido, rotina) => {
    x.leituras++;
    return meta.dados(pedido, rotina);
  } });
  const metas = new Metas(pastaTrabalho);
  const scripts = await ScriptsDeRotina.abrir(arquivo, {
    metas,
    curta: (...args) => {
      x.emParalelo.push(time.rodando().includes(nome));
      return runner.curtaRotina(...args);
    },
    pode: () => true, ler: async () => assert.fail('sem página'),
    confere: () => { x.conferidas++; return x.aceita; },
  });
  const agenda = new AgendaDosBots({ bots: () => [b], rodando: () => time.rodando(), rodarRotina: time.rodarRotina.bind(time) },
    new MemoriaRotinaStore(() => agora), { scripts, agora: () => agora });
  await agenda.decidir(id, 'ligar');
  const ver = async () => (await agenda.listar()).find(r => r.id === id)!;
  async function rodar(n = 1) {
    for (let i = 0; i < n; i++) {
      do { agora.setDate(agora.getDate() + 1); } while ([0, 6].includes(agora.getDay()));
      agora.setHours(8);
      const antes = x.leituras;
      assert.deepEqual(await agenda.tick(), [id]);
      assert.equal(x.leituras, antes + 1);
    }
    return (await ver()).ultimoResultado!;
  }
  return { x, ver, rodar, b, arquivo, metas };
}

test('Tráfego usa a mesma leitura na prova, na curta e na volta ao normal', async t => {
  const { x, rodar, ver, b, arquivo } = await montar(t);
  assert.match(await rodar(3), /Normal/);
  assert.equal(x.curtas.length, 0);
  assert.ok((await ver()).script?.emProva);
  assert.match(await rodar(), /Normal/);
  assert.equal(x.curtas.length, 1);
  assert.ok((await ver()).script?.ativo);
  assert.match(await rodar(), /48,50/);
  assert.equal(x.normais.length, 4);
  assert.equal(x.curtas.length, 2);
  assert.deepEqual(x.emParalelo, [true, false]);
  assert.equal(x.conferidas, 2);
  assert.equal(x.periodos, 10);
  const r = await ver(), s = r.script!;
  const curta = x.curtas[1]!.replaceAll('\\n', '\n').replaceAll('\\"', '"');
  for (const parte of [r.pedido, 'Totais: gasto ontem R$ 48,50', b.secoes.Saída, b.secoes['Pronto quando'], b.secoes.Personalidade!])
    assert.ok(curta.includes(parte), parte);
  assert.doesNotMatch(readFileSync(arquivo, 'utf8'), /48,50/);
  assert.ok(s.normal!.tokens > s.porScript!.tokens);
  assert.equal(s.normal!.chamadas, 1);
  assert.equal(s.porScript!.chamadas, 1);
  t.diagnostic(JSON.stringify({ normal: x.normais[3]!.length, curta: x.curtas[1]!.length, medidas: s }));
  x.erro = true;
  assert.match(await rodar(), /Não li/);
  assert.match(x.normais.at(-1)!, /NÃO LIDO/);
  assert.equal(x.curtas.length, 2);
  assert.equal(x.periodos, 11);
  x.erro = false;
  x.aceita = false;
  assert.match(await rodar(), /Normal/);
  assert.equal(x.conferidas, 3);
  assert.equal(x.periodos, 13);
  x.aceita = true;
  x.resposta = 'Publiquei o anúncio.';
  assert.match(await rodar(), /Normal/);
  assert.equal(x.curtas.length, 4);
  assert.equal(x.periodos, 15);
});

test('outro bot com dados precisa de três seguidas sem ferramenta e não pode inventar número', async t => {
  const { x, rodar, ver } = await montar(t, 'chefe');
  await rodar(2);
  x.ferramenta = true;
  await rodar();
  x.ferramenta = false;
  await rodar(3);
  assert.equal(x.curtas.length, 0);
  assert.ok((await ver()).script?.emProva);
  x.resposta = 'R$ 48,51';
  assert.match(await rodar(), /Normal/);
  assert.equal(x.curtas.length, 1);
  assert.equal((await ver()).script?.ativo, false);
});

test('ferramenta na prova ou na volta ao normal exige nova sequência', async t => {
  const { x, rodar, ver } = await montar(t);
  await rodar(3);
  x.ferramenta = true;
  await rodar();
  assert.equal((await ver()).script?.ativo, false);
  x.ferramenta = false;
  await rodar(4);
  assert.ok((await ver()).script?.ativo);
  x.resposta = 'Gasto de R$ 8,50.';
  x.ferramenta = true;
  assert.match(await rodar(), /Normal/);
  assert.equal((await ver()).script?.ativo, false);
  x.resposta = 'Gasto de R$ 48,50.';
  assert.match(await rodar(), /Normal/);
  assert.equal(x.curtas.length, 3);
});

test('mudou a ficha, pode aprender de novo mesmo durante a pausa', async t => {
  const { x, rodar, ver, b } = await montar(t);
  for (let i = 0; i < 2; i++) {
    await rodar(4);
    assert.ok((await ver()).script?.ativo);
    x.aceita = false;
    await rodar(2);
    x.aceita = true;
  }
  await rodar(4);
  assert.equal(x.curtas.length, 6);
  b.hash += 'nova';
  await rodar(4);
  assert.ok((await ver()).script?.ativo);
  assert.equal(x.curtas.length, 7);
});

test('com meta, a rodada curta também registra o número lido, e só o que está nos dados', async t => {
  const { x, rodar, ver, metas } = await montar(t);
  const { id } = metas.criar('', 'trafego', { indicador: 'Gasto por dia', leitura: 'conta', inicial: 60, alvo: 40, prazo: '2030-01-01' });
  x.ferramenta = 'meta_medir'; // na rodada normal o bot registra pela ferramenta
  x.daMeta = [{ id, valor: 48.5 }, { id: 'outra', valor: 48.5 }];
  await rodar(4);
  assert.ok((await ver()).script?.ativo, 'registrar a meta não impede o caminho curto');
  assert.equal(metas.listar()[0]!.atual, undefined, 'a prova não registra');
  x.resposta = 'Gasto de R$ 48,50, e o alvo é 40.';
  assert.match(await rodar(), /48,50/);
  assert.match(x.curtas.at(-1)!, /Gasto por dia/);
  assert.deepEqual([metas.listar()[0]!.atual!.valor, metas.listar()[0]!.medidas!.length], [48.5, 1]);
  x.daMeta = [{ id, valor: 12 }];
  assert.match(await rodar(), /48,50/);
  assert.equal(metas.listar()[0]!.medidas!.length, 1, 'número que não foi lido não entra');
});
