import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { setImmediate as passar } from 'node:timers/promises';
import { SemConta } from '../src/agents/contas.ts';
import * as pc from '../src/casa/acordado.ts';
import { capacidade } from '../src/bots/capacidade.ts';
import { Readable } from 'node:stream';
import { BotRunner } from '../src/bots/runner.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';
import { rotaDaCasa } from '../src/casa/http.ts';
import { Orquestra, type RelatorioDoPedido } from '../src/bots/orquestra.ts';
import { carregarBots } from '../src/bots/registry.ts';
import type { TarefaBot } from '../src/bots/store.ts';
import { Aprovacoes } from '../src/casa/aprovacoes.ts';
import { Eventos } from '../src/casa/eventos.ts';
import { PortaDeFerramentas } from '../src/casa/porta-de-ferramentas.ts';
import { conferirItens } from '../src/bots/itens-do-pedido.ts';
import { Turnos, type Turno } from '../src/casa/turno.ts';

type Opcoes = ConstructorParameters<typeof Turnos>[0];
const item = (titulo: string, bot = 'a') => ({ titulo, bot, pronto: 'um texto', limites: 'preserve o original', prova: 'abra o arquivo' });
function bancada(t: TestContext) {
  const pasta = mkdtempSync(path.resolve('.teste-turno-'));
  let agora = +new Date(2026, 4, 1, 23, 50);
  const entregas: { turno: Turno; canal: string; aviso: string }[] = [];
  const energia: (string | number)[] = [], ocupados = new Set<string>();
  const rodadas: { bot: string; pedido: string; tarefa: TarefaBot; pasta: string; sinal: AbortSignal; entrar(): void;
    falhar(erro: Error): void;
    concluir(status?: 'pronto' | 'perguntar' | 'bloqueado', resumo?: string, freio?: string, limite?: boolean, resposta?: string): void }[] = [];
  const o: Opcoes = {
    arquivo: path.join(pasta, 'estado.json'), agora: () => agora, lider: () => 'lider',
    existe: b => ['a', 'b', 'c', 'd', 'lider'].includes(b),
    ocupado: b => ocupados.has(b), emUso: () => ocupados.size > 0,
    raiz: b => path.join(pasta, b),
    ocioso: async () => 600,
    acordado: { ligar: () => energia.push('ligar'), soltar: () => energia.push('soltar') },
    desligarPc: s => { energia.push(s); return { cancelar: () => energia.push('cancelar') }; },
    quadro: {
      criarTarefa: async x => ({ criada: true, tarefa: { ...x, estado: 'todo' } as TarefaBot }),
      rodadas: async () => [],
    },
    orquestra: {
      executar: (bot, pedido, rotina, _dados, tarefa, op) => new Promise<RelatorioDoPedido>((ok, falhou) => {
        assert.equal(rotina, undefined);
        assert.equal(op?.direta, undefined);
        assert.equal(op?.modo, 'entrega');
        assert.ok(tarefa?.id && op?.turno && op.sinal);
        op.sinal.addEventListener('abort', () => falhou(new Error('interrompido')), { once: true });
        rodadas.push({ bot, pedido, tarefa, pasta: path.join(pasta, bot, op.turno.pasta), sinal: op.sinal, entrar: op.turno.aoEntrar,
          falhar: falhou,
          concluir(status = 'pronto', resumo = 'Escrevi o texto.', freio = '', limite = false, resposta = '') {
            ok({ rodadas: 1, freio: freio || null, raiz: { bot, tarefa, resultado: resumo, filhos: [], recusados: [], prova: '', status,
              ...(resposta ? { rodada: { rodada: {}, transcricao: { resultado: resposta } } as any } : {}),
              ...(limite ? { rodada: { limite: true, transcricao: { outros: [resumo] } } as any } : {}) } });
          } });
      }),
      julgarVersoes: async () => '{"melhor":2,"porque":"Atende à prova."}',
    },
    entregar: async (turno, origem, aviso) => { entregas.push({ turno, canal: origem.canal, aviso }); },
  };
  let motor = new Turnos(o);
  t.after(async () => {
    await motor.fechar();
    if (path.dirname(pasta) === process.cwd()) rmSync(pasta, { recursive: true, force: true });
  });
  return { o, rodadas, entregas, energia, ocupados, get m() { return motor; },
    atual: () => motor.ler().turno!,
    async abrir() { await motor.fechar(); motor = new Turnos(o); motor.tick(); await passar(); },
    async andar(minutos = 0) { agora += minutos * 60_000; motor.tick(); await passar(); },
  };
}

