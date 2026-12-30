import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { recuperacao } from '../src/app/saude.ts';
import { Casa } from '../src/casa/casa.ts';
import { avisosDaGuarda } from '../src/casa/guarda.ts';
import { rotasDoLider } from '../src/casa/http.ts';
import { PainelDoLider } from '../src/casa/painel-do-lider.ts';
import { GarimpoDaCasa } from '../src/garimpo/fundo.ts';
import { Garimpo, NOVO, type OpcoesDoGarimpo } from '../src/garimpo/garimpo.ts';
import { doJson } from '../src/garimpo/ler.ts';
import { PADRAO } from '../src/garimpo/nota.ts';
import { respostaDaBiblioteca } from './garimpo-ajuda.ts';

function montar(t: TestContext, n = 1) {
  const pasta = mkdtempSync(join(process.cwd(), 'teste-fundo-'));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const arquivo = join(pasta, 'garimpo.json');
  const anuncio = doJson(respostaDaBiblioteca('oficina')).anuncios[0]!;
  const anuncios = Array.from({ length: n }, (_, i) => ({ ...anuncio, paginaId: String(i), dominio: i + '.example', id: String(i) }));
  const original = JSON.stringify({ anuncios, perfil: PADRAO, paginas: {}, palavras: {}, vistas: [], lidos: {}, extra: 'preservar',
    andamento: { ...NOVO, fase: 'lendo', fila: ['kit'], total: 1 } });
  writeFileSync(arquivo, original);
  const op: OpcoesDoGarimpo = { arquivo, disponivel: () => true, permitido: async () => null, usar: async () => { throw Error('sem rede'); } };
  return { arquivo, original, op };
}

test('JSON antigo cortado não substitui o SQLite e o aviso do worker chega uma vez à casa', async t => {
  const { arquivo, op } = montar(t);
  new Garimpo(op).abrir();
  writeFileSync(arquivo + '.bak', '{');
  writeFileSync(arquivo, '{"anuncios":[');
  const avisos: string[] = [];
  t.after(avisosDaGuarda(async texto => { avisos.push(texto); }));
  const g = new GarimpoDaCasa(op);
  try {
    await g.abrir();
    assert.equal((await g.ver()).anuncios, 1);
    assert.equal(avisos.length, 1);
    assert.match(avisos[0]!, /garimpo\.json/);
  } finally { await g.fechar(); }
});

test('abrir, interromper e retomar só gravam o andamento. O original fica intacto e limpar não ressuscita a fila', async t => {
  const { arquivo, original, op } = montar(t, 1000);
  const g = new Garimpo(op);
  g.abrir();
  const banco = arquivo + '.sqlite';
  assert.equal(readFileSync(arquivo, 'utf8'), original);
  const segundo = new Garimpo(op);
  assert.equal(segundo.andamento.fase, 'parado');
  segundo.mudarPerfil({ objetivo: 'recorrencia' });
  const db = new DatabaseSync(banco);
  try {
    assert.equal(JSON.parse(String(db.prepare("SELECT valor FROM partes WHERE k='estado'").get()!.valor)).extra, 'preservar');
    db.exec("CREATE TRIGGER so_passo BEFORE INSERT ON partes WHEN NEW.k <> 'andamento' BEGIN SELECT RAISE(ABORT, 'reescreveu'); END");
  } finally { db.close(); }
  segundo.continuar();
  await segundo.parar();
  assert.throws(() => segundo.mudarPerfil({ objetivo: 'caixa' }), /reescreveu/);
  const conferir = new DatabaseSync(banco);
  try { conferir.exec('DROP TRIGGER so_passo'); } finally { conferir.close(); }
  assert.equal(readFileSync(arquivo, 'utf8'), original);
  const terceiro = new Garimpo(op);
  assert.deepEqual(terceiro.andamento, segundo.andamento);
  assert.equal(terceiro.ver().anuncios, 1000);
  assert.equal(terceiro.ver().perfil.objetivo, 'recorrencia');
  terceiro.limparTudo();
  const novo = new Garimpo(op);
  assert.deepEqual(novo.andamento, NOVO);
  assert.equal(novo.ver().anuncios, 0);
});

