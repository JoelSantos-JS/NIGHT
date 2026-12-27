import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

export const host = 'pc.rede.ts.net';
export const fora = 'https://' + host;
export const conectado = { BackendState: 'Running', Self: { DNSName: host + '.' }, CertDomains: [host] };

export function tailscaleFalso() {
  const pasta = mkdtempSync(join(tmpdir(), 'serve-'));
  const cli = join(pasta, 'tailscale.cjs');
  const escrever = (nome: string, dados: unknown) => writeFileSync(join(pasta, nome), JSON.stringify(dados));
  const ler = (nome: string) => JSON.parse(readFileSync(join(pasta, nome), 'utf8'));
  escrever('status', conectado);
  escrever('serve', {});
  escrever('log', []);
  writeFileSync(cli, `
const fs = require('node:fs');
const path = require('node:path');
const ler = nome => JSON.parse(fs.readFileSync(path.join(__dirname, nome), 'utf8'));
const salvar = (nome, v) => fs.writeFileSync(path.join(__dirname, nome), JSON.stringify(v));
const args = process.argv.slice(2);
salvar('log', [...ler('log'), args]);
const atual = ler('serve');
const chave = 'pc.rede.ts.net:443';
if (args.join(' ') === 'status --json') console.log(JSON.stringify(ler('status')));
else if (args.join(' ') === 'serve status --json') console.log(JSON.stringify(atual));
else if (args.slice(0, 3).join(' ') === 'serve --bg --https=443') {
  if (!atual.ignorar) salvar('serve', {
    ...atual, TCP: { ...atual.TCP, 443: { HTTPS: true } },
    Web: { ...atual.Web, [chave]: { Handlers: { '/': { Proxy: args[3] } } } }
  });
} else if (args.join(' ') === 'serve --https=443 --set-path=/ off') {
  delete atual.Web[chave].Handlers['/'];
  if (!Object.keys(atual.Web[chave].Handlers).length) { delete atual.Web[chave]; delete atual.TCP[443]; }
  salvar('serve', atual);
} else throw Error(args.join(' '));
`);
  const alvo = (): string => ler('serve').Web[host + ':443'].Handlers['/'].Proxy;
  // Como o Serve, encaminha para o loopback com o Host original. Nunca resolve o domínio de teste.
  const pede = (url: string, o: RequestInit = {}) => new Promise<Response>((ok, erro) => {
    const u = new URL(url, fora);
    const destino = new URL(alvo());
    const r = request({ hostname: '127.0.0.1', port: destino.port, method: o.method, path: u.pathname + u.search,
      headers: { host: u.host, ...Object.fromEntries(new Headers(o.headers)) } }, res => {
      const headers = new Headers();
      for (const [k, v] of Object.entries(res.headers)) if (v) headers.set(k, String(v));
      ok(new Response(Readable.toWeb(res) as ReadableStream, { status: res.statusCode, headers }));
    });
    r.on('error', erro);
    r.end(o.body?.toString());
  });
  return { cli, tailscale: [process.execPath, cli] as const, escrever, ler, alvo, pede };
}
