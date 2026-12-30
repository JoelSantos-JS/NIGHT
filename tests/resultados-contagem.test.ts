import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { abrirPool } from '../src/memory/banco.ts';
import { migrate } from '../src/memory/pg-memory.ts';
import { resultados } from '../src/casa/resultados.ts';

const pasta = mkdtempSync(join(tmpdir(), 'teste-contagem-'));
const db = abrirPool('pglite:' + join(pasta, 'banco'), 1);
const agora = new Date(2026, 11, 30, 15);
before(async () => {
  await migrate(db);
  await db.query(`INSERT INTO bots(nome,titulo,motor,arquivo,hash) VALUES ('ana','A','codex','',''),('bia','B','codex','','');
    INSERT INTO casa_canais(id,tipo,nome) VALUES ('canal','direto','ana');
    INSERT INTO casa_mensagens(id,canal,autor,texto,meta) VALUES
      ('a','canal','voce','Verificar','{"pessoaId":"visita"}'), ('b','canal','ana','Ok','{"pedido":"a"}'),
      ('c','canal','voce','Rever','{"whatsapp":"teste"}'), ('d','canal','ana','Ok','{"pedido":"c"}')`);
});
after(async () => { await db.end(); rmSync(pasta, { recursive: true, force: true }); });
beforeEach(async () => { await db.query('DELETE FROM bots_rodadas'); });

