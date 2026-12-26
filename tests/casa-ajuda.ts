// Um DarkLune de verdade para testar a casa: servidor, banco, orquestra e porta de ferramentas; só a CLI do bot é falsa.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { aoUsar } from '../src/agents/uso.ts';
import { LimitesDeGasto } from '../src/agents/limites.ts';
import { PgUsoStore } from '../src/agents/uso-store.ts';
import { startNightServer, type ServerDeps, type ServerOptions } from '../src/app/server.ts';
import { Orquestra } from '../src/bots/orquestra.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { RegrasDoDono } from '../src/bots/regras-do-dono.ts';
import { AgendaDosBots, MemoriaRotinaStore } from '../src/bots/rotinas.ts';
import { BotRunner, type CasaDoBot, type Comando, type Saida } from '../src/bots/runner.ts';
import { PgBotStore } from '../src/bots/store.ts';
import { Casa, type OpcoesDaCasa } from '../src/casa/casa.ts';
import { escreverBot, type FichaDoBot } from '../src/casa/equipe.ts';
import { CasaStore } from '../src/casa/store.ts';
import { resetTestDb, TEST_URL } from './helpers.ts';

export const linha = (o: object) => JSON.stringify(o);
export const usou = (name: string, input: object) => linha({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } });
export const fim = (result: string) => linha({ type: 'result', subtype: 'success', result, usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 900 } });

export const ficha = (nome: string, m: Partial<FichaDoBot> = {}): FichaDoBot => ({
  nome, titulo: `Bot ${nome}`, motor: 'claude', modelo: '', provedor: '', reserva: '', autonomia: 'rascunho', voz: '', skills: [], podeFalarCom: [], conectores: [], web: false, navegador: false, criaBots: false, limiteMes: null, cor: '', icone: '', ...m,
  secoes: { Papel: `Você é o ${nome}.`, Entradas: '- O pedido.', 'Saída': '- O que foi pedido.', 'Pronto quando': '- Conferido.', Nunca: '- Gastar dinheiro.', ...m.secoes },
});

/** Chama a porta de ferramentas como a CLI faria, com o endereço e o token do mcp.json daquela rodada. */
export interface Porta { pedir(method: string, params?: object): Promise<any>; usar(nome: string, args?: object): Promise<{ texto: string; erro: boolean; resposta: any }>; url: string; token: string }
export type Roteiro = (c: { pedido: string; sistema: string; cmd: Comando; sinal: AbortSignal; porta: Porta; sair: (l: string) => void }) => string | Promise<string>;

