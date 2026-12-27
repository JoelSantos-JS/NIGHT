import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import { BotRunner } from '../src/bots/runner.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';
import { Orquestra } from '../src/bots/orquestra.ts';
import { Conversas } from '../src/casa/conversas.ts';
import { CasaStore } from '../src/casa/store.ts';
import { Eventos } from '../src/casa/eventos.ts';
import { CallComBots, type ControleDaLigacao } from '../src/app/call.ts';
import { VozAoVivo } from '../src/app/voz-ao-vivo.ts';

const pasta = mkdtempSync(join(tmpdir(), 'mini-voz-'));
let store: CasaStore;
before(async () => { store = await CasaStore.open('pglite:' + join(pasta, 'casa_test')); });
after(async () => { await store?.close(); rmSync(pasta, { recursive: true, force: true }); });

async function ate(pronto: () => boolean) {
  for (let i = 0; i < 500; i++) { if (pronto()) return; await esperar(10); }
  assert.fail('Não terminou no tempo de teste.');
}

async function montar(canal: string) {
  const bots = new MemoriaBotStore();
  const registro = carregarBots('bots');
  const nomes = ['radar', 'produto', 'marketing', 'design'];
  for (const b of registro.bots.values()) b.skills = [];
  const voz: string[] = [], falado: string[] = [], entregas: string[] = [], motores: string[] = [];
  const rodando = new Map<string, { soltar(): void; sinal: AbortSignal }>();
  let resposta = '', max = 0, cortar = '';
  let conversas: Conversas;
  const runner = new BotRunner({
    registro, pastaTrabalho: pasta, pastaSkills: [], store: bots, juiz: () => null, maxVoltas: 0,
    codexBin: 'codex', claudeBin: 'fora',
    executar: async (cmd, sinal) => {
      motores.push(cmd.bin);
      let text = resposta;
      if (cmd.args.includes('--ignore-user-config')) {
        voz.push(cmd.args.at(-1)!);
        if (cortar) text = await conversas.pararOutros('dr-night', ['dr-night'], cortar);
      } else {
        const bot = nomes.find(b => cmd.args.at(-1)!.includes('Entrega de ' + b))!;
        const fim = Promise.withResolvers<void>();
        rodando.set(bot, { soltar: fim.resolve, sinal });
        max = Math.max(max, rodando.size);
        sinal.addEventListener('abort', () => fim.resolve(), { once: true });
        await fim.promise;
        rodando.delete(bot);
        text = 'Status: pronto\nResultado: Pronto para ' + bot + '. Segunda frase.\n\nTerceira frase.\nProva: exemplo local.';
      }
      return { code: sinal.aborted ? 1 : 0, stdout: JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text } }), stderr: '', morto: sinal.aborted };
    },
  });
  const time = new Orquestra(runner, bots, { esperaMs: 5 });
  conversas = new Conversas({ store, time, eventos: new Eventos(), juntarMs: 0,
    aoResponder: (_, m) => { if (m.meta.mini) entregas.push(m.texto); } });
  time.podeSeguir = (bot, desde) => conversas.podeSeguir(bot, desde);
  const vida = new AbortController();
  const controle: ControleDaLigacao = {
    vida: vida.signal, sinal: vida.signal, aberta: () => !vida.signal.aborted, presentes: () => ['dr-night', 'produto'],
    mexer: async () => '', resultado: t => { if (!vida.signal.aborted) falado.push(t); },
  };
  await store.garantirCanal({ id: canal, tipo: 'direto', nome: canal, bots: ['dr-night'] });
  const pedir = async (para: string[]) => {
    resposta = para.length ? 'Vou passar ao time.\n```night_mandar\n' +
      JSON.stringify(para.map(bot => ({ para: bot, objetivo: 'Entrega de ' + bot }))) + '\n```' : 'Aqui está.';
    const m = await conversas.dizer(canal, 'voce', 'Pedido novo', { voz: true });
    return conversas.vez('dr-night', m, '', false, controle);
  };
  return { parar: (id: string) => { cortar = id; return pedir([]); }, pedir, rodando, vida, voz, falado, entregas, nomes, conversas, motores, max: () => max };
}

