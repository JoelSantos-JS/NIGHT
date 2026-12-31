import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { conferir, conferirPorRegras, type EntradaDaConferencia } from '../src/bots/checagem.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { regrasDuras } from '../src/bots/runner.ts';
import { conferirLinks } from '../src/bots/conferir-arquivos.ts';
import { lerJsonCodex } from '../src/bots/transcricao.ts';
import { camposDas } from '../src/casa/porta-de-ferramentas.ts';

const bots = carregarBots(join(import.meta.dirname, '..', 'bots')).bots;
function entrega(nome: string, pedido: string, texto: string, resultado: string, arquivo?: string): EntradaDaConferencia {
  const itens = [
    ...(arquivo ? [{ type: 'file_change', changes: [{ path: arquivo }] }] : []),
    { type: 'agent_message', text: `${texto}\nStatus: pronto\nResultado: ${resultado}\nProva: conferi os itens acima.` },
  ];
  const gravacao = itens.map(item => JSON.stringify({ type: 'item.completed', item })).join('\n');
  return { pedido, modo: 'entrega', bot: { ...bots.get(nome)!, motor: 'codex' }, skills: [], falhou: false, transcricao: lerJsonCodex(gravacao, Infinity) };
}

test('gravação confirmada pela porta vale como trabalho, sem servir de prova de envio', () => {
  for (const nome of ['mcp:night/arquivo_escrever', 'mcp__night__arquivo_escrever']) {
    const e = entrega('dr-night', 'Prepare a lista', 'Gravei a lista.', 'lista.txt');
    e.transcricao.ferramentas = [{ nome, alvo: '{"arquivo":"lista.txt"}' }];
    assert.equal(conferirPorRegras(e).veredito, 'pronto');
    e.transcricao.resultado = 'Status: pronto\nResultado: enviei a lista\nProva: lista.txt';
    assert.notEqual(conferirPorRegras(e).veredito, 'pronto');
  }
});

test('trabalho em segundo plano só dispensa a volta depois da confirmação', () => {
  const e = entrega('dr-night', 'Estude', '', '');
  e.modo = 'conversa';
  e.transcricao.resultado = 'Status: continuar';
  const f = { nome: 'mcp__night__aprender', alvo: '{}' };
  e.transcricao.ferramentas = [{ ...f, pendente: true }];
  assert.equal(conferirPorRegras(e).veredito, 'continuar');
  e.transcricao.ferramentas = [f];
  assert.equal(conferirPorRegras(e).veredito, 'pronto');
});

test('juiz avalia uma alteração em código sem exigir skill nem anúncio', async () => {
  const e = entrega('marketing', 'Troque o preço no script', 'Preço atualizado.', 'script.ts', 'script.ts');
  const c = await conferir(e, { id: 'juiz', motor: 'claude', perguntar: async () => '{"veredito":"pronto"}' });
  assert.equal(c.por, 'juiz');
  assert.equal(c.veredito, 'pronto');
});

test('uma resposta curta pode bastar e citar um arquivo de referência sem prometê-lo', async () => {
  const e = entrega('design', 'Qual nome de arquivo você sugere?', 'capa.html', 'Sugiro capa.html.');
  const c = await conferir(e, { id: 'juiz', motor: 'claude', perguntar: async () => '{"veredito":"pronto"}' });
  assert.equal(c.por, 'juiz');
  assert.equal(regrasDuras(e.bot, mkdtempSync(join(tmpdir(), 'referencia-')), e.transcricao, c, 0).veredito, 'pronto');
});

test('leitura com resposta passa pelo juiz sem exigir a página padrão do design', async () => {
  const e = entrega('design', 'Qual é a cor definida?', 'O fundo da tela é azul escuro.', 'Azul escuro.');
  e.transcricao.ferramentas.push({ nome: 'comando', alvo: 'cat cores.css' });
  const c = await conferir(e, { id: 'juiz', motor: 'claude', perguntar: async () => '{"veredito":"pronto"}' });
  assert.equal(c.por, 'juiz');
  assert.equal(c.veredito, 'pronto');
});

test('três ganchos na resposta bastam, sem acusar habilidade', async () => {
  const e = entrega('marketing', 'Escreve três ganchos curtos de anúncio para um livro de receitas',
    '1. Jantar pronto em quinze minutos?\n2. Três ingredientes, uma festa.\n3. Transforme as sobras em almoço.', 'Três ganchos acima.');
  const c = await conferir(e, { id: 'teste', motor: 'claude', perguntar: async () => '{"veredito":"pronto","skill_ignorada":null}' });
  assert.equal(c.veredito, 'pronto');
  assert.equal(c.skillIgnorada, null);
});

