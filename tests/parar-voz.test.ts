import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { CallComBots } from '../src/app/call.ts';
import type { OpcoesDaSessao, VozAoVivo } from '../src/app/voz-ao-vivo.ts';
import type { BotComVoz } from '../src/app/voz-bots.ts';
import { ordemDeParar, soCortaSom } from '../src/bots/intencao.ts';

class VozFalsa {
  ativa = false;
  paradas = 0;
  calou = 0;
  opcoes: OpcoesDaSessao | null = null;
  constructor(private readonly linha: string[], private readonly nome: string) {}
  async iniciar(_sdp: string, o: OpcoesDaSessao = {}) { this.ativa = true; this.opcoes = o; return { sessionId: `s-${this.nome}`, sdp: 'v=0 r' }; }
  async dizer(t: string) { if (!this.ativa) return false; this.linha.push(`${this.nome}: ${t}`); return true; }
  anunciar() {}
  conversandoCom() {}
  manterViva() {}
  async pararTudo() { this.ativa = false; this.paradas += 1; }
  calar() { this.calou += 1; }
}

const BOTS: BotComVoz[] = [
  { nome: 'dr-night', titulo: 'Cuida dos bots', voz: 'cove', personalidade: 'Calmo.' },
  { nome: 'radar', titulo: 'Mercado', voz: 'ember', personalidade: 'Cético.' },
  { nome: 'design', titulo: 'Página', voz: 'juniper', personalidade: null },
  { nome: 'marketing', titulo: 'Copy', voz: 'breeze', personalidade: null },
];

describe('palavras de parar', () => {
  for (const t of ['parou', 'Parou!', 'psss', 'Psiu', 'silêncio', 'xiu', 'para todo mundo']) {
    test(`corta o som: ${t}`, () => assert.ok(soCortaSom(t) || ordemDeParar(t, ['dr-night', 'radar'])));
  }
  for (const t of ['o radar parou?', 'ele parou de responder porque caiu a internet', 'oi, tudo bem?']) {
    test(`não é ordem: ${t}`, () => assert.equal(soCortaSom(t) || ordemDeParar(t, ['dr-night', 'radar']) !== null, false));
  }
});

describe('parar corta o som e a fila', () => {
  const pausa = (ms = 0) => new Promise<void>((ok) => setTimeout(ok, ms));

  function ligar(o: { falaDemora?: boolean } = {}) {
    const linha: string[] = [];
    const principal = new VozFalsa(linha, 'principal'); principal.ativa = true;
    const criadas: VozFalsa[] = [];
    const paradas: string[] = [];
    let solta = () => {};
    const call = new CallComBots({
      bot: (n) => BOTS.find((b) => b.nome === n) ?? null, bots: () => BOTS, lead: 'dr-night', comecaCom: ['radar', 'design', 'marketing'],
      esperaVozMs: 40, principal: principal as unknown as VozAoVivo,
      novaVoz: () => {
        const i = criadas.length; const v = new VozFalsa(linha, `voz${i}`); criadas.push(v);
        if (o.falaDemora) v.dizer = async (t) => { linha.push(`começou: ${t}`); await new Promise<void>((ok) => { solta = ok; setTimeout(ok, 1500); }); if (!v.ativa) return false; linha.push(`terminou: ${t}`); return true; };
        return v as unknown as VozAoVivo;
      },
      abrir: async () => ({ canal: 'g', desde: 1 }),
      responder: async (_c, _t, quem, _p, falar) => { for (const b of quem) falar(b, `fala de ${b}`); },
      parar: async (t) => (/^(para|parou)/.test(t) ? { texto: 'Parei.', resto: '' } : null),
      ehParar: (t) => /^(para|parou|psss)/.test(t),
      acabou: () => {},
    });
    call.comecar();
    return { call, principal, criadas, linha, paradas, soltar: () => solta() };
  }

  async function comVozes(o: { falaDemora?: boolean } = {}) {
    const m = ligar(o);
    for (const bot of ['radar', 'design', 'marketing']) await m.call.abrirFalante(bot, 'v=0');
    return m;
  }

  test('parar no meio de uma fala fecha todas as vozes e corta a principal', async () => {
    const m = await comVozes({ falaDemora: true });
    const r = await m.call.pedir('radar, design e marketing, falem');
    void r;
    await pausa(80);
    assert.ok(m.linha.some((l) => /^começou/.test(l)), 'alguém começou a falar');
    assert.equal((await m.call.pedir('parou')).texto, 'Parei.');
    assert.ok(m.criadas.length > 0 && m.criadas.every((v) => v.paradas >= 1 && !v.ativa), 'toda voz de convidado fechou, não só a que falava');
    assert.ok(m.principal.calou >= 1, 'a voz principal foi cortada');
    await pausa(120);
    assert.ok(!m.linha.some((l) => /^terminou/.test(l)), m.linha.join(' | '));
    await m.call.encerrar();
  });

  test('palavra solta como "psss" corta mesmo sem nada rodando para o programa parar', async () => {
    const m = await comVozes({ falaDemora: true });
    await m.call.pedir('radar, design e marketing, falem');
    await pausa(80);
    await m.call.pedir('psss');
    assert.ok(m.criadas.every((v) => v.paradas >= 1), 'vozes fechadas');
    await pausa(120);
    assert.ok(!m.linha.some((l) => /^terminou/.test(l)), m.linha.join(' | '));
    await m.call.encerrar();
  });

  test('falas enfileiradas antes do "para" não falam depois dele, e o time volta a falar numa pergunta nova', async () => {
    const m = await comVozes({ falaDemora: true });
    await m.call.pedir('radar, design e marketing, falem');
    await pausa(60);
    await m.call.pedir('parou');
    m.soltar();
    await pausa(150);
    const antes = m.linha.filter((l) => /^começou/.test(l)).length;
    assert.equal(antes, 1, `só a primeira fala chegou a começar: ${m.linha.join(' | ')}`);
    const nova = m.call.pedir('radar, e agora?');
    await pausa(5);
    await m.call.abrirFalante('radar', 'v=0');
    await nova;
    await pausa(150);
    assert.ok(m.linha.filter((l) => /^começou/.test(l)).length > antes, 'depois de parar, uma fala nova funciona');
    await m.call.encerrar();
  });
});
