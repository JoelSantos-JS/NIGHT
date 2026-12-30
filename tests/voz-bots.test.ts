import { pastaBots } from './bots-de-teste.ts';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { regraDoBot, regraDoFalante, type BotComVoz } from '../src/app/voz-bots.ts';
import { CallComBots } from '../src/app/call.ts';
import type { OpcoesDaSessao, VozAoVivo } from '../src/app/voz-ao-vivo.ts';
import { carregarBots, lerBot, VOZES, vozesAceitas } from '../src/bots/registry.ts';
import { promptDoBot } from '../src/bots/prompt.ts';

const RAIZ = join(import.meta.dirname, '..');
const SKILLS = [join(RAIZ, 'skills'), join(RAIZ, 'openbot', 'skills')];

/** Voz falsa: grava o que falou e quando, e as opções com que abriu. */
class VozFalsa {
  ativa = false;
  falas: string[] = [];
  eventos: object[] = [];
  opcoes: OpcoesDaSessao | null = null;
  paradas = 0;
  constructor(private readonly linha: string[], private readonly nome: string) {}
  async iniciar(_sdp: string, o: OpcoesDaSessao = {}) { this.ativa = true; this.opcoes = o; return { sessionId: `s-${this.nome}`, sdp: 'v=0 r' }; }
  async dizer(t: string) { if (!this.ativa) return false; this.falas.push(t); this.linha.push(`${this.opcoes?.quem ?? this.nome}: ${t}`); return true; }
  anunciar(e: object) { this.eventos.push(e); }
  destinos: (string | null)[] = [];
  conversandoCom(nome: string | null) { this.destinos.push(nome); }
  manterViva() {}
  async pararTudo() { this.ativa = false; this.paradas += 1; }
}

const BOTS: BotComVoz[] = [
  { nome: 'dr-night', titulo: 'Cuida dos bots', voz: 'cove', personalidade: 'Calmo.' },
  { nome: 'chefe', titulo: 'Coordena', voz: 'arbor', personalidade: null },
  { nome: 'radar', titulo: 'Mercado', voz: 'ember', personalidade: 'Cético.' },
  { nome: 'design', titulo: 'Página', voz: 'juniper', personalidade: null },
  { nome: 'marketing', titulo: 'Copy', voz: 'breeze', personalidade: null },
];

function montar(o: { lead?: string; comecaCom?: string[] } = {}) {
  const linha: string[] = [];
  const principal = new VozFalsa(linha, 'principal');
  principal.ativa = true;
  const criadas: VozFalsa[] = [];
  const pedidos: { texto: string; quem: string[]; presentes: string[] }[] = [];
  const fins: { canal: string; presentes: string[]; desde: number }[] = [];
  const call = new CallComBots({
    bot: (n) => BOTS.find((b) => b.nome === n) ?? null, bots: () => BOTS, lead: o.lead ?? 'dr-night', ...(o.comecaCom ? { comecaCom: o.comecaCom } : {}),
    principal: principal as unknown as VozAoVivo,
    novaVoz: () => { const v = new VozFalsa(linha, `voz${criadas.length}`); criadas.push(v); return v as unknown as VozAoVivo; },
    abrir: async () => ({ canal: 'grupo:ligacao', desde: 7 }),
    responder: async (_c, texto, quem, presentes, aoFalar) => { pedidos.push({ texto, quem, presentes }); for (const b of quem) aoFalar(b, `${b} respondeu`); },
    acabou: (canal, presentes, desde) => { fins.push({ canal, presentes, desde }); },
  });
  return { call, principal, criadas, linha, pedidos, fins };
}

test('recorte na ligação usa a fila de fala sem criar novo pedido para o bot', async () => {
  const { call, pedidos, principal } = montar({ lead: 'design' });
  call.comecar();
  const destino = call.paraRecorte;
  assert.equal(destino.bot, 'design');
  destino.dizer('A reunião é terça.');
  await new Promise(ok => setTimeout(ok, 350));
  assert.deepEqual(principal.falas, ['A reunião é terça.']);
  assert.deepEqual(pedidos, []);
  await call.encerrar();
});

