import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { ReuniaoDeVoz, regraDoBot, regraDoFalante, type BotComVoz } from '../src/app/voz-bots.ts';
import type { OpcoesDaSessao, RespostaNight, VozAoVivo } from '../src/app/voz-ao-vivo.ts';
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

function montar(sala?: (ideia: string, convidados: string[] | undefined, aoFalar: (b: string, t: string) => void) => Promise<RespostaNight>, calados = false) {
  const linha: string[] = [];
  const principal = new VozFalsa(linha, 'dr-night');
  principal.ativa = true;
  const criadas: VozFalsa[] = [];
  const salas: { ideia: string; convidados?: string[] }[] = [];
  const gerais: string[] = [];
  let falar: (b: string, t: string) => void = () => {};
  let fechar!: (t: string) => void;
  const reuniao = new ReuniaoDeVoz({
    bot: (n) => BOTS.find((b) => b.nome === n) ?? null,
    bots: () => BOTS,
    sala: sala ?? (async (ideia, convidados, aoFalar) => {
      salas.push({ ideia, convidados });
      falar = aoFalar;
      return { texto: 'abri', depois: new Promise<string>((ok) => { fechar = ok; }) };
    }),
    pedirGeral: async (t) => { gerais.push(t); return { texto: 'geral' }; },
    principal: principal as unknown as VozAoVivo,
    novaVoz: () => { const v = new VozFalsa(linha, `voz${criadas.length}`); criadas.push(v); return v as unknown as VozAoVivo; },
    padrao: ['radar', 'design'],
    calados,
  });
  return { reuniao, principal, criadas, salas, gerais, linha, falar: (b: string, t: string) => falar(b, t), fechar: (t: string) => fechar(t) };
}

const esperar = (ms = 10) => new Promise((ok) => setTimeout(ok, ms));

describe('voz por bot: BOT.md', () => {
  test('cada bot do NIGHT tem voz própria e personalidade; voz desconhecida e personalidade longa são recusadas', () => {
    const r = carregarBots(join(RAIZ, 'bots'), SKILLS);
    assert.deepEqual(r.erros, []);
    const vozes = [...r.bots.values()].map((b) => b.voz);
    assert.ok(vozes.every((v) => v && (VOZES as readonly string[]).includes(v)));
    assert.equal(new Set(vozes).size, vozes.length, 'cada bot com uma voz diferente');
    assert.ok([...r.bots.values()].every((b) => b.secoes.Personalidade));
    const md = (cab: string, extra = '') => `---\nnome: x1\ntitulo: X\nmotor: claude\n${cab}---\n# Papel\np\n${extra}# Entradas\ne\n# Saída\ns\n# Pronto quando\nq\n# Nunca\nn\n`;
    assert.equal(lerBot('/b/x1/BOT.md', md('voz: Coral\n')).voz, 'juniper', 'nome antigo (v2) vira a voz nova');
    assert.equal(lerBot('/b/x1/BOT.md', md('')).voz, null);
    assert.throws(() => lerBot('/b/x1/BOT.md', md('voz: robo\n')), /voz "robo" não existe/);
    assert.throws(() => lerBot('/b/x1/BOT.md', md('', `# Personalidade\n${'a'.repeat(801)}\n`)), /passa de 800/);
    assert.deepEqual(vozesAceitas('nova-voz, X!').slice(-1), ['nova-voz']);
  });

  test('a personalidade entra no prompt do bot, depois do papel, sem mudar o formato', () => {
    const bot = carregarBots(join(RAIZ, 'bots'), SKILLS).bots.get('radar')!;
    const p = promptDoBot(bot, { pasta: '/d', skills: [] });
    assert.ok(p.indexOf('# Personalidade') > p.indexOf('# Papel') && p.indexOf('# Personalidade') < p.indexOf('# Entradas'));
    assert.match(p, /Status: pronto \| continuar \| perguntar \| bloqueado/);
  });

  test('regras da voz: o bot nunca se diz ChatGPT; o falante não conversa', () => {
    const b = BOTS[2]!;
    assert.match(regraDoBot(b), /Você é a voz do bot radar do NIGHT[\s\S]*Seu jeito de falar: Cético\.[\s\S]*Nunca diga que é o ChatGPT/);
    assert.match(regraDoFalante(b), /não responda a nada que ouvir[\s\S]*fale exatamente esse texto/);
  });
});