test('soma, edita e ordena a fila sem alterar a origem ou injetar estado', async t => {
  const b = bancada(t);
  const x = b.m.marcar({ inicio: '23:55', ate: '00:14', itens: [item('Um')] }, { canal: 'bot:lider', bot: 'lider', fio: 'assunto' });
  assert.equal(x.estado, 'marcado');
  const y = b.m.marcar({ ate: '00:20', itens: [{ ...item('Dois'), estado: 'pronto', tarefaId: 'externa' }] });
  assert.equal(x.id, y.id);
  assert.equal(Date.parse(y.ate) - Date.parse(y.inicio), 25 * 60_000);
  const id = y.itens[1]!.id;
  assert.equal(y.itens[1]!.tarefaId, undefined);
  b.m.fazer('turno-subir', { id });
  b.m.fazer('turno-item', { id, titulo: 'Antes' });
  b.m.fazer('turno-tirar', { id: x.itens[0]!.id });
  b.m.fazer('turno-item', item('Depois'));
  assert.deepEqual(b.atual().itens.map(i => i.titulo), ['Antes', 'Depois']);
  assert.throws(() => b.m.fazer('turno-horario', { ate: '24:33' }));
  assert.throws(() => b.m.marcar({ ate: '01:00', itens: [item('Inválido', 'z')] }));
  await b.andar(4);
  assert.equal(b.rodadas.length, 0);
  await b.andar(1);
  assert.equal(b.rodadas.length, 1);
  assert.throws(() => b.m.fazer('turno-tirar', { id }));
  for (const campo of ['Antes', 'um texto', 'preserve o original', 'abra o arquivo', '30 min']) assert.ok(b.rodadas[0]!.pedido.includes(campo));
});

test('até três, um por bot, fecha cedo e entrega só uma vez mesmo reabrindo', async t => {
  const b = bancada(t);
  b.m.marcar({ ate: '00:35', itens: ['a', 'a', 'b', 'c', 'd'].map(bot => item(bot, bot)) });
  await b.andar();
  assert.deepEqual(b.rodadas.map(r => r.bot), ['a', 'b', 'c']);
  b.rodadas[1]!.concluir();
  await passar();
  assert.equal(b.rodadas[3]?.bot, 'd');
  b.rodadas[0]!.concluir();
  await passar();
  assert.equal(b.rodadas[4]?.bot, 'a');
  for (const r of b.rodadas.slice(2)) r.concluir();
  await passar();
  assert.equal(b.atual().estado, 'terminou');
  assert.equal(b.entregas[0]?.aviso, 'Turno acabou: 5 prontas, 0 esperam você');
  assert.equal(b.entregas[0]?.canal, 'bot:lider');
  assert.deepEqual(b.energia, ['ligar', 'soltar']);
  await b.abrir();
  await b.andar(90);
  assert.equal(b.entregas.length, 1);
});

test('cinco minutos permitem começar, abaixo disso não inicia, e o prazo guarda o que saiu', async t => {
  const b = bancada(t);
  b.m.marcar({ ate: '23:55', itens: [item('Primeiro'), item('Segundo')] });
  await b.andar();
  writeFileSync(path.join(b.rodadas[0]!.pasta, 'rascunho.md'), 'parcial');
  await b.andar(1);
  assert.equal(b.atual().itens[1]?.estado, 'faltou tempo');
  await b.andar(4);
  assert.equal(b.rodadas.length, 1);
  assert.equal(b.rodadas[0]?.sinal.aborted, true);
  assert.ok(b.atual().itens[0]?.arquivos?.[0]?.caminho.endsWith('rascunho.md'));
  assert.equal(b.entregas.length, 1);
});

test('confere de novo os cinco minutos ao ganhar a vaga de verdade', async t => {
  const b = bancada(t);
  b.m.marcar({ ate: '23:56', itens: [item('Pesquisa')] });
  await b.andar();
  await b.andar(2);
  assert.throws(() => b.rodadas[0]!.entrar());
  assert.equal(b.atual().itens[0]?.estado, 'faltou tempo');
  assert.ok(b.rodadas[0]?.sinal.aborted);
});

test('tempo por item, freio e pergunta entram no relatório na ordem certa e a pergunta pode voltar', async t => {
  const b = bancada(t);
  b.m.marcar({ ate: '00:11', itens: [{ ...item('Lento'), minutos: 2 }, item('Dúvida'), item('Texto'), item('Busca')] });
  await b.andar();
  await b.andar(2);
  assert.ok(b.rodadas[0]?.sinal.aborted);
  b.rodadas[1]!.concluir('perguntar', 'Qual cor usar?');
  await passar();
  b.rodadas[2]!.concluir();
  await passar();
  b.rodadas[3]!.concluir('pronto', 'Feito', 'Faltou conferir');
  await passar();
  assert.deepEqual(b.atual().itens.map(i => i.estado), ['faltou tempo', 'esperando', 'pronto', 'travou']);
  assert.equal(b.atual().estado, 'terminou', 'nada mais a fazer: não segura o relatório até a hora final');
  const r = b.atual().relatorio!;
  assert.ok(r.startsWith('Você decide\n• Dúvida — Qual cor usar?'));
  assert.ok(r.indexOf('Texto') < r.indexOf('Faltou conferir'));
  assert.ok(r.includes(' 2 min'));
  const i = b.atual().itens[1]!;
  b.m.marcar({ ate: '00:50', itens: [{ id: i.id, resposta: 'Azul' }] });
  await b.andar();
  assert.ok(b.rodadas[4]?.pedido.includes('Azul'));
  assert.equal(b.rodadas[4]?.tarefa.id, i.tarefaId);
  assert.equal(b.m.ler().anteriores[0]?.relatorio, r);
});

