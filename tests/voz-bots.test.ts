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

describe('voz por bot: BOT.md', () => {
  test('cada bot do DarkLune tem voz própria e personalidade; voz desconhecida e personalidade longa são recusadas', () => {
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
    assert.match(regraDoBot(b), /Você é a voz do bot Radar do DarkLune[\s\S]*Seu jeito de falar: Cético\.[\s\S]*Nunca diga que é o ChatGPT/);
    assert.match(regraDoFalante(b), /não responda a nada que ouvir[\s\S]*fale exatamente esse texto/);
  });
});

describe('ligação com o time', () => {
  test('sem chamar ninguém, quem ouve responde; chama um pelo nome e ele fala na voz dele, e a conversa segue com ele', async () => {
    const m = montar();
    assert.equal((await m.call.pedir('como está o time hoje?')).texto, 'dr-night respondeu');
    assert.equal((await m.call.pedir('chama o radar')).texto, 'Radar entrou. Pode falar.');
    assert.deepEqual(m.principal.eventos.at(-1), { tipo: 'chamar', bots: ['radar'] });
    await assert.rejects(m.call.abrirFalante('design', 'v=0'), /não está nesta ligação/);
    await m.call.abrirFalante('radar', 'v=0');
    assert.deepEqual([m.criadas[0]!.opcoes!.voz, m.criadas[0]!.opcoes!.quem, m.criadas[0]!.opcoes!.ouvir], ['ember', 'radar', false]);
    const r = await m.call.pedir('o que você achou do mercado?');
    assert.equal(r.texto, 'Radar, é com você.'); assert.equal(await r.depois, '');
    assert.deepEqual(m.pedidos.at(-1), { texto: 'o que você achou do mercado?', quem: ['radar'], presentes: ['dr-night', 'radar'] });
    assert.deepEqual(m.linha, ['radar: radar respondeu']);
    assert.equal((await m.call.pedir('dr night, e você?')).texto, 'dr-night respondeu', 'chamou o principal de volta');
  });

  test('chamar quem não está pelo nome já traz; todo mundo responde um de cada vez; quem não abriu a voz é lido', async () => {
    const m = montar();
    await (await m.call.pedir('design, a página está boa?')).depois;
    assert.deepEqual(m.call.convidados, ['design']);
    assert.deepEqual(m.linha, ['principal: Design disse: design respondeu']);
    assert.match((await m.call.pedir('chama todo mundo')).texto, /entraram/);
    assert.deepEqual(m.call.convidados, ['design', 'chefe', 'radar', 'marketing']);
    await (await m.call.pedir('o que vocês acham?')).depois;
    assert.deepEqual(m.pedidos.at(-1)!.quem, ['design', 'chefe', 'radar', 'marketing']);
    assert.equal((await m.call.pedir('pode tirar o marketing')).texto, 'Marketing saiu.');
    assert.ok(!m.call.convidados.includes('marketing'));
  });

  test('desligar fecha as vozes, avisa uma vez só com todos que passaram, e fala atrasada não toca', async () => {
    const m = montar({ comecaCom: ['radar', 'design'] });
    m.call.comecar();
    assert.deepEqual(m.call.convidados, ['radar', 'design']);
    await m.call.abrirFalante('radar', 'v=0');
    await (await m.call.pedir('radar, oi')).depois;
    await m.call.pedir('tira o design');
    assert.equal((await m.call.pedir('tchau, pode desligar')).texto, 'Até mais.');
    await m.call.encerrar();
    assert.ok(m.criadas.every((v) => !v.ativa));
    assert.deepEqual(m.fins, [{ canal: 'grupo:ligacao', presentes: ['dr-night', 'radar', 'design'], desde: 7 }]);
    assert.equal(m.call.emAndamento, false);
    const vazia = montar(); await vazia.call.encerrar();
    assert.deepEqual(vazia.fins, [], 'ligou e desligou sem falar: nada acontece');
  });
});
