// node --experimental-transform-types --no-warnings --expose-gc scripts/carga-conversa.ts [segundos mínimos]
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { Server, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { PassThrough, Readable } from 'node:stream';
import { mock } from 'node:test';
import { setTimeout as esperar } from 'node:timers/promises';
import { Contas } from '../src/agents/contas.ts';
import { PgUsoStore } from '../src/agents/uso-store.ts';
import { TokensDoClaude } from '../src/agents/tokens-claude.ts';
import { startNightServer, type ServerDeps } from '../src/app/server.ts';
import { capacidade } from '../src/bots/capacidade.ts';
import { lerJsonCodex } from '../src/bots/transcricao.ts';
import { Conversas } from '../src/casa/conversas.ts';
import { rotasDoLider } from '../src/casa/http.ts';
import { PainelDoLider } from '../src/casa/painel-do-lider.ts';
import { Eventos } from '../src/casa/eventos.ts';
import { GarimpoDaCasa } from '../src/garimpo/fundo.ts';
import { PADRAO } from '../src/garimpo/nota.ts';

const data = mkdtempSync(join(process.cwd(), 'carga-'));
process.env.TMP = process.env.TEMP = process.env.TMPDIR = data;
const arquivo = join(data, 'garimpo.json');
function preparar() {
  const anuncios = Array.from({ length: 6000 }, (_, i) => ({
    id: String(i), paginaId: String(i), pagina: 'Oficina ' + i, inicio: Date.now() - (20 + i % 90) * 864e5,
    curtidas: null, variacoes: 5, titulo: 'Kit digital', texto: 'Material para imprimir por R$ 57. '.repeat(53) + i,
    dominio: 'kit' + i + '.example', link: 'https://kit' + i + '.example', img: '', video: false, termos: ['kit'], paises: ['BR'],
  }));
  writeFileSync(arquivo, JSON.stringify({ anuncios, perfil: PADRAO, palavras: {}, vistas: [], paginas: {}, lidos: {}, andamento: { fase: 'parado', fila: [] } }));
  writeFileSync(join(data, 'consumo-claude.json'), JSON.stringify({ versao: 2, contas: { teste: { arquivo: { mensagens: Object.fromEntries(
    Array.from({ length: 39700 }, (_, i) => [i, [1, 5, 1700000000000]])) } } } }));
}
const eventos = new Eventos(), bots = Array.from({ length: 25 }, (_, i) => ({ nome: 'bot' + i }));
// No lugar do PostgreSQL, um arquivo aberto durante toda a prova. Cada envio aguarda as duas escritas.
const mensagens = await open(join(data, 'mensagens.jsonl'), 'a');
let seq = 0, escritas = 0, sse = 0;
const store = {
  canal: async (id: string) => ({ id, tipo: 'direto', bots: ['bot0'] }), lerCanal: async () => {}, emEstado: async () => [],
  async criarMensagem(m: object) {
    const linha = { id: String(++seq), criadoEm: new Date().toISOString(), ...m };
    const t = performance.now();
    await mensagens.write(JSON.stringify(linha) + '\n');
    const ms = performance.now() - t;
    if (ms > 50) console.log('gravação acima de 50 ms', linha.id, Math.round(ms));
    return linha;
  },
};
const time = { botsCompletos: () => bots, rodando: () => [] };
const conversas = new Conversas({ data, time, store, eventos } as unknown as ConstructorParameters<typeof Conversas>[0]);
const contasDeIA = new Contas({ arquivo: join(data, 'contas.json'), raiz: data, claudeBin: 'fake', codexBin: 'fake',
  abrir: () => {
    const filho = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
    setTimeout(() => { filho.stdout.end('1.2.3'); filho.emit('close', 0); }, 750);
    return filho as never;
  } });
const uso = Object.assign(Object.create(PgUsoStore.prototype), { pool: { query: async () => { await esperar(1500); return { rows: [] }; } } });
const rpc = Object.assign(new EventEmitter(), {
  iniciar() {}, avisar() {}, parar() {}, async pedir(m: string) {
    if (m === 'config/read') return { config: {} };
    if (m === 'thread/start') return { thread: { id: 't' } };
    if (m === 'thread/realtime/start') setImmediate(() => rpc.emit('notificacao', { method: 'thread/realtime/sdp', params: { threadId: 't', sdp: 'v=0 teste' } }));
    return {};
  },
});
let coleta = 0;
const pagina = { on() {}, off() {}, async goto() {}, async evaluate(s: string) {
  if (s.includes('location.pathname')) return ['/ads/library/', ''];
  if (s.includes('document.body')) return '';
  return JSON.stringify([{ ad_archive_id: String(++coleta), page_id: '1', collation_count: 5,
    snapshot: { page_name: 'Oficina', title: 'Kit digital', body: { text: 'Kit de projetos' }, link_url: 'https://kit1.example' } }]);
} };

// O mesmo callback HTTP, incluindo autenticação e serialização. Nenhum socket é aberto.
let http: Server, token = '';
async function chamar(url: string, dados?: object) {
  const host = '127.0.0.1:4517';
  const req = Object.assign(Readable.from(dados ? [Buffer.from(JSON.stringify({ token, ...dados }))] : []),
    { method: dados ? 'POST' : 'GET', url, headers: { host, origin: 'http://' + host, 'x-night': token } });
  const corpo = await new Promise<string>((ok, erro) => {
    let status = 0;
    http.emit('request', req, { writeHead(n: number) { status = n; }, end(s: string) { status === 200 ? ok(s) : erro(Error(url + ' ' + status + ' ' + s)); } });
  });
  return corpo;
}
const loop = monitorEventLoopDelay({ resolution: 5 });
const inicio = () => performance.now();
const ms = (n: number) => Math.round(n * 10) / 10;
const memoria = () => {
  const { heapUsed, rss, external } = process.memoryUsage();
  return [rss, heapUsed, external].map(n => Math.round(n / 1e6));
};
async function prova() {
  preparar();
  console.log('bytes', statSync(arquivo).size, statSync(join(data, 'consumo-claude.json')).size);
  const deps = {} as ServerDeps;
  const ouvir = mock.method(Server.prototype, 'listen', function (this: Server, ...a: unknown[]) {
    http = this;
    this.address = () => ({ address: '127.0.0.1', family: 'IPv4', port: 4517 });
    (a.at(-1) as () => void)();
    return this;
  });
  const servidor = await startNightServer(deps, { criarClienteVoz: () => rpc as never });
  ouvir.mock.restore();
  token = /name="night-token" content="([0-9a-f]+)"/.exec(await chamar('/painel'))![1]!;
  const { sessionId } = JSON.parse(await chamar('/api/voz/iniciar', { sdp: 'v=0 teste' }));
  global.gc?.();
  const tempos: Record<string, number[]> = {}, amostras: number[][] = [];
  const t0 = inicio();
  let fim = false;
  async function medir(nome: string, f: () => Promise<unknown>, desde = inicio()) {
    await f();
    (tempos[nome] ??= []).push(inicio() - desde);
  }
  async function repetir(nome: string, intervalo: number, f: () => Promise<unknown>) {
    while (!fim) {
      const para = inicio() + intervalo;
      await esperar(intervalo);
      await medir(nome, f, para);
    }
  }
  const amostrar = () => amostras.push([Math.round(inicio() - t0), ...memoria()]);
  const timer = setInterval(amostrar, 500);
  const sseReq = Object.assign(new EventEmitter(), { method: 'GET', url: '/api/casa/eventos', headers: { host: '127.0.0.1:4517' } });
  const ultimas = new Map<string, ReturnType<typeof lerJsonCodex>>();
  loop.enable(); amostrar();
  const voz = repetir('voz', 40, async () => assert.ok(JSON.parse(await chamar('/api/voz/eventos', { sessionId })).ativa));
  await esperar(20);
  const g = new GarimpoDaCasa({ arquivo, permitido: async () => null, disponivel: () => true, usar: f => f(pagina as never),
    ritmo: { abrir: 20, rolagens: 0, entre: () => 300 }, aoMudar: () => eventos.emitir({ tipo: 'mudou', o: 'garimpo' }) });
  deps.casa = { o: { data, orquestra: time, contasDeIA, uso }, store, conversas, eventos, garimpo: g, equipe: { mencoes: (s: string) => s } } as unknown as ServerDeps['casa'];
  http.emit('request', sseReq, { writeHead() {}, write() { sse++; return true; } } as unknown as ServerResponse);
  const envio = repetir('envio', 100, () => chamar('/api/casa/enviar', { canal: 'bot:bot0', texto: 'Mensagem de teste' }));
  const painel = repetir('mural', 400, () => chamar('/api/casa/garimpo'));
  const tokens = new TokensDoClaude(data);
  tokens.atualizar('teste', data);
  const frias = Promise.all(['gasto', 'contas'].map(n => medir(n, () => chamar('/api/casa/' + n))));
  const trabalhos = bots.map(async ({ nome }, i) => {
    await esperar(30 * i);
    let rodada = 0;
    while (!fim) {
      await capacidade.usar({ conta: String(i % 5), tipo: 'fundo', sinal: new AbortController().signal }, async () => {
        await esperar(90);
        const t = inicio();
        const texto = nome + ' ' + 'a'.repeat(rodada++ ? 1900 : 7_000_000);
        const r = lerJsonCodex('{"type":"item.completed","item":{"type":"agent_message","text":"' + texto + '"}}\n'
          + '{"type":"item.completed","item":{"type":"agent_message","text":"Entrega ' + nome + '"}}');
        (tempos.parser ??= []).push(inicio() - t);
        if (rodada === 1) ultimas.set(nome, r);
        await conversas.dizer('bot:' + nome, nome, r.resultado);
        escritas++;
      });
    }
  });
  try {
    await medir('abrir', () => g.abrir());
    await medir('começar', async () => { await g.comecar({ assunto: 'projetos', buscas: 3, para: 'bot1' }); });
    while (g.andando && inicio() - t0 < 120_000) await esperar(20);
    assert.equal(g.andamento.fase, 'fim', g.andamento.texto);
    assert.equal(g.andamento.feitas, 3);
    const lider = new PainelDoLider(rotasDoLider(deps.casa!));
    await medir('líder', async () => assert.match(await lider.ver({ oque: 'garimpo' }), /Resposta cortada/));
    await Promise.all([frias, tokens.pronto(), esperar(Math.max(100, Number(process.argv[2] ?? 15) * 1000 - (inicio() - t0)))]);
    fim = true;
    await Promise.all([voz, envio, painel, ...trabalhos]);
    loop.disable(); clearInterval(timer); amostrar();
    console.log('ms, RSS, heap principal, externa (MB)', JSON.stringify(amostras));
    console.log('picos MB', [1, 2, 3].map(i => Math.max(...amostras.map(a => a[i]!))));
    console.log('pico RSS do processo MB', Math.round(process.resourceUsage().maxRSS * 1024 / 1e6));
    console.log('loop p50/p99/max', [loop.percentile(50), loop.percentile(99), loop.max].map(n => ms(n / 1e6)));
    for (const [k, l] of Object.entries(tempos)) {
      l.sort((a, b) => a - b);
      console.log(k, l.length, 'p50/p99/max', [.5, .99, 1].map(p => ms(l[Math.ceil(l.length * p) - 1]!)));
    }
    global.gc?.();
    assert.ok([...ultimas.values()].every(t => t.mensagens[0]?.length === 2000));
    console.log('bots, escritas, SSE, memória final', ultimas.size, escritas, sse, memoria());
    assert.equal(ultimas.size, 25); assert.ok(sse >= escritas);
  } finally {
    fim = true; clearInterval(timer); loop.disable(); sseReq.emit('close'); conversas.parar();
    await Promise.allSettled([voz, envio, painel, frias, ...trabalhos]);
    await g.fechar(); await servidor.close();
  }
}
try { await prova(); } finally { await mensagens.close(); rmSync(data, { recursive: true, force: true }); }