test('depois de falar com um convidado, "Doutor Lune" volta para quem comanda, escrito de qualquer jeito', async () => {
  const pedidos: string[][] = [];
  const principal = new VozFalsa([], 'principal'); principal.ativa = true;
  const call = new CallComBots({
    bot: (n) => BOTS.find((b) => b.nome === n) ?? null, bots: () => BOTS, lead: 'dr-night', comecaCom: ['marketing'], principal: principal as unknown as VozAoVivo,
    novaVoz: () => { const v = new VozFalsa([], 'x'); v.ativa = true; return v as unknown as VozAoVivo; },
    abrir: async () => ({ canal: 'g', desde: 1 }), acabou: () => {}, responder: async (_c, _t, quem) => { pedidos.push(quem); },
  });
  call.comecar();
  for (const nome of ['Doutor Lune', 'Dr. Lune', 'dra Lune']) {
    await call.pedir('Marketing, o que você faz?');
    await call.pedir(`${nome}, quem está na ligação agora?`);
    assert.deepEqual(pedidos.at(-1), ['dr-night'], nome);
  }
  await call.encerrar();
});

test('resposta que chega depois do "para" não é falada', async () => {
  const linha: string[] = []; const principal = new VozFalsa(linha, 'principal'); principal.ativa = true; let soltar = () => {};
  const call = new CallComBots({
    bot: (n) => BOTS.find((b) => b.nome === n) ?? null, bots: () => BOTS, lead: 'dr-night', comecaCom: ['radar'], principal: principal as unknown as VozAoVivo, novaVoz: () => new VozFalsa(linha, 'x') as unknown as VozAoVivo,
    abrir: async () => ({ canal: 'g', desde: 1 }), acabou: () => {}, parar: async (t) => (/^para/.test(t) ? { texto: 'Parei.', resto: '' } : null),
    responder: async (_c, _t, _q, _p, falar) => { await new Promise<void>((ok) => { soltar = ok; }); falar('radar', 'fala atrasada'); },
  });
  call.comecar(); const r = await call.pedir('radar, o que achou do preço?'); assert.equal((await call.pedir('para tudo')).texto, 'Parei.');
  soltar(); await r.depois; assert.ok(!linha.some((l) => /atrasada/.test(l)), linha.join('|'));
});