test('ao reabrir volta à mesma tarefa, ou fecha com os arquivos se já passou da hora', async t => {
  const b = bancada(t);
  b.m.marcar({ ate: '00:05', itens: [item('Página'), item('Texto')] });
  await b.andar();
  const primeira = b.rodadas[0]!;
  writeFileSync(path.join(primeira.pasta, 'index.html'), 'parcial');
  await b.abrir();
  assert.equal(b.rodadas[1]?.tarefa.id, primeira.tarefa.id);
  assert.equal(b.rodadas[1]?.pasta, primeira.pasta);
  assert.ok(b.atual().itens[0]?.arquivos?.length);
  await b.m.fechar();
  await b.andar(20);
  await b.abrir();
  assert.equal(b.rodadas.length, 2);
  assert.equal(b.atual().estado, 'terminou');
  assert.equal(b.entregas.length, 1);
});

test('a conversa tem prioridade e o limite pausa o relógio, libera o bot e permite várias tentativas', async t => {
  const b = bancada(t);
  b.m.marcar({ ate: '03:00', itens: [{ ...item('Revisão'), minutos: 2 }] });
  await b.andar();
  b.ocupados.add('a');
  await b.andar();
  assert.equal(b.rodadas[0]?.sinal.aborted, true);
  assert.equal(b.atual().itens[0]?.estado, 'fila');
  b.ocupados.clear();
  await b.andar();
  b.m.fazer('turno-item', item('Outro'));
  b.rodadas[1]!.concluir('bloqueado', 'Retry in 2 hours', '', true);
  await passar();
  assert.equal(b.rodadas[2]?.tarefa.titulo, 'Outro');
  b.rodadas[2]!.concluir();
  await passar();
  await b.abrir();
  await b.andar(119);
  assert.equal(b.rodadas.length, 3);
  await b.andar(1);
  b.rodadas[3]!.falhar(new SemConta('Retry in 15 minutes'));
  await passar();
  await b.andar(14);
  assert.equal(b.rodadas.length, 4);
  await b.andar(1);
  b.rodadas[4]!.falhar(new SemConta());
  await passar();
  await b.andar(9);
  assert.equal(b.rodadas.length, 5);
  await b.andar(1);
  assert.equal(b.rodadas[5]?.tarefa.id, b.rodadas[0]?.tarefa.id);
  await b.andar(1);
  b.rodadas[5]!.concluir();
  await passar();
  assert.equal(b.atual().itens[0]?.estado, 'pronto');
});

test('limite sem tempo para outra rodada explica a falta de tempo', async t => {
  const b = bancada(t);
  b.m.marcar({ ate: '00:04', itens: [item('Texto')] });
  await b.andar();
  b.rodadas[0]!.concluir('bloqueado', '', '', true);
  await passar();
  assert.equal(b.atual().itens[0]?.estado, 'faltou tempo');
  assert.ok(b.atual().relatorio?.includes('limite'));
});

test('falha comum só repete uma vez', async t => {
  const b = bancada(t);
  b.m.marcar({ ate: '00:50', itens: [item('Texto')] });
  await b.andar();
  b.rodadas[0]!.falhar(Error());
  await passar();
  await b.andar(1);
  b.rodadas[1]!.falhar(Error());
  await passar();
  assert.equal(b.atual().itens[0]?.estado, 'travou');
  assert.equal(b.rodadas.length, 2);
});

test('cartão cede a capacidade e a vez do bot e só retoma quando há lugar', async t => {
  const b = bancada(t);
  b.m.marcar({ ate: '00:20', itens: [{ ...item('Publicação'), minutos: 1 }, item('Texto')] });
  await b.andar();
  const r = b.rodadas[0]!;
  const cartao = { id: 'cartao', bot: 'a', resumo: 'Usar a versão nova', ferramenta: 'aplicar', detalhe: '' };
  const a = new Aprovacoes({ pedirAprovacao: async () => cartao, decidirAprovacao: async () => cartao, lerAvisos: async () => {} } as any, new Eventos());
  a.esperarTurno = b.m.esperar.bind(b.m);
  const vagas = () => capacidade['ativos'].size;
  const antes = vagas();
  const espera = capacidade.usar({ tipo: 'pedido', conta: 'teste', sinal: r.sinal }, () => {
    assert.equal(vagas(), antes + 1);
    return a.pedir({ ...cartao, tarefaId: r.tarefa.id }, r.sinal);
  });
  await passar();
  assert.equal(vagas(), antes);
  assert.equal(b.atual().itens[0]?.estado, 'esperando');
  await b.andar(3);
  assert.equal(b.rodadas.length, 2);
  assert.ok(a.pedido('cartao'));
  await a.decidir('cartao', true);
  assert.equal(vagas(), antes);
  assert.equal(b.atual().itens[0]?.estado, 'fila');
  assert.equal(b.atual().itens[0]?.decisao, undefined);
  assert.equal(b.atual().itens[0]?.cartao, undefined);
  b.rodadas[1]!.concluir();
  assert.equal(await espera, 'sim');
  assert.equal(b.atual().itens[0]?.estado, 'fazendo');
  r.concluir();
  await passar();
  assert.equal(b.entregas.length, 1);
});

