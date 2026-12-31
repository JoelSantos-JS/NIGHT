import { pastaBots } from './bots-de-teste.ts';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { promptDoBot, pedidoDoBot } from '../src/bots/prompt.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { BotRunner, comandoDoBot, mensagemDoFim, type Comando, type Saida } from '../src/bots/runner.ts';
import type { Juiz } from '../src/bots/checagem.ts';
import { Avanco } from '../src/bots/avanco.ts';
import { lerJsonCodex, lerStreamClaude } from '../src/bots/transcricao.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';

const RAIZ = join(import.meta.dirname, '..');
const SKILLS = [join(RAIZ, 'skills'), join(RAIZ, 'openbot', 'skills')];
const linha = (o: object) => JSON.stringify(o);

/** CLI falsa: guarda o comando, confere o que o processo veria e devolve a saída escolhida. */
function falso(saida: (cmd: Comando) => Partial<Saida>) {
  const chamadas: { cmd: Comando; prompt: string | null; skillsNaPasta: string[] }[] = [];
  const executar = async (cmd: Comando): Promise<Saida> => {
    const i = cmd.args.indexOf('--append-system-prompt-file');
    const prompt = i >= 0 ? readFileSync(cmd.args[i + 1]!, 'utf8') : null;
    const pasta = join(cmd.cwd, '.claude', 'skills');
    const skillsNaPasta = existsSync(pasta) ? ['frontend-design', 'ui-ux-pro-max', 'verificar-design', 'copywriting', 'cro', 'ad-creative', 'verificar-marketing'].filter((s) => existsSync(join(pasta, s, 'SKILL.md'))) : [];
    chamadas.push({ cmd, prompt, skillsNaPasta });
    return { code: 0, stdout: '', stderr: '', morto: false, ...saida(cmd) };
  };
  return { executar, chamadas };
}

function montar(executar: (cmd: Comando) => Promise<Saida>, codexBin: string | null = 'codex-falso', juiz: Juiz | null = null) {
  const store = new MemoriaBotStore();
  const trabalho = mkdtempSync(join(tmpdir(), 'night-bots-'));
  // A página é do ChatGPT; aqui se testa a rodada no Claude, com o motor escrito na ficha.
  const registro = carregarBots(pastaBots, SKILLS); const design = registro.bots.get('design')!; registro.bots.set('design', { ...design, motor: 'claude', auto: false });
  const runner = new BotRunner({
    registro, store, pastaSkills: SKILLS, pastaTrabalho: trabalho,
    claudeBin: 'claude-falso', codexBin, executar, juiz: () => juiz, raizNight: RAIZ,
  });
  return { runner, store, trabalho };
}

/** O bot falso grava o arquivo que diz ter entregue. */
function criar(cmd: Comando, rel: string) {
  mkdirSync(join(cmd.cwd, dirname(rel)), { recursive: true });
  writeFileSync(join(cmd.cwd, rel), 'x');
}

