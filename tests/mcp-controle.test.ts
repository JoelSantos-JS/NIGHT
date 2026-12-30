import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { describe, test } from 'node:test';
import { startNightServer, type ServerDeps } from '../src/app/server.ts';
import { Orquestra } from '../src/bots/orquestra.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { BotRunner, type Comando, type Saida } from '../src/bots/runner.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';

const RAIZ = join(import.meta.dirname, '..');
const SKILLS = [join(RAIZ, 'skills'), join(RAIZ, 'openbot', 'skills')];
const linha = (o: object) => JSON.stringify(o);
const leitura = (arquivo: string) => linha({ type: 'item.completed', item: { type: 'command_execution', command: 'cat ' + arquivo, exit_code: 0 } });
const fim = (text: string) => linha({ type: 'item.completed', item: { type: 'agent_message', text } });

/** CLI falsa que pode ficar "trabalhando" até alguém soltar ou cancelar; solta a ferramenta ao vivo pelo aoSair. */
function montar() {
  const pedidos: { bot: string; pedido: string }[] = [];
  let soltar: (() => void) | null = null;
  let livre = false;
  const executar = (cmd: Comando, sinal: AbortSignal): Promise<Saida> => new Promise((resolve) => {
    const bot = basename(cmd.cwd);
    pedidos.push({ bot, pedido: cmd.args.at(-1)! });
    cmd.aoSair?.(`${leitura('pedido.md')}\n`);
    const acabar = (morto: boolean) => resolve({ code: morto ? null : 0, stdout: morto ? '' : [leitura('dados.md'), fim('Status: pronto\nResultado: feito\nProva: li')].join('\n'), stderr: '', morto });
    sinal.addEventListener('abort', () => acabar(true), { once: true });
    if (livre) { acabar(false); return; }
    soltar = () => acabar(false);
  });
  const store = new MemoriaBotStore();
  const pastaTrabalho = mkdtempSync(join(tmpdir(), 'mcp-controle-'));
  const runner = new BotRunner({ registro: carregarBots(join(RAIZ, 'bots'), SKILLS), store, pastaSkills: SKILLS, pastaTrabalho, claudeBin: 'c', codexBin: 'x', executar, juiz: () => null });
  return { orquestra: new Orquestra(runner, store), pedidos, soltar: () => { livre = true; soltar?.(); }, pastaTrabalho };
}

/** Até a CLI falsa receber o pedido de número n: a pasta é preparada fora do processo principal. */
const chegar = async (m: { pedidos: unknown[] }, n = 1) => { for (const fim = Date.now() + 10_000; m.pedidos.length < n && Date.now() < fim;) await new Promise((r) => setTimeout(r, 5)); };