test('aprovação fica no relatório e não segura a fila até a hora final', async t => {
  const b = bancada(t);
  b.m.marcar({ ate: '00:10', itens: [item('Escolha'), item('Concorrente')] });
  await b.andar();
  const r = b.rodadas[0]!;
  const decisao = Promise.withResolvers<'sim' | 'venceu'>();
  r.sinal.addEventListener('abort', () => decisao.resolve('venceu'));
  const espera = b.m.esperar(r.tarefa.id, 'Versão A', decisao.promise);
  await b.andar();
  b.rodadas[1]!.concluir();
  await passar();
  await b.andar(20);
  assert.equal(r.sinal.aborted, false);
  assert.equal(b.atual().itens[0]?.estado, 'esperando');
  assert.ok(b.atual().relatorio?.startsWith('Você decide\n• Escolha — Aprova? Versão A'));
  assert.equal(b.entregas[0]?.aviso, 'Turno acabou: 1 pronta, 1 espera você');
  const anterior = b.atual();
  decisao.resolve('sim');
  assert.equal(await espera, 'sim');
  assert.equal(b.atual().itens[0]?.estado, 'fazendo');
  assert.equal(b.atual().itens[0]?.tarefaId, r.tarefa.id);
  assert.equal(b.rodadas.length, 2);
  r.concluir();
  await passar();
  assert.equal(b.atual().estado, 'terminou');
  assert.deepEqual(b.m.ler().anteriores[0], anterior);
  assert.equal(b.entregas.filter(x => x.turno.id === anterior.id).length, 1);
});

test('reiniciar com cartão vencido retoma a tarefa e pede outra aprovação', async t => {
  const b = bancada(t);
  const { id } = b.m.marcar({ ate: '01:00', itens: [{ ...item('Texto'), minutos: 1 }, item('Outro', 'b')] }).itens[0]!;
  await b.andar();
  const r = b.rodadas[0]!;
  writeFileSync(path.join(r.pasta, 'nota.txt'), 'parcial');
  const decisao = Promise.withResolvers<'venceu'>();
  r.sinal.addEventListener('abort', () => decisao.resolve('venceu'));
  const espera = b.m.esperar(r.tarefa.id, 'Aplicar', decisao.promise);
  assert.equal(b.atual().itens[0]?.cartao, true);
  assert.throws(() => b.m.fazer('turno-responder', { id, resposta: 'Sim' }), { message: 'Responda pelo cartão de aprovação.' });
  await b.andar(3);
  await b.abrir();
  assert.equal(await espera, 'venceu');
  const volta = b.rodadas.findLast(x => x.bot === 'a')!;
  assert.equal(volta.tarefa.id, r.tarefa.id);
  assert.ok(volta.pedido.includes('cartão venceu') && volta.pedido.includes('peça de novo'));
  assert.equal(b.atual().itens[0]?.arquivos?.length, 1);
  assert.equal(b.atual().itens[0]?.cartao, undefined);
});

test('cartão ainda pendente depois do relatório volta ao reiniciar dentro do prazo', async t => {
  const b = bancada(t);
  const original = b.m.marcar({ ate: '00:30', itens: [item('Texto')] });
  await b.andar();
  const r = b.rodadas[0]!;
  const decisao = Promise.withResolvers<'venceu'>();
  r.sinal.addEventListener('abort', () => decisao.resolve('venceu'));
  const espera = b.m.esperar(r.tarefa.id, 'Aplicar', decisao.promise);
  await b.andar();
  assert.equal(b.atual().estado, 'terminou');
  await b.abrir();
  assert.equal(await espera, 'venceu');
  assert.equal(b.atual().ate, original.ate);
  assert.equal(b.rodadas[1]?.tarefa.id, r.tarefa.id);
  assert.ok(b.rodadas[1]?.pedido.includes('cartão venceu'));
  assert.equal(b.entregas.length, 1);
});

test('decisão recebida enquanto o bot está ocupado impede o encerramento antecipado', async t => {
  const b = bancada(t);
  b.m.marcar({ ate: '00:30', itens: [item('Texto')] });
  await b.andar();
  const r = b.rodadas[0]!;
  b.ocupados.add('a');
  const espera = b.m.esperar(r.tarefa.id, 'Aplicar', Promise.resolve('sim'));
  await passar();
  assert.equal(b.atual().estado, 'andando');
  assert.equal(b.atual().itens[0]?.estado, 'fila');
  b.ocupados.clear();
  await b.andar();
  assert.equal(await espera, 'sim');
  assert.equal(r.sinal.aborted, false);
});

test('ocioso usa a última entrada no Windows e rejeita falhas e outros sistemas', async () => {
  const executar = async (bin: string, args: string[]) => {
    assert.equal(bin, 'powershell.exe');
    const script = Buffer.from(args.at(-1)!, 'base64').toString('utf16le');
    assert.ok(script.includes('Add-Type') && script.includes('GetLastInputInfo'));
    return '601\r\n';
  };
  assert.equal(await pc.segundosOciosos({ plataforma: 'win32', executar }), 601);
  await assert.rejects(pc.segundosOciosos({ plataforma: 'linux', executar }));
  await assert.rejects(pc.segundosOciosos({ plataforma: 'win32', executar: async () => '' }));
});

