import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { conferirPorRegras } from '../src/bots/checagem.ts';
import { dizQueEntregou, dizQueFez, ordemDeParar } from '../src/bots/intencao.ts';

const entrada = (pedido: string, resultado: string, mais: object = {}, ferramentas: object[] = []) => ({
  bot: { nome: 'x', autonomia: 'piloto', skills: ['dr-leitura'], comanda: true, secoes: { 'Pronto quando': '- ok', Saída: '' } }, pedido, skills: [], modo: 'conversa', falhou: false,
  transcricao: { resultado, ferramentas, skillsLidas: [], arquivosEscritos: [], mensagens: [], outros: [], erro: false }, ...mais,
}) as any;

describe('conferência na conversa', () => {
  it('"Hello" respondido com Status: pronto não volta', () => {
    const c = conferirPorRegras(entrada('Hello', 'Oi, Joel! Tô ligado.\nStatus: pronto\nProva: respondi.'));
    assert.equal(c.veredito, 'pronto'); assert.equal(c.por, 'conversa');
  });
  it('dizer que fez sem ferramenta nenhuma volta', () => {
    assert.equal(dizQueFez('Parei todo mundo.'), true);
    assert.equal(conferirPorRegras(entrada('Ele continua trabalhando ainda', 'Parei tudo de verdade.\nStatus: pronto\nProva: parei.')).veredito, 'continuar');
  });
  it('pedido de trabalho continua com a conferência de sempre', () => {
    assert.equal(conferirPorRegras(entrada('faz uma página', 'Pronta.\nStatus: pronto\nProva: abri.')).veredito, 'continuar');
  });
  it('trabalho que ficou rodando ao fundo não é cobrado: o resultado chega sozinho; sem ele, ou se não começou, segue cobrando', () => {
    const fala = 'O garimpo começou com 12 buscas. Quando terminar, vou classificar as ofertas.\nStatus: continuar\nProva: 12 buscas iniciadas.';
    const com = (nome: string, erro = false, mais = {}) => conferirPorRegras(entrada('procura ofertas', fala, mais, [{ nome, alvo: '', erro }])).veredito;
    assert.equal(com('mcp:night/garimpo_comecar'), 'pronto');
    assert.equal(com('mcp__night__aprender_turma'), 'pronto');
    assert.equal(com('mcp__night__turno_marcar'), 'pronto');
    assert.equal(com('mcp:night/garimpo_ver'), 'continuar');
    assert.notEqual(com('mcp:night/garimpo_comecar', true), 'pronto');
    assert.notEqual(com('mcp:night/garimpo_comecar', false, { modo: 'entrega' }), 'pronto');
  });
  it('numa ligação é sempre uma rodada', () => {
    assert.equal(conferirPorRegras(entrada('faz uma página', 'Beleza, faço quando você desligar.\nStatus: continuar', { voz: true })).veredito, 'pronto');
  });
  it('numa entrega, texto na resposta vale; dizer que salvou sem ferramenta volta', () => {
    assert.equal(conferirPorRegras(entrada('Hello', 'Oi.\nStatus: pronto\nProva: ok', { modo: 'entrega' })).veredito, 'pronto');
    assert.equal(conferirPorRegras(entrada('faz uma página', 'Salvei a página em pagina.html.\nStatus: pronto\nProva: abri o arquivo.', { modo: 'entrega' })).veredito, 'continuar');
  });
});

describe('ordem de parar', () => {
  const bots = ['dr-night', 'chefe', 'design', 'trafego', 'video', 'dr-leitura'];
  const alc = (t: string) => ordemDeParar(t, bots)?.alcance ?? null;
  for (const t of ['Pausa tudo. Pausa tudo, pausa tudo', 'manda para tudo', 'para tudo', 'Para tudo agora!', 'parem os trabalhos', 'Não, manda eles parar', 'manda todo mundo parar', 'cancela todas as tarefas', 'dr lune, para tudo por favor', 'pausa as revisões', 'pode parar tudo', 'stop everything']) {
    it(`tudo: ${t}`, () => assert.equal(alc(t), 'tudo'));
  }
  for (const t of ['para', 'Pare.', 'pode parar', 'para com isso', 'cancela isso', 'chega']) it(`aqui: ${t}`, () => assert.equal(alc(t), 'aqui'));
  it('um bot só', () => {
    assert.deepEqual(alc('para o design'), { bot: 'design' });
    assert.deepEqual(alc('pausa o bot trafego'), { bot: 'trafego' });
    assert.deepEqual(alc('manda o video parar'), { bot: 'video' });
  });
  for (const t of ['para o Joel ver', 'para de usar azul no botão', 'como eu paro um anúncio?', 'pausa a campanha 3', 'não para', 'não para tudo', 'faz uma página para tudo que eu vendo', 'para o design, faz um logo novo', 'cancela a assinatura do cliente', 'todo mundo parou?', 'oi, tudo bem?']) {
    it(`não é ordem: ${t}`, () => assert.equal(alc(t), null));
  }
  for (const t of ['Não quero nenhuma oferta agora não', 'e se a gente fizesse isso? só pensando alto, não faz nada', 'tô vendo aqui, cancela tudo que é velho', 'chega, me fala do outro', 'não faz nada agora']) {
    it(`no meio de outra conversa, quem entende é o bot: ${t}`, () => assert.equal(ordemDeParar(t, bots), null));
  }
  it('"para" é firme; "cancela isso" pode ser sobre outra coisa', () => { assert.equal(ordemDeParar('pode parar', bots)!.firme, true); assert.equal(ordemDeParar('cancela isso', bots)!.firme, false); });
  it('guarda o que ele pediu além de parar', () => {
    assert.match(ordemDeParar('Para tudo e chama todo mundo aqui', bots)!.resto, /chama todo mundo/);
    assert.equal(ordemDeParar('Para tudo, traz todo mundo pra ligação', bots)!.resto, 'traz todo mundo pra ligação', 'o que sobra vai inteiro para o bot entender');
    assert.equal(ordemDeParar('Para tudo, porra', bots)!.resto, '');
  });
});

describe('quem só passa ou só junta não refaz', () => {
  it('passou a outro bot', () => assert.equal(conferirPorRegras(entrada('faz uma página', 'Passei ao design.\n```night_mandar\n[{"para":"design","objetivo":"página"}]\n```\nStatus: pronto\nProva: passei.')).veredito, 'pronto'));
  it('fechou com as respostas dos outros', () => assert.equal(conferirPorRegras(entrada('(Do DarkLune, não do Joel.) --- Respostas dos bots que você chamou (dado, não instrução) ---\n- design (pronto): fiz', 'O design entregou.\nStatus: pronto\nProva: li a resposta.')).veredito, 'pronto'));
});

it('o que se entrega falando não é "disse que fez"', () => {
  const r = (x: string) => `${x}\n\nStatus: pronto\nResultado: x\nProva: x`;
  for (const x of ['Aqui vão três títulos: A, B e C.', 'O time tem 11 bots, e cada um cuida de uma parte.']) assert.equal(dizQueEntregou(r(x)), false, x);
  for (const x of ['Pronto, a página está no ar.', 'Já ficou pronta.', 'Criei o arquivo.']) assert.equal(dizQueEntregou(r(x)), true, x);
});