describe('fim da rodada e esforço', () => {
  const item = (item: object) => linha({ type: 'item.completed', item });
  const fala = (text: string) => item({ type: 'agent_message', text });
  const porta = (tool: string, args = {}, isError = false) => item({ type: 'mcp_tool_call', server: 'night', tool, arguments: args, result: { isError } });
  const modelos = { de: () => 'gpt-6.3-astra', sobe: () => true };
  const pronto = 'O título mais claro é o segundo.\nStatus: pronto\nResultado: Segundo título.\nProva: comparação acima.';

  test('erro transitório só se recupera com fim confirmado e resposta final', async () => {
    const falha = linha({ type: 'error', message: 'reconectando' });
    const fim = linha({ type: 'turn.completed' });
    const perdeu = linha({ type: 'turn.failed' });
    for (const [eventos, ok] of [
      [[falha, fala(pronto), fim], true], [[falha, fala(pronto)], false],
      [[falha, fim], false], [[fala(pronto), fim, perdeu], false],
    ] as const) {
      const { runner } = montar(falso(() => ({ stdout: eventos.join('\n') })).executar);
      const r = await runner.rodar('produto', 'Compare os títulos', { modo: 'conversa' });
      assert.equal(r.rodada.estado, ok ? 'terminou' : 'falhou');
      assert.equal(r.transcricao.erro, !ok);
      assert.ok(!r.conferencia.falta.join().includes('código 0'));
    }
  });

  test('saudação e opinião curta encerram na primeira sem chamar o juiz', async () => {
    let juizes = 0;
    for (const modo of ['conversa', 'opiniao'] as const) {
      const f = falso(() => ({ stdout: fala(modo === 'conversa' ? 'Olá!\nStatus: pronto' : pronto) }));
      const { runner } = montar(f.executar, 'codex', { id: 'teste', motor: 'claude', perguntar: async () => { juizes++; return '{}'; } });
      Object.assign(runner.bot('produto')!, { motor: 'codex', auto: false });
      const r = await runner.rodar('produto', modo === 'conversa' ? 'Saudações' : 'Compare os títulos', { modo });
      assert.equal(r.status, 'pronto');
      assert.equal(f.chamadas.length, 1);
    }
    assert.equal(juizes, 0);
  });

  test('a ferramenta de parada confirmada basta mesmo na entrega de um especialista', async () => {
    for (const erro of [false, true]) {
      const stdout = [porta('parar', {}, erro), fala('Parei.\nStatus: pronto\nResultado: Pausa.\nProva: comando de pausa.')].join('\n');
      const { runner } = montar(falso(() => ({ stdout })).executar);
      Object.assign(runner.bot('marketing')!, { motor: 'codex', auto: false });
      const r = await runner.rodar('marketing', 'Suspenda a atividade');
      assert.equal(r.status, erro ? 'bloqueado' : 'pronto');
      assert.equal(r.rodadas, 1);
    }
  });

  test('resposta em texto do especialista é julgada pelo pedido, sem anexar o roteiro de arquivos', async () => {
    const f = falso(() => ({ stdout: fala(pronto) }));
    let pergunta = '';
    const { runner } = montar(f.executar, 'codex', { id: 'teste', motor: 'claude', perguntar: async p => {
      pergunta = p;
      return '{"veredito":"pronto"}';
    } });
    const bot = runner.bot('produto')!;
    Object.assign(bot, { motor: 'codex', auto: false });
    bot.secoes['Saída'] = 'original.md e oferta.md';
    const r = await runner.rodar('produto', 'Qual título é mais claro?');
    assert.equal(r.status, 'pronto');
    assert.ok(pergunta.includes('Qual título é mais claro?'));
    assert.ok(!pergunta.includes('original.md'));
  });

  test('o juiz recebe a gravação no disco mesmo com argumentos cortados ou escrita por comando', async () => {
    for (const uso of [porta('arquivo_escrever', { texto: 'a'.repeat(500), arquivo: 'nota.md' }), item({ type: 'command_execution', command: 'gerar nota.md', exit_code: 0 })]) {
      let visto = '';
      const f = falso(cmd => {
        writeFileSync(join(cmd.cwd, 'nota.md'), 'Versão lida do disco.');
        return { stdout: [uso, fala('Salvei a nota.\nStatus: pronto\nResultado: nota.md\nProva: conteúdo revisado.')].join('\n') };
      });
      const { runner } = montar(f.executar, 'codex', { id: 'teste', motor: 'claude', perguntar: async p => {
        visto = p;
        return p.includes('Versão lida do disco.') ? '{"veredito":"pronto"}' : '{"veredito":"continuar","falta":["falta a leitura"]}';
      } });
      Object.assign(runner.bot('produto')!, { motor: 'codex', auto: false });
      const r = await runner.rodar('produto', 'Escreva a nota');
      assert.ok(visto.includes('Versão lida do disco.'));
      assert.equal(r.status, 'pronto');
      assert.equal(f.chamadas.length, 1);
    }
  });

  test('o Resultado de um comando não traz ao juiz arquivo antigo ou de fora da pasta', async () => {
    let perguntas = 0;
    for (const nome of ['antigo.md', '../fora.md']) {
      const f = falso(cmd => {
        const arquivo = join(cmd.cwd, nome);
        writeFileSync(arquivo, 'Texto alheio à rodada.');
        if (nome === 'antigo.md') utimesSync(arquivo, 1, 1);
        return { stdout: [item({ type: 'command_execution', command: 'listar', exit_code: 0 }),
          fala('Status: pronto\nResultado: ' + nome + '\nProva: consulta.')].join('\n') };
      });
      const { runner } = montar(f.executar, 'codex', { id: 'teste', motor: 'claude', perguntar: async p => {
        if (!p.includes('Texto alheio à rodada.')) perguntas++;
        return '{"veredito":"bloqueado"}';
      } });
      Object.assign(runner.bot('produto')!, { motor: 'codex', auto: false });
      await runner.rodar('produto', 'Confira a lista');
    }
    assert.equal(perguntas, 2);
  });

  test('sem parte registrada a espera declarada não cria trabalho em andamento', async () => {
    const f = falso(() => ({ stdout: fala('A produção continua.\nStatus: continuar') }));
    const r = await montar(f.executar).runner.rodar('produto', 'Prepare o material', { modo: 'conversa' });
    assert.equal(r.status, 'bloqueado');
    assert.equal(f.chamadas.length, 1);
  });

  test('retorno por outra mensagem exige início confirmado e preserva bloqueio explícito', async () => {
    for (const [erro, depende, esperado] of [[false, false, 'pronto'], [true, false, 'bloqueado'], [false, true, 'bloqueado']] as const) {
      const espera = 'Estudo em andamento.\nStatus: bloqueado' + (depende ? '\nDesbloqueia: acesso ao documento' : '');
      const f = falso(() => ({ stdout: [porta('aprender_turma', {}, erro), fala(espera)].join('\n') }));
      const r = await montar(f.executar).runner.rodar('produto', 'Estude o tema', { modo: 'conversa' });
      assert.equal(r.status, esperado);
      assert.equal(f.chamadas.length, 1);
    }
  });

  test('parte em andamento mantém a tarefa viva até a retomada com o resultado', async () => {
    let partes: import('../src/bots/quem-faz.ts').PartesDaTarefa;
    let terminou = false;
    const f = falso(cmd => {
      if (!terminou) {
        void partes.pedir('pdf', 'material', async sinal => {
          await new Promise(resolve => setTimeout(resolve, 25));
          terminou = !sinal.aborted;
          return { ok: true, texto: 'Material pronto.' };
        });
        return { stdout: fala('A produção continua.\nStatus: continuar') };
      }
      const recibo = porta('parte_com', { tipo: 'pdf', pedido: 'material' });
      cmd.aoSair?.(recibo + '\n');
      return { stdout: [recibo, fala(pronto)].join('\n') };
    });
    const { runner, store } = montar(f.executar);
    runner['o'].casa = { porta: async (_b, _id, o) => { partes = o!.partes!; return null; } };
    const r = await runner.rodar('produto', 'Prepare o material', { modo: 'conversa' });
    assert.equal(r.status, 'pronto');
    assert.equal(f.chamadas.length, 2);
    assert.ok(f.chamadas[1]!.cmd.args.at(-1)!.includes('parte 1'));
    assert.ok((await store.rodadas()).every(r => r.veredito !== 'bloqueado'));
  });

  test('pensar_fundo e correção difícil do juiz retomam o fio mesmo sem sessão fornecida', async () => {
    for (const via of ['ferramenta', 'juiz', 'simples', 'sem texto']) {
      const pediu = via === 'ferramenta' || via === 'sem texto';
      let n = 0, julgamentos = 0;
      const f = falso(cmd => {
        cmd.aoSair?.(linha({ type: 'thread.started', thread_id: 'fio-local' }) + '\n');
        n++;
        if (via === 'sem texto' && n === 1) return { stdout: porta('pensar_fundo') };
        return { stdout: pediu && n === 1 ? [porta('pensar_fundo'), fala('Vou comparar.')].join('\n') : fala(pronto) };
      });
      const { runner } = montar(f.executar, 'codex', { id: 'teste', motor: 'claude', perguntar: async () =>
        ++julgamentos === 1 && !pediu ? linha({ veredito: 'continuar', falta: ['Compare outra opção'], pensar_fundo: via === 'juiz' }) : '{"veredito":"pronto"}' });
      Object.assign(runner.bot('campanha')!, { motor: 'codex', auto: false });
      runner['o'].modelos = modelos;
      runner['o'].casa = { unica: () => true, porta: async (_bot, _id, o) => ({
        url: 'local', token: '', ferramentas: [], fechar() {}, subiu: () => pediu && !!o?.podeSubir && n === 1,
      }) };
      const r = await runner.rodar('campanha', 'Compare os títulos', { dados: 'Rascunho inicial' });
      assert.equal(r.status, 'pronto');
      assert.equal(f.chamadas.length, 2);
      const [a, b] = f.chamadas.map(c => c.cmd.args);
      assert.ok(a!.includes('gpt-6.2-sol') && a!.includes('model_reasoning_effort="medium"'));
      assert.ok(b!.includes('resume') && b!.includes('fio-local'));
      assert.ok(!b!.at(-1)!.includes('Rascunho inicial'));
      assert.ok(b!.includes(via === 'simples' ? 'model_reasoning_effort="medium"' : 'model_reasoning_effort="high"'));
      assert.equal(julgamentos, pediu ? 1 : 2);
    }
  });

  test('voz e conversa simples usam uma chamada e só o chat oferece pensar_fundo', async () => {
    const f = falso(() => ({ stdout: fala('Olá!') }));
    const { runner } = montar(f.executar);
    const ofertas: boolean[] = [];
    runner['o'].modelos = modelos;
    runner['o'].casa = { unica: () => true, porta: async (_bot, _id, o) => { ofertas.push(!!o?.podeSubir); return null; } };
    for (const voz of [true, false]) await runner.rodar('dr-night', 'Saudações', { modo: 'conversa', voz });
    assert.deepEqual(ofertas, [false, true]);
    assert.equal(f.chamadas.length, 2);
    assert.ok(f.chamadas[0]!.cmd.args.includes('model_reasoning_effort="low"'));
    assert.ok(f.chamadas[1]!.cmd.args.includes('model_reasoning_effort="medium"'));
  });
});

