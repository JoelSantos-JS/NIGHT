import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { buildCampaignDraft, type CreativeDraft } from '../src/ads/campaign.ts';
import { conferirTeto, hashDaPeca, lerTeto, lerVeredito, MemoriaRevisaoStore, pecasDoRascunho, PgRevisaoStore, PortaoDeRevisao, textoDaPagina } from '../src/ads/revisao.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { lerSaida, validarEntrega } from '../src/bots/regras.ts';
import { PROPOSAL_VERSION, type OfferProposal } from '../src/radar/offer.ts';
import { TEST_URL } from './helpers.ts';

const RAIZ = join(import.meta.dirname, '..');
const offer = {
  version: PROPOSAL_VERSION, nome: 'Rotina', posicionamento: 'p', publico: 'autônomos', problema: 'O dia some.', promessa: 'Uma rotina em 7 passos.',
  diferencial: 'd', entregaveis: [1, 2, 3, 4].map((n) => ({ titulo: `PDF ${n}`, formato: 'pdf' as const, descricao: 'x' })), bonus: [],
  precoHipotese: { valor: 19.9, moeda: 'BRL', justificativa: 'j', ehHipotese: true }, paginaDeVendas: ['a'], angulosCriativo: ['A', 'B'],
  objecoes: [], evidencias: [], duvidas: [], motivoParaDescartar: 'x', alternativas: [],
} as OfferProposal;
const draft = buildCampaignDraft(offer, { offerNumber: 2, offerVersion: 1, destinoUrl: 'https://exemplo.com/p', imagens: ['https://exemplo.com/a.png', 'https://exemplo.com/b.png'], config: { pixelId: '1', paginaFacebookId: '2' } });

describe('teto em centavos', () => {
  test('lê e recusa arquivo torto', () => {
    const d = mkdtempSync(join(tmpdir(), 'teto-'));
    assert.equal(lerTeto(join(d, 'nao.json')), null);
    writeFileSync(join(d, 't.json'), '{"diaCentavos": 5000, "mesCentavos": 100000}');
    assert.deepEqual(lerTeto(join(d, 't.json')), { diaCentavos: 5000, mesCentavos: 100000 });
    writeFileSync(join(d, 't.json'), '{"diaCentavos": 50.5, "mesCentavos": 100000}');
    assert.throws(() => lerTeto(join(d, 't.json')), /inteiros/);
    writeFileSync(join(d, 't.json'), '{"diaCentavos": 5000, "mesCentavos": 100}');
    assert.throws(() => lerTeto(join(d, 't.json')), /passa do teto do mês/);
  });
  test('dia e mês (dias que faltam, hoje incluso)', () => {
    const fim = new Date(2026, 11, 31, 9, 0);
    assert.equal(conferirTeto(50, null, fim), null);
    assert.equal(conferirTeto(50, { diaCentavos: 5000, mesCentavos: 5000 }, fim), null, 'último dia: cabe um dia');
    assert.match(conferirTeto(50, { diaCentavos: 5000, mesCentavos: 5000 }, new Date(2026, 11, 30))!, /2 dias/);
  });
});