test('o aviso da Casa conta a interrupção detectada na abertura, sem repetir a parada na seguinte', async t => {
  const { op } = montar(t);
  const garimpo = new GarimpoDaCasa(op);
  const servico = { async abrir() {} };
  const casa = { garimpo, bot() {}, aprovacoes: servico, whatsapp: servico, conversas: servico } as unknown as Casa;
  for (const interrompido of [true, false]) {
    try {
      const parou = await Casa.prototype.abrir.call(casa);
      assert.equal(garimpo.andamento.fase, 'parado');
      assert.equal(parou, interrompido);
      assert.equal(recuperacao(0, 0, 0, 0, parou)?.includes('garimpo parado') ?? false, interrompido);
      assert.equal(await garimpo.abrir(), false);
    } finally { await garimpo.fechar(); }
  }
});

test('a migração espera o bloqueio passageiro do SQLite', async t => {
  const { arquivo, op } = montar(t);
  const db = new DatabaseSync(arquivo + '.sqlite');
  db.exec('BEGIN EXCLUSIVE');
  const g = new GarimpoDaCasa(op);
  const liberar = setTimeout(() => db.exec('ROLLBACK'), 800);
  try {
    await g.abrir();
    assert.equal(g.andamento.fase, 'parado');
  } finally { clearTimeout(liberar); db.close(); await g.fechar(); }
});

test('bloqueio persistente não impede abrir a Casa nem perde a fila. Uma consulta tenta de novo', async t => {
  const { arquivo, original, op } = montar(t);
  const db = new DatabaseSync(arquivo + '.sqlite');
  db.exec('BEGIN IMMEDIATE');
  const g = new GarimpoDaCasa(op);
  try {
    await g.abrir();
    assert.equal(g.andamento.fase, 'erro');
    assert.match(g.andamento.texto, /locked|busy/i);
    assert.equal(readFileSync(arquivo, 'utf8'), original);
    db.exec('ROLLBACK');
    assert.deepEqual((await g.ver()).andamento.fila, ['kit']);
    assert.equal(g.andamento.fase, 'parado');
  } finally { db.close(); await g.fechar(); }
});

test('ao trocar de worker a primeira consulta já mostra parado e avisa a tela, sem retomar', async t => {
  const { op } = montar(t);
  const entrou = Promise.withResolvers<void>();
  op.usar = async (_, sinal) => {
    entrou.resolve();
    await new Promise(ok => sinal.addEventListener('abort', ok, { once: true }));
    throw Error('interrompido');
  };
  const fases: string[] = [];
  const g = new GarimpoDaCasa({ ...op, aoMudar: () => fases.push(g.andamento.fase) });
  try {
    await g.abrir();
    await g.continuar();
    await entrou.promise;
    fases.length = 0;
    await g['worker']!.terminate();
    assert.ok(fases.includes('erro'));
    const v = await g.mural();
    assert.equal(v.andamento.fase, 'parado');
    assert.deepEqual(v.andamento.fila, ['kit']);
    assert.equal(g.andando, false);
    assert.equal(fases.at(-1), 'parado');
  } finally { await g.fechar(); }
});

