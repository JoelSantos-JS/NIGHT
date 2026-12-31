import assert from 'node:assert/strict';
import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { pedidoDeVolta, promptDoJuiz } from '../src/bots/checagem.ts';
import { linhaDoGenero } from '../src/bots/genero.ts';
import { estadoDoTurno, pedidoComEstado, pedidoDoBot, promptDoBot } from '../src/bots/prompt.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { resumoDasSkills } from '../src/bots/skills.ts';
import { lerJsonCodex } from '../src/bots/transcricao.ts';
import { regraDaAcao } from '../src/casa/comprovantes.ts';
import { Conversas, type OpcoesDasConversas } from '../src/casa/conversas.ts';
import { dadosComHora, mapaDoPrograma } from '../src/casa/mapa.ts';
import type { FerramentaMcp, RespostaMcp } from '../src/casa/mcp-cliente.ts';
import { PortaDeFerramentas, type OpcoesDaPorta } from '../src/casa/porta-de-ferramentas.ts';
import type { Canal, MensagemCasa } from '../src/casa/store.ts';
import { SEM_AGENTS_DE_FORA } from '../src/core/dono.ts';

const { bots } = carregarBots('bots');
const dr = bots.get('dr-night')!;
const contatos = dr.podeFalarCom.map(n => bots.get(n)!);
const mapa = mapaDoPrograma({ bots: [...bots.values()], contatos, trabalhando: [], ligacao: null,
  esperandoSim: 0, rotinasLigadas: 0, contas: [], codigo: true });
const fixo = { pasta: 'trabalho', contatos, conversa: true, genero: linhaDoGenero({ nome: dr.nome, genero: 'masculino' }),
  skills: resumoDasSkills(['skills', 'openbot/skills'], dr.skills) };
const ficha = Object.values(dr.secoes).filter(Boolean).reduce((n, s) => n + s.length, 0);
const grande = 'Linha de exemplo.\n'.repeat(10000);
const app = { id: 'amostra', nome: 'Amostra', temAcesso: true, sempre: [] };
const extras = Array.from({ length: 20 }, (_, i) => ({ name: 'consulta_' + i, description: 'Consultar uma coleção. '.repeat(30),
  inputSchema: { type: 'object', properties: { pagina: { type: 'number' } } }, annotations: { readOnlyHint: true } }));

// Só o transporte em memória. Nenhum servidor, conector, conta ou banco.
async function abrir(t: TestContext, lista: FerramentaMcp[] = [], voz = false, dadosDoTurno?: string[]) {
  const pasta = mkdtempSync(join(import.meta.dirname, 'amostra-'));
  const arquivo = join(pasta, 'exemplo.txt');
  writeFileSync(arquivo, grande);
  t.after(() => { unlinkSync(arquivo); rmdirSync(pasta); });
  const usadas: string[] = [];
  const porta = new PortaDeFerramentas({
    base: () => 'local', conectores: { listar: () => lista.length ? [app] : [], achar: () => app, ferramentas: async () => lista,
      chamar: async (_: string, nome: string) => { usadas.push(nome); return { content: [{ type: 'text', text: 'ok' }] }; } },
    aprovacoes: { pedir: async () => 'nao' }, pastaDoBot: () => pasta,
    comando: { pedidoDele: () => 'Exemplo', falando: () => true, painel: {}, ligacao: () => null },
    arquivos: { doBot: () => arquivo }, chrome: {}, tela: { disponivel: () => true }, navegadores: { disponivel: () => true },
    obras: {}, oficina: {}, apps: {}, prazos: {}, sites: {}, licoes: {}, vigiar: {}, painel: {}, principiosMetas: {},
    videos: { aprender: {}, turma: {} }, parte: () => {}, juntas: () => {}, aoMostrar: () => {}, comprovante: () => {},
    store: { docs: async () => [], doc: async (id: string) => ({ id, versao: 1, titulo: id, corpo: grande }) },
  } as unknown as OpcoesDaPorta);
  const s = (await porta.abrir(dr, 'teste', { direta: true, voz, dadosDoTurno }))!;
  t.after(s.fechar);
  const { result: { tools } } = await porta.atender(s.token, { id: 1, method: 'tools/list' }) as { result: { tools: FerramentaMcp[] } };
  const chamar = async (name: string, args = {}) => (await porta.atender(s.token, { id: 2, method: 'tools/call',
    params: { name, arguments: args } }) as { result: RespostaMcp }).result;
  return { ferramentas: s.ferramentas, tools, chamar, usadas, arquivo };
}