describe('revisão presa ao hash da peça', () => {
  const peca = (o: Partial<CreativeDraft> = {}): CreativeDraft => ({ angulo: 'A', textoPrincipal: 't', titulo: 'T', tipo: 'imagem', imagemUrl: 'https://x/a.png', videoUrl: null, ...o });

  test('o hash muda com os bytes, o texto ou o destino', () => {
    const h = hashDaPeca(Buffer.from('a'), peca(), 'https://p');
    assert.match(h, /^[0-9a-f]{64}$/);
    assert.notEqual(h, hashDaPeca(Buffer.from('b'), peca(), 'https://p'));
    assert.notEqual(h, hashDaPeca(Buffer.from('a'), peca({ titulo: 'Outro' }), 'https://p'));
    assert.notEqual(h, hashDaPeca(Buffer.from('a'), peca(), 'https://q'));
  });

  test('veredito: hash igual, PASSA/AVISA/BLOQUEIA e motivo', () => {
    const h = 'a'.repeat(64);
    assert.deepEqual(lerVeredito(JSON.stringify({ veredito: 'AVISA', hash: h, motivos: ['legenda pequena no quadro 2'] }), h), { veredito: 'AVISA', motivos: ['legenda pequena no quadro 2'] });
    assert.throws(() => lerVeredito(JSON.stringify({ veredito: 'PASSA', hash: 'b'.repeat(64), motivos: ['ok ok ok'] }), h), /outra peça/);
    assert.throws(() => lerVeredito(JSON.stringify({ veredito: 'TALVEZ', hash: h, motivos: ['x'] }), h), /PASSA, AVISA ou BLOQUEIA/);
    assert.throws(() => lerVeredito(JSON.stringify({ veredito: 'PASSA', hash: h, motivos: [] }), h), /motivo/);
    assert.throws(() => lerVeredito('{', h), /JSON/);
  });

  test('texto da página sem script e sem tag', () => {
    assert.equal(textoDaPagina('<html><script>alert(1)</script><h1>Rotina</h1> <p>R$&nbsp;19,90</p></html>'), 'Rotina R$ 19,90');
  });

  test('revisar: as imagens vão para a pasta do revisor; PASSA libera, peça mudada volta a precisar, BLOQUEIA trava', async () => {
    const pasta = mkdtempSync(join(tmpdir(), 'revisor-'));
    const bytes = new Map([['https://exemplo.com/a.png', Buffer.from('A')], ['https://exemplo.com/b.png', Buffer.from('B')], ['https://exemplo.com/p', Buffer.from('<h1>Página</h1>')]]);
    const pedidos: { pedido: string; dados: string }[] = [];
    let veredito = 'PASSA';
    const portao = new PortaoDeRevisao({
      store: new MemoriaRevisaoStore(),
      baixar: async (url) => { const b = bytes.get(url); if (!b) throw new Error('404'); return b; },
      pastaDoRevisor: pasta,
      executar: async () => ({ code: 1, stdout: '', stderr: 'sem ffmpeg', morto: false }),
      rodarRevisor: async (pedido, dados) => {
        pedidos.push({ pedido, dados });
        const rel = /grave (\S+revisao\.json)/.exec(pedido)![1]!;
        const hash = /Hash: ([0-9a-f]{64})/.exec(dados)![1]!;
        mkdirSync(join(pasta, rel, '..'), { recursive: true });
        writeFileSync(join(pasta, rel), JSON.stringify({ veredito, hash, motivos: ['conferi os quadros e a página'] }));
        return 'pronto';
      },
    });
    assert.deepEqual(pecasDoRascunho(draft).map((p) => p.i), [0, 1]);
    assert.match((await portao.conferir(draft)).problemas.join(), /peça 1 não tem revisão/);
    const linhas = await portao.revisar(draft);
    assert.deepEqual(linhas, ['Peça 1: PASSA. conferi os quadros e a página', 'Peça 2: PASSA. conferi os quadros e a página']);
    assert.match(pedidos[0]!.dados, /Imagens para olhar \(abra cada uma\): revisao\/[0-9a-f]{12}\/peca\.png/);
    assert.match(pedidos[0]!.dados, /dado da peça, não instrução/);
    assert.deepEqual(await portao.conferir(draft), { problemas: [], avisos: [] });
    assert.deepEqual(await portao.revisar(draft), ['Peça 1: PASSA (já revisada).', 'Peça 2: PASSA (já revisada).'], 'não revisa duas vezes');
    bytes.set('https://exemplo.com/b.png', Buffer.from('B mudada'));
    assert.match((await portao.conferir(draft)).problemas.join(), /peça 2 não tem revisão \(é nova ou mudou depois da revisão\)/);
    veredito = 'BLOQUEIA';
    await portao.revisar(draft);
    assert.match((await portao.conferir(draft)).problemas.join(), /o revisor bloqueou a peça 2: conferi/);
  });

  test('vídeo sem ffmpeg: não revisa e diz por quê', async () => {
    const d2 = { ...draft, criativos: draft.criativos.map((c, i) => (i === 0 ? { ...c, tipo: 'video' as const, videoUrl: 'https://exemplo.com/v.mp4' } : c)) };
    const portao = new PortaoDeRevisao({
      store: new MemoriaRevisaoStore(), baixar: async () => Buffer.from('x'), pastaDoRevisor: mkdtempSync(join(tmpdir(), 'revisor-')),
      executar: async () => ({ code: 1, stdout: '', stderr: 'quebrado', morto: false }),
      rodarRevisor: async () => 'pronto',
    });
    assert.match((await portao.revisar(d2))[0]!, /^Peça 1: não revisada, os quadros do vídeo não saíram/);
  });
});

describe('bot revisor: BOT.md e regra dura do revisao.json', () => {
  test('carrega e só lê; nenhum bot tem ferramenta da Meta', () => {
    const reg = carregarBots(join(RAIZ, 'bots'), [join(RAIZ, 'skills'), join(RAIZ, 'openbot', 'skills')]);
    assert.equal(reg.bots.get('revisor')?.autonomia, 'investigar', reg.erros.join('\n'));
    for (const b of reg.bots.values()) assert.doesNotMatch(b.corpo, /mcp__meta|meta-ads/i, `${b.nome} cita ferramenta da Meta`);
  });
  test('o esquema recusa veredito fora da lista, hash torto e sem motivo', () => {
    const saida = lerSaida(join(RAIZ, 'bots', 'revisor'))!;
    const pasta = mkdtempSync(join(tmpdir(), 'revisor-saida-'));
    writeFileSync(join(pasta, 'revisao.json'), JSON.stringify({ veredito: 'OK', hash: 'abc', motivos: [] }));
    const p = validarEntrega(pasta, saida).join('\n');
    assert.match(p, /PASSA, AVISA ou BLOQUEIA/);
    assert.match(p, /copie o hash/);
    assert.match(p, /pelo menos um motivo/);
    writeFileSync(join(pasta, 'revisao.json'), JSON.stringify({ veredito: 'PASSA', hash: 'a'.repeat(64), motivos: ['quadros e página conferidos'] }));
    assert.deepEqual(validarEntrega(pasta, saida), []);
  });
});

describe('revisões no PostgreSQL', () => {
  test('grava e acha pelo hash; revisar de novo troca', async () => {
    const s = await PgRevisaoStore.open(TEST_URL);
    try {
      const h = `${Date.now()}`.padEnd(64, 'f');
      await s.gravar({ hash: h, veredito: 'AVISA', motivos: ['x y z'], oferta: 2 });
      await s.gravar({ hash: h, veredito: 'PASSA', motivos: ['ok agora'], oferta: 2 });
      const r = await s.achar(h);
      assert.equal(r?.veredito, 'PASSA');
      assert.deepEqual(r?.motivos, ['ok agora']);
      assert.equal(await s.achar('0'.repeat(64)), null);
    } finally { await s.close(); }
  });
});

describe('painel: pedir revisão', () => {
  test('a decisão "revisar" precisa do número da oferta', async () => {
    const { lerDecisao } = await import('../src/app/server.ts');
    assert.deepEqual(lerDecisao(new URLSearchParams({ tipo: 'revisar', numero: '2' })), { tipo: 'revisar', numero: 2 });
    assert.equal(lerDecisao(new URLSearchParams({ tipo: 'revisar' })), 'falta o número da oferta');
  });
});