for (const caso of ['sem medidor', 'erro', '599 segundos', 'voltou no envio', 'venceu fechado']) {
  test('não desliga se ' + caso, async t => {
    const b = bancada(t);
    let leituras = 0;
    b.o.ocioso = caso === 'sem medidor' ? undefined : async () => {
      leituras++;
      if (caso === 'erro') throw Error();
      return caso === '599 segundos' || (caso === 'voltou no envio' && leituras > 1) ? 599 : 600;
    };
    b.m.marcar({ ate: '00:10', desligar: true, itens: [item('Texto')] });
    await b.andar();
    if (caso === 'venceu fechado') {
      await b.m.fechar();
      await b.andar(21);
      await b.abrir();
    } else b.rodadas[0]!.concluir();
    await passar();
    assert.equal(b.entregas.length, 1);
    assert.ok(!b.energia.includes(120));
    if (caso === 'voltou no envio') assert.equal(leituras, 2);
    else assert.ok(!b.atual().relatorio?.includes('vai desligar'));
    if (caso === 'venceu fechado') assert.equal(leituras, 0);
  });
}

test('cancelar durante o envio impede o desligamento e mantém a entrega única', async t => {
  const b = bancada(t);
  const enviada = Promise.withResolvers<void>();
  const entregar = b.o.entregar;
  b.o.entregar = async (...args) => { await enviada.promise; await entregar(...args); };
  b.m.marcar({ ate: '00:10', desligar: true, itens: [item('Texto')] });
  await b.andar();
  b.rodadas[0]!.concluir();
  await passar();
  b.m.fazer('turno-horario', { desligar: false });
  await b.andar();
  enviada.resolve();
  await passar();
  assert.equal(b.entregas.length, 1);
  assert.ok(!b.energia.includes(120));
});

test('três opções em série, escolha pelo id, arquivos das outras preservados', async t => {
  const b = bancada(t);
  b.m.marcar({ ate: '00:40', itens: [{ ...item('Anúncio'), tentativas: 3 }] });
  await b.andar();
  for (let n = 0; n < 3; n++) {
    assert.equal(b.rodadas.length, n + 1);
    const atual = b.rodadas[n]!;
    writeFileSync(path.join(atual.pasta, 'peca.txt'), String(n + 1));
    atual.concluir();
    await passar();
  }
  await Promise.all([...b.m['rodando'].values()].map(e => e.fim));
  assert.equal(new Set(b.rodadas.map(r => r.pedido)).size, 3);
  const i = b.atual().itens[0]!;
  assert.equal(i.estado, 'pronto');
  assert.ok(i.resumo?.includes('opcao-1 e opcao-3'));
  const caminhos = i.arquivos!.map(a => a.caminho);
  assert.equal(caminhos.length, 3);
  assert.equal(readFileSync(path.join(b.o.raiz(i.bot), caminhos[0]!), 'utf8'), '2');
});

test('sem conta para julgar, guarda as três opções e só repete a comparação na hora informada', async t => {
  const b = bancada(t);
  let chamadas = 0;
  b.o.orquestra.julgarVersoes = async () => {
    if (!chamadas++) throw Object.assign(new SemConta(), { volta: b.o.agora!() + 20 * 60_000 });
    return '{"melhor":2,"porque":"Atende à prova."}';
  };
  b.m.marcar({ ate: '01:00', itens: [{ ...item('Texto'), tentativas: 3, minutos: 2 }] });
  await b.andar();
  for (let n = 0; n < 3; n++) {
    b.rodadas[n]!.concluir();
    await passar();
  }
  const esperar = () => Promise.all([...b.m['rodando'].values()].map(e => e.fim));
  await esperar();
  assert.equal(b.atual().itens[0]?.estado, 'fila');
  await b.andar(19);
  assert.equal(chamadas, 1);
  await b.andar(1);
  await esperar();
  assert.equal(chamadas, 2);
  assert.equal(b.rodadas.length, 3);
  assert.equal(b.atual().itens[0]?.tarefaId, b.rodadas[1]?.tarefa.id);
});

for (const campo of ['titulo', 'pronto', 'limites', 'prova', 'minutos']) {
  test('editar na fila depois da primeira versão: ' + campo, async t => {
    const b = bancada(t);
    const { id } = b.m.marcar({ ate: '00:40', itens: [{ ...item('Texto'), tentativas: 3 }] }).itens[0]!;
    await b.andar();
    b.rodadas[0]!.concluir();
    await passar();
    b.ocupados.add('a');
    await b.andar();
    const manter = campo === 'minutos';
    const i = b.m.fazer('turno-item', { id, [campo]: manter ? 40 : 'Novo' }).itens[0]!;
    assert.equal(i.tarefaId, manter ? b.rodadas[1]!.tarefa.id : undefined);
    b.ocupados.clear();
    await b.andar();
    const volta = b.rodadas[2]!;
    assert.equal(volta.pasta.endsWith(manter ? 'opcao-2' : 'opcao-1'), true);
    if (!manter) assert.notEqual(volta.pasta, b.rodadas[0]?.pasta);
  });
}