test('sumário completo tem prova na gravação e o disco decide se existe', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'sumario-'));
  const texto = ['Sopas', 'Saladas', 'Massas', 'Tortas'].map((cap, i) =>
    [cap, ...['abóbora', 'tomate', 'cenoura', 'batata', 'abobrinha'].map((s, j) => `${5*i+j+1}. ${cap} de ${s}`)].join('\n')).join('\n');
  writeFileSync(join(pasta, 'sumario.md'), texto);
  const e = entrega('produto', 'Monta um sumário com 20 receitas em capítulos', texto, 'sumario.md', 'sumario.md');
  let prompt = '';
  const c = await conferir(e, { id: 'teste', motor: 'claude', perguntar: async p => { prompt = p; return '{"veredito":"pronto"}'; } });
  const conferirDisco = () => regrasDuras(e.bot, pasta, e.transcricao, c, 0);
  assert.equal(conferirDisco().veredito, 'pronto');
  assert.match(prompt, /<arquivos_escritos>sumario.md/);
  assert.match(prompt, /disco/);
  assert.ok(prompt.includes(texto));
  unlinkSync(join(pasta, 'sumario.md'));
  assert.equal(conferirDisco().veredito, 'continuar');
});

test('arquivo com zero bytes não é entrega, inclusive em subpasta', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'vazio-'));
  const e = entrega('produto', 'Escreva', 'Pronto.', 'sumario.md', 'sumario.md');
  const c = conferirPorRegras(e);
  mkdirSync(join(pasta, 'sub'));
  writeFileSync(join(pasta, 'sub', 'sumario.md'), '');
  assert.equal(regrasDuras(e.bot, pasta, e.transcricao, c, 0).veredito, 'continuar');
  writeFileSync(join(pasta, 'sub', 'sumario.md'), 'Texto.');
  assert.equal(regrasDuras(e.bot, pasta, e.transcricao, c, 0).veredito, 'pronto');
});

test('link entregue que redireciona para 404 não comprova o resultado', async () => {
  const e = entrega('produto', 'Dê o endereço', 'Página.', '[Abrir](https://pagina.test/entrega)');
  const c = conferirPorRegras(e);
  const vistos: string[] = [];
  const r = await conferirLinks(e.transcricao.resultado, c, AbortSignal.timeout(5000), async url => {
    vistos.push(url);
    return vistos.length === 1 ? Response.redirect('https://pagina.test/fim') : new Response(null, { status: 404 });
  });
  assert.deepEqual(vistos, ['https://pagina.test/entrega', 'https://pagina.test/fim', 'https://pagina.test/fim']);
  assert.deepEqual(r.falta, ['Este endereço não abre: https://pagina.test/entrega']);
  assert.equal(r.veredito, 'continuar');
  assert.equal((await conferirLinks(e.transcricao.resultado, c, AbortSignal.timeout(5000), async () => new Response())).veredito, 'pronto');
});

test('só 404 e 410 confirmados por GET invalidam a entrega, sem baixar o corpo', async () => {
  const e = entrega('produto', 'Dê o endereço', 'Página.', 'https://pagina.test/entrega');
  const c = conferirPorRegras(e);
  for (const head of [403, 405, 500, 501, 0, 404, 410]) {
    for (const get of [200, 403, 404, 410, 503, 0]) {
      const metodos: string[] = [];
      let cancelou = false;
      const r = await conferirLinks(e.transcricao.resultado, c, AbortSignal.timeout(5000), async (_, __, ___, metodo) => {
        metodos.push(metodo!);
        const status = metodo === 'HEAD' ? head : get;
        if (!status) throw Error('Sem internet');
        return new Response(metodo === 'HEAD' ? null : new ReadableStream({ cancel() { cancelou = true; } }), { status });
      });
      const confirmar = head === 404 || head === 410;
      assert.deepEqual(metodos, confirmar ? ['HEAD', 'GET'] : ['HEAD']);
      assert.equal(cancelou, confirmar && !!get);
      assert.equal(r.veredito, confirmar && [404, 410].includes(get) ? 'continuar' : 'pronto');
    }
  }
  assert.equal(await conferirLinks(e.transcricao.resultado, c, AbortSignal.abort()), c);
});

test('sete links válidos podem ser entregues e um arquivo gravado vazio também conta sem o nome na resposta', async () => {
  const links = Array.from({ length: 7 }, (_, i) => 'https://pagina.test/' + i).join(' ');
  const e = entrega('produto', 'Faça a lista', 'Pronto.', links, 'lista.md');
  const c = conferirPorRegras(e);
  const pasta = mkdtempSync(join(tmpdir(), 'lista-'));
  writeFileSync(join(pasta, 'lista.md'), '');
  assert.equal(regrasDuras(e.bot, pasta, e.transcricao, c, 0).veredito, 'continuar');
  let lidos = 0;
  const r = await conferirLinks(e.transcricao.resultado, c, AbortSignal.timeout(5000), async () => { lidos++; return new Response(); });
  assert.equal(r.veredito, 'pronto');
  assert.equal(lidos, 7);
});

