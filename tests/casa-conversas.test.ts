import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { chamados, decisaoEm, erroSimples, notaPorPapel, textoDaConversa } from '../src/casa/conversas.ts';
import { fim, linha, montarCasa, usou, type Roteiro } from './casa-ajuda.ts';

describe('conversas: o que decide', () => {
  test('quem foi chamado com @, sem e-mail nem nome que não existe', () => {
    const b = ['chefe', 'dr-night', 'design'];
    assert.deepEqual(chamados('@design e @Chefe, vejam', b), ['design', 'chefe']);
    assert.deepEqual(chamados('fala com joel@design.com e @ninguem', b), []);
    assert.deepEqual(chamados('oi @todos', b), b);
    assert.deepEqual(chamados('(@dr-night)', b), ['dr-night']);
  });
  test('sim e não só em frase curta e clara; erro em palavras simples', () => {
    assert.deepEqual(['pode mandar', 'Sim!', 'não', 'pode mandar mas muda o título', 'sim, só que mais curto'].map(decisaoEm), ['sim', 'sim', 'nao', null, null]);
    assert.match(erroSimples("You've hit your usage limit", 'codex'), /ChatGPT chegou no limite/); assert.match(erroSimples('TypeError: x'), /Continuar/);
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
  before(async () => { c = await montarCasa((x) => roteiro(x), undefined, { perguntar: async () => '["escritor"]' }, { port: Number(process.env.NIGHT_TEST_PORT ?? 0) }); });
  after(() => c.fechar());

  test('papo passa direto; a próxima continua na mesma sessão, e sessão sumida volta com a conversa escrita', async () => {
    roteiro = () => fim('Prefiro o azul.');
    const [m] = await c.conversar('bot:escritor', 'azul ou verde?');
    assert.equal(m.estado, 'feita'); assert.equal(m.texto, 'Prefiro o azul.');
    const arg = (n: string) => { const a = c.chamadas.at(-1)!.cmd.args; const i = a.indexOf(n); return i < 0 ? null : a[i + 1]; };
    const sessao = c.chamadas.at(-1)!.fio; assert.match(sessao!, /^[0-9a-f-]{36}$/);
    await c.conversar('bot:escritor', 'por quê?');
    assert.equal(arg('resume'), sessao); assert.doesNotMatch(c.chamadas.at(-1)!.pedido, /azul ou verde/);
    const antes = c.chamadas.length;
    roteiro = ({ cmd }) => cmd.args.includes('resume') ? linha({ type: 'turn.failed', error: { message: 'thread not found' } }) : fim('Sigo no azul.');
    const [n] = await c.conversar('bot:escritor', 'tem certeza?');
    assert.equal(n.texto, 'Sigo no azul.'); assert.equal(c.chamadas.length, antes + 2);
    assert.match(c.chamadas.at(-1)!.pedido, /Joel: azul ou verde\?[\s\S]*escritor \(você\): Prefiro o azul\./);
    assert.equal((await c.ler('tarefas')).tarefas.length, 0, 'conversa não enche o quadro');
  });

  test('uma coisa por vez: a segunda espera na fila, dá para tirar da fila e parar a primeira', async () => {
    let solta!: () => void; const preso = new Promise<void>((ok) => { solta = ok; });
    roteiro = async ({ sinal }) => { await Promise.race([preso, new Promise((ok) => sinal.addEventListener('abort', ok, { once: true }))]); return fim('pronto'); };
    // Na mesma conversa a segunda entraria no pedido que já corre; de outra conversa (aqui, um fio), espera a vez.
    const { id: um } = await c.fazer('enviar', { canal: 'bot:leitor', texto: 'um' });
    const deles = async (): Promise<any[]> => [...(await c.ler('mensagens', { canal: 'bot:leitor' })).mensagens.filter((m: any) => m.autor === 'leitor'), ...(await c.ler('mensagens', { canal: 'bot:leitor', fio: um })).mensagens.filter((m: any) => m.autor === 'leitor' && m.fio)];
    await c.ate(async () => (await deles())[0]?.estado === 'trabalhando'); await c.fazer('enviar', { canal: 'bot:leitor', texto: 'dois', fio: um });
    const [a, b] = await c.ate(async () => { const l = await deles(); return l[0]?.estado === 'trabalhando' && l[1]?.estado === 'fila' ? l : null; });
    assert.match((await c.fazer('parar-mensagem', { id: b.id })).texto, /fila/);
    await c.fazer('parar-mensagem', { id: a.id });
    await c.ate(async () => (await deles()).every((m: any) => m.estado === 'parada'));
    solta(); roteiro = () => fim('agora foi');
    await c.fazer('de-novo', { id: a.id });
    await c.ate(async () => (await deles()).some((m) => m.texto === 'agora foi'));
  });

  test('mensagem no meio do trabalho muda o pedido e o botão Parar interrompe', async () => {
    let solta!: () => void; const preso = new Promise<void>((ok) => { solta = ok; }); let vez = 0;
    roteiro = async ({ sair, sinal }) => { if (vez++ === 0) { sair(linha({ type: 'assistant', message: { content: [{ type: 'text', text: 'Vou abrir o briefing.' }] } })); sair(usou('Read', { file_path: 'a.md' })); await Promise.race([preso, new Promise((ok) => sinal.addEventListener('abort', ok, { once: true }))]); return fim('Fiz para homens.'); } return fim('Refiz para mulheres.'); };
    const { id } = await c.fazer('enviar', { canal: 'bot:leitor', texto: 'escreve a página' });
    const minha = () => c.ler('mensagens', { canal: 'bot:leitor' }).then((r) => r.mensagens.find((m: any) => m.meta.pedido === id));
    await c.ate(async () => (await minha())?.estado === 'trabalhando' && vez === 1);
    const cursos = await c.ate(async () => { const r = await c.ler('mensagens', { canal: 'bot:leitor' }); return r.cursos?.[0]?.falas?.length ? r.cursos : null; });
    assert.deepEqual(cursos[0].falas, ['Vou abrir o briefing.']);
    await c.fazer('enviar', { canal: 'bot:leitor', texto: 'é para mulheres' }); solta();
    const m = await c.ate(async () => { const x = await minha(); return x.estado === 'feita' ? x : null; });
    assert.equal(m.texto, 'Refiz para mulheres.'); assert.match(c.chamadas.at(-1)!.pedido, /é para mulheres/); assert.ok(c.chamadas.at(-1)!.cmd.args.includes('resume'));
    vez = 0; const nunca = new Promise<void>(() => undefined);
    roteiro = async ({ sinal }) => { vez++; await Promise.race([nunca, new Promise((ok) => sinal.addEventListener('abort', ok, { once: true }))]); return ''; };
    const b = await c.fazer('enviar', { canal: 'bot:leitor', texto: 'outra' }); await c.ate(() => vez === 1);
    const resposta = (await c.ler('mensagens', { canal: 'bot:leitor' })).mensagens.find((x: any) => x.meta.pedido === b.id);
    await c.fazer('parar-mensagem', { id: resposta.id });
    await c.ate(async () => (await c.ler('mensagens', { canal: 'bot:leitor' })).mensagens.find((x: any) => x.meta.pedido === b.id)?.estado === 'parada');
  });

  test('o sim escrito na conversa decide, e o que não é sim nem não volta para o bot como resposta', async () => {
    const d: string[] = [];
    roteiro = async ({ porta }) => { const r = await porta.usar('rodar_comando', { comando: 'echo oi', para: 'ver' }); d.push(r.texto); return fim('ok'); };
    const pede = async (resposta: string) => {
      const { id } = await c.fazer('enviar', { canal: 'bot:escritor', texto: 'roda' });
      await c.ate(async () => (await c.ler('inicio')).aprovacoes?.length === 1);
      await c.fazer('enviar', { canal: 'bot:escritor', texto: resposta });
      await c.ate(async () => (await c.ler('mensagens', { canal: 'bot:escritor' })).mensagens.find((x: any) => x.meta.pedido === id)?.estado === 'feita');
      return d.at(-1)!;
    };
    assert.match(await pede('usa outra pasta'), /usa outra pasta/); assert.match(await pede('não'), /disse não/); assert.match(await pede('pode mandar'), /código 0/);
  });

  test('perguntas de tocar viram a resposta da pessoa, uma vez só; o que guardou aparece', async () => {
    roteiro = async ({ porta }) => { await porta.usar('lembrar', { texto: 'O público é de mulheres.' }); await porta.usar('perguntar', { perguntas: [{ pergunta: 'Qual preço?', opcoes: [{ texto: 'R$ 19' }, { texto: 'R$ 27' }] }] }); return fim('Me diz o preço.'); };
    const [m] = await c.conversar('bot:escritor', 'monta a oferta');
    assert.equal(m.meta.perguntas[0].opcoes.length, 2); assert.equal(m.meta.guardou.length, 1);
    roteiro = () => fim('Fechado.'); await c.fazer('responder-perguntas', { id: m.id, respostas: ['R$ 27'] });
    await c.ate(() => /R\$ 27/.test(c.chamadas.at(-1)!.pedido)); await assert.rejects(c.fazer('responder-perguntas', { id: m.id, respostas: ['R$ 19'] }), /já respondeu/);
    await c.ate(async () => (await c.ler('mensagens', { canal: 'bot:escritor' })).mensagens.at(-1).texto === 'Fechado.');
    assert.equal((await c.ler('mensagens', { canal: 'bot:escritor' })).mensagens.at(-2).meta.digitou, true);
  });

  test('ao vivo: o passo de agora chega pela linha de eventos', async () => {
    const ctrl = new AbortController(); const r = await fetch(`${c.base}/api/casa/eventos`, { signal: ctrl.signal }); const vistos: any[] = [];
    void (async () => { let resto = ''; for await (const p of r.body as any) { resto += Buffer.from(p).toString(); const l = resto.split('\n\n'); resto = l.pop()!; for (const x of l) if (x.startsWith('data: ')) vistos.push(JSON.parse(x.slice(6))); } })().catch(() => undefined);
    roteiro = async ({ sair }) => { sair(usou('Read', { file_path: 'briefing.md' })); await new Promise((ok) => setTimeout(ok, 60)); return fim('li'); };
    await c.conversar('bot:escritor', 'lê aí'); ctrl.abort();
    assert.ok(vistos.some((e) => e.tipo === 'vivo' && /comando.*cat briefing/.test(e.ferramenta ?? '')), JSON.stringify(vistos).slice(0, 500));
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
    await c.conversar('bot:escritor', 'e aquele arquivo que te mandei antes?');
    const primeira = c.chamadas.at(-2)!;
    const segunda = c.chamadas.at(-1)!;
    const arquivo = join(c.data, 'anexos', a.arquivo);
    assert.ok(primeira.pedido.includes(arquivo));
    assert.equal(segunda.cmd.bin, 'x');
    assert.ok(segunda.cmd.args.includes('resume'));
    assert.equal(segunda.cmd.args.at(-2), primeira.fio);
    assert.equal(readFileSync(arquivo, 'utf8'), 'oferta de R$ 19', 'o anexo continua disponível no mesmo fio');
    const aberto = await fetch(`${c.base}/api/casa/anexo?arquivo=${encodeURIComponent(a.arquivo)}`);
    assert.equal(await aberto.text(), 'oferta de R$ 19'); assert.match(aberto.headers.get('content-security-policy')!, /sandbox/);
    for (const ruim of ['../time/chefe/BOT.md', '/etc/passwd', `${a.arquivo}/../../../bots-regras.json`]) await assert.rejects(c.fazer('enviar', { canal: 'bot:escritor', texto: 'x', anexos: [{ arquivo: ruim }] }));
  });

  test('DarkLune responde na conversa dele; reação liga e desliga; aviso some quando a conversa é lida', async () => {
    const { id } = await c.fazer('enviar', { canal: 'night', texto: 'oi' });
    const m = await c.ate(async () => (await c.ler('mensagens', { canal: 'night' })).mensagens.find((x: any) => x.meta.pedido === id && x.estado === 'feita'));
    assert.equal(m.texto, 'DarkLune: oi');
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

  test('Início reúne o motivo e permite continuar uma vez sem expor o texto de um envio incerto', async () => {
    const store = c.casa.store;
    const canal = 'bot:chefe';
    const p = await store.criarMensagem({ canal, autor: 'voce', texto: 'Teste de entrega', meta: { digitou: true } });
    const m = await store.criarMensagem({ canal, autor: 'chefe', estado: 'falhou', texto: 'Não consegui terminar.', meta: { pedido: p.id } });
    const pendente = async () => (await c.ler('inicio')).pendencias.find((x: any) => x.id === m.id);
    assert.equal((await pendente()).motivo, m.texto);
    await store.marcarEnvio(p.id, 'a'.repeat(64), m.id);
    assert.equal((await pendente()).incerta, true);
    assert.ok(!JSON.stringify(await pendente()).includes(p.texto));
    const fimDaRetomada = Promise.withResolvers<void>();
    roteiro = async () => { await fimDaRetomada.promise; return fim('Pronto.'); };
    try {
      await Promise.all([c.fazer('de-novo', { id: m.id }), c.fazer('de-novo', { id: m.id })]);
      assert.equal((await pendente()).incerta, true);
    } finally { fimDaRetomada.resolve(); }
    await c.ate(async () => !c.casa.conversas.ocupada());
    assert.equal(await pendente(), undefined);
  });

  test('dois cliques numa falha do DarkLune consomem a mesma resposta uma vez', async () => {
    const store = c.casa.store;
    const canal = 'night';
    const p = await store.criarMensagem({ canal, autor: 'voce', texto: 'Repetir' });
    const m = await store.criarMensagem({ canal, autor: canal, estado: 'falhou', texto: 'Falha', meta: { pedido: p.id } });
    const tentar = () => c.fazer('de-novo', { id: m.id });
    await Promise.all([tentar(), tentar()]);
    const prontas = async () => (await store.mensagens(canal)).filter(x => x.meta.pedido === p.id && x.estado === 'feita');
    await c.ate(async () => (await prontas()).length > 0);
    await tentar();
    assert.equal((await store.mensagem(m.id))!.meta.seguiu, true);
    assert.equal((await prontas()).length, 1);
  });

  test('Dispensar retira a pendência do Início e conserva a mensagem', async () => {
    const store = c.casa.store;
    const canal = 'bot:chefe';
    const p = await store.criarMensagem({ canal, autor: 'voce', texto: 'Deixe para depois' });
    const m = await store.criarMensagem({ canal, autor: 'chefe', estado: 'falhou', texto: 'Falha', meta: { pedido: p.id } });
    const aparece = async () => (await c.ler('inicio')).pendencias.some((x: any) => x.id === m.id);
    assert.ok(await aparece());
    await c.fazer('dispensar-pendencia', { id: m.id });
    assert.equal(await aparece(), false);
    assert.equal((await store.mensagem(m.id))!.texto, 'Falha');
  });

  test('o que estava no meio quando o DarkLune fechou fica parado, e procurar acha', async () => {
    const pedido = await c.casa.store.criarMensagem({ canal: 'bot:chefe', autor: 'voce', texto: 'relatório do jacarandá' });
    const m = await c.casa.store.criarMensagem({ canal: 'bot:chefe', autor: 'chefe', texto: '', estado: 'trabalhando', meta: { pedido: pedido.id } });
    await c.casa.conversas.abrir(); assert.equal((await c.casa.store.mensagem(m.id))!.estado, 'parada');
    // Ele continua sozinho, uma vez, sabendo que foi cortado; cortado de novo, espera o dono.
    const antes = c.chamadas.length; assert.equal(await c.casa.conversas.retomar(async () => 'pausado'), 0); await c.casa.store.mudarMensagem(m.id, { estado: 'trabalhando' }); await c.casa.conversas.abrir(); assert.equal(await c.casa.conversas.retomar(), 1);
    const nova = await c.ate(async () => (await c.ler('mensagens', { canal: 'bot:chefe' })).mensagens.find((x: any) => x.meta.retomou && x.estado === 'feita')); assert.match(c.chamadas[antes]!.pedido, /fechou no meio deste pedido[\s\S]*relatório do jacarandá/);
    await c.casa.store.mudarMensagem(nova.id, { estado: 'trabalhando' }); await c.casa.conversas.abrir(); assert.equal(await c.casa.conversas.retomar(), 0);
    assert.equal((await c.ler('procurar', { q: 'JACARAND' })).mensagens[0].canalNome, 'chefe');
    assert.equal((await c.ler('procurar', { q: '100%_' })).mensagens.length, 0);
  });
});