function historico(n: number, retomar: boolean) {
  const c = new Conversas({} as OpcoesDasConversas);
  const canal = { id: 'exemplo', tipo: 'direto' } as Canal;
  const mensagens = Array.from({ length: n + 1 }, (_, seq): MensagemCasa => ({ seq, id: String(seq), canal: canal.id,
    autor: seq % 2 ? dr.nome : 'voce', texto: 'Trecho ' + seq + ' ' + 'abc '.repeat(100), estado: 'feita',
    anexos: [], reacoes: [], meta: {}, fio: null, mudouEm: '', criadoEm: '' }));
  return c['contexto'](mensagens.slice(0, n), canal, mensagens[n]!, dr.nome, retomar ? { seq: n - 2, em: '', dela: 'x' } : undefined) ?? '';
}

const ler = { bot: 'arte', arquivo: 'exemplo.txt' };
test('caracteres locais por cenário, sem estimar tokens nem o conteúdo interno da sessão', async t => {
  for (const [caso, n, m, chamadas] of [
    ['curta', 0, 3, []], ['simples', 2, 10, ['documentos']],
    ['pesada', 8, 40, ['arquivo_ler', 'documentos', 'documentos']], ['retomada', 40, 40, []],
  ] as const) {
    const { ferramentas, tools, chamar } = await abrir(t, caso === 'pesada' ? extras : []);
    const memorias = Array.from({ length: m }, (_, i) => 'Preferência ' + i + ' ' + 'abc '.repeat(20));
    const prompt = promptDoBot(dr, { ...fixo, ferramentas, memorias, mapa }) + '\n\n' + SEM_AGENTS_DE_FORA;
    assert.ok(prompt.includes(dr.secoes.Personalidade!));
    const anterior = historico(n, false), enviado = historico(n, caso === 'retomada');
    if (caso === 'retomada') { assert.ok(anterior.includes('Trecho 38 ')); assert.equal(enviado, ''); }
    const pedido = 'Confira o exemplo.';
    const entrada = pedidoDoBot(pedido, dadosComHora([enviado, regraDaAcao].filter(Boolean).join('\n\n')));
    const resultados: number[] = [];
    for (const nome of chamadas) {
      const r = await chamar(nome, nome === 'arquivo_ler' ? ler : {});
      assert.ok(!r.isError, nome);
      resultados.push(r.content!.map(c => c.text).join('\n').length);
    }
    // Cenário sequencial, sem compactação. O catálogo MCP é medido à parte, pois pode ser carregado sob demanda.
    const idas = [prompt.length + entrada.length];
    for (const r of resultados) idas.push(idas.at(-1)! + r);
    // Orçamentos opcionais separados. Uma leitura não implica chamar o juiz nem refazer a entrega.
    const resultado = 'Relatório. '.repeat(100);
    const juizSeHouverEntrega = chamadas.length > 1 ? promptDoJuiz({ pedido, bot: dr, skills: fixo.skills,
      falhou: false, modo: 'conversa', transcricao: { ...lerJsonCodex(''), resultado, arquivosEscritos: ['amostra.md'] } },
      [{ nome: 'amostra.md', texto: resultado }]).length : 0;
    const voltaSemFio = chamadas.length > 1 ? pedidoDeVolta(pedido, resultado, {
      veredito: 'continuar', falta: ['Confira o arquivo.'], skillIgnorada: null, semProva: false, por: 'regras' }, 1).length : 0;
    const chars = (campo: (f: FerramentaMcp) => string) => tools.reduce((n, f) => n + campo(f).length, 0);
    const bloco = (titulo: string) => prompt.split('\n\n').find(b => b.startsWith('# ' + titulo))!.length;
    t.diagnostic(JSON.stringify({ caso, ficha, skills: bloco('Skills'), contatos: bloco('Falar com outros bots'),
      memorias: bloco('O que você já sabe'), mapa: mapa.length, dicas: bloco('Ferramentas do'), prompt: prompt.length,
      reserva: anterior.length, historico: enviado.length, pedido: pedido.length, dadosComMarcacao: entrada.length - enviado.length - pedido.length,
      ferramentas: tools.length, nomes: chars(f => f.name), descricoes: chars(f => f.description ?? ''), mcpJSON: JSON.stringify(tools).length,
      esquemas: chars(f => JSON.stringify(f.inputSchema ?? {})), repetidas: chamadas.length - new Set(chamadas).size,
      resultados, idas, soma: idas.reduce((a, b) => a + b), juizSeHouverEntrega, voltaSemFio }));
  }
});

