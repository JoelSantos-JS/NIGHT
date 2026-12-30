// Usar o computador, ensinar mostrando e app com endereço próprio.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { arriscado, Computador, lerTecla, MaoLinux, type Gesto, type Mao } from '../src/casa/computador.ts';
import { citou } from '../src/casa/porta-de-ferramentas.ts';
import { acharNavegador } from '../src/casa/navegador.ts';
import { Sites } from '../src/casa/sites.ts';
import { lerZip } from '../src/casa/zip.ts';
import { ficha, fim, montarCasa, type Roteiro } from './casa-ajuda.ts';

const mao = () => { const x = { largura: 2560, altura: 1440, x: 5, y: 5, feitos: [] as Gesto[] }; const m: Mao = { disponivel: () => true, medir: async () => ({ ...x, janela: 'Bloco' }), foto: async () => Buffer.from('png'), fazer: async (g) => { x.feitos.push(g); if (g.x !== undefined) { x.x = g.x; x.y = g.y!; } } }; return { x, m }; };
const pode = async () => null;

test('a medida da foto volta ao tamanho da tela, e fora dela não clica', async () => {
  const { x, m } = mao(); const c = new Computador(m, 0); await assert.rejects(c.usar({ acao: 'clicar', x: 1, y: 1, oque: 'abrir o menu' }, pode), /tela_ver/);
  assert.equal((await c.ver()).largura, 1280); await c.usar({ acao: 'clicar', x: 640, y: 360, oque: 'abrir o menu' }, pode); assert.deepEqual([x.feitos[0]!.x, x.feitos[0]!.y], [1280, 720]);
  await assert.rejects(c.usar({ acao: 'clicar', x: 1300, y: 10, oque: 'abrir' }, pode), /medida da última foto/); await assert.rejects(c.usar({ acao: 'tecla', tecla: 'ctrl+;rm', oque: 'x' }, pode), /não conheço a tecla/); assert.equal(x.feitos.length, 1);
});
test('a pessoa mexeu no mouse: não faz nada e olha de novo', async () => {
  const { x, m } = mao(); const c = new Computador(m, 0); await c.ver(); x.x = 900; const r = await c.usar({ acao: 'clicar', x: 1, y: 1, oque: 'abrir' }, pode); assert.match('recusa' in r ? r.recusa : '', /mexeu no mouse/); assert.equal(x.feitos.length, 0); await c.ver(); await c.usar({ acao: 'clicar', x: 1, y: 1, oque: 'abrir' }, pode); assert.equal(x.feitos.length, 1);
});
test('o que compra, manda ou apaga pergunta; o resto não', async () => {
  for (const [oque, sim] of [['clicar em Enviar', true], ['clicar em Comprar agora', true], ['apagar a foto', true], ['abrir a pasta', false], ['clicar em Salvar', false]] as const) assert.equal(arriscado({ acao: 'clicar', oque }), sim, oque);
  assert.equal(arriscado({ acao: 'clicar', oque: 'ok', muda_fora: true }), true);
  const { x, m } = mao(); const c = new Computador(m, 0); await c.ver(); const r = await c.usar({ acao: 'clicar', x: 1, y: 1, oque: 'clicar em Enviar' }, async () => 'o Joel disse não'); assert.ok('recusa' in r); assert.equal(x.feitos.length, 0);
  assert.deepEqual(lerTecla('ctrl+s'), [['ctrl', 17], ['s', 83]]);
});
test('na conversa: um sim vale para o pedido, e o convidado e a rotina não têm a tela', async () => {
  let roteiro: Roteiro = () => fim('oi'); const { x, m } = mao(); let nomes: string[] = [];
  const c = await montarCasa((r) => roteiro(r), [ficha('dr-night', { comanda: true }), ficha('escritor')], { tela: m });
  try {
    roteiro = async ({ porta }) => { nomes = (await porta!.pedir('tools/list')).result.tools.map((t: any) => t.name); assert.match((await porta!.usar('tela_usar', { acao: 'clicar', oque: 'abrir' })).texto, /veja a tela antes/); const v = await porta!.usar('tela_ver', { para: 'olhar a planilha aberta' }); assert.equal(v.erro, false); await porta!.usar('tela_usar', { acao: 'escrever', texto: 'oi', oque: 'escrever na célula' }); return fim('feito'); };
    const vai = c.conversar('bot:dr-night', 'olha a minha planilha'); const a = await c.ate(async () => (await c.ler('inicio')).aprovacoes[0]); assert.match(a.resumo, /usar a sua tela/); assert.match(a.detalhe, /planilha aberta/); await c.fazer('aprovar', { id: a.id, sim: true }); await vai;
    assert.ok(nomes.includes('tela_ver')); assert.equal(x.feitos.length, 1); assert.equal((await c.ler('inicio')).aprovacoes.length, 0);
    roteiro = async ({ porta }) => { nomes = (await porta!.pedir('tools/list')).result.tools.map((t: any) => t.name); return fim('oi'); }; await c.conversar('bot:escritor', 'oi'); assert.ok(!nomes.includes('tela_ver'));
  } finally { await c.fechar(); }
});
test('só ele mandando: a ordem vale como o sim, só o Dr. Lune tem a tela, e olhar não é mexer', async () => {
  // Quem entende é o bot; o programa só confere que o trecho que ele cita é mesmo da mensagem do Joel.
  for (const [msg, trecho, vale] of [['Cara, dá uma OLHADA aí no que tá aberto', 'dá uma olhada aí', true], ['olha minha tela', 'olha minha tela.', true], ['bom dia', 'olha minha tela', false], ['', 'olha minha tela', false], ['oi', 'oi', false], ['olha', undefined, false]] as const) assert.equal(citou(msg, trecho), vale, msg);
  let roteiro: Roteiro = () => fim('oi'); const { x, m } = mao(); let nomes: string[] = []; const voltas: string[] = []; let pede = 'olha minha tela';
  const lista = async (porta: any) => { nomes = (await porta!.pedir('tools/list')).result.tools.map((t: any) => t.name); };
  const c = await montarCasa((r) => roteiro(r), [ficha('dr-night', { comanda: true }), ficha('caixa', { navegador: true })], { tela: m, perguntar: async (p) => { const dono = /<dono>([^<]*)/.exec(p)?.[1] ?? ''; return `{"pediu": ${/<acao>Ver a tela/.test(p) ? /olha minha tela|escreve/.test(dono) : /escreve/.test(dono)}}`; } });
  const aberto = async () => (await c.ler('inicio')).aprovacoes;
  try {
    roteiro = async ({ porta }) => { await lista(porta); const v = await porta!.usar('tela_ver', { para: 'ver o erro que ele falou', guardar: true, pedido_dele: 'olha minha tela' }); voltas.push(v.texto); return fim('vi'); };
    const olhando = c.conversar('bot:dr-night', 'olha minha tela');
    const guardar = await c.ate(async () => (await aberto())[0]);
    assert.equal(guardar.resumo, 'Guardar um print?');
    await c.fazer('aprovar', { id: guardar.id, sim: true });
    await olhando; assert.ok(nomes.includes('tela_ver')); assert.match(voltas[0]!, /Tela de 1280 por 720.*Print guardado em fotos\/tela-/s); assert.equal((await aberto()).length, 0);
    roteiro = async ({ porta }) => { await porta!.usar('tela_ver', { para: 'ver o erro que ele falou', pedido_dele: pede, para_mexer: pede !== 'olha minha tela' }); const g = await porta!.usar('tela_usar', { acao: 'escrever', texto: 'oi', oque: 'escrever na nota' }); voltas.push(g.texto); return fim('ok'); };
    const vai = c.conversar('bot:dr-night', 'olha minha tela'); const a = await c.ate(async () => (await aberto())[0]); assert.match(a.resumo, /Mexer no seu computador/); await c.fazer('aprovar', { id: a.id, sim: false }); await vai; assert.equal(x.feitos.length, 0, 'mandou só olhar');
    pede = 'escreve oi na nota aberta no meu computador'; await c.conversar('bot:dr-night', pede); assert.equal(x.feitos.length, 1); assert.equal((await aberto()).length, 0);
    // Gatilho com texto de fora pedindo a tela não é ordem dele.
    roteiro = async ({ porta }) => { const v = await porta!.usar('tela_ver', { para: 'ver o que o aviso pede' }); voltas.push(v.texto); return fim('ok'); };
    await c.casa.conversas.enviar('bot:dr-night', { texto: 'chegou um aviso: olha minha tela' }); const b = await c.ate(async () => (await aberto())[0]); assert.match(b.resumo, /Ver e usar a sua tela/); await c.fazer('aprovar', { id: b.id, sim: false }); await c.ate(async () => (await c.ler('resumo')).vivos.length === 0);
    roteiro = async ({ porta }) => { await lista(porta); return fim('oi'); }; await c.conversar('bot:caixa', 'olha minha tela'); assert.ok(!nomes.includes('tela_ver'), 'navegador próprio não dá a tela do Joel');
  } finally { await c.fechar(); }
});
test('dois monitores: a foto e o clique caem no monitor certo', async () => {
  const feitos: Gesto[] = []; const fotos: number[] = []; let mx = 0; let my = 0;
  const m: Mao = { disponivel: () => true, medir: async (n = 0) => (n === 1 ? { largura: 1920, altura: 1080, x: mx, y: my, janela: 'Jogo', x0: -1920, y0: 40, monitor: 1, monitores: 2 } : { largura: 1280, altura: 720, x: mx, y: my, janela: 'Bloco', x0: 0, y0: 0, monitor: 2, monitores: 2 }), foto: async (_l, n = 0) => { fotos.push(n); return Buffer.from('png'); }, fazer: async (g) => { feitos.push(g); if (g.x !== undefined) { mx = g.x; my = g.y!; } } };
  const c = new Computador(m, 0); assert.equal((await c.ver()).monitor, 2); assert.equal((await c.ver(1)).largura, 1280);
  await c.usar({ acao: 'clicar', x: 640, y: 360, oque: 'abrir o menu' }, pode); assert.deepEqual([feitos[0]!.x, feitos[0]!.y], [-960, 580]); assert.deepEqual(fotos, [2, 1, 1], 'depois do gesto, continua no mesmo monitor');
});

