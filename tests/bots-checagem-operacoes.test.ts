import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { conferir, conferirPorRegras, promptDoJuiz, type EntradaDaConferencia } from '../src/bots/checagem.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { lerJsonCodex, lerStreamClaude, provaDaGravacao, type UsoDeFerramenta } from '../src/bots/transcricao.ts';

const bot = carregarBots(join(import.meta.dirname, '..', 'bots')).bots.get('chefe')!;
const codex = (item: object) => lerJsonCodex(JSON.stringify({ type: 'item.completed', item })).ferramentas[0]!;
function entrada(resultado: string, ...ferramentas: UsoDeFerramenta[]): EntradaDaConferencia {
  const transcricao = lerJsonCodex('');
  transcricao.resultado = `Status: pronto\nResultado: ${resultado}\nProva: conforme a gravação.`;
  transcricao.ferramentas = ferramentas;
  return { bot: { ...bot, motor: 'codex' }, pedido: 'Confira e relate', modo: 'entrega', transcricao, skills: [], falhou: false };
}

const clique = { nome: 'mcp:night/navegador_clicar', alvo: '{"item":1}', erro: true } as const;
const leitura = { nome: 'mcp:night/navegador_ver', alvo: '{}' };
const envio = { nome: 'mcp__night__email_enviar', alvo: '{}' };

test('sucesso em outro destino não comprova a entrega declarada', () => {
  const dono = { nome: 'mcp:night/whatsapp_avisar', alvo: '{}' };
  const contato = { nome: 'mcp__night__whatsapp_enviar', alvo: '{}' };
  for (const [relato, destino, outro] of [
    ['Enviei a mensagem ao João.', contato, dono], ['Mandei o áudio para João.', contato, dono],
    ['Enviei o e-mail ao João.', envio, contato], ['Enviei ao WhatsApp do dono.', dono, contato],
    ['Enviei para você.', dono, contato], ['Enviei a mensagem ao João e avisei o dono.', contato, dono],
    ['Mandei pro João.', contato, dono], ['Áudio enviado ao João.', contato, dono],
  ] as const) {
    const falha = { ...destino, erro: true } as const;
    for (const usos of [[falha, outro], [outro]]) {
      const c = conferirPorRegras(entrada(relato, ...usos));
      assert.equal(c.semProva, true, relato);
      assert.notEqual(c.veredito, 'pronto');
    }
    assert.equal(conferirPorRegras(entrada(relato, falha, outro, destino)).veredito, 'pronto', relato);
  }
  assert.equal(conferirPorRegras(entrada('Enviei.', { ...contato, erro: true }, dono)).semProva, true);
  assert.equal(conferirPorRegras(entrada('Enviei pelo WhatsApp.', envio)).semProva, true);
  assert.equal(conferirPorRegras(entrada('Enviei ao João e enviei ao dono.', dono)).semProva, true);
  assert.equal(conferirPorRegras(entrada('Enviei ao dono.', { ...contato, erro: true }, dono)).semProva, false);
});

test('6: depois de um clique com erro, ler não prova alteração, independentemente da frase', async () => {
  for (const relato of ['Mandei o e-mail.', 'Tudo resolvido.']) {
    const e = entrada(relato, clique, leitura);
    const c = conferirPorRegras(e);
    assert.notEqual(c.veredito, 'pronto');
    assert.equal(c.semProva, true);
    assert.notEqual((await conferir(e, null)).veredito, 'pronto');
  }
});

test('6: ordem das mudanças entre tentativas, leitura de app e operação pendente', () => {
  const e = entrada('Tudo resolvido.', { nome: 'mcp:night/gmail__get_message', alvo: '{}' }, { ...envio, pendente: true });
  e.anteriores = [envio, clique];
  e.jaFez = true;
  assert.notEqual(conferirPorRegras(e).veredito, 'pronto');
  e.transcricao.ferramentas.push(envio, leitura);
  assert.equal(conferirPorRegras(e).veredito, 'pronto');
  assert.equal(conferirPorRegras(entrada('Consulta feita.', { ...leitura, erro: true }, leitura)).veredito, 'pronto');
});

test('6: juiz pode avaliar relato de recusa, mas indisponibilidade ou JSON inválido não confirmam', async () => {
  const e = entrada('A autorização foi recusada.', clique, leitura);
  let chamadas = 0;
  const juiz = { id: 'teste', motor: 'claude' as const, perguntar: async () => { chamadas++; return '{"veredito":"pronto"}'; } };
  assert.equal((await conferir(e, juiz)).por, 'teste');
  assert.equal(chamadas, 1);
  for (const perguntar of [async () => 'inválido', async () => { throw new Error('offline'); }]) {
    assert.notEqual((await conferir(e, { ...juiz, perguntar })).veredito, 'pronto');
  }
  e.modo = 'conversa';
  e.transcricao.resultado = 'Mandei o e-mail.';
  assert.notEqual((await conferir(e, juiz)).veredito, 'pronto');
  assert.equal(chamadas, 1);
});

test('6: consultar um post ou um pedido não desfaz a falha de publicação', () => {
  const falha = { nome: 'mcp:night/app_usar', alvo: '{"ferramenta":"create_post"}', erro: true } as const;
  for (const op of ['get_post', 'getOrder']) {
    const e = entrada('Tudo certo.', falha, { nome: 'mcp:night/app_usar', alvo: JSON.stringify({ ferramenta: op }) });
    assert.equal(conferirPorRegras(e).veredito, 'bloqueado');
    e.transcricao.ferramentas.push({ ...falha, erro: undefined });
    assert.equal(conferirPorRegras(e).veredito, 'pronto');
  }
});