test('a reserva acompanha o fim da busca e o fechamento. A versão antiga pode alterar o perfil e limpar', async t => {
  const { arquivo, op } = montar(t);
  const ler = () => JSON.parse(readFileSync(arquivo, 'utf8'));
  const terminou = Promise.withResolvers<void>();
  const g = new GarimpoDaCasa({ ...op, aoTerminar: () => terminou.resolve() });
  try {
    await g.abrir();
    await g.continuar();
    await terminou.promise;
    assert.equal(ler().andamento.fase, 'erro');
    await g.mudarPerfil({ objetivo: 'recorrencia' });
  } finally { await g.fechar(); }
  const x = ler();
  assert.equal(x.perfil.objetivo, 'recorrencia');
  assert.equal(x.extra, 'preservar');
  x.perfil.objetivo = 'modelar';
  writeFileSync(arquivo, JSON.stringify(x));
  utimesSync(arquivo, 1, 1);
  try {
    await g.abrir();
    assert.equal((await g.ver()).perfil.objetivo, 'modelar');
  } finally { await g.fechar(); }
  // limparTudo da versão antiga cria outro objeto, inclusive sem campos extras.
  writeFileSync(arquivo, JSON.stringify({ perfil: x.perfil, anuncios: [], paginas: {}, lidos: {}, palavras: {}, vistas: [], andamento: NOVO }));
  try {
    await g.abrir();
    assert.equal((await g.ver()).anuncios, 0);
  } finally { await g.fechar(); }
  assert.equal(new Garimpo(op).ver().anuncios, 0);
});

test('o worker confirma cada edição com a reserva pronta para uma reversão imediata', async t => {
  const { arquivo, original, op } = montar(t);
  const x = JSON.parse(original);
  x.palavras.kit = { vezes: 1, semBoas: 0, passaram: [], novas: [] };
  writeFileSync(arquivo, JSON.stringify(x));
  const ler = () => JSON.parse(readFileSync(arquivo, 'utf8'));
  const g = new GarimpoDaCasa(op);
  try {
    await g.abrir();
    await g.mudarPalavra('kit', 'fixar');
    assert.equal(ler().palavras.kit.fixada, true);
    await g.mudarPerfil({ objetivo: 'recorrencia' });
    assert.equal(ler().perfil.objetivo, 'recorrencia');
    await g.limparTudo();
    await g['worker']!.terminate();
    const antigo = ler();
    assert.equal(antigo.anuncios.length, 0);
    antigo.perfil.objetivo = 'modelar';
    writeFileSync(arquivo, JSON.stringify(antigo));
    const v = await g.ver();
    assert.equal(v.anuncios, 0);
    assert.equal(v.perfil.objetivo, 'modelar');
  } finally { await g.fechar(); }
});

test('a edição avisa se não conseguiu atualizar a reserva e o fechamento tenta de novo', async t => {
  const { arquivo, op } = montar(t);
  const g = new GarimpoDaCasa(op);
  await g.abrir();
  mkdirSync(arquivo + '.novo');
  try {
    await assert.rejects(g.limparTudo(), /Alteração salva.*cópia/);
    assert.equal((await g.ver()).anuncios, 0);
  } finally {
    rmSync(arquivo + '.novo', { recursive: true });
    await g.fechar();
  }
  assert.equal(JSON.parse(readFileSync(arquivo, 'utf8')).anuncios.length, 0);
});

for (const marcada of [true, false]) test('queda seguida de edição antiga preserva os dois lados, reserva marcada = ' + marcada, async t => {
  const { arquivo, op } = montar(t);
  const g = new Garimpo(op);
  g.abrir();
  g.reservar();
  g.limparTudo(); // queda antes de o worker copiar
  const antigo = JSON.parse(readFileSync(arquivo, 'utf8'));
  if (!marcada) {
    // Instalação antiga que migrou antes de o garimpo guardar a primeira marca.
    const db = new DatabaseSync(arquivo + '.sqlite');
    try { db.exec("DELETE FROM partes WHERE k='reserva'"); } finally { db.close(); }
    delete antigo.versaoGarimpo;
  }
  antigo.perfil.objetivo = 'modelar';
  writeFileSync(arquivo, JSON.stringify(antigo));
  const casa = new GarimpoDaCasa(op);
  try {
    await casa.abrir();
    assert.equal((await casa.ver()).anuncios, 0);
  } finally { await casa.fechar(); }
  const pasta = dirname(arquivo);
  const copia = readdirSync(pasta).find(n => n.includes('conflito'));
  assert.ok(copia);
  assert.deepEqual(JSON.parse(readFileSync(join(pasta, copia), 'utf8')), antigo);
  assert.equal(new Garimpo(op).ver().anuncios, 0);
});

