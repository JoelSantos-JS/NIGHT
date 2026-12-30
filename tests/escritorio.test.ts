import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error A tela usa JavaScript puro.
import { arranjo, caminho, estadoDoTime, formato, passeio, prioridade, rotulos, transicao } from '../src/app/tela/escritorio.js';

type Ponto = { x: number; y: number };
type Movel = Ponto & { w: number; h: number };

for (const estreito of [true, false]) for (const n of [0, 1, 2, 3, 4, 5, 6, 12, 14, 25]) {
  test(`Escritório com ${n} bots no ${estreito ? 'celular' : 'computador'}`, () => {
    const planta = arranjo(n, estreito);
    const bots = Array.from({ length: n }, (_, i) => ({ nome: 'lua-' + i }));
    const livres = estadoDoTime({ bots, vivos: [] }, planta);
    assert.equal(livres.length, n);
    assert.equal(planta.mesas.length, n);
    assert.equal(planta.livres.filter((p: { pose: string }) => p.pose === 'sofa').length, 2);
    for (const [i, a] of livres.entries()) {
      assert.ok(['cafe', 'sofa', 'parado', 'estante', 'quadro', 'janela', 'planta'].includes(a.pose));
      assert.equal(a.ativo, false);
      for (const b of livres.slice(i + 1)) {
        assert.ok(Math.hypot(a.alvo.x - b.alvo.x, a.alvo.y - b.alvo.y) >= 32);
      }
    }
    const moveis: Movel[] = planta.moveis;
    for (const [i, a] of moveis.entries()) {
      assert.ok(a.x >= 0 && a.y >= 96 && a.x + a.w <= planta.largura && a.y + a.h <= planta.altura);
      for (const b of moveis.slice(i + 1)) {
        assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, JSON.stringify([a, b]));
      }
    }
    const inicio = planta.livres[0];
    const alvos = [...planta.livres, ...planta.mesas, ...planta.mesas.flatMap((m: { visita: Ponto; espera: Ponto }) => [m.visita, m.espera]),
      ...livres.map((a: { alvo: Ponto }) => a.alvo)];
    for (const alvo of alvos) {
      assert.ok(planta.livre(alvo), JSON.stringify(alvo));
      let anterior = inicio;
      const passos = caminho(planta, inicio, alvo);
      assert.ok(passos, JSON.stringify(alvo));
      for (const p of passos) {
        assert.ok(planta.livre(p));
        assert.equal(Math.abs(p.x - anterior.x) + Math.abs(p.y - anterior.y), 8);
        anterior = p;
      }
      assert.equal(anterior.x, alvo.x);
      assert.equal(anterior.y, alvo.y);
    }
  });
}

test('O líder visita quem recebeu o pedido até terminar. Frentes não se duplicam no resumo e no evento.', () => {
  const bots = [{ nome: 'arte' }, { nome: 'eclipse', comanda: true }, { nome: 'texto', pausado: true }];
  const planta = arranjo(3);
  const pedido = { de: 'eclipse', bot: 'arte', estado: 'trabalhando', id: 'a' };
  const ajuda = [pedido, { ...pedido, id: 'b', pesquisa: true, bot: 'eclipse' }];
  const frente = { bot: 'eclipse', frente: 'b' };
  for (const curso of [{ curso: { ajuda } }, { ajuda }]) {
    const vivos = [{ bot: 'eclipse', ...curso }, frente, { bot: 'arte', ferramenta: 'Read' }];
    const [lider, arte, texto] = estadoDoTime({ bots, vivos }, planta);
    assert.equal(lider.pose, 'conversa');
    assert.equal(lider.alvo, planta.mesas[1].visita);
    assert.equal(lider.frentes, 1);
    assert.equal(arte.pose, 'digita');
    assert.equal(arte.ferramenta, 'Read');
    assert.equal(texto.pose, 'dorme');
    const espera = estadoDoTime({ bots, vivos, pedindo: ['arte'] }, planta)[1];
    assert.equal(espera.pose, 'espera');
    assert.notDeepEqual(espera.alvo, lider.alvo);
  }
  pedido.estado = 'feito';
  assert.equal(estadoDoTime({ bots, vivos: [{ bot: 'eclipse', ajuda }] }, planta)[0].pose, 'digita');
  assert.equal(estadoDoTime({ bots, vivos: [frente] }, planta)[0].pose, 'cafe');
  const ferramenta = 'Na fila por memória livre';
  const [naFila] = estadoDoTime({ bots, vivos: [{ ...frente, ferramenta }] }, planta);
  assert.equal(naFila.pose, 'espera');
  assert.equal(naFila.acao, ferramenta);
  assert.equal(estadoDoTime({ bots, vivos: [] }, planta)[0].ativo, false);
});

test('Não há atalho pelo tampo nem para fora da base', () => {
  const planta = arranjo(1);
  const { x, y } = planta.mesas[0];
  assert.equal(caminho(planta, { x, y }, { x, y: y + 8 }), null);
  assert.equal(caminho(planta, { x, y }, { x: 0, y }), null);
});

function plantaNaTela(n: number, w: number, h: number) {
  const { estreito, largura, colunas } = formato(n, w, h);
  return arranjo(n, estreito, largura, colunas);
}