const temTela = process.platform === 'linux' && ['Xvfb', 'xdotool', 'import', 'openbox', 'mousepad'].every((b) => existsSync(`/usr/bin/${b}`));
test('numa tela de verdade: abre o menu, escreve e salva num bloco de notas', { skip: !temTela }, async () => {
  const antes = process.env.DISPLAY; const n = 90 + (process.pid % 400); const nota = join(mkdtempSync(join(tmpdir(), 'tela-')), 'nota.txt'); writeFileSync(nota, 'velho'); const filhos = [spawn('Xvfb', [`:${n}`, '-screen', '0', '1600x900x24'], { stdio: 'ignore' })]; const dorme = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
  try {
    process.env.DISPLAY = `:${n}`; await dorme(800); filhos.push(spawn('openbox', [], { stdio: 'ignore' })); await dorme(500); filhos.push(spawn('dbus-run-session', ['mousepad', '--disable-server', nota], { stdio: 'ignore' }));
    const m = new MaoLinux(); assert.ok(m.disponivel()); const c = new Computador(m, 500); let t = await c.ver(); for (let i = 0; i < 40 && !/nota\.txt/.test(t.janela); i++) { await dorme(300); t = await c.ver(); }
    assert.match(t.janela, /nota\.txt/); assert.deepEqual([t.largura, t.altura, t.png.subarray(1, 4).toString()], [1280, 720, 'PNG']);
    await c.usar({ acao: 'tecla', tecla: 'ctrl+a', oque: 'selecionar o texto' }, pode); await c.usar({ acao: 'escrever', texto: 'Pão às 7h, 3 dúzias\nBeto pagou', oque: 'escrever a nota' }, pode); const r = await c.usar({ acao: 'tecla', tecla: 'ctrl+s', oque: 'salvar' }, pode);
    if (process.env.FOTOS && 'png' in r) writeFileSync(join(process.env.FOTOS, 'tela-real.png'), r.png); assert.equal(readFileSync(nota, 'utf8').trim(), 'Pão às 7h, 3 dúzias\nBeto pagou');
  } finally { for (const f of filhos.reverse()) f.kill('SIGKILL'); if (antes === undefined) delete process.env.DISPLAY; else process.env.DISPLAY = antes; }
});