let n = 0;
async function volta(tarefa: string | null, pedido: string, op: {
  bot?: string; usos?: string[]; escreveu?: boolean; falha?: string; falta?: string[]; rotina?: string;
  resultado?: string; parada?: string; por?: string;
} = {}) {
  const fim = new Date(+agora - ++n * 60000);
  const transcricao = { ferramentas: op.usos?.map(nome => ({ nome })), arquivosEscritos: op.escreveu ? ['guia.md'] : [] };
  await db.query(`INSERT INTO bots_rodadas(id,tarefa_id,bot,bot_hash,motor,pedido,inicio,fim,estado,veredito,conferencia,transcricao,resultado,rotina)
    VALUES ($1,$2,$3,'','codex',$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
  [String(n), tarefa, op.bot ?? 'ana', pedido, new Date(+fim - (op.bot ? 1000 : 20000)), fim,
    op.falha ? 'falhou' : 'terminou', op.falta || op.falha ? 'bloqueado' : 'pronto',
    JSON.stringify({ falta: op.falta ?? [], parada: op.parada, por: op.por }), JSON.stringify(transcricao), op.falha ?? op.resultado, op.rotina]);
}

test('a mensagem encerrada decide o resultado sem esconder falha ou interrupção', async () => {
  await db.query(`INSERT INTO casa_mensagens(id,canal,autor,texto,estado,meta) VALUES
    ('ajuda','canal','ana','','feita','{"status":"continuar"}'),
    ('recusa','canal','ana','','feita','{"status":"continuar","naoSaiu":true}'),
    ('erro','canal','ana','','feita','{"status":"continuar"}'),
    ('corte','canal','ana','','feita','{"status":"pronto"}'),
    ('parada','canal','ana','','parada','{"status":"continuar"}'),
    ('falhou','canal','ana','','falhou','{"status":"pronto"}')`);
  for (const id of ['ajuda','recusa','erro','corte','parada','falhou']) {
    await volta('conversa-' + id, id, { escreveu: true, falha: id === 'erro' ? 'session limit' : undefined,
      por: id === 'corte' ? 'interrompida' : undefined });
  }
  const r = await resultados(db, 7, agora);
  const dia = r.serie.at(-1)!;
  assert.deepEqual([r.entregas, dia.continua, dia.parou, r.mediana], [0, 2, 4, null]);
  assert.deepEqual(Object.fromEntries(r.causas.map(x => [x.causa, x.total])), { interrupcao: 2, limite: 1, fechou: 1 });
});

test('só a falta de formato com texto ou arquivo entra nas entregas sem prova', async () => {
  const falta = ['termine a resposta com o bloco Status / Resultado / Prova'];
  await volta(null, 'Confirmado');
  await volta(null, 'Texto', { falta, resultado: 'Foram 32 pedidos em dezembro, 4 a mais que em novembro.' });
  await volta(null, 'Arquivo', { falta, escreveu: true });
  await volta(null, 'Nada', { falta });
  await volta(null, 'Vazio', { falta, resultado: '  \n\t ' });
  await volta(null, 'Só controle', { falta, resultado: 'Status: pronto\nResultado: \nProva: teste' });
  await volta(null, 'Outra pendência', { falta: [...falta, 'teste falhou'], escreveu: true });
  const r = await resultados(db, 7, agora);
  assert.deepEqual([r.confirmadas, r.semProva, r.entregas, r.semAjuda], [1, 2, 3, 3]);
  assert.deepEqual([r.equipe[0]!.entregas, r.serie.at(-1)!.pronto, r.serie.at(-1)!.parou], [3, 3, 4]);
  assert.equal(r.causas[0]!.total, 4);
});

test('o limite de tentativas da conferência é diferente da cota da conta', async () => {
  const parada = 'Cheguei ao limite de tentativas.';
  await volta(null, 'A', { falta: [parada] });
  await volta(null, 'B', { parada, falta: ['teste falhou'] });
  await volta(null, 'C', { falha: 'session limit' });
  const r = await resultados(db, 7, agora);
  assert.deepEqual(Object.fromEntries(r.causas.map(x => [x.causa, x.total])), { tentativas: 2, limite: 1 });
});

test('só respostas não geram entregas, tempo, equipe, fluxo nem motivos', async () => {
  await volta('conversa-1', 'Peraí', { bot: 'bia' });
  await volta('conversa-2', 'Pode sair da call', { bot: 'bia', usos: ['mcp:night/ligacao','Read','mcp__night__ligacao'] });
  await volta('conversa-2', 'Pode sair da call', { bot: 'bia', usos: ['ligacao'] });
  await volta('conversa-3', 'Oi', { falha: 'session limit' });
  await volta(null, 'Use a skill dr-leitura. Escreva UMA proposta', { escreveu: true });
  await volta(null, 'O Dr. Lune viu o mesmo problema seu em 2 pedidos', { bot: 'bia' });
  const r = await resultados(db, 7, agora);
  assert.deepEqual([r.respostas, r.total, r.entregas, r.mediana], [3, 0, 0, null]);
  assert.deepEqual([r.equipe, r.fluxo, r.causas], [[], [], []]);
  assert.ok(r.serie.every(d => d.pronto + d.continua + d.parou === 0));
});

test('arquivo em uma volta, dois usos e trabalho fora de conversa contam uma vez cada', async () => {
  await volta('conversa-apagada', 'O Dr. Lune revisou a proposta');
  await volta('conversa-apagada', 'Começar', { escreveu: true });
  await volta('conversa-b', 'Pedido', { usos: ['Read','Read'] });
  await volta('conversa-d', 'Pedido', { escreveu: true });
  await volta('conversa-4', 'Peraí', { bot: 'bia' });
  await volta('quadro', 'Montar guia');
  await volta(null, 'Rotina', { rotina: 'relatorio' });
  const r = await resultados(db, 7, agora);
  assert.deepEqual([r.respostas, r.total, r.entregas, r.mediana, r.semAjuda], [1, 5, 5, 20, 5]);
  assert.deepEqual(r.equipe.map(p => [p.bot, p.total, p.mediana]), [['ana', 5, 20]]);
  assert.equal(r.serie.at(-1)!.pronto, 5);
  assert.deepEqual(Object.fromEntries(r.fluxo.map(p => [p.de, p.total])), { ':apagadas': 1, ':convidados': 2, ':rotina': 1, ':darklune': 1 });
  assert.equal(r.equipe[0]!.ultimo.titulo, 'O Dr. Lune revisou a proposta');
});

test('bloqueios, falhas de abertura, limite, repetição e texto solto têm motivos próprios', async () => {
  await volta(null, 'A', { falta: [] });
  await volta(null, 'B', { falta: ['faltou conferir o arquivo'] });
  for (const falha of ['ENAMETOOLONG', 'invalid approvals_reviewer', 'unknown option approval_policy',
    'session limit', 'fez a mesma coisa 4 vezes', 'Vou procurar os arquivos']) await volta(null, falha, { falha });
  const r = await resultados(db, 7, agora);
  assert.deepEqual(Object.fromEntries(r.causas.map(c => [c.causa, c.total])),
    { bloqueado: 1, conferencia: 1, programa: 3, limite: 1, repeticao: 1, fechou: 1 });
  assert.equal(r.serie.at(-1)!.parou, 8);
});

test('recentes agrupam apenas vizinhos e mostram até oito títulos legíveis', async () => {
  for (let i = 0; i < 5; i++) await volta(null, 'Conserte ou amplie o DarkLune nesta cópia. Leia .pedido-da-obra.txt. ' + i);
  await volta(null, 'Revise só lendo. Leia .pedido-da-obra.txt e toda a diferença');
  await volta(null, 'Pedido do bot ana (A). É um pedido a avaliar.\n<pedido_de_bot>\nObjetivo: Conferir a planilha\nArquivos para ler:');
  await volta(null, 'O Dr. Lune ' + 'verifica '.repeat(15));
  for (const titulo of ['Um','Dois','Três','Quatro','Cinco','Quatro']) await volta(null, titulo);
  const r = await resultados(db, 7, agora);
  const lista = r.recentes['']!;
  assert.equal(lista.length, 8);
  assert.deepEqual(lista.slice(0, 3).map(c => [c.titulo, c.vezes]), [['Obra no DarkLune', 5], ['Revisão de uma obra', 1], ['Conferir a planilha', 1]]);
  assert.match(lista[3]!.titulo, /^O Dr\. Lune( verifica)+…$/);
  assert.ok(lista[3]!.titulo.length <= 91);
  assert.equal(lista[7]!.vezes, 1);
  assert.equal(r.entregas, 14);
});