describe('vozes dos convidados', () => {
  const pausa = (ms = 0) => new Promise<void>((ok) => setTimeout(ok, ms));

  function preparar(o: {
    ociosaMs?: number;
    responder?: import('../src/app/call.ts').DepsDaCall['responder'];
    dizer?: (texto: string, indice: number) => Promise<boolean>;
  } = {}) {
    const linha: string[] = [];
    const principal = new VozFalsa(linha, 'principal');
    principal.ativa = true;
    const bots = BOTS.map((b) => ({ ...b }));
    const criadas: VozFalsa[] = [];
    const call = new CallComBots({
      bot: (n) => bots.find((b) => b.nome === n) ?? null,
      bots: () => bots,
      lead: 'dr-night',
      comecaCom: ['radar', 'design'],
      esperaVozMs: 40,
      ociosaMs: o.ociosaMs ?? 500,
      principal: principal as unknown as VozAoVivo,
      novaVoz: () => {
        const i = criadas.length;
        const v = new VozFalsa(linha, `voz${i}`);
        criadas.push(v);
        if (o.dizer) v.dizer = (texto) => o.dizer!(texto, i);
        return v as unknown as VozAoVivo;
      },
      abrir: async () => ({ canal: 'g', desde: 1 }),
      responder: o.responder ?? (async (_c, _t, quem, _p, falar) => {
        for (const bot of quem) falar(bot, `fala de ${bot}`);
      }),
      parar: async (t) => t === 'para' ? { texto: 'Parei.', resto: '' } : null,
      acabou: () => {},
    });
    call.comecar();
    const eventos = (tipo: string) => principal.eventos.filter((e) => 'tipo' in e && e.tipo === tipo);
    return { call, principal, criadas, bots, linha, eventos };
  }

  test('a órbita não abre vozes e o pedido abre só a necessária antes do modelo', async () => {
    let antes: object[] = [];
    const m = preparar({
      responder: async (_c, _t, _q, _p, falar) => {
        antes = m.eventos('vozes');
        falar('radar', 'pronto');
      },
    });
    assert.deepEqual(m.eventos('vozes'), []);
    const r = await m.call.pedir('Radar, veja isso');
    assert.deepEqual(antes, [{ tipo: 'vozes', bots: ['radar'] }]);
    assert.equal(r.calado, true);
    assert.equal(r.texto, '');
    await m.call.abrirFalante('radar', 'v=0');
    await r.depois;
    assert.deepEqual(m.linha, ['radar: pronto']);
    assert.deepEqual(m.eventos('falando'), [
      { tipo: 'falando', bot: 'radar' }, { tipo: 'falando', bot: null },
    ]);
    await m.call.encerrar();
  });

  test('quem outro bot puxou também ganha voz e a ociosidade preserva a órbita', async () => {
    const m = preparar({
      ociosaMs: 20,
      responder: async (_c, _t, _q, _p, falar) => falar('design', 'aqui'),
    });
    const r = await m.call.pedir('Radar, consulte o time');
    assert.deepEqual(m.eventos('vozes').at(-1), { tipo: 'vozes', bots: ['radar', 'design'] });
    await m.call.abrirFalante('design', 'v=0');
    await r.depois;
    await pausa(40);
    assert.deepEqual(m.eventos('vozes').at(-1), { tipo: 'vozes', bots: [] });
    assert.deepEqual(m.call.convidados, ['radar', 'design']);
    assert.equal(m.criadas[0]!.ativa, false);
    await m.call.encerrar();
  });

  test('voz morta abre outra vez e o principal não repete a fala', async () => {
    const tentativas: number[] = [];
    const m = preparar({ dizer: async (_t, i) => { tentativas.push(i); return i === 1; } });
    await m.call.abrirFalante('radar', 'v=0');
    const r = await m.call.pedir('Radar, oi');
    await pausa();
    assert.equal(m.criadas[0]!.ativa, false);
    await m.call.abrirFalante('radar', 'v=0');
    await r.depois;
    assert.deepEqual(tentativas, [0, 1]);
    assert.deepEqual(m.principal.falas, []);
    assert.equal(m.eventos('transcricao').length, 1);
    await m.call.encerrar();
  });

  test('depois de duas vozes mortas o principal lê uma vez e sem mudo', async () => {
    const m = preparar({ dizer: async () => false });
    await m.call.abrirFalante('radar', 'v=0');
    const r = await m.call.pedir('Radar, oi');
    await pausa();
    await m.call.abrirFalante('radar', 'v=0');
    await r.depois;
    assert.deepEqual(m.principal.falas, ['Radar disse: fala de radar']);
    assert.deepEqual(m.eventos('falando').at(-1), { tipo: 'falando', bot: null });
    assert.ok(m.criadas.every((v) => !v.ativa));
    await m.call.encerrar();
  });

  test('o principal espera a fala acabar e dois nomes devolvem a conversa ao lead', async () => {
    let soltar = () => {};
    let bloquear = false;
    const m = preparar({
      dizer: async () => {
        if (bloquear) await new Promise<void>((ok) => { soltar = ok; });
        return true;
      },
    });
    await m.call.abrirFalante('radar', 'v=0');
    await (await m.call.pedir('Radar, oi')).depois;
    await (await m.call.pedir('e aí?')).depois;
    assert.deepEqual(m.principal.destinos, ['Radar']);
    assert.equal(m.call.semAviso('tudo bem?'), true);
    bloquear = true;
    let respondeu = false;
    const r = m.call.pedir('Radar e dr-night, respondam').then((x) => { respondeu = true; return x; });
    await pausa();
    assert.equal(respondeu, false);
    assert.deepEqual(m.principal.destinos, ['Radar', null]);
    assert.equal(m.call.semAviso('Radar e dr-night, respondam'), true);
    soltar();
    assert.equal((await r).texto, 'fala de dr-night');
    assert.equal(m.call.semAviso('e agora?'), false);
    await m.call.encerrar();
  });

  test('a voz nova entra na próxima fala, sem cortar a atual nem fechar o colega', async () => {
    let soltar = () => {};
    const m = preparar({
      dizer: async (_t, i) => {
        if (i === 0) await new Promise<void>((ok) => { soltar = ok; });
        return true;
      },
    });
    await m.call.abrirFalante('radar', 'v=0');
    await m.call.abrirFalante('design', 'v=0');
    const primeira = await m.call.pedir('Radar, oi');
    await pausa();
    m.bots.find((b) => b.nome === 'radar')!.voz = 'marin';
    const segunda = await m.call.pedir('continue');
    assert.equal(m.criadas[0]!.ativa, true);
    soltar();
    await pausa();
    assert.equal(m.criadas[0]!.ativa, false);
    assert.equal(m.criadas[1]!.ativa, true);
    await m.call.abrirFalante('radar', 'v=0');
    await Promise.all([primeira.depois, segunda.depois]);
    assert.equal(m.criadas[2]!.opcoes!.voz, 'marin');
    assert.deepEqual(m.call.convidados, ['radar', 'design']);
    assert.deepEqual(m.principal.falas, []);
    await m.call.encerrar();
  });

  test('parar, tirar e encerrar soltam o mudo mesmo durante a fala', async () => {
    for (const acao of ['parar', 'tirar', 'encerrar']) {
      let soltar = () => {};
      const m = preparar({
        dizer: async () => {
          await new Promise<void>((ok) => { soltar = ok; });
          return false;
        },
      });
      await m.call.abrirFalante('radar', 'v=0');
      const r = await m.call.pedir('Radar, oi');
      await pausa();
      assert.deepEqual(m.eventos('falando').at(-1), { tipo: 'falando', bot: 'radar' });
      if (acao === 'parar') await m.call.pedir('para');
      else if (acao === 'tirar') await m.call.mexer({ acao: 'tirar', bots: ['radar'] });
      else await m.call.encerrar();
      assert.deepEqual(m.eventos('falando').at(-1), { tipo: 'falando', bot: null });
      soltar();
      await r.depois;
      assert.deepEqual(m.principal.falas, []);
      await m.call.encerrar();
    }
  });

  test('erro ao falar também solta o mudo', async () => {
    const m = preparar({ dizer: async () => { throw new Error('caiu'); } });
    await m.call.abrirFalante('radar', 'v=0');
    await (await m.call.pedir('Radar, oi')).depois;
    assert.deepEqual(m.eventos('falando').at(-1), { tipo: 'falando', bot: null });
    await m.call.encerrar();
  });
});