test('7: rg sem correspondência dispensa nova rodada mesmo com outra redação', () => {
  for (const command of ['rg termo', 'powershell.exe -Command "rg termo"', 'grep termo arquivo']) {
    const f = codex({ type: 'command_execution', command, exit_code: 1, aggregated_output: '' });
    const e = entrada('O termo não foi encontrado.', f);
    assert.equal(conferirPorRegras(e).veredito, 'pronto', command);
    assert.equal(conferirPorRegras({ ...e, cobrado: true }).veredito, 'pronto');
    assert.equal(f.codigo, 1);
    assert.doesNotMatch(promptDoJuiz(e), /FALHOU/);
    assert.match(provaDaGravacao(e.transcricao)[0]!, /sem correspondência/);
  }
});

test('7: diagnóstico de erro, código 2 e comando que só menciona rg continuam falhas', () => {
  for (const item of [{ stderr: 'bad arguments' }, { aggregated_output: 'Permission denied' },
    { exit_code: 2 }, { command: 'node busca.js rg' }, { command: 'rg termo && npm run build' }]) {
    const f = codex({ type: 'command_execution', command: 'rg termo', exit_code: 1, ...item });
    assert.equal(conferirPorRegras(entrada('O termo não foi encontrado.', f)).veredito, 'continuar');
  }
});

test('7: a expressão entre aspas do rg não é um encadeamento de comandos', () => {
  for (const stderr of ['', 'erro de leitura']) {
    const f = lerStreamClaude([
      { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', id: 'b', input: { command: "rg 'azul|verde'" } }] } },
      { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'b', is_error: true, content: 'Exit code 1' }] }, tool_use_result: { stderr } },
    ].map(o => JSON.stringify(o)).join('\n')).ferramentas[0]!;
    assert.equal(conferirPorRegras(entrada('Sem ocorrências no arquivo.', f)).veredito, stderr ? 'continuar' : 'pronto');
  }
});

const rolar = { acao: 'rolar' };
const enviar = { acao: 'clicar', item: 1, efeito: 'enviar' };
const publicar = { acao: 'clicar', item: 2, efeito: 'publicar' };
function lote(acoes: object[], result: object) {
  return codex({ type: 'mcp_tool_call', server: 'night', tool: 'chrome', arguments: { acoes }, result });
}

test('o juiz de entrega não devolve uma pesquisa concluída só por ausência de prova', async () => {
  const f = lote([{ acao: 'ler' }], { structured_content: { feitos: [{ acao: 'ler', efeito: 'nenhum', ok: true }] } });
  const e = entrada('Li a página.', f);
  assert.match(promptDoJuiz(e), /ler OK/);
  assert.equal(conferirPorRegras(e).veredito, 'pronto');
  const juiz = { id: 'teste', motor: 'claude' as const, perguntar: async () => '{"veredito":"continuar","sem_prova":true}' };
  assert.equal((await conferir(e, juiz)).veredito, 'pronto');
});

test('3: lote com rolagem bem-sucedida e envio recusado ou omitido não comprova envio', () => {
  for (const feitos of [[{ ...rolar, ok: true }, { ...enviar, ok: false }], [{ ...rolar, ok: true }], undefined]) {
    const f = lote([rolar, enviar], { isError: false, structured_content: { feitos } });
    assert.equal(conferirPorRegras(entrada('Enviei.', f)).semProva, true);
    assert.notEqual(conferirPorRegras(entrada('Mandei o e-mail.', f, leitura)).veredito, 'pronto');
  }
});

test('3: só os cliques confirmados valem, inclusive após o corte dos argumentos', () => {
  const acoes = [{ acao: 'escrever', texto: 'x'.repeat(500) }, enviar, publicar];
  const feitos = [{ acao: 'escrever', ok: true }, { ...enviar, ok: true }, { ...publicar, ok: false }];
  const claude = lerStreamClaude([
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'mcp__night__chrome', id: 'a', input: { acoes } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'a', content: 'Feito.' }] }, tool_use_result: { structuredContent: { feitos } } },
  ].map(o => JSON.stringify(o)).join('\n'));
  for (const f of [lote(acoes, { structuredContent: { feitos } }), claude.ferramentas[0]!]) {
    assert.deepEqual(f.operacoes, ['enviar']);
    assert.equal(conferirPorRegras(entrada('Publiquei.', f)).semProva, true);
  }
  const ok = lote([rolar, enviar], { feitos: [{ ...rolar, ok: true }, { ...enviar, ok: true }] });
  assert.equal(conferirPorRegras(entrada('Enviei.', ok)).veredito, 'pronto');
});

test('3: o juiz vê o efeito real da tecla e a interrupção, sem confundir o pedido com a prova', () => {
  const tecla = { acao: 'teclar', item: 1, efeito: 'enviar' };
  const f = lote([tecla, publicar], { structured_content: { feitos: [{ ...tecla, ok: true }] } });
  const provas = promptDoJuiz(entrada('Só a primeira etapa funcionou.', f)).split('<ferramentas>')[1]!.split('</ferramentas>')[0]!;
  assert.match(provas, /enviar/);
  assert.doesNotMatch(provas, /publicar/);
  assert.match(provas, /não confirmada/);
});
