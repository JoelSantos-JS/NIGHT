import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { monitorar } from '../src/app/saude.ts';
import { medirOperacao } from '../src/app/operacao.ts';
import { DetectorDeCirculo } from '../src/bots/circulo.ts';
import { prepararSkills } from '../src/bots/skills.ts';
import { lerSaidaDaCli } from '../src/bots/transcricao.ts';
import { Arquivos } from '../src/casa/arquivos.ts';
import { Eventos } from '../src/casa/eventos.ts';
import { ClienteHttp } from '../src/casa/mcp-cliente.ts';
import { compactar, escreverZip, lerZip } from '../src/casa/zip.ts';
import { abrirPool } from '../src/memory/banco.ts';
import { Acervo } from '../src/casa/acervo.ts';
import type { CasaStore } from '../src/casa/store.ts';
import { separarLinhas } from '../src/core/linhas.ts';

function pasta(t: TestContext) {
  const dir = mkdtempSync(join(process.cwd(), '.operacoes-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('atraso acima de 200 ms aponta a operação, inclusive se lançou erro, sem gravar argumentos', t => {
  const dir = pasta(t);
  let agora = 0, pulso!: () => void;
  t.mock.method(performance, 'now', () => agora);
  t.mock.method(globalThis, 'setInterval', (f: () => void) => { pulso = f; return { unref() { return this; } }; });
  const registro = monitorar(dir);
  t.after(() => registro.parar());
  const eventos = new Eventos();
  eventos.ouvir(() => { agora += 235; throw Error('privado'); });
  eventos.emitir({ tipo: 'mensagem', id: 'privado', canal: 'privado' });
  pulso();
  medirOperacao('voz.rpc', () => { agora += 200; });
  pulso();
  agora += 550;
  pulso();
  const log = readFileSync(join(dir, 'servidor.log'), 'utf8');
  assert.match(log, /atraso 235 abertura eventos\.emitir/);
  assert.match(log, /atraso 500 abertura não-identificada/);
  assert.doesNotMatch(log, /privado|voz\.rpc/);
  assert.equal(log.match(/atraso/g)?.length, 2);
});

test('a saída fragmentada conserva a ordem e o último erro grande ainda conta para a parada', async () => {
  const linhas = separarLinhas();
  assert.deepEqual(linhas('um\ndoi'), ['um']);
  assert.deepEqual(linhas('s\ntrês\nqu'), ['dois', 'três']);
  assert.deepEqual(linhas('atro\n'), ['quatro']);
  const d = new DetectorDeCirculo('codex');
  for (let i = 0; i < 3; i++) {
    const item = { type: 'command_execution', exit_code: 1, command: 'teste ' + i, aggregated_output: 'Erro ' + i + '  em ' + 'abc123 '.repeat(100_000) };
    const linha = JSON.stringify({ type: 'item.completed', item });
    assert.equal(!!d.linha(linha), i === 2);
    const r = lerSaidaDaCli(false, linha + '\n{"type":"turn.failed","message":"rate_limit"}', false, true, '');
    assert.ok(r instanceof Promise);
    assert.ok((await r).limite);
  }
});

test('cliente MCP aceita uma linha grande e separadores cortados entre blocos sem rede', async t => {
  const valor = 'ação '.repeat(120_000);
  t.mock.method(globalThis, 'fetch', async (_: string, op: RequestInit) => {
    const { id } = JSON.parse(String(op.body));
    const bytes = Buffer.from('data: ' + JSON.stringify({ id, result: { content: [{ text: valor }] } }) + '\r\n\r\n');
    const corpo = new ReadableStream({ start(c) {
      for (let i = 0; i < bytes.length - 1; i += 8191) c.enqueue(bytes.subarray(i, Math.min(bytes.length - 1, i + 8191)));
      c.enqueue(bytes.subarray(-1)); c.close();
    } });
    return new Response(corpo, { headers: { 'Content-Type': 'text/event-stream' } });
  });
  const cliente = new ClienteHttp('https://local.example', () => ({}));
  assert.equal((await cliente.chamar('ler', {})).content?.[0]?.text, valor);
});

test('a fila de habilidades segue depois de erro e a última seleção prevalece', async t => {
  const dir = pasta(t), destino = join(dir, 'bot');
  mkdirSync(join(dir, 'arte'));
  writeFileSync(join(dir, 'arte', 'SKILL.md'), 'Exemplo');
  const falha = assert.rejects(prepararSkills(dir, ['ausente'], destino), /SKILL/);
  const inicial = prepararSkills(dir, ['arte'], destino);
  const ultima = prepararSkills(dir, [], destino);
  await falha;
  assert.notEqual(await inicial, await ultima);
  assert.throws(() => readFileSync(join(destino, '.agents/skills/arte/SKILL.md')), /ENOENT/);
});

test('versões e inventário cedem o processo e a cópia compactada conserva os bytes', async t => {
  const dir = pasta(t), bot = join(dir, 'bot');
  mkdirSync(bot);
  const a = new Arquivos(dir, () => bot);
  const nomes = Array.from({ length: 80 }, (_, i) => i + '.md');
  for (const n of nomes) writeFileSync(join(bot, n), n);
  let pulsos = 0;
  setImmediate(() => pulsos++);
  assert.deepEqual(await a.listarEmPartes(['bot'], 80), a.listar(['bot']));
  assert.equal(pulsos, 1);
  setImmediate(() => pulsos++);
  await a.guardarDaRodada('bot', nomes);
  assert.equal(pulsos, 2);
  assert.ok(nomes.every(n => a.versoes('bot', n).length === 1));
  const arquivos = [{ nome: 'grande.bin', dados: Buffer.alloc(4 * 1024 ** 2, 12) }];
  const zip = await compactar(arquivos);
  assert.deepEqual(zip, escreverZip(arquivos));
  assert.deepEqual(lerZip(zip), arquivos);
});

test('a voz e as verificações de executáveis não fazem espera síncrona do Windows', () => {
  for (const nome of ['src/app/voz-ao-vivo.ts', 'src/agents/coding.ts', 'src/agents/research.ts', 'src/agents/chat.ts', 'src/bots/checagem.ts', 'src/casa/whatsapp.ts']) {
    if (!nome.endsWith('whatsapp.ts')) assert.doesNotMatch(readFileSync(nome, 'utf8'), /rmSync\(/);
    assert.doesNotMatch(readFileSync(nome, 'utf8'), /(?:spawn|execFile)Sync\(|rmSync\([^\n]+maxRetries/);
  }
});

test('a consulta cede o processo, mantém o código de erro e a próxima transação ainda funciona', async t => {
  const pool = abrirPool('pglite:' + join(pasta(t), 'banco'), 1);
  try {
    await pool.query('CREATE TABLE exemplo (id int PRIMARY KEY); INSERT INTO exemplo VALUES (1)');
    let cedeu = false;
    setImmediate(() => { cedeu = true; });
    await assert.rejects(pool.query('INSERT INTO exemplo VALUES (1)'), { code: '23505', constraint: 'exemplo_pkey' });
    assert.ok(cedeu);
    assert.equal((await pool.query('SELECT id FROM exemplo')).rows[0].id, 1);
  } finally { await pool.end(); }
});

test('uma alteração durante a indexação invalida o resultado e não mistura os dois índices', async () => {
  let chamadas = 0;
  const store = { docs: async () => [], memorias: async () => [], falasParaBusca: async () => {
    const tema = chamadas++ ? 'chuva' : 'vento';
    return Array.from({ length: 200 }, (_, i) => ({ id: String(i), texto: tema.repeat(3) + ' material para consulta ' + tema, canalNome: 'grupo', autor: 'bot', criadoEm: '' }));
  } } as unknown as CasaStore;
  const acervo = new Acervo({ store, arquivos: new Arquivos('', () => null), bots: () => [] });
  setImmediate(() => acervo.velho());
  const [um, dois] = await Promise.all([acervo.procurar('vento'), acervo.procurar('vento')]);
  assert.ok(um.length); assert.deepEqual(um, dois);
  assert.ok((await acervo.procurar('chuva')).length);
  assert.equal(chamadas, 2);
});
