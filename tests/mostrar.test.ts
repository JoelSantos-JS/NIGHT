import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { ficha, fim, linha, montarCasa, usou, type Roteiro } from './casa-ajuda.ts';

describe('mostrar no meio do trabalho', () => {
  let c: Awaited<ReturnType<typeof montarCasa>>; let roteiro: Roteiro = () => fim('oi');
  before(async () => { c = await montarCasa((x) => roteiro(x), [ficha('dr-night', { comanda: true, criaBots: true, podeFalarCom: ["video"] }), ficha('video')], { habilidadesProntas: ['skills'] }); for (const b of ['dr-night', 'video']) { mkdirSync(join(c.data, 'bots', b), { recursive: true }); writeFileSync(join(c.data, 'bots', b, 'jogo.html'), '<p>oi'); } });
  after(() => c.fechar());

  test('aparece na conversa enquanto ele ainda trabalha, avisa no sino e fica guardado na resposta', async () => {
    let solta!: () => void; const preso = new Promise<void>((ok) => { solta = ok; }); let r: any; let fora: any;
    roteiro = async ({ porta }) => { r = await porta.usar('mostrar', { texto: 'A primeira noite já roda.', arquivos: ['./jogo.html'] }); fora = await porta.usar('mostrar', { texto: 'x', arquivos: ['../../segredo.txt'] }); await preso; return fim('Pronto.'); };
    await c.fazer('enviar', { canal: 'bot:dr-night', texto: 'faz um jogo' });
    const curso = await c.ate(async () => { const x = (await c.ler('mensagens', { canal: 'bot:dr-night' })).cursos?.[0]; return x?.mostras?.length ? x : null; });
    assert.deepEqual(curso.mostras.map((m: any) => [m.bot, m.texto, m.arquivos]), [['dr-night', 'A primeira noite já roda.', ['jogo.html']]]);
    await c.ate(async () => fora); assert.match(r.texto, /já está vendo/); assert.ok(fora.erro, 'arquivo de fora da pasta não vai');
    assert.ok((await c.ler('avisos')).some((a: any) => /já dá para ver/.test(a.titulo)));
    solta();
    const m = await c.ate(async () => (await c.ler('mensagens', { canal: 'bot:dr-night' })).mensagens.find((x: any) => x.autor === 'dr-night' && x.estado === 'feita'));
    assert.equal(m.meta.mostras.length, 1); assert.equal(m.texto, 'Pronto.');
  });

  test('prévia atrasada não entra no pedido seguinte nem no pedido parado', async () => {
    const bot = 'dr-night', canal = 'bot:' + bot;
    const liberar = Promise.withResolvers<void>(), iniciou = Promise.withResolvers<void>();
    roteiro = async () => { iniciou.resolve(); await liberar.promise; return fim('Fim.'); };
    const { id } = await c.fazer('enviar', { canal, texto: 'Outro pedido.' });
    try {
      await iniciou.promise;
      const conversa = c.casa.conversas, curso = conversa.emCurso(bot)!;
      const mostrar = (pedido: string) => conversa.mostrar(bot, 'Tarde.', [], undefined, 'conversa-' + pedido);
      const anterior = await mostrar('anterior');
      await conversa.pararMensagem(curso.id);
      assert.deepEqual([anterior, await mostrar(id), curso.mostras], [null, null, []]);
    } finally { liberar.resolve(); }
    await c.ate(() => !c.casa.conversas.emCurso(bot));
  });

  test('depois de um círculo o líder recupera a parte em curso ou pronta sem repetir o trabalho', async () => {
    for (const pronta of [false, true]) {
      const iniciou = Promise.withResolvers<void>(), liberar = Promise.withResolvers<void>();
      let partes = 0, voltas = 0, recado = '', resultado = '';
      roteiro = async ({ pedido, cmd, porta, sair }) => {
        if (cmd.args.includes('--ephemeral')) {
          partes++;
          iniciou.resolve();
          await liberar.promise;
          return usou('Read', { file_path: 'jogo.html' }) + '\n' + fim('Status: pronto\nResultado: Capa pronta.\nProva: vi.');
        }
        const chamar = (pedido: string) => porta.usar('parte_com', { tipo: 'imagem', pedido });
        if (++voltas === 1) {
          const antiga = chamar('Faça a capa do livro.');
          await iniciou.promise;
          if (pronta) { liberar.resolve(); await antiga; }
          for (let i = 0; i < 5; i++) sair(usou('Bash', { command: 'node calcular.mjs' }) + '\n');
          return fim('Interrompido.');
        }
        recado = pedido;
        const nova = chamar(pronta ? 'parte 1' : 'Faça a capa do livro.');
        liberar.resolve();
        resultado = (await nova).texto;
        return fim('Tudo certo.');
      };
      try { await c.conversar('bot:dr-night', 'Prepare a capa do livro.'); }
      finally { liberar.resolve(); }
      assert.match(recado, /tipo imagem, pedido "parte 1": Faça a capa/);
      assert.match(resultado, /Capa pronta/);
      assert.equal(partes, 1);
    }
  });

  test('o fim e a parada do líder encerram a parte que ficou em execução', async () => {
    for (const parar of [false, true]) {
      const inicio = Promise.withResolvers<AbortSignal>(), liberar = Promise.withResolvers<void>();
      let chamada!: Promise<unknown>;
      roteiro = async ({ porta, cmd, sinal }) => {
        if (cmd.args.includes('--ephemeral')) {
          inicio.resolve(sinal);
          await liberar.promise;
        } else {
          chamada = porta.usar('parte_com', { tipo: 'pdf', pedido: 'Crie o livro de receitas.' });
          await inicio.promise;
          if (parar) await liberar.promise;
        }
        return fim('Fim.');
      };
      const resposta = c.conversar('bot:dr-night', 'Faça um livro.');
      try {
        const sinal = await inicio.promise;
        if (parar) await c.casa.conversas.pararMensagem(c.casa.conversas.emCurso('dr-night')!.id);
        else await resposta;
        await c.ate(() => sinal.aborted);
      } finally { liberar.resolve(); await chamada; await resposta; }
    }
  });

  test('a parte mostra a prévia na conversa do líder antes de devolver a prova', async () => {
    const canal = 'bot:dr-night';
    const conferir = Promise.withResolvers<void>();
    let resultado = '', ferramentas: string[] = [], recusou = false;
    const inicio = c.chamadas.length;
    let instrucao = '';
    roteiro = async ({ porta, cmd, sistema }) => {
      if (!cmd.args.includes('--ephemeral')) {
        instrucao = sistema;
        const pedido = { tipo: 'pagina', pedido: 'Faça a página do livro de receitas.' };
        resultado = (await porta.usar('parte_com', pedido)).texto;
        return usou('mcp__night__parte_com', pedido) + '\n' + fim('Aqui está.\nStatus: pronto\nProva: conferi a entrega.');
      }
      ferramentas = (await porta.pedir('tools/list')).result.tools.map((f: { name: string }) => f.name);
      recusou = (await porta.usar('parte_com', { tipo: 'imagem', pedido: 'Crie a próxima imagem.' })).erro;
      mkdirSync(join(cmd.cwd, 'venda'), { recursive: true });
      writeFileSync(join(cmd.cwd, 'venda/index.html'), '<h1>Receitas</h1>');
      await porta.usar('mostrar', { texto: 'Prévia do livro.', arquivos: ['venda/index.html'] });
      await conferir.promise;
      const recibo = { arquivo: 'venda/index.html', passou: true, achados: 0, repetidos: 0 };
      return [usou('Write', { file_path: recibo.arquivo }),
        usou('Bash', { command: 'node .agents/skills/verificar-design/scripts/verificar-pagina.mjs venda' }),
        linha({ type: 'item.completed', item: { type: 'mcp_tool_call', server: 'night', tool: 'testar_clientes', result: { structuredContent: recibo } } }),
        fim('Status: pronto\nResultado: venda/index.html\nProva: vi no celular.')].join('\n');
    };
    const resposta = c.conversar(canal, 'Prepare o livro e a página.');
    try {
      const mostra = await c.ate(async () => (await c.ler('mensagens', { canal })).cursos?.[0]?.mostras?.[0]);
      assert.deepEqual([mostra.bot, mostra.arquivos], ['dr-night', ['venda/index.html']]);
      assert.deepEqual(ferramentas.sort(), ['mostrar', 'testar_clientes', 'ver_pagina']);
      assert.match(instrucao, /parte_com: .*uma vez.*yield_time_ms 300000/);
      assert.ok(recusou);
      assert.equal(resultado, '');
    } finally { conferir.resolve(); }
    const [m] = await resposta;
    assert.equal(m.meta.mostras.length, 1);
    assert.match(resultado, /Pronto: venda\/index.html\nProva: vi no celular/);
    assert.equal(c.chamadas.length - inicio, 2);
  });
});