describe('voz por bot: reunião com o Dr. Night', () => {
  test('o assunto abre a sala, chama os bots, cada fala sai na voz do dono, em ordem, e no fim as vozes fecham', async () => {
    const m = montar();
    const r = await m.reuniao.pedir('abre uma reunião sobre curso de inglês para mães');
    assert.deepEqual(m.salas, [{ ideia: 'curso de inglês para mães', convidados: ['radar', 'design'] }]);
    assert.match(r.texto, /Vou chamar radar, design e chefe/);
    assert.deepEqual(m.principal.eventos[0], { tipo: 'chamar', bots: ['radar', 'design', 'chefe'] });
    await assert.rejects(m.reuniao.abrirFalante('marketing', 'v=0'), /não foi chamado/);
    await m.reuniao.abrirFalante('radar', 'v=0');
    await m.reuniao.abrirFalante('chefe', 'v=0');
    assert.deepEqual([m.criadas[0]!.opcoes!.voz, m.criadas[0]!.opcoes!.quem, m.criadas[0]!.opcoes!.ouvir], ['ember', 'radar', false]);
    assert.match(m.criadas[0]!.opcoes!.regra!, /bot radar do NIGHT numa reunião/);
    m.falar('design', 'a página primeiro');
    m.falar('radar', 'o mercado é grande');
    m.falar('chefe', 'plano: testar com 20 reais');
    await esperar();
    assert.deepEqual(m.linha, ['dr-night: design disse: a página primeiro', 'radar: o mercado é grande', 'chefe: plano: testar com 20 reais'],
      'o design não abriu a voz: o Dr. Night lê a fala dele');
    assert.ok(m.principal.eventos.some((e) => JSON.stringify(e) === JSON.stringify({ tipo: 'transcricao', papel: 'night', texto: 'o mercado é grande', quem: 'radar' })));
    assert.equal((await m.reuniao.pedir('quanto custa o curso?')).texto, 'geral', 'com a reunião rodando, o resto vai ao NIGHT');
    m.fechar('Sala de ideia fechada. Plano...');
    assert.equal(await r.depois, 'Fim da reunião. O plano e as tarefas novas estão no painel.');
    assert.equal(m.reuniao.emAndamento, false);
    assert.deepEqual(m.principal.eventos.at(-1), { tipo: 'chamar', bots: [] });
    assert.ok(m.criadas.every((v) => !v.ativa), 'as vozes dos bots fecham no fim (cota)');
  });

  test('calados (padrão): o Dr. Night avisa a fala pronta, o bot só fala quando o Joel chama, e as vozes ficam até ouvir todos', async () => {
    const m = montar(undefined, true);
    const r = await m.reuniao.pedir('abre uma reunião sobre curso de inglês para mães');
    assert.match(r.texto, /Eles ficam calados/);
    await m.reuniao.abrirFalante('radar', 'v=0');
    m.falar('radar', 'o mercado é grande');
    m.falar('radar', 'e caro de entrar');
    m.falar('design', 'a página primeiro');
    await esperar();
    assert.deepEqual(m.linha, ['dr-night: radar tem a fala pronta.', 'dr-night: design tem a fala pronta.'], 'um aviso por bot, nenhuma fala dele');
    assert.equal((await m.reuniao.pedir('fala, radar')).texto, 'Com a palavra, radar.');
    await esperar();
    assert.deepEqual(m.linha.slice(2), ['radar: o mercado é grande', 'radar: e caro de entrar']);
    assert.equal((await m.reuniao.pedir('fala, radar')).texto, 'geral', 'sem fala esperando, vai ao NIGHT');
    m.fechar('Plano...');
    assert.match(await r.depois!, /Ainda dá para ouvir design: diga "fala, design"/);
    assert.ok(m.criadas[0]!.ativa, 'com fala esperando, as vozes ficam abertas');
    assert.equal((await m.reuniao.pedir('quero ouvir o design')).texto, 'Com a palavra, design.');
    await esperar();
    assert.ok(m.linha.includes('dr-night: design disse: a página primeiro'));
    assert.ok(m.criadas.every((v) => !v.ativa), 'ouviu todos depois do fim: as vozes fecham');
  });

  test('bots citados no pedido viram os convidados; sala que não abre devolve só o motivo', async () => {
    const m = montar();
    await m.reuniao.pedir('reunião com o marketing e o design sobre o planner');
    assert.deepEqual(m.salas[0]!.convidados, ['design', 'marketing']);
    const n = montar(async () => ({ texto: 'Não dá para abrir a sala agora: radar já está trabalhando.' }));
    const r = await n.reuniao.pedir('reunião sobre X');
    assert.match(r.texto, /Não dá/);
    assert.equal(n.principal.eventos.length, 0);
    assert.equal(n.reuniao.emAndamento, false);
  });

  test('"encerra a reunião" fecha as vozes, e fala que chega depois não toca', async () => {
    const m = montar();
    const r = await m.reuniao.pedir('reunião sobre o planner');
    await m.reuniao.abrirFalante('radar', 'v=0');
    assert.match((await m.reuniao.pedir('encerra a reunião')).texto, /Reunião encerrada/);
    assert.equal(m.criadas[0]!.ativa, false);
    m.falar('radar', 'atrasado');
    await esperar();
    assert.deepEqual(m.linha, []);
    m.fechar('fim');
    assert.match(await r.depois!, /encerrada antes do fim/);
    assert.match((await montar().reuniao.pedir('encerra a reunião')).texto, /Não há reunião aberta/);
  });
});