describe('voz por bot: BOT.md', () => {
  test('cada bot do DarkLune tem voz própria e personalidade; voz desconhecida e personalidade longa são recusadas', () => {
    const r = carregarBots(pastaBots, SKILLS);
    assert.deepEqual(r.erros, []);
    assert.equal(r.bots.size, 11);
    const vozes = [...r.bots.values()].map((b) => b.voz);
    assert.ok(vozes.every((v) => v && (VOZES as readonly string[]).includes(v)));
    assert.equal(new Set(vozes).size, vozes.length, 'cada bot com uma voz diferente');
    assert.ok([...r.bots.values()].every((b) => b.secoes.Personalidade));
    const md = (cab: string, extra = '') => `---\nnome: x1\ntitulo: X\nmotor: claude\n${cab}---\n# Papel\np\n${extra}# Entradas\ne\n# Saída\ns\n# Pronto quando\nq\n# Nunca\nn\n`;
    assert.equal(lerBot('/b/x1/BOT.md', md('voz: Coral\n')).voz, 'juniper', 'nome antigo (v2) vira a voz nova');
    assert.equal(lerBot('/b/x1/BOT.md', md('')).voz, null);
    assert.throws(() => lerBot('/b/x1/BOT.md', md('voz: robo\n')), /voz "robo" não existe/);
    assert.throws(() => lerBot('/b/x1/BOT.md', md('', `# Personalidade\n${'a'.repeat(1201)}\n`)), /passa de 1200/);
    assert.deepEqual(vozesAceitas('nova-voz, X!').slice(-1), ['nova-voz']);
  });

  test('a voz livre e o trabalho falado usam a ficha sem apresentação nem ata', () => {
    const bot = carregarBots(pastaBots, SKILLS).bots.get('radar')!;
    const trabalho = promptDoBot(bot, { voz: true, pasta: '.', skills: [] });
    for (const texto of [regraDoBot({ ...BOTS[2]!, personalidade: bot.secoes.Personalidade! }, '', true, true), trabalho]) {
      assert.ok(texto.includes(bot.secoes.Personalidade!));
      assert.match(texto, /Você é essa pessoa, não um assistente/);
      assert.match(texto, /ria quando tiver graça.*discorde/i);
      assert.match(texto, /Nunca soe como atendente, ata de reunião/);
    }
    assert.match(trabalho, /painel.*outro caminho/i);
    assert.match(trabalho, /um único sim.*voz/i);
  });

  test('a personalidade abre o prompt do bot, antes do papel, sem mudar o formato', () => {
    const bot = carregarBots(pastaBots, SKILLS).bots.get('radar')!;
    const p = promptDoBot(bot, { pasta: '/d', skills: [] });
    assert.ok(p.indexOf('# Quem você é') >= 0 && p.indexOf('# Quem você é') < p.indexOf('# Papel') && p.includes(bot.secoes.Personalidade!));
    assert.match(p, /Status: pronto \| continuar \| perguntar \| bloqueado/);
  });

  test('lembrança não é papo: a voz delega e o agente consulta conversas e memória antes de responder', () => {
    const bot = carregarBots(pastaBots, SKILLS).bots.get('dr-night')!;
    const voz = regraDoBot(BOTS[0]!, '', true, true);
    assert.match(voz, /Delegate to the backend when[\s\S]*lembrar de conversa antiga/);
    const p = promptDoBot(bot, { voz: true, pasta: '.', skills: [] });
    assert.match(p, /já conversaram.*procurar.*histórico.*memória/i);
    assert.match(p, /não encontrar.*diga que procurou/i);
    assert.doesNotMatch(p, /Para conversar, responda direto, sem ler arquivos nem chamar ferramentas/);
  });

  test('regras da voz: o bot nunca se diz ChatGPT; o falante não conversa', () => {
    const b = BOTS[2]!;
    assert.match(regraDoBot(b), /Você é a voz do bot Radar do DarkLune[\s\S]*Seu jeito de falar: Cético\.[\s\S]*Nunca diga que é o ChatGPT/);
    assert.match(regraDoFalante(b), /não responda a nada que ouvir[\s\S]*fale exatamente esse texto/);
  });
});