for (const conferida of [true, false]) {
  test('tarefa done com última rodada ' + (conferida ? 'conferida' : 'dispensada'), async t => {
    const b = bancada(t);
    b.m.marcar({ ate: '00:40', itens: [item('Texto')] });
    await b.andar();
    const id = b.rodadas[0]!.tarefa.id;
    const criar = b.o.quadro.criarTarefa;
    b.o.quadro.criarTarefa = async x => x.id === id
      ? { criada: false, tarefa: { ...b.rodadas[0]!.tarefa, estado: 'done' } } : criar(x);
    b.o.quadro.rodadas = async () => [{ resultado: 'Texto', conferencia: { veredito: conferida ? 'pronto' : 'perguntar' } } as any];
    await b.abrir();
    assert.equal(b.atual().itens[0]?.estado, conferida ? 'pronto' : 'fazendo');
    if (!conferida) assert.notEqual(b.rodadas[1]!.tarefa.id, id);
  });
}

test('parar corta a tarefa, impede novas e nunca desliga', async t => {
  const b = bancada(t);
  b.m.marcar({ ate: '00:20', desligar: true, itens: [item('Página'), item('Texto')] });
  await b.andar();
  assert.equal(b.m.fazer('turno-parar').estado, 'parado');
  b.m.fazer('turno-parar');
  await b.andar(40);
  assert.ok(b.rodadas[0]?.sinal.aborted);
  assert.equal(b.rodadas.length, 1);
  assert.equal(b.entregas.length, 1);
  assert.ok(!b.energia.includes(120));
});

for (const uso of ['livre', 'conversa', 'ligação', 'obra', 'voltou']) {
  test('desligar após entrega com pedido, computador ' + uso, async t => {
    const b = bancada(t);
    b.m.marcar({ ate: '01:10', desligar: true, itens: [item('Pesquisa')] });
    await b.andar();
    if (uso !== 'livre' && uso !== 'voltou') b.ocupados.add(uso);
    b.rodadas[0]!.concluir();
    await passar();
    assert.equal(b.entregas.length, 1);
    assert.equal(b.energia.includes(120), uso === 'livre' || uso === 'voltou');
    if (uso === 'livre') b.m.fazer('turno-parar');
    else if (uso === 'voltou') { b.ocupados.add('conversa'); await b.andar(); }
    else return;
    assert.equal(b.energia.at(-1), 'cancelar');
  });
}

test('ferramentas só para quem comanda na conversa direta e sem repetir descrições no chat', async t => {
  const b = bancada(t);
  const ficha = carregarBots('bots').bots.get('dr-night')!;
  let canal = 'bot:' + ficha.nome;
  const o = { base: () => 'local', eventos: new Eventos(), conectores: { listar: () => [] },
    origem: (bot: string) => ({ bot, canal, fio: null }), comando: { falando: () => true, pedidoDele: () => 'pedido' } };
  const abrir = async (comanda: boolean, direta: boolean, turno?: Turnos) => {
    const porta = new PortaDeFerramentas({ ...o, turno } as any);
    const s = (await porta.abrir({ ...ficha, comanda }, 'teste', { direta }))!;
    t.after(() => s.fechar());
    const rpc = async (method: string, params?: object) => (await porta.atender(s.token, { id: 1, method, params } as any) as any).result;
    const tools = (await rpc('tools/list')).tools.filter((f: any) => f.name.startsWith('turno_'));
    return { s, rpc, tools };
  };
  assert.equal((await abrir(false, true, b.m)).tools.length, 0);
  assert.equal((await abrir(true, false, b.m)).tools.length, 0);
  const antes = await abrir(true, true);
  const lider = await abrir(true, true, b.m);
  assert.ok(lider.s.ferramentas.join('\n').length - antes.s.ferramentas.join('\n').length <= 320, 'instruções do turno cresceram');
  assert.ok(!lider.s.ferramentas.join('\n').includes('Separe o ditado'));
  assert.deepEqual(lider.tools.map((f: any) => f.name), ['turno_marcar', 'turno_ver', 'turno_parar']);
  t.diagnostic('Instruções em caracteres: ' + antes.s.ferramentas.join('\n').length + ' → ' + lider.s.ferramentas.join('\n').length +
    '. Catálogo adicional: ' + JSON.stringify(lider.tools).length);
  const chamar = (name: string, args = {}) => lider.rpc('tools/call', { name, arguments: args });
  const marcado = await chamar('turno_marcar', { ate: '01:00', itens: [item('Exemplo')] });
  assert.ok(!marcado.isError);
  assert.match(marcado.content[0].text, /Marcado até 01:00: Exemplo \(a\)\. Termine a resposta agora/);
  assert.ok(!(await chamar('turno_parar')).isError);
  assert.ok((await chamar('turno_ver')).content[0].text.includes('Turno parado'));
  canal = 'grupo:teste';
  assert.equal((await abrir(true, true, b.m)).tools.length, 0);
  assert.equal((await chamar('turno_ver')).isError, true);
});