function portaDe(cmd: Comando): Porta {
  const i = cmd.args.indexOf('--mcp-config');
  const s = i < 0 ? null : (JSON.parse(readFileSync(cmd.args[i + 1]!, 'utf8')) as any).mcpServers.night;
  const pedir = async (method: string, params: object = {}) => {
    const r = await fetch(s.url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...s.headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    return r.json() as Promise<any>;
  };
  return { url: s?.url, token: s?.headers.Authorization, pedir, usar: async (name, args = {}) => { const r = await pedir('tools/call', { name, arguments: args }); const x = r.result; return { texto: (x?.content ?? []).map((c: any) => c.text ?? '').join('\n'), erro: x?.isError === true, resposta: x }; } };
}

/** Endereços de rede que o DarkLune de teste enxerga (127.0.0.0/8 atende no Linux e no Windows). */
export const redes: string[] = [];

export async function montarCasa(roteiro: Roteiro, bots: FichaDoBot[] = [ficha('chefe'), ficha('escritor', { titulo: 'Escreve copy de anúncio' }), ficha('leitor', { titulo: 'Lê resultados de campanha' })], opcoes: Partial<OpcoesDaCasa> = {}, servidor: Partial<ServerOptions> = {}) {
  await resetTestDb(TEST_URL);
  const data = mkdtempSync(join(tmpdir(), 'night-casa-'));
  const pastaBots = join(data, 'time');
  for (const b of bots) { mkdirSync(join(pastaBots, b.nome), { recursive: true }); writeFileSync(join(pastaBots, b.nome, 'BOT.md'), escreverBot(b)); }
  const uso = await PgUsoStore.open(TEST_URL);
  const parar = aoUsar((u) => { uso.gravar(u).catch(() => undefined); });
  const botStore = await PgBotStore.open(TEST_URL);
  const regras = new RegrasDoDono(join(data, 'bots-regras.json'));
  const registro = carregarBots(pastaBots, [join(data, 'habilidades')]);
  const casaDoBot: CasaDoBot = {};
  const chamadas: { pedido: string; sistema: string; cmd: Comando }[] = [];
  const executar = async (cmd: Comando, sinal: AbortSignal): Promise<Saida> => {
    const claude = cmd.bin === 'c';
    const pedido = claude ? cmd.args[cmd.args.indexOf('-p') + 1]! : cmd.args.at(-1)!;
    const sistema = claude ? readFileSync(cmd.args[cmd.args.indexOf('--append-system-prompt-file') + 1]!, 'utf8') : '';
    chamadas.push({ pedido, sistema, cmd });
    const linhas: string[] = [];
    const stdout = await roteiro({ pedido, sistema, cmd, sinal, porta: portaDe(cmd), sair: (l) => { linhas.push(l); cmd.aoSair?.(`${l}\n`); } });
    return { code: sinal.aborted ? null : 0, stdout: [...linhas, stdout].join('\n'), stderr: '', morto: sinal.aborted };
  };
  const runner = new BotRunner({ registro, pastaBots, store: botStore, pastaSkills: [join(data, 'habilidades')], pastaTrabalho: join(data, 'bots'), claudeBin: 'c', codexBin: 'x', executar, juiz: () => null, regrasDoDono: (b) => regras.doBot(b), conferirLicoes: (b, p, e) => regras.conferir(b, p, e), casa: casaDoBot, ...(opcoes.modelos ? { modelos: opcoes.modelos } : {}) });
  const orquestra = new Orquestra(runner, botStore, { regras });
  const agenda = new AgendaDosBots({ bots: () => orquestra.botsCompletos(), rodando: () => orquestra.rodando(), rodarRotina: (b, p, r) => orquestra.rodarRotina(b, p, r) }, new MemoriaRotinaStore());
  const casa = new Casa({
    store: await CasaStore.open(TEST_URL), botStore, orquestra, agenda, uso, limites: new LimitesDeGasto(join(data, 'gasto.json'), 0), regras, data, pastaBots, habilidadesProntas: [], recarregar: () => runner.recarregar(), erros: () => runner.erros(), pastaDoBot: (b) => runner.pastaDoBot(b),
    night: async (t) => ({ texto: `DarkLune: ${t}` }), navegador: false, juntarMs: 0, parte: (b, t, x) => runner.parte(b, t, x), ...opcoes,
  });
  casa.ligar(casaDoBot);
  await casa.abrir();
  const deps = {
    memory: { listPendingApprovals: async () => [], listTasks: async () => [], listJobs: async () => [] },
    criarCoordenador: () => ({ handle: async () => ({ text: '', language: 'pt', intent: 'chat', model: 'x' }), decidir: async () => ({ text: '' }), pendingRunInfo: () => null }),
    bots: orquestra, casa,
  } as unknown as ServerDeps;
  const s = await startNightServer(deps, { port: 0, redes: () => redes, ...servidor });
  const base = `http://127.0.0.1:${s.port}`;
  const token = /name="night-token" content="([0-9a-f]+)"/.exec(await (await fetch(`${base}/painel`)).text())![1]!;
  const ler = async (oque: string, q: Record<string, string> = {}): Promise<any> => { const r = await fetch(`${base}/api/casa/${oque}?${new URLSearchParams(q)}`); const v = await r.json() as any; if (!r.ok) throw new Error(v.texto); return v; };
  const post = (acao: string, d: object, h: Record<string, string> = {}) => fetch(`${base}/api/casa/${acao}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base, 'x-night': token, ...h }, body: JSON.stringify(d) });
  const fazer = async (acao: string, d: object = {}): Promise<any> => { const r = await post(acao, d); const v = await r.json() as any; if (!r.ok) throw new Error(v.texto); return v; };
  const ate = async <T>(f: () => Promise<T | null | undefined | false> | T | null | undefined | false, ms = 8000): Promise<T> => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) throw new Error(`não aconteceu: ${f}`); await new Promise((ok) => setTimeout(ok, 25)); } };
  /** Manda e espera o bot terminar. */
  const conversar = async (canal: string, texto: string, mais: object = {}): Promise<any[]> => {
    const { id } = await fazer('enviar', { canal, texto, ...mais });
    return ate(async () => { const m = (await ler('mensagens', { canal, ...((mais as { fio?: string }).fio ? { fio: (mais as { fio: string }).fio } : {}) })).mensagens.filter((x: any) => x.meta.pedido === id); return m.length && m.every((x: any) => x.estado !== 'fila' && x.estado !== 'trabalhando') ? m : null; });
  };
  return { casa, base, token, data, pastaBots, orquestra, botStore, chamadas, ler, fazer, post, ate, conversar, agenda, fechar: async () => { await s.close(); await casa.fechar(); await botStore.close(); parar(); await uso.close(); } };
}