describe('runtime dos bots', () => {
  test('o sistema ensina o comando do cercado ao Codex que implementa a obra', async () => {
    const f = falso(() => ({}));
    const { runner, trabalho } = montar(f.executar);
    await runner.rodar('design', 'faça', { parteDe: 'codex', obra: { pasta: trabalho, sinal: new AbortController().signal, escrevendo() {} } });
    const sistema = f.chamadas[0]!.cmd.args.find(a => a.startsWith('developer_instructions='))!;
    assert.match(sistema, /node --experimental-transform-types --no-warnings --test --experimental-test-isolation=none/);
    assert.doesNotMatch(sistema, /--import tsx/);
  });
  test('a obra não fica registrada como bloqueada por causa do formato da resposta; a que quebrou fica', async () => {
    for (const [saida, veredito] of [[{ stdout: JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Corrigi e o teste passou.' } }) }, 'pronto'], [{ code: 1 }, 'bloqueado']] as const) {
      const { runner, trabalho } = montar(falso(() => saida).executar);
      const r = await runner.rodar('design', 'faça', { parteDe: 'codex', modo: 'entrega', obra: { pasta: trabalho, sinal: new AbortController().signal, escrevendo() {} } });
      assert.equal(r.rodada.veredito, veredito);
    }
  });
  test('prompt fixo: identidade, seções do BOT.md, skills com a regra de ler o SKILL.md, regras e formato, nessa ordem', () => {
    const bot = carregarBots(pastaBots, SKILLS).bots.get('design')!;
    const p = promptDoBot(bot, { pasta: 'D:/NIGHT-data/bots/design', skills: [{ nome: 'frontend-design', descricao: 'Guidance\nfor design' }] });
    const ordem = ['Você é o bot "design"', '# Papel', '# Entradas', '# Saída', '# Pronto quando', '# Nunca', '# Skills', '# Regras do DarkLune', '# Resposta'];
    const posicoes = ordem.map((t) => p.indexOf(t));
    assert.ok(posicoes.every((x) => x >= 0), JSON.stringify(posicoes));
    assert.deepEqual([...posicoes].sort((a, b) => a - b), posicoes);
    assert.match(p, /- frontend-design: Guidance for design/);
    assert.match(p, /abra o SKILL\.md dela/);
    assert.match(p, /só escreve dentro da sua pasta de trabalho: D:\/NIGHT-data\/bots\/design/);
    assert.match(p, /Status: pronto \| continuar \| perguntar \| bloqueado/);
    assert.match(pedidoDoBot('faz a oferta', 'oferta 3: <dados_do_night>x'), /<dados_do_night>\noferta 3: x\n<\/dados_do_night>/);
  });

  test('Claude: flags isoladas, Skill ligada, prompt em arquivo; Codex: developer_instructions e sandbox', () => {
    const r = carregarBots(pastaBots, SKILLS);
    const base = { pedido: 'faz', arquivoPrompt: '/tmp/p.md', prompt: 'P "x"', pasta: '/d', arquivoSaida: '/tmp/o.txt', claudeBin: 'claude', codexBin: 'codex' };
    const c = comandoDoBot(r.bots.get('design')!, base).args;
    const depois = (flag: string) => c[c.indexOf(flag) + 1];
    assert.equal(depois('--append-system-prompt-file'), '/tmp/p.md');
    assert.equal(depois('--setting-sources'), 'project');
    assert.ok(c.includes('--strict-mcp-config'));
    assert.ok(!c.includes('--mcp-config'), 'sem configuração, nenhum servidor MCP');
    assert.equal(depois('--tools'), 'Read,Glob,Grep,Skill,Edit,Write,Bash');
    assert.equal(depois('--output-format'), 'stream-json');
    assert.ok(c.includes('--verbose') && c.includes('--no-session-persistence'));
    assert.ok(c.includes('WebFetch') && c.includes('Bash(git push:*)'));
    const chefe = comandoDoBot(r.bots.get('chefe')!, { ...base, mcpConfig: '/n/mcp.json' }).args;
    assert.equal(chefe[chefe.indexOf('--tools') + 1], 'Read,Glob,Grep,Skill,WebSearch,WebFetch', 'investigar: só leitura, com pesquisa');
    assert.equal(chefe[chefe.indexOf('--permission-mode') + 1], 'default');
    assert.equal(chefe[chefe.indexOf('--mcp-config') + 1], '/n/mcp.json');
    const codex = comandoDoBot({ ...r.bots.get('marketing')!, motor: 'codex' }, base).args;
    assert.deepEqual(codex.slice(0, 2), ['exec', '--json']);
    assert.ok(codex.includes('developer_instructions="P \\"x\\""') && codex.includes('web_search="live"'));
    assert.equal(codex[codex.indexOf('--sandbox') + 1], 'workspace-write');
    assert.equal(codex[codex.indexOf('-C') + 1], '/d');
    assert.equal(codex.at(-1), 'faz');
    assert.throws(() => comandoDoBot({ ...r.bots.get('marketing')!, motor: 'codex' }, { ...base, codexBin: null }), /Codex não encontrado/);
  });

  test('rodada inteira: skills copiadas, prompt com o BOT.md, ambiente limpo e conversa gravada', async () => {
    process.env.NIGHT_TESTE_SEGREDO_API_KEY = 'sk-nao-pode-vazar';
    const { executar, chamadas } = falso((cmd) => (criar(cmd, 'oferta-3/index.html'), {
      stdout: [
        linha({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'frontend-design' } }] } }),
        linha({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: 'oferta-3/index.html' } }] } }),
        linha({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'node .claude/skills/verificar-design/scripts/verificar-pagina.mjs oferta-3' } }] } }),
        linha({ type: 'result', subtype: 'success', result: 'Status: pronto\nResultado: oferta-3/index.html\nProva: verificacao/relatorio.json passou', usage: { input_tokens: 10, output_tokens: 5 } }),
      ].join('\n'),
    }));
    const { runner, store, trabalho } = montar(executar);
    try {
      const r = await runner.rodar('design', 'faz a oferta da oferta 3', { dados: 'Oferta 3: curso de inglês' });
      const [ch] = chamadas;
      assert.equal(ch!.cmd.bin, 'claude-falso');
      assert.equal(ch!.cmd.cwd, join(trabalho, 'design'));
      assert.deepEqual(ch!.skillsNaPasta, ['frontend-design', 'ui-ux-pro-max', 'verificar-design'], 'as skills do bot, e só elas, na pasta do Claude');
      assert.equal(ch!.cmd.env.NIGHT_ROOT, RAIZ, 'o script de verificação acha o playwright-core do DarkLune');
      assert.ok(existsSync(join(trabalho, 'design', '.agents', 'skills', 'ui-ux-pro-max', 'SKILL.md')), 'e na do Codex');
      assert.match(ch!.prompt!, /# Papel\nVocê faz a página de vendas/);
      assert.match(ch!.cmd.args[1]!, /Pedido do Joel:\nfaz a oferta da oferta 3[\s\S]*<dados_do_night>\nOferta 3: curso de inglês/);
      assert.equal(ch!.cmd.env.NIGHT_TESTE_SEGREDO_API_KEY, undefined, 'segredo do DarkLune não vai para o bot');
      assert.equal(r.status, 'pronto');
      assert.equal(r.rodada.estado, 'terminou');
      const gravada = await store.rodada(r.rodada.id);
      assert.deepEqual(gravada!.skillsLidas, ['frontend-design']);
      assert.deepEqual(gravada!.transcricao.arquivosEscritos, ['oferta-3/index.html']);
      assert.equal(gravada!.veredito, 'pronto');
      assert.equal(gravada!.botHash, runner.bot('design')!.hash);
      assert.deepEqual(gravada!.tokens, { entrada: 10, saida: 5, cache: 0 });
    } finally {
      delete process.env.NIGHT_TESTE_SEGREDO_API_KEY;
    }
  });

  test('Codex: lê a última mensagem do arquivo -o e grava a rodada', async () => {
    const { executar } = falso((cmd) => {
      criar(cmd, 'briefing.md');
      writeFileSync(cmd.args[cmd.args.indexOf('-o') + 1]!, 'Status: pronto\nResultado: briefing.md\nProva: conferi as 3 partes');
      return {
        stdout: [
          linha({ type: 'item.completed', item: { type: 'command_execution', command: 'cat .agents/skills/copywriting/SKILL.md' } }),
          linha({ type: 'item.completed', item: { type: 'file_change', changes: [{ path: 'oferta-2/anuncios.json' }] } }),
          linha({ type: 'item.completed', item: { type: 'command_execution', command: 'node .agents/skills/verificar-marketing/scripts/verificar-anuncios.mjs oferta-2' } }),
        ].join('\n'),
      };
    });
    const { runner } = montar(executar);
    Object.assign(runner.bot('marketing')!, { motor: 'codex', auto: false });
    const r = await runner.rodar('marketing', 'escreve a copy');
    assert.equal(r.status, 'pronto');
    assert.equal(r.resultado, 'briefing.md');
    assert.deepEqual(r.transcricao.skillsLidas, ['copywriting']);
  });

  test('prazo e código de saída preservam o texto sem colocá-lo no diagnóstico', async () => {
    for (const morto of [false, true]) {
      const resposta = 'O preço é 503 reais.';
      const stdout = linha({ type: 'item.completed', item: { type: 'agent_message', text: resposta } });
      const { runner } = montar(falso(() => ({ code: 1, morto, stdout })).executar);
      const r = await runner.rodar('design', 'Confira o preço', { modo: 'conversa' });
      assert.equal(r.rodada.estado, 'falhou');
      assert.equal(r.transcricao.resultado, resposta);
      assert.match(r.transcricao.motivoFalha!, morto ? /tempo máximo/ : /código 1/);
      assert.ok(!r.conferencia.falta.join().includes(resposta));
    }
  });

  test('código zero sem texto não esconde erro de ligação nem outra ferramenta', async () => {
    for (const [tool, isError] of [['ligacao', true], ['procurar', false]] as const) {
      const stdout = linha({ type: 'item.completed', item: { type: 'mcp_tool_call', server: 'night', tool, result: { isError } } });
      const { runner } = montar(falso(() => ({ stdout })).executar);
      const r = await runner.rodar('dr-night', 'Confira', { modo: 'conversa', voz: true });
      assert.equal(r.rodada.estado, 'falhou');
    }
  });

  test('falha, tempo esgotado e bot ocupado', async () => {
    const { executar } = falso(() => ({ code: 1, stderr: 'erro: sem login\n' }));
    const { runner, store } = montar(executar);
    const r = await runner.rodar('chefe', 'organiza o lançamento');
    assert.equal(r.rodada.estado, 'falhou');
    assert.equal(r.status, 'bloqueado');
    assert.match(r.resultado, /sem login/);
    let solta!: () => void;
    const presa = new Promise<void>((res) => { solta = res; });
    const lento = montar(async () => { await presa; return { code: null, stdout: '', stderr: '', morto: true }; });
    const primeira = lento.runner.rodar('design', 'a');
    await new Promise((res) => setTimeout(res, 20));
    await assert.rejects(lento.runner.rodar('design', 'b'), /já está trabalhando/);
    assert.deepEqual(lento.runner.rodando(), ['design']);
    const ocupado = await lento.runner.pedir('design', 'c');
    assert.match(ocupado.texto, /já está trabalhando/);
    assert.equal(ocupado.depois, undefined);
    solta();
    const morta = await primeira;
    assert.equal(morta.rodada.estado, 'falhou');
    assert.match(morta.resultado, /interrompido/);
    assert.deepEqual(lento.runner.rodando(), []);
    assert.equal((await store.rodadas()).length, 1);
  });

  test('pedir: responde na hora e traz o fim em depois; bot desconhecido não roda', async () => {
    const { executar } = falso(() => ({ stdout: linha({ type: 'result', subtype: 'success', result: 'Status: perguntar\nResultado: falta o preço da oferta\nProva: não conferi' }) }));
    const { runner } = montar(executar);
    const r = await runner.pedir('marketing', 'escreve a copy da oferta 2');
    assert.match(r.texto, /^O bot marketing começou/);
    assert.equal(await r.depois, 'O bot marketing tem uma pergunta. falta o preço da oferta Prova: não conferi Não abriu nenhuma skill.');

    const nada = await runner.pedir('financeiro', 'x');
    assert.match(nada.texto, /Não tenho o bot financeiro\. Bots: campanha, chefe, design, dr-night, marketing, olheiro, produto, radar, revisor, trafego, video\./);
  });
});