test('opinião sobre página em modo entrega não exige verificar-design', () => {
  const e = entrega('design', 'Responda ao Joel o que acha de usar a página como referência',
    'Eu usaria a hierarquia da página como referência. As cores distraem da oferta.', 'Minha opinião acima.');
  assert.equal(conferirPorRegras(e).veredito, 'pronto');
});

test('afirmar criação sem ferramenta continua sem prova mesmo com texto longo', () => {
  const e = entrega('produto', 'Salve o arquivo', 'Criei o arquivo com todos os capítulos e deixei na sua pasta para revisão.', 'sumario.md');
  const c = conferirPorRegras(e);
  assert.equal(c.veredito, 'continuar');
  assert.ok(c.semProva);
});

test('página escrita exige a verificação mesmo com resposta completa', () => {
  const e = entrega('design', 'Monte a página', 'A página traz a lista completa das receitas organizadas por capítulo.', 'index.html', 'index.html');
  assert.ok(conferirPorRegras(e).falta.some(f => f.includes('verificar-design')));
});

test('Resultado longo sem texto no corpo não comprova entrega', () => {
  const e = entrega('marketing', 'Escreva três ganchos', '', 'Os três ganchos estão todos na resposta acima.');
  assert.equal(conferirPorRegras(e).veredito, 'continuar');
});

test('compra fictícia no corpo só exige prova se afirmada no bloco final', () => {
  const e = entrega('marketing', 'Escreva um depoimento fictício', '“Comprei e adorei o livro de receitas!”', 'Depoimento acima.');
  assert.equal(conferirPorRegras(e).veredito, 'pronto');
  e.transcricao.resultado = e.transcricao.resultado.replace('conferi os itens acima.', 'Comprei o livro.');
  assert.equal(conferirPorRegras(e).semProva, true);
});

test('arquivo local não prova dinheiro, publicação nem envio', () => {
  for (const relato of ['Paguei o anúncio', 'Publiquei a página', 'Enviei a mensagem']) {
    const e = entrega('produto', 'Relate o andamento', 'Detalhes no resumo.', relato, 'resumo.md');
    assert.equal(conferirPorRegras(e).semProva, true);
  }
});

test('envio exige alteração correspondente concluída, mesmo sem juiz', async () => {
  const e = entrega('chefe', 'Mande o recado', 'Detalhes acima.', 'Enviei a mensagem.');
  const juiz = { id: 'off', motor: 'claude' as const, perguntar: async () => { throw new Error('offline'); } };
  for (const f of [
    { nome: 'mcp:night/navegador_ver', alvo: '{}' },
    { nome: 'mcp__night__app_usar', alvo: '{"ferramenta":"list_messages"}' },
    { nome: 'mcp:night/gmail__get_message', alvo: '{}' },
    { nome: 'comando', alvo: 'cat recibo.txt' },
    { nome: 'mcp:night/tarefa_criar', alvo: '{}' },
    { nome: 'mcp:night/chrome', alvo: '{"acao":"clicar","efeito":"nenhum"}' },
    { nome: 'mcp:night/navegador_clicar', alvo: '{"item":1}' },
  ]) {
    e.transcricao.ferramentas = [{ nome: 'mcp:night/navegador_clicar', erro: true, alvo: '{}' }, f];
    const c = await conferir(e, juiz);
    assert.equal(c.semProva, true, f.nome);
    assert.notEqual(c.veredito, 'pronto');
  }
  for (const f of [
    { nome: 'mcp:night/email_enviar', alvo: '{}' },
    { nome: 'mcp:night/whatsapp_avisar', alvo: '{"voz":true}' },
    { nome: 'mcp__night__app_usar', alvo: '{"ferramenta":"send_message"}' },
    { nome: 'mcp:night/chrome', alvo: '{"acao":"clicar","efeito":"enviar"}' },
  ]) {
    e.transcricao.ferramentas = [f];
    assert.equal((await conferir(e, juiz)).veredito, 'pronto', f.nome);
  }
  e.transcricao.resultado += ' Publiquei a campanha.';
  e.transcricao.ferramentas = [{ nome: 'mcp:night/email_enviar', alvo: '{}' }];
  assert.equal((await conferir(e, juiz)).semProva, true);
});

