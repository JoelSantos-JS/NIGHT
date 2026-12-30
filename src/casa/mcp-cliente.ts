import { separarLinhas } from '../core/linhas.ts';
// Cliente MCP pequeno: fala com um servidor de ferramentas por HTTP (Streamable HTTP) ou por um programa local
// (stdio). Só o que o DarkLune usa: iniciar, listar ferramentas e chamar uma.

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { agentEnv } from '../agents/env.ts';

export interface FerramentaMcp {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; title?: string };
}
export interface RespostaMcp { content?: { type: string; text?: string; data?: string; mimeType?: string; uri?: string; name?: string; resource?: { uri?: string; text?: string; blob?: string; mimeType?: string } }[]; isError?: boolean; structuredContent?: unknown }
export interface ClienteMcp {
  listar(): Promise<FerramentaMcp[]>;
  chamar(nome: string, args: Record<string, unknown>, tempoMs?: number): Promise<RespostaMcp>;
  fechar(): void;
}
/** O servidor pediu login (401): o endereço que diz como entrar vem junto. */
export class PrecisaEntrar extends Error { constructor(readonly www: string) { super('precisa entrar na conta'); } }

const VERSAO = '2025-06-18';
const QUEM = { name: 'night', version: '1.0.0' };
type Resp = { id?: number | string | null; result?: any; error?: { message?: string } };

const conferir = (r: Resp | undefined, metodo: string) => {
  if (!r) throw new Error(`o servidor não respondeu a ${metodo}`);
  if (r.error) throw new Error(String(r.error.message ?? 'erro do servidor').slice(0, 500));
  return r.result;
};

abstract class Base implements ClienteMcp {
  private iniciado: Promise<void> | null = null;
  private n = 0;
  /** Quanto esperar o servidor se apresentar. Programa novo ainda vai ser baixado pelo npx ou uvx. */
  protected readonly inicioMs: number = 30_000;
  protected abstract mandar(msg: Record<string, unknown>, tempoMs: number): Promise<Resp | undefined>;
  abstract fechar(): void;
  protected async pedir(method: string, params: Record<string, unknown>, tempoMs = 30_000): Promise<any> {
    return conferir(await this.mandar({ jsonrpc: '2.0', id: ++this.n, method, params }, tempoMs), method);
  }
  private iniciar(): Promise<void> {
    this.iniciado ??= (async () => {
      await this.pedir('initialize', { protocolVersion: VERSAO, capabilities: {}, clientInfo: QUEM }, this.inicioMs);
      await this.mandar({ jsonrpc: '2.0', method: 'notifications/initialized' }, 30_000);
    })().catch((err) => { this.iniciado = null; throw err; });
    return this.iniciado;
  }
  async listar(): Promise<FerramentaMcp[]> {
    await this.iniciar();
    const out: FerramentaMcp[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 20; i++) {
      const r = await this.pedir('tools/list', cursor ? { cursor } : {});
      if (Array.isArray(r?.tools)) out.push(...r.tools.filter((t: any) => typeof t?.name === 'string'));
      cursor = typeof r?.nextCursor === 'string' ? r.nextCursor : undefined;
      if (!cursor) break;
    }
    return out;
  }
  async chamar(nome: string, args: Record<string, unknown>, tempoMs = 600_000): Promise<RespostaMcp> {
    await this.iniciar();
    return await this.pedir('tools/call', { name: nome, arguments: args }, tempoMs) as RespostaMcp;
  }
}

export class ClienteHttp extends Base {
  private sessao: string | null = null;
  constructor(private readonly url: string, private readonly cabecalhos: () => Promise<Record<string, string>> | Record<string, string>) { super(); }

