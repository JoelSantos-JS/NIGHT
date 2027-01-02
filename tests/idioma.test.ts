import assert from 'node:assert/strict';
import { PERGUNTAS } from '../src/garimpo/nota.ts';
import { readdirSync, readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import { VozAoVivo, type VozAoVivoDeps } from '../src/app/voz-ao-vivo.ts';
import { comONome, definirDono, definirIdioma, noIdioma } from '../src/core/dono.ts';
import { TRILHAS } from '../src/casa/comeco.ts';
import { recuperacao } from '../src/app/saude.ts';

const PASTA = new URL('../src/app/tela/', import.meta.url);
after(() => definirIdioma('pt'));

test('a lista em inglês: nada vazio, nada repetido do português que mudou, partes no lugar', async () => {
  const g = globalThis as any; g.localStorage = { getItem: () => 'en' }; g.document = { documentElement: {} };
  // @ts-expect-error a tela é JS puro
  const { traduzir } = await import('../src/app/tela/idioma.js');
  // @ts-expect-error a tela é JS puro
  const { FRASES, MODELOS } = await import('../src/app/tela/en.js') as { FRASES: Record<string, string>; MODELOS: [string, string][] };
  // O import já teria sobrescrito uma chave repetida. Confira também o arquivo original.
  const chaves = [...readFileSync(new URL('en.js', PASTA), 'utf8').matchAll(/^  \[?("(?:[^"\\]|\\.)*")[:,]/gm)].map(m => JSON.parse(m[1]!));
  assert.equal(chaves.length, Object.keys(FRASES).length + MODELOS.length);
  assert.equal(new Set(chaves).size, chaves.length);
  const antes = process.env.NIGHT_QUEDA;
  const avisos = [];
  try {
    for (const queda of ['1', 'ligacao']) {
      process.env.NIGHT_QUEDA = queda;
      avisos.push(recuperacao(0, 0, 0, 0, true), recuperacao(0, 0, 0, 0, false));
    }
  } finally { if (antes === undefined) delete process.env.NIGHT_QUEDA; else process.env.NIGHT_QUEDA = antes; }
  const fontes = readdirSync(PASTA).filter((n) => n.endsWith('.js') && n !== 'en.js').map((n) => readFileSync(new URL(n, PASTA), 'utf8')).join('\n') + readFileSync(new URL('../src/casa/comeco.ts', import.meta.url), 'utf8')
    + readFileSync(new URL('../bootstrap.ts', PASTA), 'utf8') + readFileSync(new URL('../sempre-aberto.mjs', PASTA), 'utf8') + avisos.join('\n')
    + readFileSync(new URL('../desktop/main.mjs', import.meta.url), 'utf8')
    + ['desktop/lib/apontar.mjs', 'desktop/telas/recorte.js', 'src/casa/recorte.ts'].map(n => readFileSync(new URL('../' + n, import.meta.url), 'utf8')).join('\n')
    + ['bots/avaliar.ts', 'fabrica/fila.ts', 'fabrica/trabalhador.ts', 'fabrica/elenco.ts', 'fabrica/garimpo.ts', 'fabrica/agenda.ts', 'casa/aprovacoes.ts', 'bots/regras-do-dono.ts', 'casa/store.ts', 'casa/chrome.ts', 'casa/guarda.ts', 'casa/comprovantes.ts', 'app/iniciar-com-windows.ts', 'app/server.ts', 'casa/habilidades.ts', 'bots/principios.ts', 'bots/metas.ts', 'bots/decisoes.ts', 'casa/principios.ts', 'bots/avanco.ts', 'bots/capacidade.ts', 'bots/rotinas.ts', 'bots/scripts-rotina.ts', 'bots/coleta-rotina.ts', 'app/saude.ts', 'casa/navegador.ts', 'casa/vigias.ts', 'aprendizado/navegador.ts', 'bots/runner.ts', 'garimpo/garimpo.ts', 'garimpo/acervo.ts', 'garimpo/fundo.ts', 'garimpo/nota.ts', 'garimpo/rubrica.ts', 'garimpo/ler.ts', 'garimpo/fora.ts', 'app/voz-ao-vivo.ts', 'transcricao/visao.ts', 'casa/http.ts', 'casa/whatsapp.ts', 'casa/casa.ts', 'bots/orquestra.ts', 'casa/conversas.ts', 'casa/tela-ao-vivo.ts', 'casa/som-ao-vivo.ts', '../services/speech/night_speech/som_do_pc.py', 'casa/porta-de-ferramentas.ts', 'casa/conectores.ts', 'casa/celular.ts', 'casa/oauth-mcp.ts', 'agents/consumo.ts'].map((n) => readFileSync(new URL(`../src/${n}`, import.meta.url), 'utf8')).join('\n') + PERGUNTAS.flatMap((q) => q.opcoes.map(([, n, d]) => `${n}: ${d}`)).join('\n');
  const fontesClientes = readFileSync(new URL('../src/casa/clientes.ts', import.meta.url), 'utf8');
  for (const [pt, en] of Object.entries(FRASES)) { assert.ok(en.trim(), pt); assert.ok(fontes.includes(pt.replace(/'/g, "\\'")) || fontes.includes(pt) || fontesClientes.includes(pt), `não existe mais na tela: ${pt}`); }
  assert.equal(traduzir('3 passos · 2 casos repetidos'), '3 steps · 2 cases replayed');
  assert.equal(traduzir('2 paradas antes de pagar · 8 pedidos bloqueados'), '2 stops before payment · 8 requests blocked');
  for (const [pt, en] of MODELOS) assert.equal(pt.split('¤').length, en.split(/¤|‹s?›/).length, pt);
  for (const t of TRILHAS) for (const x of [t.titulo, t.explica, ...t.perguntas.map((p) => p.rotulo), ...t.passos.flatMap((p) => [p.titulo, p.explica])]) assert.ok(Object.hasOwn(FRASES, x), x);
  assert.equal(traduzir('Discussão salva na versão 2. Ideias conferidas: I1, I3.'), 'Discussion saved in version 2. Verified ideas: I1, I3.');
  assert.equal(traduzir('0 aberturas em 21 rodadas desde 05/12'), '0 opens in 21 runs since 05/12');
  assert.equal(traduzir('Empate com e sem · 1/2 · 10:40'), 'Tied with and without · 1/2 · 10:40');
  assert.equal(traduzir('Conta da voz'), 'Voice account');
  assert.equal(traduzir('Continuar escrevendo'), 'Continue by text');
  assert.equal(traduzir('Voz em 95%. Renova às 08:05.'), 'Voice at 95%. Resets at 08:05.');
  assert.match(traduzir('A voz da sua conta acabou por agora. Volta às 08:05.'), /resets at 08:05/);
  assert.equal(traduzir('Tempo estimado de ligação · 39 min'), 'Estimated call time left · 39 min');
  assert.equal(traduzir('Retomar agora'), 'Resume now');
  assert.equal(traduzir('Voz: não consegui reconectar em 2 minutos'), 'Voice: unable to reconnect within 2 minutes');
  assert.equal(traduzir('Usar a reserva nesta tarefa'), 'Use the reserve for this task');
  assert.equal(traduzir('As duas IAs estão no limite. Codex volta em 01/01 12:30 e Claude em 02/01 15:00.'),
    'Both AIs have reached their limits. Codex resets on 01/01 12:30 and Claude on 02/01 15:00.');
  assert.equal(traduzir('Perfil devolvido.'), 'Browser profile returned.');
  assert.equal(traduzir('Não leu: Bot pausado.'), 'Could not read: Bot paused.');
  assert.equal(traduzir('Modelar ideia'), 'Model idea');
  assert.equal(traduzir('Procurar nas ofertas lidas'), 'Search saved offers');
  assert.equal(traduzir('Transformar em web app'), 'Turn into a web app');
  assert.equal(traduzir('Essa oferta não está mais no garimpo.'), 'This offer is no longer in the offer finder.');
  assert.equal(traduzir('O garimpo fechou.'), 'The offer finder closed.');
  assert.equal(traduzir('Alteração salva. Falhou a cópia para a versão anterior.'), 'Change saved. The backup for the previous version failed.');
  assert.match(traduzir('O DarkLune parou após 4 tentativas de reinício. Confira o registro servidor.log na pasta de dados antes de abrir de novo.'), /4 restart attempts/);
  assert.equal(traduzir('Dados incompletos no garimpo.'), 'The offer finder data is incomplete.');
  assert.equal(traduzir('pedido inválido'), 'invalid request');
  assert.equal(traduzir('Anterior'), 'Previous');
  assert.equal(traduzir('Menor preço'), 'Lowest price');
  assert.equal(traduzir('Preço/mês'), 'Price/month');
  assert.equal(traduzir('pelo menos 3 anúncios ativos'), 'at least 3 active ads');
  assert.equal(traduzir('1 anunciante no nicho'), '1 advertiser in the niche');
  assert.equal(traduzir('€ 15,90/mês'), '€ 15,90/month');
  assert.equal(traduzir('Fechei e quero devolver'), 'I closed the window. Give control back');
  assert.equal(traduzir('Entrar no YouTube'), 'Sign in to YouTube');
  assert.equal(traduzir('Entre no YouTube na janela do computador. Feche todas as janelas desse perfil antes de devolver.'),
    'Sign in to YouTube on your computer. Close all windows for this profile before giving control back.');
  assert.equal(traduzir('Passo 2 de 6'), 'Step 2 of 6'); assert.equal(traduzir('3 passos'), '3 steps'); assert.equal(traduzir('1 passo'), '1 step'); assert.equal(traduzir('2 coisas precisam de você'), '2 things need you'); assert.equal(traduzir('Bom dia, Maria'), 'Good morning, Maria');
  assert.equal(traduzir('Fala do cliente'), 'Fala do cliente'); assert.equal(traduzir('x'.repeat(700)), 'x'.repeat(700));
});
test('o bot escreve em inglês, e as palavras que o programa lê ficam', () => {
  assert.equal(noIdioma('a'), 'a'); definirIdioma('en'); assert.match(noIdioma('a'), /em inglês[\s\S]*Status/); definirIdioma('pt'); assert.equal(noIdioma('a'), 'a');
  // Quem usa com outro nome é chamado por ele, sem depender do que o Codex lê na pasta dele.
  definirDono('Ana'); assert.match(noIdioma('a'), /se chama Ana/); assert.equal(noIdioma('a', false), 'a'); definirDono('Joel'); assert.equal(noIdioma('a'), 'a'); definirDono('');
});
test('o nome entra uma vez só, com a preposição certa', () => {
  assert.equal(comONome('O Joel pediu ao Joel, do Joel, no Joel e pelo Joel. Joel, oi. joel.', 'Ana'), 'Ana pediu a Ana, de Ana, em Ana e por Ana. Ana, oi. joel.');
  const uma = comONome('Pergunte ao Joel. Joel decide.', 'Joel Silva');
  assert.equal(uma, 'Pergunte a Joel Silva. Joel Silva decide.');
  assert.equal(comONome(uma, 'Joel Silva'), uma);
});
test('a voz não repete o sobrenome de quem tem Joel no nome', () => {
  definirDono('Joel Silva');
  const voz = new VozAoVivo({} as VozAoVivoDeps) as unknown as { regra(o: { regra?: string }): string };
  const regra = voz.regra({ regra: 'Responda ao Joel.' });
  definirDono('');
  assert.match(regra, /Responda a Joel Silva\./);
  assert.match(regra, /se chama Joel Silva\./);
  assert.doesNotMatch(regra, /Silva Silva/);
});
