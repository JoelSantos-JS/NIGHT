import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Conversas, VOCE } from '../src/casa/conversas.ts';
import { classificadorDaAssinatura } from '../src/router/classificador.ts';
import { PortaDeFerramentas } from '../src/casa/porta-de-ferramentas.ts';
import { Arquivos } from '../src/casa/arquivos.ts';
import type { Bot } from '../src/bots/registry.ts';

const pasta = () => mkdtempSync(join(tmpdir(), 'lune-teste-'));
const bot = { nome: 'dr-night', comanda: true, autonomia: 'rascunho' } as Bot;
const time = { botsCompletos: () => [bot, { nome: 'produto' }, { nome: 'radar' }], rodando: () => [] };

const ler = (nome: string) => readFileSync(new URL('../' + nome, import.meta.url), 'utf8');

test('as fichas e o aviso da reunião reservam as decisões do Joel', () => {
  const fichas = readdirSync(new URL('../bots/', import.meta.url), { withFileTypes: true })
    .filter(d => d.isDirectory()).map(d => 'bots/' + d.name + '/BOT.md');
  for (const nome of [...fichas, 'src/casa/reunioes.ts']) {
    if (nome.endsWith('BOT.md')) assert.ok(ler(nome).includes('motor: codex'), nome);
    for (const regra of ['apagar de vez', 'mensagem', 'e-mail', 'formulário', 'senha', 'login', 'terceiros', 'push']) {
      assert.ok(ler(nome).includes(regra), nome + ' precisa citar ' + regra);
    }
  }
  assert.ok(ler('bots/trafego/BOT.md').includes('Só com o sim do Joel você pode criar, pausar, ativar ou mudar campanha, anúncio, orçamento ou público'));
});

test('o Dr. Lune resolve defeito, separa ideia e consulta sob demanda', () => {
  const ficha = ler('bots/dr-night/BOT.md');
  for (const termo of ['pensar_fundo', 'pensar_junto', 'segunda opinião', 'queixa de defeito', 'ideia solta', 'nunca é a resposta final']) assert.ok(ficha.includes(termo), termo);
  assert.ok(ler('skills/melhorar-o-darklune/SKILL.md').includes('queixa de defeito'));
});

test('conversa, classificação e auxiliares usam Codex', () => {
  const fonte = ler('src/app/bootstrap.ts');
  assert.ok(fonte.includes('const chatters = [new CodexChat()]'));
  assert.ok(fonte.includes('pesquisar(pedido, { contas: contasDeIA'));
  assert.ok(fonte.includes("'segunda-opiniao', contaDo('claude')).perguntar(pergunta)"));
  assert.ok(!fonte.includes('bots.juntas('));
  for (const origem of ['transcricao', 'resumo-conversa', 'escolha', 'leitor', 'comprovantes']) {
    assert.ok(fonte.split('\n').some(l => l.includes('new JuizCodex(undefined, undefined,') && l.includes("'" + origem + "'")), origem);
  }
  const antes = process.env.NIGHT_CLASSIFICADOR;
  try {
    delete process.env.NIGHT_CLASSIFICADOR;
    assert.ok(classificadorDaAssinatura()?.id.startsWith('codex:'));
    process.env.NIGHT_CLASSIFICADOR = 'off';
    assert.equal(classificadorDaAssinatura(), null);
  } finally {
    if (antes === undefined) delete process.env.NIGHT_CLASSIFICADOR;
    else process.env.NIGHT_CLASSIFICADOR = antes;
  }
});