test('três trabalham, o quarto espera, uma nova fala vê o retrato e desligar preserva a entrega', async () => {
  const c = await montar('voz1');
  try {
    await store.pedirAprovacao({ bot: 'radar', ferramenta: 'publicar', resumo: 'teste', detalhe: 'não levar' });
    await c.conversas.pararOutros('dr-night', ['video']);
    const primeira = await c.pedir(c.nomes);
    assert.equal(primeira.texto, 'Vou passar ao time.');
    await ate(() => c.rodando.size === 3);
    assert.equal((await c.pedir([])).texto, 'Aqui está.');
    const estado = c.voz.at(-1)!.split('Retrato atual da casa')[1]!.split('</dados_do_night>')[0]!;
    assert.ok(estado.length < 1200);
    assert.match(estado, /Trabalhando: .*Entrega de/);
    assert.match(estado, /Fila: .*Entrega de/);
    assert.match(estado, /Pausados: video/);
    assert.match(estado, /Na ligação: dr-night \| produto/);
    assert.match(estado, /radar \(publicar\)/);
    assert.ok(!estado.includes('não levar'));
    assert.equal(c.rodando.size, 3);
    c.rodando.values().next().value!.soltar();
    await ate(() => c.falado.length === 1 && c.rodando.size === 3);
    // A voz recebe a entrega com as quebras de linha e conta do jeito dela.
    assert.match(c.falado[0]!, / entregou:\n[\s\S]*Pronto para/);
    c.vida.abort();
    for (const r of c.rodando.values()) { assert.ok(!r.sinal.aborted); r.soltar(); }
    await ate(() => c.entregas.length === 4);
    assert.equal(c.max(), 3);
    assert.equal(c.falado.length, 1);
    assert.ok(c.entregas.every(e => e.includes('Terceira frase.')));
    assert.equal((await store.mensagens('voz1')).filter(m => m.meta.mini).length, 4);
    assert.equal((await store.mensagens('voz1')).filter(m => m.meta.mini && m.meta.desligou).length, 3);
    assert.deepEqual(c.motores, Array(6).fill('codex'));
  } finally {
    await c.conversas.pararTudo();
    c.conversas.parar();
  }
});

test('parar por id cancela só esse pedido e a próxima fala não derruba o outro', async () => {
  const c = await montar('voz2');
  try {
    const primeira = await c.pedir(['radar']);
    await c.pedir(['marketing']);
    await ate(() => c.rodando.size === 2);
    const radar = c.rodando.get('radar')!;
    await c.conversas.pararMensagem(primeira.id);
    assert.ok(radar.sinal.aborted);
    assert.ok(!c.rodando.get('marketing')!.sinal.aborted);
    c.rodando.get('marketing')!.soltar();
    await ate(() => c.entregas.some(t => t.includes('marketing')));
    assert.ok(!c.entregas.some(t => t.includes('Pronto para radar')));
  } finally { await c.conversas.pararTudo(); c.conversas.parar(); }
});

test('parar na voz escolhe um mini entre dois do mesmo pedido', async () => {
  const c = await montar('voz4');
  try {
    await c.pedir(['radar', 'marketing']);
    await ate(() => c.rodando.size === 2);
    await c.pedir([]);
    const id = c.voz.at(-1)!.match(/radar \(pedido de dr-night, id ([a-f0-9]+)\)/)?.[1];
    assert.ok(id);
    const radar = c.rodando.get('radar')!;
    const marketing = c.rodando.get('marketing')!;
    assert.equal((await c.parar(id)).texto, 'Parou o pedido.');
    assert.equal(radar.sinal.aborted, true);
    assert.equal(marketing.sinal.aborted, false);
    marketing.soltar();
    await ate(() => c.entregas.length === 1);
    assert.match(c.entregas[0]!, /marketing/);
  } finally { await c.conversas.pararTudo(); c.conversas.parar(); }
});

test('parar o que está na fila não corta os três ativos e completar a fala supera só o pedido anterior', async () => {
  const c = await montar('voz5');
  try {
    const primeiro = await c.pedir(c.nomes.slice(0, 3));
    await ate(() => c.rodando.size === 3);
    await c.pedir(['design']);
    await c.pedir([]);
    const id = c.voz.at(-1)!.match(/design \(pedido de dr-night, id ([a-f0-9]+)\)/)?.[1];
    assert.ok(id);
    assert.equal((await c.parar(id)).texto, 'Parou o pedido.');
    for (const r of c.rodando.values()) assert.ok(!r.sinal.aborted);
    c.conversas.superar(String(primeiro.meta.pedido));
    await ate(() => c.rodando.size === 0);
    await esperar(50);
    assert.deepEqual(c.entregas, []);
    assert.equal(c.motores.length, 7);
  } finally { await c.conversas.pararTudo(); c.conversas.parar(); }
});

test('resultado espera o silêncio e não reaparece em outra ligação', async () => {
  let falando = true;
  const falas: string[] = [];
  let entregar!: (texto: string) => void;
  const voz = new VozAoVivo({ pedir: async () => ({ texto: '' }) });
  Object.defineProperty(voz, 'falandoAgora', { get: () => falando });
  voz.dizer = async t => { falas.push(t); return true; };
  const call = new CallComBots({
    lead: 'dr-night', principal: voz, bot: () => null, bots: () => [], novaVoz: () => voz,
    abrir: async () => ({ canal: 'voz3', desde: 1 }), acabou: () => {},
    responder: async (_, __, ___, ____, _____, controle) => { entregar = controle.resultado!; },
  });
  await call.pedir('um pedido');
  entregar('Terminou.');
  await esperar(200);
  assert.deepEqual(falas, []);
  falando = false;
  await ate(() => falas.length === 1);
  await call.encerrar();
  entregar('Outra entrega.');
  assert.deepEqual(falas, ['Terminou.']);
});