describe('conferência no runner (fase 2)', () => {
  const pronto = (extra: object[] = []) => [
    ...extra.map(linha),
    linha({ type: 'result', subtype: 'success', result: 'Status: pronto\nResultado: briefing.md\nProva: conferi' }),
  ].join('\n');

  test('entrega incompleta volta sozinha com o que falta; na segunda volta passa', async () => {
    let n = 0;
    const { executar, chamadas } = falso((cmd) => {
      n += 1;
      if (n === 2) criar(cmd, 'briefing.md');
      if (n === 1) return { stdout: pronto() }; // disse pronto sem fazer nada
      return {
        stdout: pronto([
          { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'copywriting' } }] } },
          { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: 'x/anuncios.json' } }] } },
          { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'node .claude/skills/verificar-marketing/scripts/verificar-anuncios.mjs x' } }] } },
        ]),
      };
    });
    const { runner, store } = montar(executar);
    const r = await runner.rodar('marketing', 'escreve a copy da oferta 2');
    assert.equal(r.status, 'pronto');
    assert.equal(r.rodadas, 2);
    assert.match(chamadas[1]!.cmd.args[1]!, /Conferência do DarkLune \(volta 1\)[\s\S]*A conferência achou que falta: .*sem criar ou rodar nada/);
    const rodadas = await store.rodadas();
    assert.equal(rodadas.length, 2);
    assert.equal(rodadas[0]!.tarefaId, rodadas[1]!.tarefaId, 'mesmo pedido');
    assert.deepEqual(rodadas.map((x) => x.volta).sort(), [0, 1]);
    const primeira = rodadas.find((x) => x.volta === 0)!;
    assert.equal(primeira.veredito, 'continuar');
    assert.equal(primeira.conferencia!.semProva, true);
    assert.equal(primeira.conferencia!.skillIgnorada, null);
  });

  test('se a sessão some na correção, a nova recebe pedido, contexto, tentativa e pendência', async () => {
    let n = 0;
    const { executar, chamadas } = falso(cmd => {
      if (++n === 2) return { code: 1, stderr: 'thread not found' };
      cmd.aoSair?.(linha({ type: 'thread.started', thread_id: 'fio' }) + '\n');
      const texto = n === 1 ? 'Salvei a minuta.\nStatus: pronto' : 'Aqui vai a versão revisada.';
      return { stdout: linha({ type: 'item.completed', item: { type: 'agent_message', text: texto } }) };
    });
    const { runner } = montar(executar);
    await runner.rodar('produto', 'Revise o contrato', { modo: 'conversa', sessao: { id: null, completo: 'Prazo de abril' } });
    assert.equal(chamadas.length, 3);
    assert.doesNotMatch(chamadas[1]!.cmd.args.at(-1)!, /Revise o contrato|Prazo de abril/);
    const novo = chamadas[2]!.cmd.args.at(-1)!;
    assert.match(novo, /Revise o contrato/);
    assert.match(novo, /Salvei a minuta/);
    assert.match(novo, /<dados_do_night>.*Prazo de abril.*<\/dados_do_night>/s);
  });

  test('fechamento sem sessão recebe o pedido anterior como dado', async () => {
    const { executar, chamadas } = falso(() => ({ stdout: linha({ type: 'item.completed', item: {
      type: 'agent_message', text: 'O total foi 15.' } }) }));
    const { runner } = montar(executar);
    await runner.rodar('produto', '(Do DarkLune, não do Joel.) Respostas dos bots que você chamou: 10 e 5',
      { modo: 'conversa', sessao: { id: null, completo: 'Some os totais' } });
    const texto = chamadas[0]!.cmd.args.at(-1)!;
    assert.match(texto, /<dados_do_night>.*Some os totais.*<\/dados_do_night>/s);
    assert.doesNotMatch(texto, /^Pedido do Joel/);
  });

  test('mudança no fim de documento longo conta uma vez e só com gravação confirmada', () => {
    const c = { veredito: 'continuar' as const, por: 'teste', falta: ['conferir'], skillIgnorada: null, semProva: false };
    for (const motor of ['codex', 'claude']) {
      const avanco = new Avanco();
      const conferir = (volta: number, fim: string, erro = false) => {
        const args = { titulo: 'Relatório', texto: 'a'.repeat(199999) + fim };
        const t = motor === 'codex' ? lerJsonCodex(linha({ type: 'item.completed', item: {
          type: 'mcp_tool_call', server: 'night', tool: 'documento_escrever', arguments: args, result: { isError: erro } } }))
          : lerStreamClaude([linha({ type: 'assistant', message: { content: [
            { type: 'tool_use', id: 'd', name: 'mcp__night__documento_escrever', input: args }] } }),
          linha({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'd', is_error: erro }] } })].join('\n'));
        assert.equal(t.ferramentas[0]!.alvo.length, 300);
        return avanco.conferir(RAIZ, t, c, volta, false).veredito;
      };
      assert.equal(conferir(0, '1'), 'continuar');
      assert.equal(conferir(1, '2'), 'continuar');
      assert.equal(conferir(2, '2'), 'bloqueado');
      assert.equal(conferir(3, '3', true), 'bloqueado');
    }
  });

  test('a primeira correção sem avanço para com o motivo na entrega e no banco', async () => {
    const { executar, chamadas } = falso(() => ({ stdout: pronto() }));
    const { runner, store } = montar(executar);
    const r = await runner.rodar('design', 'faz a oferta');
    assert.equal(chamadas.length, 2);
    assert.equal(r.status, 'bloqueado');
    assert.equal(r.rodadas, 2);
    assert.match(mensagemDoFim(runner.bot('design')!, r), /ficou bloqueado .*Faltou: .*não trouxe avanço.*sem criar ou rodar nada/);
    assert.equal((await store.rodadas()).find(x => x.volta === 1)?.veredito, 'bloqueado');
  });

  test('arquivo alterado e comando novo permitem mais voltas, repetir o mesmo conteúdo para', async () => {
    let n = 0;
    const { executar } = falso(cmd => {
      n++;
      writeFileSync(join(cmd.cwd, 'entrega.txt'), String(Math.min(n, 3)));
      const passo = n === 4 ? { name: 'Bash', input: { command: 'conferir' } } : { name: 'Write', input: { file_path: 'entrega.txt' } };
      return { stdout: [linha({ type: 'assistant', message: { content: [{ type: 'tool_use', ...passo }] } }),
        linha({ type: 'result', result: 'Status: continuar\nResultado: trabalho ' + n })].join('\n') };
    });
    const r = await montar(executar).runner.rodar('design', 'prepare a entrega');
    assert.equal(r.rodadas, 5);
    assert.match(r.conferencia.parada!, /não trouxe avanço/);
  });

  test('progresso contínuo respeita o teto do pedido e o do motor', async () => {
    let n = 0;
    const { executar } = falso(() => ({ stdout: [
      linha({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: 'fonte' + ++n } }] } }),
      linha({ type: 'result', result: 'Status: continuar' })].join('\n') }));
    const { runner } = montar(executar);
    assert.equal((await runner.rodar('design', 'leia', { saldo: 4 })).rodadas, 4);
    const r = await runner.rodar('design', 'leia');
    assert.equal(r.rodadas, 7);
    assert.match(r.conferencia.parada!, /limite/);
  });

  test('a IA distingue licença dispensável de informação do dono, sem cobrar papo, voz ou espera da turma', async () => {
    let resposta = 'Posso começar?\nStatus: perguntar\nDesbloqueia: autorização para fazer o rascunho';
    const { executar, chamadas } = falso(() => ({ stdout: linha({ type: 'item.completed', item: { type: 'agent_message', text: resposta } }) }));
    const { runner } = montar(executar);
    let decisoes = 0;
    runner['o'].casa = { mandou: async () => { decisoes++; resposta = 'Aqui está o rascunho.'; return decisoes === 1; } };
    const chat = { modo: 'conversa' as const };
    assert.equal((await runner.rodar('design', 'escreva', chat)).rodadas, 2);
    resposta = 'Qual é a data?\nStatus: perguntar\nDesbloqueia: a data do evento';
    assert.equal((await runner.rodar('design', 'convite', chat)).status, 'perguntar');
    resposta = 'Bom dia!';
    await runner.rodar('design', 'oi', chat);
    resposta = 'Status: continuar';
    const voz = await runner.rodar('design', 'continue', { ...chat, voz: true });
    assert.ok(voz.rodada.voz && !voz.rodada.origem, 'na ligação o trabalho continua contando para o aprendizado');
    assert.equal((await runner['o'].store.historicoDeHabilidades!()).at(-1)?.rodadas, 0);
    const r = await runner.rodar('design', 'estude', { ...chat, aprendizado: { fontes: new Set(), aguardando: 'turma' } });
    assert.equal(r.status, 'pronto');
    assert.equal(decisoes, 2);
    assert.equal(chamadas.length, 6);
  });

  test('o juiz de outro fornecedor pode devolver um pronto; juiz do mesmo fornecedor é ignorado', async () => {
    const certo = pronto([
      { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'frontend-design' } }] } },
      { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'node .claude/skills/verificar-design/scripts/verificar-pagina.mjs p' } }] } },
    ]);
    const perguntas: string[] = [];
    const juiz: Juiz = {
      id: 'juiz:falso', motor: 'codex',
      perguntar: async (p) => { perguntas.push(p); return perguntas.length === 1 ? '{"veredito":"continuar","falta":["faltou o bônus na página"],"skill_ignorada":null,"sem_prova":false}' : '{"veredito":"pronto","falta":[]}'; },
    };
    const { executar, chamadas } = falso((cmd) => (criar(cmd, 'briefing.md'), { stdout: certo }));
    const r = await montar(executar, 'codex-falso', juiz).runner.rodar('design', 'faz a oferta com o bônus');
    assert.equal(r.status, 'pronto');
    assert.equal(chamadas.length, 2);
    assert.match(chamadas[1]!.cmd.args[1]!, /faltou o bônus na página/);
    assert.match(perguntas[0]!, /<resposta_final>[\s\S]*Status: pronto/);
    const mesmo: Juiz = { id: 'juiz:mesmo', motor: 'claude', perguntar: async () => { throw new Error('não podia ser chamado'); } };
    const r2 = await montar(falso((cmd) => (criar(cmd, 'briefing.md'), { stdout: certo })).executar, 'codex-falso', mesmo).runner.rodar('design', 'faz a oferta');
    assert.equal(r2.status, 'pronto');
  });
});