test('ensinar mostrando: anota pelo nome, sem senha, e o bot faz sozinho depois', { skip: !acharNavegador() }, async () => {
  const lojas: string[] = [];
  const loja = http.createServer((q, r) => { const u = new URL(q.url!, 'http://x'); if (u.pathname === '/ok') lojas.push(`${u.searchParams.get('c')}|${u.searchParams.get('v')}`); r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(u.pathname === '/ok' ? '<title>Vendas</title><h1>Venda anotada</h1><a href="/">Voltar</a>' : '<title>Loja</title><style>*{font-size:20px}label,button{display:block;margin:12px}</style><form action="/ok"><label>Cliente <input name=c></label><label>Valor <input name=v></label><label>PIN <input type=password name=p></label><button>Anotar venda</button></form>'); });
  await new Promise<void>((ok) => loja.listen(0, '127.0.0.1', ok)); const base = `http://127.0.0.1:${(loja.address() as any).port}`; let roteiro: Roteiro = () => fim('oi'); let visto = '';
  const c = await montarCasa((r) => roteiro(r), [ficha('dr-night', { comanda: true }), ficha('caixa', { navegador: true })], { navegador: { permitido: async () => null } });
  try {
    const nav = c.casa.navegadores!; await c.fazer('ensinar', { bot: 'caixa' }); const age = (d: object) => c.fazer('navegador-agir', { bot: 'caixa', ...d });
    await age({ tipo: 'ir', url: `${base}/?sessao=segredo123` }); const onde = async (sel: string) => { const b = (await (nav as any).abas.get('caixa').page.locator(sel).boundingBox()); return { x: (b.x + b.width / 2) / 1280, y: (b.y + b.height / 2) / 800 }; };
    await age({ tipo: 'clique', ...(await onde('[name=c]')) }); await age({ tipo: 'texto', texto: 'Mari' }); await age({ tipo: 'texto', texto: 'a Lima' }); await age({ tipo: 'clique', ...(await onde('[name=v]')) }); await age({ tipo: 'texto', texto: '400' }); await age({ tipo: 'tecla', tecla: 'Backspace' }); await age({ tipo: 'clique', ...(await onde('[name=p]')) }); await age({ tipo: 'texto', texto: '9876' }); await age({ tipo: 'clique', ...(await onde('button')) });
    const passos: string[] = (await c.ler('navegadores'))[0].ensinando; assert.deepEqual(passos, [`Abre ${base}/`, 'Escreve "Maria Lima" em "Cliente"', 'Escreve "40" em "Valor"', 'Preenche "PIN" (é senha: não foi gravada)', 'Clica no botão "Anotar venda"']);
    roteiro = async ({ porta, pedido }) => { visto = pedido; const r = await porta!.usar('ensinado_guardar', { nome: 'anotar-venda', descricao: 'Anota uma venda na loja.', texto: '# Anotar venda\n\n1. Abra a loja.\n2. Escreva Cliente e Valor.\n3. Clique em Anotar venda.' }); assert.equal(r.erro, false, r.texto); return fim('Aprendi.'); };
    await c.fazer('ensinar-pronto', { bot: 'caixa', oque: 'anotar uma venda' }); await c.ate(async () => (await c.ler('habilidade', { nome: 'anotar-venda' }).catch(() => null)));
    assert.match(visto, /Escreve "Maria Lima" em "Cliente"/); assert.ok(!/9876|segredo123/.test(visto), 'senha e código da sessão ficam de fora'); assert.ok(c.casa.bot('caixa')!.skills.includes('anotar-venda'));
    let voltas: string[] = []; await c.ate(async () => (await c.ler('resumo')).vivos.length === 0);
    roteiro = async ({ porta }) => { const l = async (n: string, a: object) => { const r = await porta!.usar(n, a); voltas.push(r.texto); return r.texto; }; const p = await l('navegador_abrir', { endereco: base }); const it = (re: RegExp) => Number(re.exec(p)![1]); await l('navegador_escrever', { item: it(/\[(\d+)\] campo text: Cliente/), texto: 'Ana' }); await l('navegador_escrever', { item: it(/\[(\d+)\] campo text: Valor/), texto: '55' }); await l('navegador_clicar', { item: it(/\[(\d+)\] botão: Anotar venda/) }); return fim('Anotada.'); };
    await c.conversar('bot:caixa', 'anota: Ana, 55'); assert.deepEqual(lojas, ['Maria Lima|40', 'Ana|55']); assert.match(voltas.at(-1)!, /Venda anotada/);
  } finally { await c.fechar(); loja.close(); }
});

