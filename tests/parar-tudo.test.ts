// "Para tudo" tem que parar de verdade: quem roda, quem espera a vez, o que foi passado adiante e as revisões que faltam.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ficha, fim, montarCasa, type Porta } from './casa-ajuda.ts';

const OK = 'Feito.\nStatus: pronto\nProva: conferi.';
const passa = (para: string, objetivo: string) => `Passei.\n\`\`\`night_mandar\n${JSON.stringify([{ para, objetivo, espera_resposta: true }])}\n\`\`\`\nStatus: pronto\nProva: passei.`;

describe('parar tudo', () => {
  let c: Awaited<ReturnType<typeof montarCasa>>;
  const rodou: string[] = [];
  let voz: ((p: Porta) => Promise<string>) | undefined;
  before(async () => {
    c = await montarCasa(async ({ pedido: tudo, sistema, sinal, porta }) => {
      const pedido = tudo.split('\n\n<dados_do_night>')[0]!;
      const quem = /Você é o ([a-z-]+)\./.exec(sistema)?.[1] ?? '?';
      rodou.push(quem);
      if (voz) return fim(await voz(porta));
      if (quem === 'chefe' && /passa para o escritor/.test(pedido)) return fim(passa('escritor', 'demora: escreva um texto longo'));
      if (quem === 'chefe' && /repassa a ordem/.test(pedido)) return fim(passa('escritor', 'pare'));
      if (/demora/.test(pedido)) await new Promise<void>((ok) => { const t = setTimeout(ok, 15_000); sinal.addEventListener('abort', () => { clearTimeout(t); ok(); }); });
      return fim(OK);
    }, [ficha('chefe', { comanda: true, podeFalarCom: ['escritor', 'leitor'] }), ficha('escritor'), ficha('leitor')]);
  });
  after(() => c.fechar());
  const msgs = async (canal: string) => (await c.ler('mensagens', { canal })).mensagens as any[];

  it('para quem roda e tira da fila o que esperava, sem chamar nenhum bot', async () => {
    await c.fazer('enviar', { canal: 'bot:escritor', texto: 'demora: faça um texto' });
    await c.fazer('enviar', { canal: 'bot:leitor', texto: 'demora: leia os números' });
    await c.ate(() => c.orquestra.rodando().length === 2);
    const g = await c.fazer('grupo-novo', { nome: 'Time', bots: ['escritor', 'leitor'] });
    await c.fazer('enviar', { canal: g.id ?? g.canal?.id ?? 'grupo:time', texto: '@escritor @leitor outro pedido' });
    await c.ate(async () => (await msgs('grupo:time')).filter((m) => m.estado === 'fila').length === 2);
    const antes = rodou.length;
    const r = await c.fazer('parar-tudo');
    assert.match(r.texto, /^Parei tudo/);
    assert.match(r.texto, /2 bots/); assert.match(r.texto, /2 pedidos que esperavam/);
    await c.ate(() => c.orquestra.rodando().length === 0);
    await new Promise((ok) => setTimeout(ok, 600));
    assert.equal(rodou.length, antes);
    for (const canal of ['bot:escritor', 'bot:leitor', 'grupo:time']) for (const m of (await msgs(canal)).filter((x) => x.autor !== 'voce')) assert.equal(m.estado, 'parada', `${canal}: ${m.texto}`);
  });

  it('para também o que um bot passou para outro, e ninguém volta para fechar', async () => {
    c.casa.conversas.retomarBots(null);
    await c.fazer('enviar', { canal: 'bot:chefe', texto: 'passa para o escritor' });
    await c.ate(() => c.orquestra.rodando().includes('escritor'));
    const antes = rodou.length;
    const r = await c.fazer('parar-tudo');
    assert.match(r.texto, /Escritor/);
    await c.ate(() => c.orquestra.rodando().length === 0);
    await new Promise((ok) => setTimeout(ok, 800));
    assert.equal(rodou.length, antes);
  });

  it('bot que repassa "pare" não acorda ninguém', async () => {
    c.casa.conversas.retomarBots(null);
    const antes = rodou.filter((x) => x === 'escritor').length;
    await c.conversar('bot:chefe', 'repassa a ordem');
    await new Promise((ok) => setTimeout(ok, 800));
    assert.equal(rodou.filter((x) => x === 'escritor').length, antes);
  });

  it('sem nada rodando, diz a verdade; "não quero nenhuma" vira conversa normal', async () => {
    await c.ate(() => c.orquestra.rodando().length === 0);
    assert.deepEqual(await c.fazer('parar-tudo'), { parou: false, texto: 'Pausa gravada. Não tem nada rodando agora.' });
    const antes = rodou.length;
    await c.conversar('bot:leitor', 'Não quero nenhuma oferta agora não');
    assert.ok(rodou.length > antes);
  });

  it('por voz: o modelo recebe a frase inteira, para e faz o resto do pedido', async () => {
    await c.fazer('enviar', { canal: 'bot:leitor', texto: 'demora: leia de novo' });
    await c.ate(() => c.orquestra.rodando().includes('leitor'));
    const presentes = () => ['chefe'];
    const feitos: string[] = [];
    const controle = { aberta: () => true, sinal: new AbortController().signal, presentes, mexer: async () => 'Chamei todos.' };
    c.casa.ligacao = { aberta: presentes, mexer: controle.mexer };
    const falar = (texto: string) => c.casa.falarNaCall('bot:chefe', texto, presentes(), (_, t) => feitos.push(t), controle);
    const pedido = 'Para tudo e chama todo mundo aqui';
    let recebido = '', parada = '';
    voz = async porta => {
      recebido = c.casa.conversas.pedidoDele('chefe');
      parada = (await porta.usar('parar', { bots: ['todos'] })).texto;
      return (await porta.usar('ligacao', { acao: 'trazer', bots: ['todos'] })).texto;
    };
    try {
      await falar(pedido);
      assert.equal(recebido, pedido);
      assert.match(parada, /^Parou: Leitor/);
      assert.match(feitos[0]!, /Chamei todos/);
      assert.equal(await c.casa.pararPorVoz('como está o tempo?'), null);
    } finally { voz = undefined; c.casa.ligacao = null; }
  });

  it('parou enquanto o pedido ainda se preparava: ele não começa', async () => {
    const antes = rodou.length;
    const p = c.orquestra.executar('escritor', 'faz um título'); c.orquestra.pararTudo();
    assert.equal((await p).raiz.status, 'bloqueado'); assert.equal(rodou.length, antes);
  });

  it('segundo "para tudo" vale também para o resto do primeiro', async () => {
    const conv = c.casa.conversas as any; const original = conv.quemResponde; const antes = rodou.length;
    conv.quemResponde = async function (...a: unknown[]) { const q = await original.apply(this, a); await new Promise((ok) => setTimeout(ok, 20)); await this.pararTudo(); return q; };
    try { await c.fazer('enviar', { canal: 'bot:escritor', texto: 'Para tudo e faz um título novo' }); await new Promise((ok) => setTimeout(ok, 500)); } finally { conv.quemResponde = original; }
    assert.equal(rodou.length, antes);
  });

  it('depois de parar, pedido novo funciona', async () => {
    const [m] = await c.conversar('bot:escritor', 'faz um título');
    assert.equal(m.estado, 'feita');
  });
});
