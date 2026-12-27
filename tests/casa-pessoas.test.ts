import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { ficha, fim, montarCasa, type Roteiro } from './casa-ajuda.ts';
import { fora, tailscaleFalso } from './tailscale-falso.ts';

const HTTP = readFileSync(new URL('../src/casa/http.ts', import.meta.url), 'utf8');

describe('pessoas convidadas', () => {
  const { pede, tailscale } = tailscaleFalso();
  let c: Awaited<ReturnType<typeof montarCasa>>; let roteiro: Roteiro = () => fim('certo'); let grupo = ''; let outro = '';
  before(async () => {
    c = await montarCasa((x) => roteiro(x), [ficha('chefe'), ficha('escritor', { motor: 'codex', reserva: 'claude', podeFalarCom: ['chefe'], navegador: true, criaBots: true }), ficha('leitor')], {}, { tailscale });
    grupo = (await c.fazer('grupo-novo', { nome: 'Loja', bots: ['escritor'] })).id; outro = (await c.fazer('grupo-novo', { nome: 'Segredo', bots: ['leitor'] })).id;
  });
  after(async () => { await c.fechar(); });
  const entrar = (d: Record<string, string>) => pede(`${fora}/entrar`, { method: 'POST', headers: { origin: fora }, body: new URLSearchParams(d) });
  const doLink = (l: string) => new URL(l).searchParams.get('convite')!;
  const SENHA = 'senha da ana aqui';
  const sessao = async (r: Response) => {
    assert.equal(r.status, 303); const cookie = r.headers.get('set-cookie')!.split(';')[0]!;
    const token = /night-token" content="([0-9a-f]+)"/.exec(await (await pede(`${fora}/painel`, { headers: { cookie } })).text())![1]!;
    return {
      ler: async (x: string, q: Record<string, string> = {}) => { const y = await pede(`${fora}/api/casa/${x}?${new URLSearchParams(q)}`, { headers: { cookie } }); return { status: y.status, d: await y.json().catch(() => null) as any }; },
      faz: async (x: string, d: object = {}) => { const y = await pede(`${fora}/api/casa/${x}`, { method: 'POST', headers: { cookie, origin: fora, 'x-night': token, 'content-type': 'application/json' }, body: JSON.stringify(d) }); return { status: y.status, d: await y.json() as any }; },
      cru: (rota: string, o: RequestInit = {}) => pede(`${fora}${rota}`, { ...o, headers: { cookie, origin: fora, ...o.headers } }),
      token,
    };
  };
  let ana: Awaited<ReturnType<typeof sessao>>; let id = '';

  test('só convida depois da senha do dono; o convite cria a senha uma vez e a entrada pede o nome', async () => {
    await assert.rejects(c.fazer('pessoa-convidar', { nome: 'Ana', canais: [grupo] }), /ligue o acesso/);
    await c.fazer('celular-ligar', { sim: true }); assert.equal((await c.ler('pessoas')).pode, false);
    await assert.rejects(c.fazer('pessoa-convidar', { nome: 'Ana', canais: [grupo] }), /crie primeiro a sua senha/);
    assert.equal((await entrar({ convite: doLink((await c.fazer('celular-senha')).link), senha: 'senha do dono', repete: 'senha do dono' })).status, 303);
    await assert.rejects(c.fazer('pessoa-convidar', { nome: 'Ana', canais: ['bot:chefe', 'night'] }), /pelo menos um grupo/);
    const conv = await c.fazer('pessoa-convidar', { nome: 'Ana', canais: [grupo, 'bot:chefe'] }); id = conv.id;
    await assert.rejects(c.fazer('pessoa-convidar', { nome: 'ANA', canais: [grupo] }), /já existe/);
    assert.match(await (await pede(conv.link)).text(), /Oi, Ana/);
    ana = await sessao(await entrar({ convite: doLink(conv.link), senha: SENHA, repete: SENHA }));
    assert.equal((await entrar({ convite: doLink(conv.link), senha: SENHA, repete: SENHA })).status, 401, 'uma vez só');
    assert.equal((await entrar({ senha: SENHA })).status, 401, 'a senha dela não abre a do dono'); assert.equal((await entrar({ nome: 'Ana', senha: 'senha do dono' })).status, 401); assert.equal((await entrar({ nome: 'Ninguém', senha: SENHA })).status, 401);
    ana = await sessao(await entrar({ nome: ' ana ', senha: SENHA }));
    const disco = readFileSync(`${c.data}/dono.json`, 'utf8'); assert.ok(!disco.includes(SENHA) && !disco.includes(doLink(conv.link)));
  });

  test('vê só o grupo dela; todo o resto do DarkLune é recusado, rota por rota', async () => {
    await c.conversar(outro, 'plano secreto'); await c.conversar('bot:chefe', 'meu salário');
    const r = (await ana.ler('resumo')).d; assert.deepEqual(r.canais.map((x: any) => x.id), [grupo]); assert.deepEqual(r.bots.map((b: any) => b.nome), ['escritor']); assert.equal(r.pessoa, 'Ana');
    for (const canal of [outro, 'bot:chefe', 'night']) { assert.equal((await ana.ler('mensagens', { canal })).status, 404, canal); assert.equal((await ana.faz('enviar', { canal, texto: 'oi' })).status, 404, canal); }
    const [ler, faz] = [HTTP.slice(HTTP.indexOf('async function ler('), HTTP.indexOf('async function fazer(')), HTTP.slice(HTTP.indexOf('async function fazer('), HTTP.indexOf('export async function rotaDaCasa('))];
    const casos = (t: string) => [...t.matchAll(/case '([\w-]+)'/g)].map((m) => m[1]!); const deixa = new Set(['resumo', 'mensagens', 'mensagem', 'arquivo', 'enviar', 'li', 'reagir', 'parar-mensagem']);
    assert.ok(casos(ler).length > 25 && casos(faz).length > 60);
    for (const x of [...casos(ler), 'copia', 'doc-pdf', 'navegador-tela']) if (!deixa.has(x)) assert.equal((await ana.ler(x)).status, 403, `ler ${x}`);
    for (const x of casos(faz)) if (!deixa.has(x)) assert.equal((await ana.faz(x)).status, 403, `fazer ${x}`);
    const corpo = JSON.stringify({ token: ana.token, tela: 'chat', texto: 'x', tipo: 'rodar' });
    for (const rota of ['/api/pedir', '/api/decidir', '/api/voz/iniciar', '/api/openbot/responder']) assert.equal((await ana.cru(rota, { method: 'POST', body: corpo })).status, 403, rota);
    assert.equal((await ana.cru('/api/estado')).status, 403); assert.equal((await ana.cru('/mcp', { method: 'POST', body: '{}' })).status, 401);
  });

  test('por ID, só lê mensagem visível do grupo dela e sem dados internos', async () => {
    const criar = (canal: string, meta: Record<string, unknown>) => c.casa.store.criarMensagem({ canal, autor: 'voce', texto: 'teste', meta });
    const ler = (id: string) => ana.ler('mensagem', { canal: grupo, id });
    const m = await criar(grupo, { tokens: 12 });
    const visivel = await ler(m.id);
    assert.equal(visivel.d.texto, 'teste');
    assert.deepEqual(visivel.d.meta, {});
    assert.equal((await ler((await criar(outro, {})).id)).status, 404);
    assert.equal((await ler((await criar(grupo, { semNovidade: true })).id)).status, 404);
  });

  test('o pedido dela roda sem terminal, memória, ferramentas nem outros bots; o do dono continua igual', async () => {
    await c.fazer('memoria-por', { bot: 'escritor', texto: 'O faturamento foi 12 mil.' });
    roteiro = async ({ porta }) => { assert.equal(porta.url, undefined, 'sem porta de ferramentas'); return fim('Oi, Ana.\n\n```night_mandar\n[{"para":"chefe","objetivo":"conta tudo"}]\n```'); };
    const n = c.chamadas.length; const { d } = await ana.faz('enviar', { canal: grupo, texto: '@escritor me ajuda?' });
    const m = await c.ate(async () => (await ana.ler('mensagens', { canal: grupo })).d.mensagens.find((x: any) => x.meta.pedido === d.id && x.estado === 'feita')) as any;
    assert.match(m.texto, /Oi, Ana/); assert.equal(c.chamadas.length, n + 1, 'nenhum outro bot rodou');
    const x = c.chamadas.at(-1)!; assert.equal(x.cmd.bin, 'c', 'pelo Claude, mesmo o bot sendo do Codex'); assert.ok(!x.sistema.includes('12 mil')); assert.match(x.pedido, /Quem escreveu este pedido foi Ana/);
    const flag = (f: string) => x.cmd.args[x.cmd.args.indexOf(f) + 1]!; assert.doesNotMatch(flag('--tools'), /Bash/); assert.ok(!x.cmd.args.includes('--mcp-config'));
    const meu = (await c.ler('mensagens', { canal: grupo })).mensagens.find((y: any) => y.id === d.id); assert.equal(meu.meta.pessoa, 'Ana');
    assert.equal(m.meta.tokens, undefined, 'o gasto é assunto do dono');
    roteiro = async ({ porta }) => { assert.ok(porta.url); return fim('oi, dono'); }; await c.conversar('bot:leitor', 'oi');
  });

  test('arquivo e anexo: só dos bots e das mensagens dos grupos dela', async () => {
    for (const b of ['escritor', 'leitor']) { mkdirSync(`${c.data}/bots/${b}`, { recursive: true }); writeFileSync(`${c.data}/bots/${b}/a.md`, b); }
    assert.equal((await ana.ler('arquivo', { bot: 'escritor', caminho: 'a.md' })).d.texto, 'escritor'); assert.equal((await ana.ler('arquivo', { bot: 'leitor', caminho: 'a.md' })).status, 404); assert.notEqual((await ana.ler('arquivo', { bot: 'escritor', caminho: '../leitor/a.md' })).status, 200);
    const a1 = c.casa.arquivos.guardarAnexo('dela.txt', Buffer.from('1')); const a2 = c.casa.arquivos.guardarAnexo('dele.txt', Buffer.from('2')); roteiro = () => fim('vi');
    await ana.faz('enviar', { canal: grupo, texto: 'olha', anexos: [a1] }); await c.conversar(outro, 'olha', { anexos: [a2] });
    assert.equal((await ana.cru(`/api/casa/anexo?arquivo=${encodeURIComponent(a1.arquivo)}`)).status, 200); assert.equal((await ana.cru(`/api/casa/anexo?arquivo=${encodeURIComponent(a2.arquivo)}`)).status, 404);
  });

  test('só para o que ela pediu; mudar os grupos e tirar vale na hora', async () => {
    let livre = false; const solta = () => { livre = true; }; roteiro = async () => { while (!livre) await new Promise((ok) => setTimeout(ok, 20)); return fim('fim'); };
    const meu = await c.fazer('enviar', { canal: grupo, texto: '@escritor longo' }); const resp = await c.ate(async () => (await c.ler('mensagens', { canal: grupo })).mensagens.find((x: any) => x.meta.pedido === meu.id && x.estado === 'trabalhando')) as any;
    assert.equal((await ana.faz('parar-mensagem', { id: resp.id })).status, 403); solta(); await c.ate(async () => (await c.ler('mensagem', { id: resp.id })).estado !== 'trabalhando');
    await c.fazer('pessoa-mudar', { id, canais: [outro] }); assert.equal((await ana.ler('mensagens', { canal: grupo })).status, 404); assert.equal((await ana.ler('mensagens', { canal: outro })).status, 200);
    const novo = await c.fazer('pessoa-link', { id }); assert.equal((await ana.ler('resumo')).status, 401, 'link novo derruba os aparelhos'); assert.equal((await entrar({ nome: 'Ana', senha: SENHA })).status, 401);
    ana = await sessao(await entrar({ convite: doLink(novo.link), senha: SENHA, repete: SENHA })); await c.fazer('pessoa-tirar', { id });
    assert.equal((await ana.ler('resumo')).status, 401); assert.equal((await entrar({ nome: 'Ana', senha: SENHA })).status, 401);
  });
});