test('o prefixo é estável com contatos em outra ordem e estado diferente', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const hora = dadosComHora();
  const estado = () => mapaDoPrograma({ bots: [...bots.values()], contatos, trabalhando: [], ligacao: null,
    esperandoSim: 0, rotinasLigadas: 0, contas: [], codigo: true });
  const antes = estado();
  t.mock.timers.tick(120_000);
  assert.equal(estado(), antes);
  assert.notEqual(dadosComHora(), hora);
  for (const voz of [true, false]) {
    const p = promptDoBot(dr, { ...fixo, voz, mapa: antes });
    assert.equal(p, promptDoBot(dr, { ...fixo, contatos: contatos.toReversed(), voz, mapa: antes }));
    const outro = promptDoBot(dr, { ...fixo, voz, mapa: 'Mudou', memorias: ['Detalhe'] });
    assert.ok(outro.startsWith(voz ? p : p.split('# O DarkLune por dentro')[0]!));
    if (!voz) assert.equal(p.split(dr.secoes['Pergunta antes']!.slice(2)).length, 2);
  }
});

test('chat novo preserva instruções e catálogo ao trocar dia, ordem e pasta', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2030, 0, 1, 12).getTime() });
  const colegas = ['arte', 'texto'].map(nome => ({ nome, genero: 'feminino' as const }));
  async function montar(inverter: boolean) {
    const dados: string[] = [];
    const { ferramentas, tools } = await abrir(t, inverter ? extras.toReversed() : extras, false, dados);
    const ctx = { ...fixo, ferramentas, pasta: inverter ? 'outra' : 'inicial',
      genero: linhaDoGenero({ nome: dr.nome, genero: 'masculino' }, inverter ? colegas.toReversed() : colegas),
      skills: inverter ? fixo.skills.toReversed() : fixo.skills };
    return { prompt: promptDoBot(dr, ctx, true), tools: JSON.stringify(tools),
      pedido: pedidoComEstado(dadosComHora(), estadoDoTurno(ctx, dados)) };
  }
  const a = await montar(false);
  t.mock.timers.tick(86400000);
  const b = await montar(true);
  assert.equal(a.prompt, b.prompt);
  assert.equal(a.tools, b.tools);
  assert.ok(a.prompt.includes(dr.secoes.Personalidade!) && a.prompt.includes('prazo_marcar'));
  assert.ok(!a.prompt.includes('Hoje é') && !a.prompt.includes(app.nome));
  assert.ok(a.pedido.includes(app.nome) && a.pedido.includes('01/01/2030') && b.pedido.includes('02/01/2030'));
});