test('o clique confirmado em Enviar comprova envio, o clique em Abrir não', () => {
  const e = entrega('chefe', 'Envie', 'Recado.', 'Enviei a mensagem.');
  for (const item of [1, 2]) {
    e.transcricao.ferramentas = lerJsonCodex([
      { tool: 'navegador_ver', result: { content: [{ text: 'O que dá para usar:\n[1] botão: Abrir\n[2] botão: Enviar\n\nTexto da página' }] } },
      { tool: 'navegador_clicar', arguments: { item }, status: 'completed' },
    ].map(dados => JSON.stringify({ type: 'item.completed', item: { type: 'mcp_tool_call', server: 'night', ...dados } })).join('\n')).ferramentas;
    assert.equal(conferirPorRegras(e).semProva, item !== 2);
  }
});

test('teste que falhou e foi relatado também é uma entrega válida', () => {
  const e = entrega('chefe', 'Rode os testes e relate', 'Rodei os testes. Um falhou.', 'Um teste falhou.');
  e.transcricao.ferramentas = [{ nome: 'comando', alvo: 'npm test', erro: true, codigo: 1 }];
  assert.equal(conferirPorRegras(e).veredito, 'pronto');
});

test('o nome da operação não se perde quando o corpo do envio ultrapassa o corte de 300 letras', () => {
  const e = entrega('chefe', 'Envie', 'Recado.', 'Enviei a mensagem.');
  const item = { type: 'mcp_tool_call', server: 'night', tool: 'app_usar', status: 'completed',
    arguments: { app: 'correio', ferramenta: 'send_email', argumentos: { corpo: 'x'.repeat(500) } } };
  e.transcricao.ferramentas = lerJsonCodex(JSON.stringify({ type: 'item.completed', item })).ferramentas;
  assert.equal(conferirPorRegras(e).semProva, false);
});

test('sem juiz, só o anúncio produzido exige verificar-marketing. Skill ausente não é cobrada', () => {
  for (const nome of ['anuncios.json', 'script.ts', 'curso/briefing.md']) {
    const e = entrega('marketing', 'Prepare a entrega', 'O material está dividido em três seções.', nome, nome);
    const c = conferirPorRegras(e);
    assert.equal(c.veredito, nome === 'anuncios.json' ? 'continuar' : 'pronto');
    assert.equal(c.skillIgnorada, null);
    assert.ok(!c.falta.some(f => f.includes('SKILL.md')));
    if (nome === 'anuncios.json') assert.ok(c.falta.some(f => f.includes('verificar-marketing')));
  }
});

test('juiz pode devolver uma resposta longa incompleta', async () => {
  const e = entrega('marketing', 'Escreva três ganchos', '1. Uma panela só.\n2. Cozinhe em dez minutos.', 'Dois ganchos acima.');
  const c = await conferir(e, { id: 'teste', motor: 'claude', perguntar: async () => '{"veredito":"continuar","falta":["Falta o terceiro gancho"]}' });
  assert.deepEqual(c.falta, ['Falta o terceiro gancho']);
});

test('texto que volta a quem pediu dispensa o segundo juiz, trabalho no computador não', async () => {
  let vezes = 0;
  const juiz = { id: 'juiz', motor: 'claude' as const, perguntar: async () => { vezes++; return '{"veredito":"pronto"}'; } };
  const texto = () => ({ ...entrega('marketing', 'Escreva duas chamadas', '1. Abra um livro com ela hoje.\n2. Qual será a próxima história?', 'Duas chamadas.'), voltaAQuemPediu: true });
  assert.equal((await conferir(texto(), juiz)).veredito, 'pronto');
  assert.equal(vezes, 0);
  await conferir({ ...texto(), voltaAQuemPediu: false }, juiz);
  assert.equal(vezes, 1);
  const usou = texto();
  usou.transcricao.ferramentas = [{ nome: 'comando', alvo: 'node gerar.mjs', codigo: 0 }];
  await conferir(usou, juiz);
  assert.equal(vezes, 2);
  // O trabalho pode ter sido feito na volta anterior.
  await conferir({ ...texto(), anteriores: usou.transcricao.ferramentas }, juiz);
  assert.equal(vezes, 3);
});

test('a lista de ferramentas já traz os campos, em linhas que o prompt não corta', () => {
  const campo = { type: 'string' };
  const lista = Array.from({ length: 40 }, (_, i) => ({ name: 'ferramenta_' + i, inputSchema: { type: 'object', properties: { texto: campo, limite: campo }, required: ['texto'] } }));
  const linhas = camposDas([...lista, { name: 'sem_campos' }]);
  assert.ok(linhas[0]!.startsWith('Campos: ferramenta_0(texto, limite?) '));
  assert.ok(linhas.every(l => l.length < 300));
  assert.equal(linhas.join(' ').match(/ferramenta_\d+\(texto, limite\?\)/g)!.length, 40);
  assert.ok(linhas.at(-1)!.endsWith('sem_campos()'));
});