  protected async mandar(msg: Record<string, unknown>, tempoMs: number): Promise<Resp | undefined> {
    const r = await fetch(this.url, {
      method: 'POST', signal: AbortSignal.timeout(tempoMs), redirect: 'error', body: JSON.stringify(msg),
      headers: { ...(await this.cabecalhos()), 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': VERSAO, ...(this.sessao ? { 'Mcp-Session-Id': this.sessao } : {}) },
    });
    this.sessao = r.headers.get('mcp-session-id') ?? this.sessao;
    if (r.status === 401) { await r.body?.cancel(); throw new PrecisaEntrar(r.headers.get('www-authenticate') ?? ''); }
    if (msg.id === undefined) { await r.body?.cancel(); return undefined; }
    if (!r.ok) { const x = (await r.text()).trim().slice(0, 200); throw new Error(r.status === 403 ? 'o serviço não deu permissão a esta conta ou chave' : r.status === 404 || r.status === 410 ? 'não há nenhum app nesse endereço' : r.status >= 500 ? 'o serviço está com problema agora; tente mais tarde' : `o serviço recusou o pedido (${r.status})${x ? `: ${x}` : ''}`); }
    if (!(r.headers.get('content-type') ?? '').includes('text/event-stream')) return await r.json() as Resp;
    // SSE: a resposta é o evento com o nosso id; o resto (avisos do servidor) não interessa.
    const linhas = separarLinhas();
    const evento: string[] = [];
    const dec = new TextDecoder();
    for await (const pedaco of r.body as unknown as AsyncIterable<Uint8Array>) {
      for (const linha of linhas(dec.decode(pedaco, { stream: true }))) {
        if (linha && linha !== '\r') {
          if (linha.startsWith('data:')) evento.push(linha.slice(5).trim());
          continue;
        }
        const dados = evento.join('\n');
        evento.length = 0;
        if (!dados) continue;
        const m = JSON.parse(dados) as Resp;
        if (m.id === msg.id) return m;
      }
    }
    return undefined;
  }
  fechar(): void {
    if (!this.sessao) return;
    const s = this.sessao;
    this.sessao = null;
    void (async () => fetch(this.url, { method: 'DELETE', headers: { ...(await this.cabecalhos()), 'Mcp-Session-Id': s }, signal: AbortSignal.timeout(5000) }))().catch(() => undefined);
  }
}

/** Rede da empresa ou de casa com proxy: sem isto o npx não baixa nada. Proxy com senha no endereço não passa. */
const REDE = /^(?:https?_proxy|no_proxy|all_proxy|node_extra_ca_certs|ssl_cert_file|npm_config_(?:https_|http_|no)?proxy|npm_config_registry|npm_config_cafile)$/i;
const rede = (): Record<string, string> => Object.fromEntries(Object.entries(process.env).filter(([k, v]) => v && REDE.test(k) && !/\/\/[^/]*@/.test(v)) as [string, string][]);
/** A linha do erro que explica: o npm fecha com "veja o registro completo", que não ajuda ninguém. */
export const motivoDaQueda = (erros: string): string => { const l = erros.trim().split('\n').map((x) => x.trim()).filter((x) => x && !/complete log of this run|_logs[\\/]|^npm (?:warn|notice)|^at |^Node\.js v/i.test(x)); return (l.find((x) => /\b(?:E404|ENOTFOUND|ECONNREFUSED|EACCES|not found|missing|required|invalid|unauthorized|error:)/i.test(x)) ?? l.at(-1) ?? '').slice(0, 220); };

export class ClienteComando extends Base {
  protected override readonly inicioMs = 240_000;
  private filho: ChildProcessWithoutNullStreams | null = null;
  private erros = '';
  private readonly esperando = new Map<number, (r: Resp | Error) => void>();
  constructor(private readonly comando: string, private readonly args: string[], private readonly env: Record<string, string>, private readonly pasta?: string) { super(); }

  private abrir(): ChildProcessWithoutNullStreams {
    if (this.filho) return this.filho;
    // No Windows, npx e uvx são .cmd: só abrem pelo shell. Os argumentos vêm do cadastro feito pelo Joel no painel.
    // Programa de verdade (.exe) abre direto; e caminho com espaço (C:\\Program Files) vai entre aspas.
    const win = process.platform === 'win32' && !/\.exe$/i.test(this.comando);
    const aspas = (a: string) => (/[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
    const f = spawn(win ? aspas(this.comando) : this.comando, win ? this.args.map(aspas) : this.args, { env: { ...agentEnv(), ...rede(), ...this.env }, cwd: this.pasta, stdio: 'pipe', windowsHide: true, shell: win }) as ChildProcessWithoutNullStreams;
    this.filho = f;
    const cair = (motivo: string) => {
      this.filho = null;
      for (const ok of this.esperando.values()) ok(new Error(motivo));
      this.esperando.clear();
    };
    const linhas = separarLinhas();
    f.stdout.setEncoding('utf8').on('data', (d: string) => {
      for (const l of linhas(d)) {
        try {
          const m = JSON.parse(l) as Resp;
          const ok = typeof m.id === 'number' ? this.esperando.get(m.id) : undefined;
          if (ok) { this.esperando.delete(m.id as number); ok(m); }
        } catch { /* linha de log do programa */ }
      }
    });
    f.stderr.setEncoding('utf8').on('data', (d: string) => { this.erros = (this.erros + d).slice(-3000); });
    f.stdin.on('error', () => undefined);
    f.on('error', (e) => cair(`não consegui abrir ${this.comando}: ${e.message}`));
    f.on('close', (c) => cair(`o programa ${this.comando} fechou (código ${c})${this.erros ? `: ${motivoDaQueda(this.erros)}` : ''}`));
    return f;
  }
  protected mandar(msg: Record<string, unknown>, tempoMs: number): Promise<Resp | undefined> {
    const f = this.abrir();
    f.stdin.write(`${JSON.stringify(msg)}\n`);
    if (msg.id === undefined) return Promise.resolve(undefined);
    return new Promise((ok, erro) => {
      const id = msg.id as number;
      const t = setTimeout(() => { this.esperando.delete(id); erro(new Error('o programa demorou demais para responder')); }, tempoMs);
      this.esperando.set(id, (r) => { clearTimeout(t); if (r instanceof Error) erro(r); else ok(r); });
    });
  }
  fechar(): void {
    const f = this.filho;
    this.filho = null;
    if (!f?.pid) return;
    if (process.platform === 'win32') spawn('taskkill', ['/PID', String(f.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => undefined);
    else f.kill();
  }
}