for (const [w, h] of [[1360, 844], [1920, 1080]] as const) {
  test(`Até 14 bots cabem em ${w}x${h} com a barra lateral e em tela cheia`, () => {
    const painel = w - 317 - 2 * Math.min(24, w * .015);
    for (const [largura, altura] of [[painel, h - 58], [w, h]] as const) {
      for (let n = 1; n <= 14; n++) {
        const planta = plantaNaTela(n, largura, altura);
        assert.equal(planta.mesas.length, n);
        assert.ok(planta.altura * largura / planta.largura <= altura);
        for (const mesa of planta.mesas) {
          assert.ok(mesa.x >= 48 && mesa.x <= planta.largura - 48);
          assert.ok(mesa.y + 48 <= planta.altura);
        }
      }
      const grande = plantaNaTela(25, largura, altura);
      assert.equal(grande.largura, plantaNaTela(14, largura, altura).largura);
      assert.ok(grande.altura * largura / grande.largura > altura);
    }
  });
}

test('No celular vêm a sala, o líder e as mesas em uso. Agora começa pelos pedidos.', () => {
  const planta = plantaNaTela(5, 370, 740);
  const bots = [{ nome: 'lua-1', pausado: true }, { nome: 'lua-2' }, { nome: 'lua-3', comanda: true },
    { nome: 'lua-4' }, { nome: 'lua-5' }];
  const estados = estadoDoTime({ bots, vivos: [{ bot: 'lua-4' }], pedindo: ['lua-5'] }, planta);
  assert.ok(planta.sala < planta.mesas[0].y);
  assert.ok(planta.mesas[0].y < planta.mesas[1].y);
  assert.equal(estados[0].bot.nome, 'lua-3');
  assert.equal(estados[1].pose, 'digita');
  assert.equal(estados[2].pose, 'espera');
  assert.ok(estados[1].mesa.y < estados[3].mesa.y);
  assert.deepEqual(estados.map(prioridade).sort(), [0, 1, 2, 2, 3]);
});

type Caixa = Ponto & { w: number; h: number };
function semSobreposicao(caixas: Caixa[]) {
  for (const [i, a] of caixas.entries()) for (const b of caixas.slice(i + 1)) {
    assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, JSON.stringify([a, b]));
  }
}

for (const [w, h] of [[370, 740], [1002, 786], [1555, 1022]] as const) {
  test(`Com ${w}px, os nomes longos se alternam sem cobrir os colegas e há espaço para passear`, () => {
    const planta = plantaNaTela(14, w, h);
    const bots = Array.from({ length: 14 }, (_, i) => ({ nome: 'lua-' + i }));
    const grupo = estadoDoTime({ bots, vivos: [] }, planta).map((e: { alvo: Ponto }) =>
      ({ ...e, ...e.alvo, passos: [], nome: { w: 73, h: 13 } }));
    const vistos = new Set();
    let passeios = 0;
    for (const [turno, ator] of grupo.entries()) {
      const caixas = grupo.map((a: Ponto) => ({ x: a.x - 13, y: a.y - 38, w: 26, h: 39 }));
      for (const [a, lugar] of rotulos(planta, grupo, turno)) if (lugar.nome) {
        vistos.add(a);
        caixas.push(lugar.nome);
      }
      semSobreposicao(caixas);
      const plano = passeio(planta, ator, grupo, () => .5);
      if (!plano) continue;
      passeios++;
      assert.notEqual(plano.alvo, ator.alvo);
      assert.ok(planta.livres.includes(plano.alvo));
      assert.ok(!['digita', 'conversa', 'espera'].includes(plano.pose));
      for (const p of plano.passos) for (const outro of grupo) if (outro !== ator) {
        assert.ok(Math.hypot(p.x - outro.x, p.y - outro.y) >= 32);
      }
    }
    assert.equal(vistos.size, grupo.length);
    assert.ok(passeios > 1);
  });
}

test('Balões ficam acima da cabeça e os nomes se alternam até no cruzamento', () => {
  const planta = arranjo(3);
  const ator = { x: 240, y: 144, pose: 'digita', passos: [], nome: { w: 58, h: 11 }, balao: { w: 84, h: 12 } };
  const { balao } = rotulos(planta, [ator]).get(ator);
  assert.ok(balao.y + balao.h + 3 < ator.y - 39);
  const grupo = [ator, { ...ator }, { ...ator }];
  for (let i = 0; i < grupo.length; i++) {
    const lugares = rotulos(planta, grupo, i);
    assert.ok(lugares.get(grupo[i]).nome);
    semSobreposicao([...lugares.values()].flatMap(l => Object.values(l) as Caixa[]));
  }
});

test('Ao receber serviço, anda até a mesa. Comemora uma vez antes de sair.', () => {
  const planta = arranjo(1);
  const bots = [{ nome: 'lua' }];
  const [livre] = estadoDoTime({ bots, vivos: [] }, planta);
  const [trabalho] = estadoDoTime({ bots, vivos: [{ bot: 'lua' }] }, planta);
  const a = { ...livre, ...livre.alvo, passos: [] };
  transicao(planta, a, trabalho, 10);
  assert.ok(a.passos.length);
  assert.deepEqual(a.passos.at(-1), { x: trabalho.mesa.x, y: trabalho.mesa.y });
  assert.equal(a.festa, 0);
  Object.assign(a, trabalho, trabalho.mesa, { passos: [] });
  transicao(planta, a, livre, 20);
  assert.ok(a.festa > 20 && a.festa < 21);
  const fim = a.festa;
  Object.assign(a, livre);
  transicao(planta, a, livre, 20.3);
  assert.equal(a.festa, fim);
});
