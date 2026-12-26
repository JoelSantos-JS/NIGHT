import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Cofre } from '../src/casa/cofre.ts';
import { catalogoDeAgora, Conectores } from '../src/casa/conectores.ts';

const SERVIDOR = `process.stdin.setEncoding('utf8');let b='';process.stdin.on('data',(d)=>{b+=d;let i;while((i=b.indexOf('\\n'))>=0){const m=JSON.parse(b.slice(0,i));b=b.slice(i+1);
if(m.id===undefined)continue;const result=m.method==='initialize'?{protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'x',version:'1'}}:{tools:[{name:'falar',inputSchema:{type:'object'}}]};
process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result})+'\\n');}});`;

test('ElevenLabs: a chave errada não aparece como conectada; a boa sem permissão de ler a conta passa', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'conectores-chave-'));
  try {
    const js = path.join(dir, 'elevenlabs-mcp'); writeFileSync(`${js}.cjs`, SERVIDOR);
    let motivo = 'invalid_api_key'; const vistas: string[] = [];
    const c = new Conectores(dir, new Cofre(dir), (async (u: string, o: RequestInit) => { vistas.push(`${u} ${(o.headers as Record<string, string>)['xi-api-key']}`); return new Response(JSON.stringify({ detail: { status: motivo } }), { status: 401 }); }) as unknown as typeof fetch);
    c.salvar({ id: 'elevenlabs-chave', nome: 'ElevenLabs', comando: process.execPath, args: [`${js}.cjs`, 'elevenlabs-mcp'], entrada: 'token', campo: 'ELEVENLABS_API_KEY', token: 'chave' });
    await assert.rejects(c.ferramentas('elevenlabs-chave', true), /não aceitou a chave/);
    assert.equal(c.listar()[0]!.pronto, false); assert.deepEqual(vistas, ['https://api.elevenlabs.io/v1/user chave']);
    motivo = 'missing_permissions';
    assert.equal((await c.ferramentas('elevenlabs-chave', true)).length, 1); assert.equal(c.listar()[0]!.pronto, true);
    c.tirar('elevenlabs-chave');
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
});

test('o catálogo mostra um ElevenLabs só: o que dá para usar', () => {
  const antes = process.env.NIGHT_CLIENTE_MCP; const ids = () => catalogoDeAgora().map((c) => c.id).filter((id) => id.startsWith('elevenlabs'));
  try { delete process.env.NIGHT_CLIENTE_MCP; assert.deepEqual(ids(), ['elevenlabs-chave']); process.env.NIGHT_CLIENTE_MCP = 'https://exemplo.com/cliente.json'; assert.deepEqual(ids(), ['elevenlabs']); }
  finally { if (antes === undefined) delete process.env.NIGHT_CLIENTE_MCP; else process.env.NIGHT_CLIENTE_MCP = antes; }
});