test('a versão segue os dados, inclusive quando uma lista some', () => {
  const a = estadoDoTurno(fixo, ['serviço A']);
  const b = estadoDoTurno(fixo);
  const completo = pedidoComEstado('Pedido', a);
  assert.ok(completo.indexOf('serviço A') < completo.indexOf('"versao"'));
  assert.equal(pedidoComEstado('Pedido', a, a), 'Pedido');
  const mudanca = JSON.parse(pedidoComEstado('Pedido', b, a).split('\n')[1]!);
  assert.equal(mudanca.ferramentas, '');
  assert.equal(mudanca.mapa, undefined);
});

const primeiro = (r: RespostaMcp) => r.content![0]!.text!;
test('trecho com caminho, continuação sem perder caracteres, leitura longa e documento especial', async t => {
  const { chamar, arquivo } = await abrir(t);
  const inicio = primeiro(await chamar('arquivo_ler', ler));
  assert.ok(inicio.startsWith(grande.slice(0, 12000)) && inicio.length < 12200);
  assert.ok(inicio.includes('arte/exemplo.txt') && inicio.includes('inicio=12000'));
  const fim = primeiro(await chamar('arquivo_ler', { ...ler, inicio: 12000, tamanho: 200000 }));
  assert.equal(inicio.slice(0, 12000) + fim, grande);
  assert.equal(primeiro(await chamar('arquivo_ler', { ...ler, tamanho: 200000 })), grande);
  for (const args of [{ tamanho: 0 }, { inicio: -1 }, { tamanho: 200001 }, { inicio: grande.length + 1 }])
    assert.ok((await chamar('arquivo_ler', { ...ler, ...args })).isError);
  writeFileSync(arquivo, 'A🌙B');
  assert.ok(primeiro(await chamar('arquivo_ler', { ...ler, tamanho: 2 })).startsWith('A🌙\n'));
  assert.equal(primeiro(await chamar('arquivo_ler', { ...ler, inicio: 3 })), 'B');
  assert.ok(primeiro(await chamar('documento_ler', { documento: 'Manual' })).includes('inicio=12000'));
  assert.ok(primeiro(await chamar('documento_ler', { documento: 'Caderno de ideias' })).endsWith(grande));
  assert.ok((await chamar('documentos')).content!.at(-1)!.text!.includes('Últimas 8'));
});

test('catálogo grande sob demanda mantém campos e autorização, pequeno ou por voz continua direto', async t => {
  const lista = [...extras, { name: 'publicar' }];
  const { tools, chamar, usadas } = await abrir(t, lista);
  assert.ok(tools.some(f => f.name === 'app_ver') && tools.some(f => f.name === 'app_usar'));
  assert.ok(!tools.some(f => f.name.startsWith('amostra__')));
  assert.deepEqual((await abrir(t, lista.toReversed())).tools, tools);
  const indice = primeiro(await chamar('app_ver', { app: app.id }));
  for (const f of lista) assert.ok(indice.includes(f.name));
  assert.ok(indice.length < 4000);
  assert.ok(primeiro(await chamar('app_ver', { app: app.id, procurar: 'consulta_1' })).includes('pagina'));
  assert.equal(primeiro(await chamar('app_usar', { app: app.id, ferramenta: 'consulta_1' })), 'ok');
  assert.ok((await chamar('app_usar', { app: app.id, ferramenta: 'publicar' })).isError);
  assert.deepEqual(usadas, ['consulta_1']);
  for (const voz of [false, true]) {
    const s = await abrir(t, voz ? extras : extras.slice(0, 2), voz);
    assert.ok(s.tools.some(f => f.name === 'amostra__consulta_1'));
    const ligacao = s.tools.find(f => f.name === 'ligacao')!;
    assert.equal(JSON.stringify(ligacao.inputSchema).includes('gravar_recado'), voz);
  }
});