describe('estado e controle dos bots (lista do DougBot, item 4)', () => {
  test('status ao vivo: trabalhando, há quanto tempo e a ferramenta de agora', async () => {
    const m = montar();
    assert.match(await m.orquestra.status('marketing'), /^marketing: parado\.$/);
    const r = await m.orquestra.pedir('marketing', 'olhe os anúncios');
    while (!m.orquestra.rodando().includes('marketing')) await new Promise((x) => setTimeout(x, 1));
    assert.match(await m.orquestra.status('marketing'), /começando a trabalhar|trabalhando há/);
    await chegar(m);
    const st = await m.orquestra.status('marketing');
    assert.match(st, /marketing: trabalhando há 0 min \(volta 1, 1 chamada\(s\)\); agora: comando: cat pedido\.md/);
    m.soltar();
    await r.depois;
    assert.match(await m.orquestra.status('marketing'), /parado/);
  });

  test('mudar a rota: para a rodada, recomeça com a nota e o pedido original; fora de trabalho, recusa', async () => {
    const m = montar();
    assert.match(m.orquestra.mudarRota('marketing', 'foque no Brasil'), /não está trabalhando/);
    const r = await m.orquestra.pedir('marketing', 'olhe os anúncios');
    await chegar(m);
    assert.match(m.orquestra.mudarRota('marketing', 'foque no Brasil'), /recomeça com a mudança/);
    await chegar(m, 2);
    assert.equal(m.pedidos.length, 2);
    assert.match(m.pedidos[1]!.pedido, /olhe os anúncios[\s\S]*Mudança pedida pelo Joel no meio do trabalho ---\nfoque no Brasil/);
    m.soltar();
    assert.match((await r.depois)!, /feito/);
  });

  test('cancelar para a rodada; bot parado ou desconhecido diz isso', async () => {
    const m = montar();
    assert.match(m.orquestra.cancelar('marketing'), /não está trabalhando/);
    assert.match(m.orquestra.cancelar('nenhum'), /Não tenho o bot/);
    const r = await m.orquestra.pedir('marketing', 'olhe');
    await chegar(m);
    assert.match(m.orquestra.cancelar('marketing'), /Parei o bot marketing/);
    await r.depois;
    assert.equal(m.pedidos.length, 1, 'não recomeça');
    assert.match(await m.orquestra.tarefasTexto('blocked'), /marketing · interrompida · olhe/);
  });

  test('arquivos e ler arquivo: só dentro da pasta do bot, só texto, sem escondido', () => {
    const m = montar();
    assert.match(m.orquestra.arquivos('design'), /ainda não gravou nada/);
    const pasta = join(m.pastaTrabalho, 'design');
    mkdirSync(join(pasta, 'p'), { recursive: true });
    mkdirSync(join(pasta, '.claude'), { recursive: true });
    writeFileSync(join(pasta, 'p', 'index.html'), '<h1>oi</h1>');
    writeFileSync(join(pasta, '.claude', 'segredo.md'), 'x');
    writeFileSync(join(pasta, 'p', 'img.png'), Buffer.from([0x89, 0x50, 0, 0, 1]));
    const lista = m.orquestra.arquivos('design');
    assert.match(lista, /p\/index\.html · 1 KB/);
    assert.doesNotMatch(lista, /segredo/);
    assert.equal(m.orquestra.lerArquivo('design', 'p/index.html'), '<h1>oi</h1>');
    assert.throws(() => m.orquestra.lerArquivo('design', '../radar/x'), /caminho inválido/);
    assert.throws(() => m.orquestra.lerArquivo('design', '.claude/segredo.md'), /caminho inválido/);
    assert.throws(() => m.orquestra.lerArquivo('design', '/etc/passwd'), /caminho inválido/);
    assert.throws(() => m.orquestra.lerArquivo('design', 'p/img.png'), /não é texto/);
    const fora = mkdtempSync(join(tmpdir(), 'fora-'));
    writeFileSync(join(fora, 'x.txt'), 'fora');
    symlinkSync(join(fora, 'x.txt'), join(pasta, 'p', 'link.txt'));
    assert.throws(() => m.orquestra.lerArquivo('design', 'p/link.txt'), /fora da pasta/);
  });

  test('pelo MCP: as 6 ferramentas chegam na orquestra; nome torto é recusado', async () => {
    const m = montar();
    const deps: ServerDeps = {
      makeCoordinator: () => { throw new Error('não usa'); },
      memory: { listJobs: async () => [], listTasks: async () => [], listPendingApprovals: async () => [], getProject: async () => null },
      bots: m.orquestra,
    };
    const s = await startNightServer(deps, { port: 0 });
    const call = (name: string, args: object) => new Promise<{ text: string; isError: boolean }>((resolve, reject) => {
      const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
      const req = request({ host: '127.0.0.1', port: s.port, method: 'POST', path: '/mcp', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'Content-Length': Buffer.byteLength(body) } }, (res) => {
        let d = '';
        res.on('data', (c) => { d += c; });
        res.on('end', () => { const r = JSON.parse(d).result; resolve({ text: r.content[0].text, isError: r.isError }); });
      });
      req.on('error', reject);
      req.end(body);
    });
    try {
      const st = await call('night_status', {});
      assert.match(st.text, /radar: parado\./);
      assert.match(st.text, /Nada esperando o Joel no painel/);
      assert.equal((await call('night_status', { bot: '../x' })).isError, true);
      assert.match((await call('night_tarefas', {})).text, /Nenhuma tarefa/);
      assert.match((await call('night_cancelar', { bot: 'radar' })).text, /não está trabalhando/);
      assert.equal((await call('night_mudar_rota', { bot: 'radar', texto: ' ' })).isError, true);
      assert.match((await call('night_arquivos', { bot: 'radar' })).text, /ainda não gravou nada/);
      const ler = await call('night_ler_arquivo', { bot: 'radar', caminho: '../../etc/passwd' });
      assert.equal(ler.isError, true);
    } finally { await s.close(); }
  });
});