test('uma reserva velha com data futura não traz de volta anúncios apagados no SQLite', async t => {
  const { arquivo, op } = montar(t);
  const g = new GarimpoDaCasa(op);
  await g.abrir();
  await g.fechar();
  const velha = readFileSync(arquivo);
  try { await g.limparTudo(); } finally { await g.fechar(); }
  assert.equal(JSON.parse(readFileSync(arquivo, 'utf8')).anuncios.length, 0);
  writeFileSync(arquivo, velha);
  utimesSync(arquivo, 2e9, 2e9);
  try {
    await g.abrir();
    assert.equal((await g.ver()).anuncios, 0);
  } finally { await g.fechar(); }
});

test('após restaurar só o JSON, uma queda antes da próxima reserva preserva a gravação do SQLite', async t => {
  const { arquivo, op } = montar(t);
  const g = new GarimpoDaCasa(op);
  await g.abrir();
  await g.fechar();
  const copia = { ...op, arquivo: arquivo + '.copia' };
  writeFileSync(copia.arquivo, readFileSync(arquivo));
  const restaurado = new GarimpoDaCasa(copia);
  try {
    await restaurado.abrir();
    await restaurado.limparTudo();
    await restaurado['worker']!.terminate();
    assert.equal((await restaurado.ver()).anuncios, 0);
  } finally { await restaurado.fechar(); }
});

test('o navegador recebe o cancelamento. A casa reabre com a fila, sem retomar sozinha', { timeout: 8000 }, async t => {
  const { op } = montar(t);
  const entrou = Promise.withResolvers<void>();
  let cancelou = false;
  op.usar = async (_, sinal) => {
    entrou.resolve();
    await new Promise(ok => sinal.addEventListener('abort', ok, { once: true }));
    cancelou = true;
    throw Error('interrompido');
  };
  const g = new GarimpoDaCasa(op);
  try {
    await g.abrir();
    assert.equal(g.andamento.fase, 'parado');
    await g.continuar();
    await entrou.promise;
    assert.equal(g.andando, true);
    await g.parar();
    assert.equal(cancelou, true);
    assert.equal(g.andando, false);
    assert.equal(g.andamento.fase, 'parado');
  } finally { await g.fechar(); }
  const retomado = new GarimpoDaCasa(op);
  try {
    await retomado.abrir();
    assert.deepEqual(retomado.andamento.fila, ['kit']);
    assert.equal(retomado.andando, false);
  } finally { await retomado.fechar(); }
});

test('o painel do líder mantém os mesmos 12 mil caracteres sem transferir milhares de cartões', async t => {
  const { op } = montar(t, 100);
  const g = new GarimpoDaCasa(op);
  try {
    const casa = { garimpo: g, o: { orquestra: { botsCompletos: () => [] } } } as unknown as Casa;
    const rotas = rotasDoLider(casa);
    const inteiro = await new PainelDoLider({ ...rotas, ler: (n, q) => rotas.ler(n, q) }).ver({ oque: 'garimpo' });
    const ver = t.mock.method(g, 'ver');
    assert.equal(await new PainelDoLider(rotas).ver({ oque: 'garimpo' }), inteiro);
    assert.equal(inteiro.length, 12000);
    assert.equal(ver.mock.calls[0]!.arguments[0], 60);
    assert.equal((await g.ver()).ofertas.length, 100);
    await assert.rejects(g.mudarPalavra('ausente', 'tirar'), /encontrada/);
    assert.equal((await g.mural()).ofertas.length, 100);
  } finally { await g.fechar(); }
});
