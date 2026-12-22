import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { chamados, notaPorPapel, textoDaConversa } from '../src/casa/conversas.ts';
import { fim, montarCasa, usou, type Roteiro } from './casa-ajuda.ts';

describe('conversas: o que decide', () => {
  test('quem foi chamado com @, sem e-mail nem nome que não existe', () => {
    const b = ['chefe', 'dr-night', 'design'];
    assert.deepEqual(chamados('@design e @Chefe, vejam', b), ['design', 'chefe']);
    assert.deepEqual(chamados('fala com joel@design.com e @ninguem', b), []);
    assert.deepEqual(chamados('oi @todos', b), b);
    assert.deepEqual(chamados('(@dr-night)', b), ['dr-night']);
  });
  test('nota pelas palavras do papel', () => {
    const bot = (nome: string, titulo: string, Papel: string) => ({ nome, titulo, skills: [], secoes: { Papel, Entradas: '' } as any });
    const n = notaPorPapel('escreve uma headline para a página', [bot('trafego', 'Lê anúncios', 'campanhas'), bot('marketing', 'Escreve headline e copy', 'página de vendas')]);
    assert.equal(n[0]!.nome, 'marketing');
  });
  test('as linhas de controle não aparecem no texto', () => {
    assert.equal(textoDaConversa('Fiz a página.\n\nStatus: pronto\nResultado: ficou curta\nProva: abri o arquivo\nChecagem 1: ok'), 'Fiz a página.\n\nficou curta');
    assert.equal(textoDaConversa('**Objetivo:** a página.\n\n**Checagens:**\n1. Tem preço?\n2. Tem link?\n\n---\n\n1. Primeira opção\n2. Segunda'), '1. Primeira opção\n2. Segunda');
    assert.equal(textoDaConversa('Objetivo: x.\nChecagens:\n1. a?\n\nNão vale a pena.\nStatus: pronto'), 'Não vale a pena.');
    assert.equal(textoDaConversa('O Objetivo: é vender'), 'O Objetivo: é vender');
  });
});

