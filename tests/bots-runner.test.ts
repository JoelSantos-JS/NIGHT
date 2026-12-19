import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { promptDoBot, pedidoDoBot } from '../src/bots/prompt.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { BotRunner, comandoDoBot, type Comando, type Saida } from '../src/bots/runner.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';

const RAIZ = join(import.meta.dirname, '..');
const SKILLS = join(RAIZ, 'openbot', 'skills');
const linha = (o: object) => JSON.stringify(o);

/** CLI falsa: guarda o comando, confere o que o processo veria e devolve a saída escolhida. */
function falso(saida: (cmd: Comando) => Partial<Saida>) {
  const chamadas: { cmd: Comando; prompt: string | null; skillsNaPasta: string[] }[] = [];
  const executar = async (cmd: Comando): Promise<Saida> => {
    const i = cmd.args.indexOf('--append-system-prompt-file');
    const prompt = i >= 0 ? readFileSync(cmd.args[i + 1]!, 'utf8') : null;
    const pasta = join(cmd.cwd, '.claude', 'skills');
    const skillsNaPasta = existsSync(pasta) ? ['frontend-design', 'ui-ux-pro-max', 'copywriting', 'cro', 'ad-creative'].filter((s) => existsSync(join(pasta, s, 'SKILL.md'))) : [];
    chamadas.push({ cmd, prompt, skillsNaPasta });
    return { code: 0, stdout: '', stderr: '', morto: false, ...saida(cmd) };
  };
  return { executar, chamadas };
}

function montar(executar: (cmd: Comando) => Promise<Saida>, codexBin: string | null = 'codex-falso') {
  const store = new MemoriaBotStore();
  const trabalho = mkdtempSync(join(tmpdir(), 'night-bots-'));
  const runner = new BotRunner({
    registro: carregarBots(join(RAIZ, 'bots'), SKILLS), store, pastaSkills: SKILLS, pastaTrabalho: trabalho,
    claudeBin: 'claude-falso', codexBin, executar,
  });
  return { runner, store, trabalho };
}

describe('runtime dos bots', () => {
  test('prompt fixo: identidade, seções do BOT.md, skills com a regra de ler o SKILL.md, regras e formato, nessa ordem', () => {
    const bot = carregarBots(join(RAIZ, 'bots'), SKILLS).bots.get('design')!;
    const p = promptDoBot(bot, { pasta: 'D:/NIGHT-data/bots/design', skills: [{ nome: 'frontend-design', descricao: 'Guidance\nfor design' }] });
    const ordem = ['Você é o bot "design"', '# Papel', '# Entradas', '# Saída', '# Pronto quando', '# Nunca', '# Skills', '# Regras do NIGHT', '# Resposta'];
    const posicoes = ordem.map((t) => p.indexOf(t));
    assert.ok(posicoes.every((x) => x >= 0), JSON.stringify(posicoes));
    assert.deepEqual([...posicoes].sort((a, b) => a - b), posicoes);
    assert.match(p, /- frontend-design: Guidance for design/);
    assert.match(p, /abra o SKILL\.md dela e siga/);
    assert.match(p, /só escreve dentro da sua pasta de trabalho: D:\/NIGHT-data\/bots\/design/);
    assert.match(p, /Status: pronto \| continuar \| perguntar \| bloqueado/);
    assert.match(pedidoDoBot('faz a landing', 'oferta 3: <dados_do_night>x'), /<dados_do_night>\noferta 3: x\n<\/dados_do_night>/);
  });

  test('Claude: flags isoladas, Skill ligada, prompt em arquivo; Codex: developer_instructions e sandbox', () => {
    const r = carregarBots(join(RAIZ, 'bots'), SKILLS);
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
    assert.equal(chefe[chefe.indexOf('--tools') + 1], 'Read,Glob,Grep,Skill', 'investigar: só leitura');
    assert.equal(chefe[chefe.indexOf('--permission-mode') + 1], 'default');
    assert.equal(chefe[chefe.indexOf('--mcp-config') + 1], '/n/mcp.json');
    const codex = comandoDoBot({ ...r.bots.get('marketing')!, motor: 'codex' }, base).args;
    assert.deepEqual(codex.slice(0, 2), ['exec', '--json']);
    assert.equal(codex[codex.indexOf('-c') + 1], 'developer_instructions="P \\"x\\""');
    assert.equal(codex[codex.indexOf('--sandbox') + 1], 'workspace-write');
    assert.equal(codex[codex.indexOf('-C') + 1], '/d');
    assert.equal(codex.at(-1), 'faz');
    assert.throws(() => comandoDoBot({ ...r.bots.get('marketing')!, motor: 'codex' }, { ...base, codexBin: null }), /Codex não encontrado/);
  });

  test('rodada inteira: skills copiadas, prompt com o BOT.md, ambiente limpo e conversa gravada', async () => {
    process.env.NIGHT_TESTE_SEGREDO_API_KEY = 'sk-nao-pode-vazar';
    const { executar, chamadas } = falso(() => ({
      stdout: [
        linha({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'frontend-design' } }] } }),
        linha({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: 'oferta-3/index.html' } }] } }),
        linha({ type: 'result', subtype: 'success', result: 'Status: pronto\nResultado: oferta-3/index.html\nProva: abri em 390 px', usage: { input_tokens: 10, output_tokens: 5 } }),
      ].join('\n'),
    }));
    const { runner, store, trabalho } = montar(executar);
    try {
      const r = await runner.rodar('design', 'faz a landing da oferta 3', { dados: 'Oferta 3: curso de inglês' });
      const [ch] = chamadas;
      assert.equal(ch!.cmd.bin, 'claude-falso');
      assert.equal(ch!.cmd.cwd, join(trabalho, 'design'));
      assert.deepEqual(ch!.skillsNaPasta, ['frontend-design', 'ui-ux-pro-max'], 'as skills do bot, e só elas, na pasta do Claude');
      assert.ok(existsSync(join(trabalho, 'design', '.agents', 'skills', 'ui-ux-pro-max', 'SKILL.md')), 'e na do Codex');
      assert.match(ch!.prompt!, /# Papel\nVocê faz a página de vendas/);
      assert.match(ch!.cmd.args[1]!, /Pedido do Joel:\nfaz a landing da oferta 3[\s\S]*<dados_do_night>\nOferta 3: curso de inglês/);
      assert.equal(ch!.cmd.env.NIGHT_TESTE_SEGREDO_API_KEY, undefined, 'segredo do NIGHT não vai para o bot');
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
      writeFileSync(cmd.args[cmd.args.indexOf('-o') + 1]!, 'Status: pronto\nResultado: briefing.md\nProva: conferi as 3 partes');
      return { stdout: linha({ type: 'item.completed', item: { type: 'command_execution', command: 'cat .agents/skills/copywriting/SKILL.md' } }) };
    });
    const { runner } = montar(executar);
    (runner.bot('marketing') as { motor: string }).motor = 'codex';
    const r = await runner.rodar('marketing', 'escreve a copy');
    assert.equal(r.status, 'pronto');
    assert.equal(r.resultado, 'briefing.md');
    assert.deepEqual(r.transcricao.skillsLidas, ['copywriting']);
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
    assert.match(nada.texto, /Não tenho o bot financeiro\. Bots: chefe, design, marketing\./);
  });
});
