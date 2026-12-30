import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lerJsonCodex, lerStreamClaude, type UsoDeFerramenta } from '../src/bots/transcricao.ts';
import { conferirAcao, semNovidade } from '../src/casa/comprovantes.ts';
import { PortaDeFerramentas } from '../src/casa/porta-de-ferramentas.ts';
import { ficha } from './casa-ajuda.ts';

const juiz = async () => '{"falsa":true}';
const verificar = (resposta: string, ferramentas: UsoDeFerramenta[]) =>
  conferirAcao(juiz, resposta, { resultado: resposta + '\nProva: {"acao":true}', ferramentas, arquivosEscritos: [] }, []);
const consulta = { nome: 'mcp:night/chrome', alvo: '{"acao":"ler"}' };

test('recibo do dono não confirma contato nem e-mail na conversa', async () => {
  for (const [nome, resposta] of [['whatsapp_enviar', 'Enviei a mensagem ao João.'], ['email_enviar', 'Enviei o e-mail.']] as const) {
    const ferramentas = [{ nome: 'mcp:night/' + nome, alvo: '{}', erro: true as const }, { nome: 'mcp__night__whatsapp_avisar', alvo: '{}' }];
    let consulta = '';
    const aviso = await conferirAcao(async p => { consulta = p; return juiz(); }, resposta,
      { resultado: resposta, ferramentas, arquivosEscritos: [] }, [{ nome: 'whatsapp_avisar' }]);
    assert.ok(aviso);
    assert.match(consulta, /enviar_dono/);
    assert.match(consulta, nome === 'email_enviar' ? /enviar_email/ : /enviar_contato/);
  }
});

test('Wikipédia, 27/12 — com os comprovantes antigos e incompletos não chama o juiz', async () => {
  const resposta = "☕ [Café](https://pt.wikipedia.org/wiki/Caf%C3%A9) — Os grãos são sementes do fruto do cafeeiro. Antes da torra, são chamados de café verde.\n\n🫐 [Açaí](https://pt.wikipedia.org/wiki/A%C3%A7a%C3%AD) — Fruto amazônico tradicionalmente consumido também com farinha, peixe assado ou camarão.\n\n🧀 [Pão de queijo](https://pt.wikipedia.org/wiki/P%C3%A3o_de_queijo) — Símbolo da culinária mineira, feito com polvilho doce ou azedo, queijo, ovos, óleo e sal.\n\nPesquisei em segundo plano, registrei as anotações e fechei as três abas, preservando a sua.";
  const ferramentas = [
    {
      "nome": "mcp:night/chrome",
      "alvo": "{\"acoes\":[{\"acao\":\"ver\"},{\"acao\":\"abrir\",\"nova\":true,\"endereco\":\"https://pt.wikipedia.org/wiki/Caf%C3%A9\"},{\"acao\":\"ler\"}]}",
      "operacoes": []
    },
    {
      "nome": "mcp:night/chrome",
      "alvo": "{\"acoes\":[{\"acao\":\"ler\"}]}",
      "operacoes": []
    },
    {
      "nome": "mcp:night/chrome",
      "alvo": "{\"acoes\":[{\"acao\":\"abrir\",\"nova\":true,\"endereco\":\"https://pt.wikipedia.org/wiki/A%C3%A7a%C3%AD\"},{\"acao\":\"ler\"}]}",
      "operacoes": []
    },
    {
      "nome": "mcp:night/chrome",
      "alvo": "{\"acoes\":[{\"acao\":\"abrir\",\"nova\":true,\"endereco\":\"https://pt.wikipedia.org/wiki/P%C3%A3o_de_queijo\"},{\"acao\":\"ler\"}]}",
      "operacoes": []
    },
    {
      "nome": "web_search",
      "alvo": "https://pt.wikipedia.org/wiki/Caf%C3%A9"
    },
    {
      "nome": "web_search",
      "alvo": "site:pt.wikipedia.org/wiki/Açaí peixe farinha ..."
    },
    {
      "nome": "web_search",
      "alvo": "site:pt.wikipedia.org/wiki/Açaí \"farinha\" fruto açaí"
    },
    {
      "nome": "mcp:night/chrome",
      "alvo": "{\"acoes\":[{\"acao\":\"anotar\",\"aba\":377773337,\"texto\":\"Os grãos de café são sementes dos frutos do cafeeiro. Antes da torra, são chamados de café verde.\"},{\"acao\":\"anotar\",\"aba\":377773338,\"texto\":\"Fruto de uma palmeira amazônica, o açaí também vira pirão com farinha para acompanhar peixe assado ou c...",
      "operacoes": []
    },
    {
      "nome": "mcp:night/chrome",
      "alvo": "{\"acoes\":[{\"acao\":\"fechar\",\"aba\":377773337},{\"acao\":\"fechar\",\"aba\":377773338},{\"acao\":\"fechar\",\"aba\":377773339},{\"acao\":\"ver\"}]}",
      "operacoes": []
    }
  ];
  let consultas = 0;
  const aviso = await conferirAcao(async () => { consultas++; return juiz(); }, resposta,
    { resultado: resposta + '\nProva: {"acao":true}', ferramentas, arquivosEscritos: [] }, Array(5).fill({ nome: 'chrome' }));
  assert.equal(aviso, null);
  assert.equal(consultas, 0);
});

