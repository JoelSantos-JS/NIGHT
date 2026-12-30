import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { CasaStore } from '../src/casa/store.ts';
import { resultados } from '../src/casa/resultados.ts';
import { rotaDoConvidado } from '../src/casa/convidado.ts';
import { rotaDaCasa, rotasDoLider } from '../src/casa/http.ts';
import { abrirPool } from '../src/memory/banco.ts';

test('resultados só do dono, com voltas, pedido entre bots e virada local', async t => {
  const pasta = mkdtempSync(join(tmpdir(), 'teste-resultados-'));
  const url = 'pglite:' + join(pasta, 'banco');
  const store = await CasaStore.open(url), db = abrirPool(url, 1);
  t.after(async () => { await db.end(); await store.close(); rmSync(pasta, { recursive: true, force: true }); });

  const casa = { store, o: { orquestra: { botsCompletos: () => [] } } } as never;
  const rota = new URL('http://teste/api/casa/resultados?dias=30');
  const req = { method: 'GET' } as never;
  let codigo = 0, corpo: any;
  const res = { writeHead(n: number) { codigo = n; }, end(s: string) { corpo = JSON.parse(s); } } as never;
  await rotaDoConvidado(casa, {} as never, req, res, rota, () => false);
  assert.equal(codigo, 403);
  const doLider = JSON.stringify(await rotasDoLider(casa).ler('resultados', rota.searchParams));
  assert.ok(!/titulo|recentes|"caso"/.test(doLider), 'o líder recebe só números');
  await rotaDaCasa(casa, req, res, rota, { local: true, tokenVale: () => false, endereco: '' });
  assert.equal(codigo, 200);
  assert.equal(corpo.serie.length, 30);
  assert.deepEqual(corpo.equipe, []);
  assert.equal(corpo.mediana, null);

  await db.query(`INSERT INTO bots(nome,titulo,motor,arquivo,hash) VALUES ('ana','A','codex','',''),('bia','B','codex','','');
    INSERT INTO casa_canais(id,tipo,nome) VALUES ('bot:ana','direto','ana');
    INSERT INTO casa_mensagens(id,canal,autor,texto,meta) VALUES
      ('pedido','bot:ana','voce','Revisar','{"digitou":true}'),
      ('resposta','bot:ana','ana','Feito','{"pedido":"pedido","status":"pronto","ajuda":[{"id":"filha","de":"ana","bot":"bia"}]}');
    INSERT INTO bots_tarefas(id,titulo,dono,pai) VALUES
      ('conversa-resposta','Pedido','ana',null), ('filha','Leia','bia','conversa-resposta'),
      ('outra','Compare','bia','conversa-resposta');
    INSERT INTO bots_mensagens(id,tarefa_id,de,para,corpo) VALUES ('filha','filha','ana','bia','{}')`);
  const agora = new Date(2026, 11, 30, 2, 15);
  async function rodada(id: string, tarefa: string, bot: string, minuto: number, segundos: number, veredito: string, falta = '', estado = 'terminou') {
    const fim = new Date(2026, 11, 30, 0, minuto);
    await db.query(`INSERT INTO bots_rodadas(id,tarefa_id,bot,bot_hash,motor,pedido,inicio,fim,estado,veredito,conferencia)
      VALUES ($1,$2,$3,'','codex','teste',$4,$5,$6,$7,$8)`,
    [id, tarefa, bot, new Date(+fim - segundos * 1000), fim, estado, veredito, JSON.stringify({ falta: [falta] })]);
  }
  await rodada('a','conversa-resposta','ana',-2,30,'perguntar');
  await rodada('b','conversa-resposta','ana',0,10,'pronto');
  await db.query(`UPDATE bots_rodadas SET transcricao='{"ferramentas":[{"nome":"Read"}]}' WHERE id IN ('a','b')`);
  await rodada('c','filha','bia',20,80,'bloqueado','termine a resposta com o bloco Status / Resultado / Prova. Mais detalhes');
  await db.query("UPDATE bots_rodadas SET resultado='A planilha tem duas colunas duplicadas.' WHERE id='c'");
  await rodada('d','outra','bia',40,86400,'pronto');
  await rodada('e','e','ana',60,10,'continuar');
  await rodada('f','f','ana',70,10,'bloqueado','a rodada não terminou: interrompido','falhou');
  await rodada('g','g','ana',71,10,'bloqueado','bateu no mesmo erro 3 vezes','falhou');
  await rodada('h','h','ana',72,10,'bloqueado','programa não abriu','falhou');
  await rodada('i','i','ana',73,10,'bloqueado','IA no limite de uso','falhou');
  await rodada('j','j','ana',74,10,'bloqueado','interrompido por tempo máximo','falhou');
  await rodada('k','k','ana',-1,10,'pronto');
  const r = await resultados(db, 1, agora);
  assert.equal(r.total, 9);
  assert.equal(r.entregas, 3);
  assert.equal(r.confirmadas, 2);
  assert.equal(r.semAjuda, 2);
  assert.equal(r.semProva, 1);
  assert.equal(r.mediana, 60);
  assert.equal(r.equipe[0]!.mediana, 80);
  assert.equal(r.equipe[1]!.ultimo.bot, 'ana');
  assert.equal(r.recentes[':darklune']![0]!.vezes, 6);
  assert.equal(r.serie.length, 3);
  assert.deepEqual(r.serie[0], { dia: '2026-12-30', hora: '00', pronto: 3, continua: 0, parou: 0 });
  assert.equal(r.serie[1]!.continua, 1);
  assert.equal(r.serie[1]!.parou, 5);
  assert.equal(r.fluxo.find(x => x.de === 'ana' && x.bot === 'bia')?.total, 2);
  assert.ok(r.fluxo.some(x => x.de === ':dono' && x.bot === 'ana'));
  assert.deepEqual(r.causas.map(x => x.causa), ['interrupcao','limite','programa','repeticao']);
  assert.equal(r.causas[0]!.total, 2);
  const pedido = r.fluxo.find(x => x.de === ':dono')!.ultimo;
  assert.deepEqual([pedido.titulo, pedido.canal, pedido.fio], ['Revisar', 'bot:ana', 'resposta']);
  assert.equal(r.equipe[0]!.ultimo.tarefa, 'outra');
  await db.query(`INSERT INTO casa_aprovacoes(id,bot,ferramenta,resumo,criado_em)
    VALUES ('pedido','bia','enviar','Permitir?', $1)`, [new Date(2026, 11, 30, 0, 19)]);
  const comPedido = await resultados(db, 1, agora);
  assert.equal(comPedido.semAjuda, 1);
  const semana = await resultados(db, 7, agora);
  assert.equal(semana.total, 10);
  assert.equal(semana.serie.at(-2)!.pronto, 1);
  assert.equal(semana.serie.at(-1)!.pronto, 3);

  await rodada('paralela','paralela','bia',20,80,'pronto');
  const a = await store.pedirAprovacao({ bot: 'bia', tarefaId: 'filha', ferramenta: 'enviar', resumo: 'Permitir?', detalhe: '' });
  await db.query("DELETE FROM casa_aprovacoes WHERE id='pedido'");
  await db.query('UPDATE casa_aprovacoes SET criado_em=$1 WHERE id=$2', [new Date(2026, 11, 30, 0, 19), a.id]);
  assert.equal((await resultados(db, 1, agora)).semAjuda, 2, 'só a filha pediu ajuda, a paralela e a outra não');
  await db.query('UPDATE casa_aprovacoes SET criado_em=$1 WHERE id=$2', [agora, a.id]);
  assert.equal((await resultados(db, 1, agora)).semAjuda, 2, 'o vínculo não depende do horário');
  const solta = await store.pedirAprovacao({ bot: 'bia', ferramenta: 'enviar', resumo: 'Permitir?', detalhe: '' });
  await db.query('UPDATE casa_aprovacoes SET criado_em=$1 WHERE id=$2', [new Date(2026, 11, 30, 0, 19), solta.id]);
  assert.equal((await resultados(db, 1, agora)).semAjuda, 2, 'uma aprovação nova fora de tarefa não usa o horário');
});