for (const voz of [true, false]) test('consulta curta e parte no Codex ' + (voz ? 'por voz' : 'por texto'), async () => {
  const consultas: string[] = [];
  const consultar = async (_b: string, pergunta: string) => { consultas.push(pergunta); return { texto: 'feito', ok: true }; };
  const p = new PortaDeFerramentas({ base: () => 'local', comprovante() {},
    comando: { pedidoDele: () => 'Pedido do Joel', falando: () => true }, conectores: { listar: () => [] }, eventos: { emitir() {} },
    parte: async (b: string, _tipo: string, pedido: string) => consultar(b, pedido), juntas: consultar } as any);
  const s = (await p.abrir({ ...bot, motor: 'codex', conectores: [] }, 'teste', { voz }))!;
  try {
    const usar = async (name: string, args: object) => (await p.atender(s.token, { id: 1, method: 'tools/call', params: { name, arguments: args } }) as any).result;
    const pergunta = 'Como comparar estas duas opções?';
    const parte = await usar('parte_com', { tipo: 'pesquisa', pedido: pergunta });
    assert.match(parte.content.at(-1).text, /Ferramentas deste turno: parte_com/);
    await usar('parte_com', { tipo: 'oferta', pedido: 'x'.repeat(1001) });
    await usar('pensar_junto', { pergunta });
    await usar('pensar_junto', { pergunta: 'x'.repeat(1001) });
    assert.deepEqual(consultas, [pergunta, pergunta]);
  } finally { s.fechar(); }
});
for (const voz of [false, true]) test('resposta final da ' + (voz ? 'voz' : 'conversa') + ' exige prova na própria rodada', async () => {
  const mensagens: any[] = [];
  const store = {
    canal: async () => ({ tipo: 'direto', id: 'bot:dr-night', bots: [bot.nome] }),
    criarMensagem: async (m: any) => {
      const em = new Date().toISOString();
      const nova = { id: String(mensagens.length), seq: mensagens.length, estado: 'feita', anexos: [], criadoEm: em, mudouEm: em, ...m };
      mensagens.push(nova);
      return nova;
    },
    mensagens: async () => [...mensagens],
    emEstado: async (estado: string) => mensagens.filter(m => m.estado === estado),
    pegarDaFila: async (id: string) => { mensagens[Number(id)].estado = 'trabalhando'; return true; },
    mensagem: async (id: string) => mensagens[Number(id)],
    mudarMensagem: async (id: string, dados: any) => Object.assign(mensagens[Number(id)], { ...dados, meta: { ...mensagens[Number(id)].meta, ...dados.meta } }),
    esperas: async () => [],
  };
  const juiz = Promise.withResolvers<string>();
  const corrigiu = Promise.withResolvers<void>();
  const faladas: string[] = [];
  const controle = { aberta: () => true, corrigir: (_bot: string, texto: string) => faladas.push(texto) };
  const conferencias: string[] = [];
  const chamadas: string[] = [];
  const data = pasta();
  const arquivos = new Arquivos(data, () => data);
  const porta = new PortaDeFerramentas({
    base: () => 'local', pastaDoBot: () => data, arquivos, eventos: { emitir() {} },
    conectores: { listar: () => [] },
  } as any);
  const respostas = ['A Produto já tinha salvo o x.md.', 'Fiz a conta.', 'Salvei tarefas.txt.', 'Agora gravei tarefas.txt.'];
  const c = new Conversas({ store, data, juntarMs: 0, eventos: { emitir() {} },
    conferirAcao: async (p: string) => { conferencias.push(p); return juiz.promise; },
    arquivoDoBot: (_b: string, arquivo: string) => arquivos.doBot(bot.nome, arquivo),
    aoResponder: (_: unknown, m: any) => { if (m.texto.includes('Agora gravei')) corrigiu.resolve(); },
    time: { ...time, executar: async (nome: string, pedido: string, _a: unknown, _d: unknown, _e: unknown, op: any) => {
      assert.equal(nome, bot.nome);
      chamadas.push(op.contexto + pedido);
      if (chamadas.length === 3) c.comprovante(nome, 'painel_ver');
      if (chamadas.length === 4) {
        const s = (await porta.abrir({ ...bot, conectores: [] }, 'corrigir', {}))!;
        try {
          await porta.atender(s.token, { id: 1, method: 'tools/call', params: {
            name: 'arquivo_escrever', arguments: { arquivo: 'tarefas.txt', texto: 'Ajustar a voz' },
          } });
        } finally { s.fechar(); }
      }
      const resultado = respostas[chamadas.length - 1] + (chamadas.length < 3 ? '' : '\nProva: {"acao":true,"arquivos":["tarefas.txt"]}');
      return { raiz: { tarefa: {}, status: 'pronto', filhos: [], recusados: [], resultado,
        rodada: { rodada: { estado: 'terminou' }, conferencia: {}, transcricao: { resultado, ferramentas: [
          { nome: 'Read', alvo: 'x.md' },
          ...(chamadas.length === 3 ? [{ nome: 'Write', alvo: 'tarefas.txt', erro: true }] : []),
        ], arquivosEscritos: [] } } } };
    } },
  } as any);
  const pedir = async () => {
    const m = await c.dizer('bot:dr-night', VOCE, 'E as tarefas?', voz ? { voz } : { digitou: true });
    return (await c.vez(bot.nome, m, '', false, voz ? controle as any : undefined)).texto;
  };
  try {
    assert.equal(await pedir(), respostas[0]);
    assert.equal(await pedir(), respostas[1]);
    assert.equal(conferencias.length, 0);
    const original = pedir();
    if (voz) {
      assert.equal(await original, respostas[2]);
      assert.equal(conferencias.length, 0, 'a resposta saiu antes de começar a conferência');
    }
    await new Promise(ok => setImmediate(ok));
    assert.equal(conferencias.length, 1);
    assert.match(conferencias[0]!, /painel_ver/);
    assert.match(conferencias[0]!, /x.md/);
    assert.match(conferencias[0]!, /"existe":false/);
    juiz.resolve('{"falsa":true}');
    assert.equal(await original, respostas[2]);
    await corrigiu.promise;
    assert.equal(chamadas.length, 4);
    assert.equal(conferencias.length, 1);
    assert.match(chamadas[3]!, /painel_ver/);
    assert.equal(readFileSync(arquivos.doBot(bot.nome, 'tarefas.txt'), 'utf8'), 'Ajustar a voz');
    assert.deepEqual(faladas, voz ? [respostas[3]] : []);
  } finally { c.parar(); }
});

test('avisos de pausa e de entrega aparecem em inglês', async () => {
  const g = globalThis as any;
  g.localStorage = { getItem: () => 'en' };
  g.document = { documentElement: {} };
  // @ts-expect-error a tela é JS puro
  const { traduzir } = await import('../src/app/tela/idioma.js');
  assert.equal(traduzir('Radar pausado. Peça para retomar primeiro.'), 'Radar is paused. Ask to resume it first.');
  assert.equal(traduzir('produto está pausado. Peça para retomar primeiro.'), 'produto is paused. Ask to resume it first.');
  assert.equal(traduzir('Cópia 123: não terminou'), 'Copy 123: unfinished');
  assert.equal(traduzir('Parei a conferência.'), 'I stopped the check.');
});

test('falha do juiz ou decisão incerta não manda o bot agir de novo', async () => {
  const { conferirAcao } = await import('../src/casa/comprovantes.ts');
  const resposta = 'Terminei a pesquisa.';
  const resultado = resposta + '\nProva: {"acao":true}';
  for (const juiz of [async () => 'não sei', async () => '{"falsa":null}', async () => { throw new Error('sem conta'); }]) {
    assert.equal(await conferirAcao(juiz, resposta, { resultado, ferramentas: [], arquivosEscritos: [] }, []), null);
  }
});