describe('conversas pelo servidor', () => {
  let c: Awaited<ReturnType<typeof montarCasa>>; let roteiro: Roteiro = () => fim('oi');
  before(async () => { c = await montarCasa((x) => roteiro(x)); });
  after(() => c.fechar());

  test('papo passa direto; a conversa de antes vai junto na próxima', async () => {
    roteiro = () => fim('Prefiro o azul.');
    const [m] = await c.conversar('bot:escritor', 'azul ou verde?');
    assert.equal(m.estado, 'feita'); assert.equal(m.texto, 'Prefiro o azul.');
    await c.conversar('bot:escritor', 'por quê?');
    assert.match(c.chamadas.at(-1)!.pedido, /Joel: azul ou verde\?[\s\S]*escritor \(você\): Prefiro o azul\./);
    assert.equal((await c.ler('tarefas')).tarefas.length, 0, 'conversa não enche o quadro');
  });

  test('uma coisa por vez: a segunda espera na fila, dá para tirar da fila e parar a primeira', async () => {
    let solta!: () => void; const preso = new Promise<void>((ok) => { solta = ok; });
    roteiro = async ({ sinal }) => { await Promise.race([preso, new Promise((ok) => sinal.addEventListener('abort', ok, { once: true }))]); return fim('pronto'); };
    await c.fazer('enviar', { canal: 'bot:leitor', texto: 'um' }); await c.fazer('enviar', { canal: 'bot:leitor', texto: 'dois' });
    const deles = async () => (await c.ler('mensagens', { canal: 'bot:leitor' })).mensagens.filter((m: any) => m.autor === 'leitor');
    const [a, b] = await c.ate(async () => { const l = await deles(); return l[0]?.estado === 'trabalhando' && l[1]?.estado === 'fila' ? l : null; });
    assert.match((await c.fazer('parar-mensagem', { id: b.id })).texto, /fila/);
    await c.fazer('parar-mensagem', { id: a.id });
    await c.ate(async () => (await deles()).every((m: any) => m.estado === 'parada'));
    solta(); roteiro = () => fim('agora foi');
    await c.fazer('de-novo', { id: a.id });
    await c.ate(async () => (await deles()).at(-1).texto === 'agora foi');
  });

  test('ao vivo: o passo de agora chega pela linha de eventos', async () => {
    const ctrl = new AbortController(); const r = await fetch(`${c.base}/api/casa/eventos`, { signal: ctrl.signal }); const vistos: any[] = [];
    void (async () => { let resto = ''; for await (const p of r.body as any) { resto += Buffer.from(p).toString(); const l = resto.split('\n\n'); resto = l.pop()!; for (const x of l) if (x.startsWith('data: ')) vistos.push(JSON.parse(x.slice(6))); } })().catch(() => undefined);
    roteiro = async ({ sair }) => { sair(usou('Read', { file_path: 'briefing.md' })); await new Promise((ok) => setTimeout(ok, 60)); return fim('li'); };
    await c.conversar('bot:escritor', 'lê aí'); ctrl.abort();
    assert.ok(vistos.some((e) => e.tipo === 'vivo' && /Read.*briefing/.test(e.ferramenta ?? '')), JSON.stringify(vistos).slice(0, 500));
  });

  test('grupo: @ chama quem você quer, @todos chama todo mundo, e no fio responde quem já estava', async () => {
    roteiro = ({ sistema }) => fim(`aqui é o ${/Você é o bot "([\w-]+)"/.exec(sistema)![1]}`);
    const g = await c.fazer('grupo-novo', { nome: 'Lançamento', topico: 'oferta de janeiro', bots: ['chefe', 'escritor', 'leitor'] });
    const [m] = await c.conversar(g.id, '@leitor o que achou?');
    assert.equal(m.autor, 'leitor'); assert.match(c.chamadas.at(-1)!.pedido, /Grupo "Lançamento" \(oferta de janeiro\), com chefe, escritor, leitor/);
    assert.deepEqual((await c.conversar(g.id, '@todos digam oi')).map((x) => x.autor).sort(), ['chefe', 'escritor', 'leitor']);
    assert.equal((await c.conversar(g.id, 'escreve um anúncio com copy curta'))[0].autor, 'escritor');
    assert.equal((await c.conversar(g.id, 'e aí?', { fio: m.id }))[0].autor, 'leitor');
    assert.equal((await c.ler('mensagens', { canal: g.id })).fios[m.id], 2);
    await assert.rejects(c.fazer('grupo-novo', { nome: 'x', bots: ['ninguem'] }), /pelo menos um bot/);
  });

  test('arquivo mandado chega ao bot pelo caminho; caminho inventado é recusado', async () => {
    roteiro = () => fim('vi');
    const r = await fetch(`${c.base}/api/casa/anexo?nome=..%2F..%2Fpasswd.txt`, { method: 'POST', headers: { origin: c.base, 'x-night': c.token }, body: 'oferta de R$ 19' }); const a = await r.json() as any;
    assert.equal(a.nome, 'passwd.txt');
    await c.conversar('bot:escritor', 'olha', { anexos: [a] });
    assert.match(c.chamadas.at(-1)!.pedido, /Arquivos que o Joel mandou junto[\s\S]*passwd\.txt/);
    const aberto = await fetch(`${c.base}/api/casa/anexo?arquivo=${encodeURIComponent(a.arquivo)}`);
    assert.equal(await aberto.text(), 'oferta de R$ 19'); assert.match(aberto.headers.get('content-security-policy')!, /sandbox/);
    for (const ruim of ['../time/chefe/BOT.md', '/etc/passwd', `${a.arquivo}/../../../bots-regras.json`]) await assert.rejects(c.fazer('enviar', { canal: 'bot:escritor', texto: 'x', anexos: [{ arquivo: ruim }] }));
  });

  test('NIGHT responde na conversa dele; reação liga e desliga; aviso some quando a conversa é lida', async () => {
    const { id } = await c.fazer('enviar', { canal: 'night', texto: 'oi' });
    const m = await c.ate(async () => (await c.ler('mensagens', { canal: 'night' })).mensagens.find((x: any) => x.meta.pedido === id && x.estado === 'feita'));
    assert.equal(m.texto, 'NIGHT: oi');
    assert.equal((await c.fazer('reagir', { id: m.id, emoji: '👍' })).reacoes.length, 1); assert.equal((await c.fazer('reagir', { id: m.id, emoji: '👍' })).reacoes.length, 0);
    await assert.rejects(c.fazer('reagir', { id: m.id, emoji: '<b>' }));
    await c.casa.avisar({ tipo: 'x', titulo: 'olha', onde: 'night' }); const antes = (await c.ler('resumo')).avisosNovos; assert.ok(antes >= 1);
    await c.fazer('li', { canal: 'night' }); assert.equal((await c.ler('resumo')).avisosNovos, antes - 1);
  });

  test('sem o token ou de outro site, nada muda', async () => {
    assert.equal((await c.post('enviar', { canal: 'night', texto: 'x' }, { 'x-night': 'errado' })).status, 403);
    assert.equal((await c.post('enviar', { canal: 'night', texto: 'x' }, { origin: 'https://mau.com' })).status, 403);
    assert.equal((await fetch(`${c.base}/api/casa/enviar`, { method: 'POST', headers: { 'x-night': c.token }, body: '{}' })).status, 403);
  });

  test('o que estava no meio quando o Night fechou fica parado, e procurar acha', async () => {
    const pedido = await c.casa.store.criarMensagem({ canal: 'bot:chefe', autor: 'voce', texto: 'relatório do jacarandá' });
    const m = await c.casa.store.criarMensagem({ canal: 'bot:chefe', autor: 'chefe', texto: '', estado: 'trabalhando', meta: { pedido: pedido.id } });
    await c.casa.conversas.abrir(); assert.equal((await c.casa.store.mensagem(m.id))!.estado, 'parada');
    assert.equal((await c.ler('procurar', { q: 'JACARAND' })).mensagens[0].canalNome, 'chefe');
    assert.equal((await c.ler('procurar', { q: '100%_' })).mensagens.length, 0);
  });
});