test('app com endereço próprio: abre aqui na hora, e na internet só com o sim, no mesmo endereço', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'site-')); const de = join(pasta, 'jogo'); mkdirSync(join(de, 'img'), { recursive: true }); writeFileSync(join(de, 'index.html'), '<h1>v1</h1>'); writeFileSync(join(de, 'img', 'a.svg'), '<svg/>'); writeFileSync(join(de, '.env'), 'CHAVE=x'); writeFileSync(join(de, 'servidor.py'), 'x');
  const pedidos: string[] = []; const zips: string[][] = [];
  const api = http.createServer((q, r) => { const b: Buffer[] = []; q.on('data', (d) => b.push(d)).on('end', () => { pedidos.push(`${q.method} ${q.url} ${q.headers.authorization}`); r.setHeader('content-type', 'application/json'); if (q.url === '/sites') return r.end('{"id":"s1"}'); if (q.method === 'POST') { zips.push(lerZip(Buffer.concat(b)).map((x) => x.nome)); return r.end('{"id":"d1","state":"uploaded"}'); } if (q.method === 'DELETE') { r.statusCode = 200; return r.end('{}'); } r.end('{"id":"d1","state":"ready","ssl_url":"https://cobra.netlify.app"}'); }); });
  await new Promise<void>((ok) => api.listen(0, '127.0.0.1', ok)); let token: string | null = null; let noAr = '';
  const s = new Sites({ pasta: join(pasta, 'ar'), token: () => token, api: `http://127.0.0.1:${(api.address() as any).port}`, esperaMs: 1, abrir: async () => ({ ok: true, texto: noAr }) });
  try {
    const a = s.colocar('design', de, 'jogo', 'Cobra da Feira!'); assert.equal(a.nome, 'cobra-da-feira'); assert.match(readFileSync(s.arquivo('cobra-da-feira', '/')!, 'utf8'), /v1/); assert.ok(s.arquivo('cobra-da-feira', '/img/a.svg')); for (const x of ['/.env', '/servidor.py', '/../sites.json', '/%2e%2e/sites.json', '/%2e%2e%2fsites.json']) assert.equal(s.arquivo('cobra-da-feira', x), null, x);
    assert.throws(() => s.colocar('video', de, 'jogo', 'cobra da feira'), /já existe um app/); await assert.rejects(s.publicar('cobra-da-feira'), /falta conectar/); token = 'tk';
    noAr = '<h1>Página não encontrada</h1>'; assert.equal((await s.publicar('cobra-da-feira')).abriu, false, 'a Netlify dizer que recebeu não basta'); zips.length = 0; noAr = '<h1>v1</h1>'; { const p = await s.publicar('cobra-da-feira'); assert.equal(p.url, 'https://cobra.netlify.app'); assert.equal(p.abriu, true); } assert.deepEqual(zips[0]!.sort(), ['img/a.svg', 'index.html']);
    writeFileSync(join(de, 'index.html'), '<h1>v2</h1>'); assert.match(readFileSync(s.arquivo('cobra-da-feira', '/')!, 'utf8'), /v1/, 'mexer na pasta não muda o que está no ar'); assert.equal(s.colocar('design', de, 'jogo', 'cobra-da-feira').mudou, true); assert.equal((await s.publicar('cobra-da-feira')).abriu, false, 'a versão anterior não confirma a nova'); assert.equal(pedidos.filter((p) => p.startsWith('POST /sites ')).length, 1, 'o mesmo endereço');
    assert.throws(() => s.tirar('cobra-da-feira'), /internet primeiro/); await s.tirarDoAr('cobra-da-feira'); s.tirar('cobra-da-feira'); assert.equal(s.listar().length, 0);
  } finally { api.close(); }
});
test('pela conversa: o endereço abre de verdade, separado do painel, e publicar espera o sim', async () => {
  let r = { texto: '' }; const c = await montarCasa(async ({ porta, cmd }) => { mkdirSync(join(cmd.cwd!, 'cobra'), { recursive: true }); writeFileSync(join(cmd.cwd!, 'cobra', 'index.html'), '<title>Cobra</title>oi'); r = await porta!.usar('app_no_ar', { pasta: 'cobra', nome: 'cobra' }); await porta!.usar('app_no_ar', { pasta: '../..', nome: 'fora' }).then((x) => assert.ok(x.erro)); return fim('feito'); }, [ficha('dr-night', { comanda: true })]);
  try {
    await c.conversar('bot:dr-night', 'faz a cobra'); const porta = new URL(c.base).port; assert.match(r.texto, new RegExp(`http://cobra\\.localhost:${porta}/`));
    const pega = (host: string, caminho: string) => new Promise<[number, string]>((ok) => { http.get({ host: '127.0.0.1', port: Number(porta), path: caminho, headers: { host } }, (x) => { let t = ''; x.on('data', (d) => { t += d; }).on('end', () => ok([x.statusCode!, t])); }); });
    assert.deepEqual(await pega(`cobra.localhost:${porta}`, '/'), [200, '<title>Cobra</title>oi']); assert.equal((await pega(`cobra.localhost:${porta}`, '/painel'))[0], 404); assert.equal((await pega(`outro.localhost:${porta}`, '/'))[0], 404); assert.equal((await pega(`cobra.exemplo.com:${porta}`, '/'))[0], 403);
    assert.equal((await c.ler('sites')).sites[0].nome, 'cobra');
  } finally { await c.fechar(); }
});

test('duas publicações do mesmo app saem uma depois da outra', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'site-')), de = join(pasta, 'loja'); mkdirSync(de); writeFileSync(join(de, 'index.html'), 'um');
  const s = new Sites({ pasta: join(pasta, 'ar'), token: () => null });
  s.colocar('design', de, 'loja', 'loja');
  let juntas = 0, maximo = 0; const foi: string[] = [];
  (s as unknown as { publicarAgora: (n: string, em: string, a: { dados: Buffer }[]) => Promise<void> }).publicarAgora = async (_n, _em, a) => {
    foi.push(a[0]!.dados.toString()); maximo = Math.max(maximo, ++juntas); await new Promise(ok => setTimeout(ok, 5)); juntas--;
  };
  const todas = [s.publicar('loja'), s.publicar('loja')];
  writeFileSync(join(de, 'index.html'), 'dois, sem aprovação'); s.colocar('design', de, 'loja', 'loja');
  await Promise.all(todas);
  assert.equal(maximo, 1);
  assert.deepEqual(foi, ['um', 'um'], 'vai a versão aprovada');
});