test('falta de dados e sucesso após falha não justificam correção', async () => {
  assert.equal(await verificar('Feito.', []), null);
  const erro = { ...consulta, erro: true } as const;
  assert.equal(await verificar('Li a página.', [erro, consulta]), null);
  assert.ok(await verificar('Li a página.', [consulta, erro]));
  assert.equal(await verificar('Não enviei nem publiquei.', [consulta]), null);
});

test('operação externa exige o efeito certo, mesmo sem marca interna', async () => {
  for (const resposta of ['Enviei a mensagem.', 'Publiquei o anúncio.', 'Comprei.', 'Apaguei o anúncio.', 'Entrei na conta.']) {
    assert.ok(await conferirAcao(juiz, resposta, { resultado: resposta, ferramentas: [consulta], arquivosEscritos: [] }, []), resposta);
  }
  const envio = { nome: 'mcp__night__email_enviar', alvo: '{}' };
  assert.ok(await verificar('Publiquei.', [envio]));
  assert.equal(await verificar('Enviei.', [{ ...envio, erro: true }, envio]), null);
  assert.ok(await verificar('Enviei.', [envio, { ...envio, erro: true }, consulta]));
  assert.equal(await verificar('Enviei.', [envio, { ...consulta, erro: true }]), null);
  const publicar = { nome: 'mcp:night/app_usar', alvo: '{"ferramenta":"create_post"}' };
  assert.equal(await verificar('Publiquei.', [publicar]), null);
  assert.ok(await verificar('Enviei e publiquei.', [publicar]));
});

test('lote interrompido preserva o sucesso anterior e só o passo recuperado encerra a falha', async () => {
  const acoes = [{ acao: 'clicar', efeito: 'enviar' }, { acao: 'teclar', efeito: 'publicar' }];
  const feitos = acoes.map((p, i) => ({ ...p, ok: i === 0 }));
  const lote = lerJsonCodex(JSON.stringify({ type: 'item.completed', item: { type: 'mcp_tool_call', server: 'night', tool: 'chrome',
    arguments: { acoes }, result: { isError: true, structured_content: { feitos } } } })).ferramentas[0]!;
  assert.equal(await verificar('Enviei.', [lote]), null);
  assert.ok(await verificar('Publiquei.', [lote, consulta]));
  const sucesso = { ...consulta, feitos: [{ ...feitos[1]!, ok: true }] };
  assert.equal(await verificar('Publiquei.', [lote, sucesso]), null);
  const falha = { ...consulta, feitos: [{ acao: 'anotar', efeito: 'nenhum', ok: false }] };
  assert.ok(await verificar('Anotei.', [falha, consulta]));
  assert.equal(await verificar('Anotei.', [falha, { ...consulta, feitos: [{ ...falha.feitos[0]!, ok: true }] }]), null);
});

test('só uma confirmação sem correção ou ressalva fica em silêncio', () => {
  for (const frase of ['SEM_NOVIDADE', 'Conferi, já estava tudo certo.', 'Tudo certo.', 'Nada a corrigir.']) assert.ok(semNovidade(frase));
  for (const frase of ['Não consegui enviar.', 'Tudo certo agora, corrigi a página.', 'Nada ficou pendente, mas precisei refazer o envio.']) assert.ok(!semNovidade(frase));
});

test('porta e os dois motores preservam passos internos e omitem o conteúdo no comprovante', async t => {
  const feitos = ['abrir', 'ler', 'anotar', 'rolar', 'escrever', 'clicar', 'fechar'].map(acao => ({ acao, efeito: 'nenhum', ok: true }));
  const input = { acoes: feitos.map(({ acao, efeito }) => ({ acao, efeito, texto: 'privado'.repeat(60) })) };
  const porta = new PortaDeFerramentas({ base: () => 'local', conectores: { listar: () => [] },
    chrome: { agirComResultado: async () => ({ feitos, texto: 'texto lido' }) } } as any);
  const s = (await porta.abrir(ficha('dr-night', { comanda: true }) as any, 'teste'))!;
  t.after(() => s.fechar());
  const { result } = await porta.atender(s.token, { id: 1, method: 'tools/call', params: { name: 'chrome', arguments: input } }) as any;
  assert.deepEqual(result.structuredContent?.feitos, feitos);
  const codex = lerJsonCodex(JSON.stringify({ type: 'item.completed', item: { type: 'mcp_tool_call', server: 'night', tool: 'chrome', arguments: input, result } }));
  const claude = lerStreamClaude([
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'mcp__night__chrome', id: 'a', input }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'a' }] }, tool_use_result: result },
  ].map(e => JSON.stringify(e)).join('\n'));
  for (const t of [codex, claude]) {
    let dados = '';
    const resposta = 'Enviei a mensagem.';
    await conferirAcao(async p => { dados = p; return juiz(); }, resposta, { ...t, resultado: resposta + '\nProva: {"acao":true}',
      ferramentas: [...t.ferramentas, { nome: 'web_search', alvo: 'x' }] }, []);
    assert.doesNotMatch(dados, /privado|texto lido/);
    const provas = JSON.parse(dados.split('\n').at(-1)!);
    assert.deepEqual(provas.resultados[0].feitos, feitos);
    assert.equal(provas.resultados[1].ok, true);
  }
});