test('rotas da tela usam a mesma fila, do GET até a retomada de um item sem tempo', async t => {
  const b = bancada(t);
  const casa = { turno: b.m, o: { orquestra: { botsCompletos: () => [] } } };
  const rota = async (nome: string, d?: object) => {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(d ?? {}))]),
      { method: d ? 'POST' : 'GET', headers: { origin: 'teste' } });
    let resposta: any;
    const res = { writeHead: (s: number) => assert.equal(s, 200), end: (s: string) => { resposta = JSON.parse(s); } };
    assert.ok(await rotaDaCasa(casa as any, req as any, res as any, new URL('http://teste/api/casa/' + nome),
      { tokenVale: () => true, endereco: '', local: true }));
    return resposta;
  };
  assert.deepEqual(await rota('turno'), { turno: null, anteriores: [] });
  const t1 = await rota('turno-marcar', { ate: '23:54', itens: [item('Página')] });
  assert.equal((await rota('turno')).turno.id, t1.id);
  await b.andar(4);
  const t2 = await rota('turno-de-novo', { id: t1.itens[0].id });
  assert.notEqual(t2.id, t1.id);
  await b.andar();
  assert.equal(b.rodadas.length, 1);
  b.rodadas[0]!.concluir('perguntar', 'Qual cor?');
  await passar();
  const t3 = await rota('turno-responder', { id: t2.itens[0].id, resposta: 'Azul' });
  assert.notEqual(t3.id, t2.id);
  assert.equal(t3.desligar, false);
  assert.equal(t3.itens.length, 1);
  assert.equal(t3.itens[0].estado, 'fila');
  assert.equal(t3.itens[0].decisao, undefined);
  await b.andar();
  assert.ok(b.rodadas[1]?.pedido.includes('Qual cor?\nAzul'));
  assert.equal((await rota('turno-parar', {})).estado, 'parado');
});

test('responde uma pergunta anterior e outra atual sem trocar o turno ativo', async t => {
  const b = bancada(t);
  const primeiro = b.m.marcar({ ate: '01:00', itens: [item('Texto')] });
  await b.andar();
  b.rodadas[0]!.concluir('perguntar', 'Qual cor?');
  await passar();
  const atual = b.m.marcar({ ate: '02:00', itens: [item('Capa'), item('Outro', 'b')] });
  await b.andar();
  b.rodadas[1]!.concluir('perguntar', 'Qual formato?');
  await passar();
  for (const turno of [primeiro, atual]) {
    const id = turno.itens[0]!.id;
    assert.throws(() => b.m.fazer('turno-responder', { id, resposta: ' ' }));
    const r = b.m.fazer('turno-responder', { id, resposta: 'Opção A' });
    assert.equal(r.id, atual.id);
    assert.equal(r.ate, atual.ate);
    assert.equal(r.itens.at(-1)?.estado, 'fila');
    assert.throws(() => b.m.fazer('turno-responder', { id, resposta: 'Opção B' }));
  }
  await b.andar();
  assert.ok(b.rodadas[3]?.pedido.includes('Qual cor?\nOpção A'));
  assert.deepEqual(b.m.ler().anteriores[0]?.itens[0]?.estado, 'esperando');
});

test('orquestra e capacidade reais com rodada simulada, quadro em memória e vaga exclusiva do pedido', async t => {
  const b = bancada(t);
  const registro = carregarBots('bots');
  const ficha = { ...registro.bots.get('produto')!, nome: 'a', pastaSaida: 'a' };
  registro.bots = new Map([['a', ficha]]);
  const store = new MemoriaBotStore();
  const runner = new BotRunner({ registro, store, pastaTrabalho: path.dirname(b.o.arquivo), pastaSkills: 'skills',
    codexBin: 'simulado', executar: async () => { throw Error('Não deve chamar CLI'); }, juiz: () => null });
  await runner.registrarTodos();
  const orquestra = new Orquestra(runner, store);
  b.o.orquestra = orquestra;
  b.o.quadro = store;
  const tipos: string[] = [];
  runner['umaRodada'] = async (bot, _pedido, op) => {
    const vaga = [...capacidade['ativos']].find(v => v.tarefa?.id === op.tarefaId)!;
    tipos.push(vaga.tipo);
    if (vaga.tipo === 'pedido') {
      assert.deepEqual(orquestra.rodando(), []);
      writeFileSync(path.join(runner.pastaDoBot(bot), 'prova.txt'), 'entrega');
      await orquestra.executar('a', 'Conversa', undefined, undefined, undefined, { modo: 'conversa', direta: true });
    }
    return { rodada: { estado: 'terminou' }, status: 'pronto', resultado: 'Texto', prova: 'prova.txt',
      conferencia: { veredito: 'pronto', por: 'juiz', falta: [] },
      transcricao: { resultado: 'Texto', mensagens: [], ferramentas: [], arquivosEscritos: [] } } as any;
  };
  b.m.marcar({ ate: '00:40', itens: [item('Texto')] });
  await b.andar();
  assert.deepEqual(tipos, ['pedido', 'dono']);
  const i = b.atual().itens[0]!;
  assert.equal(i.estado, 'pronto');
  assert.equal((await store.tarefa(i.tarefaId!))?.estado, 'done');
  assert.ok(i.arquivos?.[0]?.caminho.endsWith('/prova.txt'));
});

test('histórico mantém os últimos 14 em ordem e não entrega de novo no reinício', async t => {
  const b = bancada(t);
  for (let n = 0; n < 17; n++) {
    b.m.marcar({ ate: '01:00', itens: [item(String(n))] });
    b.m.fazer('turno-parar');
    await passar();
  }
  await b.abrir();
  assert.deepEqual(b.m.ler().anteriores.map(a => a.itens[0]?.titulo), Array.from({ length: 14 }, (_, n) => String(15 - n)));
  assert.equal(b.entregas.length, 17);
});