describe('ligação com o time', () => {
  type Acao = Parameters<CallComBots['mexer']>[0];
  type Controle = import('../src/app/call.ts').ControleDaLigacao;

  function montarComModelo(roteiro: (Acao | null)[], extras: BotComVoz[] = []) {
    const linha: string[] = [];
    const principal = new VozFalsa(linha, 'principal');
    principal.ativa = true;

    const bots = [...BOTS, ...extras];
    const criadas: VozFalsa[] = [];
    const pedidos: { texto: string; quem: string[]; presentes: string[] }[] = [];
    const fins: { canal: string; presentes: string[]; desde: number }[] = [];
    const controles: Controle[] = [];
    let atual = true;

    const call = new CallComBots({
      bot: (n) => bots.find((b) => b.nome === n) ?? null,
      bots: () => bots,
      esperaVozMs: 5,
      lead: 'dr-night',
      principal: principal as unknown as VozAoVivo,
      aindaAtual: () => atual,
      novaVoz: () => {
        const voz = new VozFalsa(linha, `voz${criadas.length}`);
        criadas.push(voz);
        return voz as unknown as VozAoVivo;
      },
      abrir: async () => ({ canal: 'grupo:ligacao', desde: 7 }),
      responder: async (_canal, texto, quem, presentes, falar, controle) => {
        pedidos.push({ texto, quem: [...quem], presentes: [...presentes] });
        controles.push(controle);

        // O roteiro representa a decisão do modelo, independente das palavras.
        const acao = roteiro.shift();

        if (acao) {
          const resultado = await controle.mexer(acao);
          falar('dr-night', resultado);
          return;
        }

        for (const bot of quem) falar(bot, `${bot} respondeu`);
      },
      acabou: (canal, presentes, desde) => {
        fins.push({ canal, presentes, desde });
      },
    });

    return {
      call, principal, criadas, pedidos, linha, fins, controles,
      trocarLigacao: () => { atual = false; },
    };
  }

  test('as três falas reais chegam intactas ao modelo, que traz o time', async () => {
    for (const fala of ['chama os outros bots pra reunião', 'traz os time', 'traz']) {
      const m = montarComModelo([{ acao: 'trazer', bots: ['todos'] }]);

      const r = await m.call.pedir(fala);

      assert.equal(m.pedidos.length, 1);
      assert.equal(m.pedidos[0]!.texto, fala);
      assert.deepEqual(m.pedidos[0]!.quem, ['dr-night']);
      assert.deepEqual(m.pedidos[0]!.presentes, ['dr-night']);
      assert.deepEqual(m.call.convidados, ['chefe', 'radar', 'design', 'marketing']);
      assert.match(r.texto, /entraram/);

      assert.deepEqual(m.principal.eventos.at(-1), {
        tipo: 'chamar', bots: ['chefe', 'radar', 'design', 'marketing'],
      });

      await m.call.encerrar();
    }
  });

  test('as mesmas palavras não alteram a chamada sem decisão do modelo', async () => {
    const m = montarComModelo([null, null, null, null]);

    await m.call.pedir('chama todos');
    await m.call.pedir('tira o radar');
    await m.call.pedir('tchau');
    await m.call.pedir('desliga a ligação');

    assert.equal(m.pedidos.length, 4);
    assert.deepEqual(m.call.convidados, []);
    assert.equal(m.call.emAndamento, true);
    assert.deepEqual(m.principal.eventos, []);
  });

  test('nome ausente não convida; nome presente escolhe quem responde, e a conversa segue com ele', async () => {
    const m = montarComModelo([null, { acao: 'trazer', bots: ['radar'] }, null, null]);

    await m.call.pedir('Radar, como está o mercado?');
    assert.deepEqual(m.call.convidados, []);
    assert.deepEqual(m.pedidos[0]!.quem, ['dr-night']);

    await m.call.pedir('ele também');
    assert.deepEqual(m.call.convidados, ['radar']);
    assert.deepEqual(m.pedidos[1]!.presentes, ['dr-night']);

    await m.call.abrirFalante('radar', 'v=0');
    const voz = m.criadas[0]!;

    assert.deepEqual(
      [voz.opcoes!.voz, voz.opcoes!.quem, voz.opcoes!.ouvir],
      ['ember', 'radar', false],
    );

    const r = await m.call.pedir('Radar, e o preço?');
    assert.equal(r.texto, '');
    assert.equal(r.calado, true);
    assert.equal(await r.depois, '');
    assert.deepEqual(m.pedidos[2]!.quem, ['radar']);
    assert.deepEqual(m.pedidos[2]!.presentes, ['dr-night', 'radar']);
    assert.deepEqual(m.linha, ['radar: radar respondeu']);

    await m.call.pedir('e agora?');
    assert.deepEqual(m.pedidos[3]!.quem, ['radar'], 'segue com quem ele chamou');
  });

  test('mencionar um presente não o retira automaticamente', async () => {
    const m = montarComModelo([{ acao: 'trazer', bots: ['design'] }, null]);
    await m.call.pedir('preciso de ajuda');

    const r = await m.call.pedir('não tira o Design');
    await r.depois;

    assert.deepEqual(m.call.convidados, ['design']);
    assert.deepEqual(m.pedidos.at(-1)!.quem, ['design']);
    assert.deepEqual(m.linha, ['principal: Design disse: design respondeu']);
    assert.deepEqual(m.principal.eventos.filter((e) => 'tipo' in e && e.tipo === 'vozes'), [
      { tipo: 'vozes', bots: ['design'] },
      { tipo: 'vozes', bots: [] },
      { tipo: 'vozes', bots: ['design'] },
      { tipo: 'vozes', bots: [] },
    ]);
  });

  test('ver, tirar, repetir e informar desconhecidos', async () => {
    const m = montarComModelo([]);

    const entrou = await m.call.mexer({
      acao: 'trazer', bots: ['radar', 'radar', 'design', 'inexistente'],
    });

    assert.match(entrou, /inexistente/);
    assert.deepEqual(m.call.convidados, ['radar', 'design']);

    const eventoInicial = m.principal.eventos.at(-1);
    const viu = await m.call.mexer({ acao: 'ver' });
    assert.match(viu, /Radar/);
    assert.match(viu, /Design/);

    await m.call.abrirFalante('radar', 'v=0');
    await m.call.mexer({ acao: 'tirar', bots: ['radar'] });

    assert.equal(m.criadas[0]!.ativa, false);
    assert.deepEqual(m.call.convidados, ['design']);
    assert.deepEqual(eventoInicial, { tipo: 'chamar', bots: ['radar', 'design'] });
    assert.deepEqual(m.principal.eventos.at(-1), { tipo: 'chamar', bots: ['design'] });

    await m.call.mexer({ acao: 'tirar', bots: ['todos'] });
    assert.deepEqual(m.call.convidados, []);
    assert.equal(m.call.emAndamento, true);
    await assert.rejects(m.call.abrirFalante('radar', 'v=0'), /não está nesta ligação/);
  });

  test('limite de seis convidados identifica quem ficou de fora', async () => {
    const extras = ['arte', 'dados', 'video', 'produto'].map((nome) => ({
      ...BOTS[1]!, nome,
    }));

    const m = montarComModelo([{ acao: 'trazer', bots: ['todos'] }], extras);
    const r = await m.call.pedir('pode juntar o pessoal');

    assert.equal(m.call.convidados.length, 6);
    assert.deepEqual(m.call.convidados, [
      'chefe', 'radar', 'design', 'marketing', 'arte', 'dados',
    ]);
    assert.match(r.texto, /6/);
    assert.match(r.texto, /video/i);
    assert.match(r.texto, /produto/i);

    await m.call.mexer({ acao: 'tirar', bots: ['chefe'] });
    await m.call.mexer({ acao: 'trazer', bots: ['video'] });
    assert.equal(m.call.convidados.length, 6);
    assert.ok(m.call.convidados.includes('video'));
  });

  test('a ferramenta de uma fala encerrada não controla a próxima', async () => {
    const m = montarComModelo([null, null]);
    await m.call.pedir('oi');

    const antiga = m.controles[0]!;
    assert.equal(antiga.aberta(), false);

    await m.call.pedir('como vai?');
    await antiga.mexer({ acao: 'trazer', bots: ['todos'] });
    await antiga.mexer({ acao: 'encerrar' });

    assert.deepEqual(m.call.convidados, []);
    assert.equal(m.call.emAndamento, true);
  });

  test('quem saiu e voltou não recebe fala atrasada da entrada anterior', async () => {
    const linha: string[] = [];
    const principal = new VozFalsa(linha, 'principal');
    principal.ativa = true;
    let soltar = () => {};

    const call = new CallComBots({
      bot: (n) => BOTS.find((b) => b.nome === n) ?? null,
      bots: () => BOTS,
      lead: 'dr-night',
      comecaCom: ['radar'],
      principal: principal as unknown as VozAoVivo,
      novaVoz: () => new VozFalsa(linha, 'x') as unknown as VozAoVivo,
      abrir: async () => ({ canal: 'g', desde: 1 }),
      acabou: () => {},
      responder: async (_c, _t, _q, _p, falar) => {
        await new Promise<void>((ok) => { soltar = ok; });
        falar('radar', 'fala antiga');
      },
    });

    call.comecar();
    const r = await call.pedir('Radar, sua opinião?');
    await call.mexer({ acao: 'tirar', bots: ['radar'] });
    await call.mexer({ acao: 'trazer', bots: ['radar'] });
    soltar();
    await r.depois;

    assert.deepEqual(linha, []);
  });

  test('encerrar pela ferramenta fecha as vozes e avisa uma única vez', async () => {
    const m = montarComModelo([
      { acao: 'trazer', bots: ['radar', 'design'] },
      { acao: 'tirar', bots: ['design'] },
      { acao: 'encerrar' },
    ]);

    await m.call.pedir('vamos conversar juntos');
    await m.call.abrirFalante('radar', 'v=0');
    await m.call.pedir('agora só um');
    const r = await m.call.pedir('por hoje deu');

    assert.match(r.texto, /encerrada/);
    assert.equal(m.call.emAndamento, false);
    assert.deepEqual(m.call.convidados, []);
    assert.ok(m.criadas.every((v) => !v.ativa));
    assert.deepEqual(m.principal.eventos.at(-1), { tipo: 'chamar', bots: [] });

    await Promise.all([m.call.encerrar(), m.call.encerrar()]);

    assert.deepEqual(m.fins, [{
      canal: 'grupo:ligacao',
      presentes: ['dr-night', 'radar', 'design'],
      desde: 7,
    }]);

    assert.equal((await m.call.pedir('oi')).texto, 'A ligação já acabou.');
    assert.equal(await m.call.mexer({ acao: 'ver' }), 'A ligação já acabou.');
    m.trocarLigacao();
  });

  test('grupo inicial entra uma vez e desligar sem falar não cria reunião', async () => {
    const m = montar({ comecaCom: ['radar', 'radar', 'design'] });
    m.call.comecar();
    m.call.comecar();

    assert.deepEqual(m.call.convidados, ['radar', 'design']);
    assert.equal(m.principal.eventos.length, 1);

    await m.call.encerrar();
    assert.deepEqual(m.fins, []);
  });

  test('parar continua imediato e invalida a ferramenta da resposta pendente', async () => {
    const linha: string[] = [];
    const principal = new VozFalsa(linha, 'principal');
    principal.ativa = true;

    let soltar = () => {};
    let controle: Controle | undefined;

    const call = new CallComBots({
      bot: (n) => BOTS.find((b) => b.nome === n) ?? null,
      bots: () => BOTS,
      lead: 'dr-night',
      comecaCom: ['radar'],
      principal: principal as unknown as VozAoVivo,
      novaVoz: () => new VozFalsa(linha, 'x') as unknown as VozAoVivo,
      abrir: async () => ({ canal: 'g', desde: 1 }),
      acabou: () => {},
      parar: async (t) => t === 'para tudo' ? { texto: 'Parei.', resto: '' } : null,
      responder: async (_c, _t, _q, _p, falar, capacidade) => {
        controle = capacidade;
        await new Promise<void>((ok) => { soltar = ok; });
        falar('radar', 'fala atrasada');
      },
    });

    call.comecar();
    const r = await call.pedir('Radar, o que encontrou?');
    assert.equal((await call.pedir('para tudo')).texto, 'Parei.');

    assert.ok(controle);
    assert.equal(controle.aberta(), false);
    await controle.mexer({ acao: 'trazer', bots: ['todos'] });

    soltar();
    await r.depois;

    assert.deepEqual(call.convidados, ['radar']);
    assert.deepEqual(linha, []);
  });
});