test('a entrega escrita na resposta vira arquivo inteiro, e o citado vem antes do rascunho', async t => {
  const b = bancada(t);
  b.m.marcar({ ate: '01:00', itens: [item('Anúncios'), item('Página', 'b')] });
  await b.andar();
  const texto = '1. Volta a cena.\n2. Antes do próximo episódio.\n3. Toda cena deixa uma palavra.';
  b.rodadas[0]!.concluir('pronto', 'três anúncios', '', false, texto + '\n\nStatus: pronto\nResultado: três anúncios\nProva: contei três.');
  const { pasta } = b.rodadas[1]!;
  for (const nome of ['estudo.html', 'pagina.html', 'zz.png']) writeFileSync(path.join(pasta, nome), 'x');
  b.rodadas[1]!.concluir('pronto', 'página pronta', '', false, 'Abra pagina.html.');
  await passar();
  const [anuncios, pagina] = b.atual().itens;
  assert.equal(anuncios!.resumo, 'três anúncios');
  assert.equal(anuncios!.arquivos?.length, 1);
  const lido = readFileSync(path.join(b.rodadas[0]!.pasta, 'resposta.md'), 'utf8');
  assert.equal(lido, texto + '\n');
  assert.deepEqual(pagina!.arquivos!.map(a => path.posix.basename(a.caminho)), ['pagina.html', 'resposta.md', 'estudo.html', 'zz.png']);
});

test('item entregue ao turno não reabre a conversa; o que ficou sem dono ainda é cobrado', () => {
  const pronto = { veredito: 'pronto', falta: [], skillIgnorada: null, semProva: false } as any;
  const delegado = [{ id: '1', pedido: 'anúncio', estado: 'delegado' as const }];
  assert.equal(conferirItens(pronto, delegado, false, true).veredito, 'pronto');
  assert.equal(conferirItens(pronto, delegado, false).veredito, 'continuar');
  assert.equal(conferirItens(pronto, delegado, true, true).por, 'delegacao');
  assert.equal(conferirItens(pronto, [...delegado, { id: '2', pedido: 'hora' }], false, true).veredito, 'continuar');
});

test('a resposta nunca grava por cima do que o bot ou o dono deixou na pasta', async t => {
  const b = bancada(t);
  b.m.marcar({ ate: '01:00', itens: [item('Anúncios')] });
  await b.andar();
  const dele = path.join(b.rodadas[0]!.pasta, 'resposta.md');
  writeFileSync(dele, 'entrega completa');
  b.rodadas[0]!.concluir('pronto', 'pronto', '', false, 'Está em resposta.md, com três opções.');
  await passar();
  assert.equal(readFileSync(dele, 'utf8'), 'entrega completa');
  assert.equal(readFileSync(path.join(b.rodadas[0]!.pasta, 'resposta-2.md'), 'utf8'), 'Está em resposta.md, com três opções.\n');
});

test('voltou ao computador durante a contagem, em qualquer programa: não desliga', async t => {
  const b = bancada(t);
  let parado = 900;
  b.o.ocioso = async () => parado;
  b.m.marcar({ ate: '01:00', desligar: true, itens: [item('Um')] });
  await b.andar();
  b.rodadas[0]!.concluir();
  await passar(); await passar(); await passar();
  assert.ok(b.energia.includes(120));
  await b.andar(0.1); await passar();
  assert.ok(!b.energia.includes('cancelar'));
  parado = 2;
  await b.andar(0.1); await passar();
  assert.ok(b.energia.includes('cancelar'));
});

test('cartão de um turno anterior que venceu ao reiniciar vira pergunta que ainda dá para responder', async t => {
  const b = bancada(t);
  const velho = { ...item('Publicar'), id: 'p1', minutos: 30, tentativas: 1, estado: 'esperando', cartao: true, decisao: 'Aprova? Usar a versão nova' };
  const turno = (id: string, estado: string, itens: object[]) => ({ id, inicio: new Date(2026, 4, 1, 20).toISOString(), ate: new Date(2026, 4, 1, 21).toISOString(), estado, desligar: false, itens });
  writeFileSync(b.o.arquivo, JSON.stringify({ turno: turno('t2', 'terminou', []), anteriores: [turno('t1', 'terminou', [velho])], progresso: {} }));
  await b.abrir();
  assert.equal(b.m.ler().anteriores[0]!.itens[0]!.cartao, undefined);
  b.m.fazer('turno-responder', { id: 'p1', resposta: 'sim' });
  await b.andar();
  assert.equal(b.rodadas.length, 1);
  assert.match(b.rodadas[0]!.pedido, /O cartão venceu[^]*Usar a versão nova\nsim/);
});

test('terminou perguntando depois de a conferência mandar seguir: espera o dono, com a entrega guardada', async t => {
  const b = bancada(t);
  b.m.marcar({ ate: '01:00', itens: [item('Dez nomes')] });
  await b.andar();
  b.rodadas[0]!.concluir('bloqueado', 'faça agora', '', false, '1. Um\n2. Dois\n\nStatus: perguntar\nResultado: Um é o mais forte.\nDesbloqueia: Qual nome fica?');
  await passar();
  const i = b.atual().itens[0]!;
  assert.deepEqual([i.estado, i.decisao, i.resumo, i.arquivos?.length], ['esperando', 'Qual nome fica?', 'Um é o mais forte.', 1]);
});
