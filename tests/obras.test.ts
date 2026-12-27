import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as esperar } from 'node:timers/promises';
import { Melhorias } from '../src/casa/melhorias.ts';
import { Obras } from '../src/casa/obras.ts';
import { PortaDeFerramentas } from '../src/casa/porta-de-ferramentas.ts';
import { Casa } from '../src/casa/casa.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';
import { BotRunner, type ResultadoDaRodada } from '../src/bots/runner.ts';

const origem = { bot: 'dr-night', canal: 'bot:dr-night', fio: null };
const pedido = 'a metade sai errada';
const ler = (p: string) => readFileSync(p, 'utf8');
const certo = 'export const meia = (n: number) => n / 2;';
const resposta = (resultado: string, falhou = false) => ({ rodada: { estado: falhou ? 'falhou' : 'terminou' }, transcricao: { resultado, outros: [] } } as unknown as ResultadoDaRodada);
async function ate(ok: () => boolean) {
  for (let i = 0; i < 500; i++) { if (ok()) return; await esperar(10); }
  assert.fail(String(ok));
}
function programa(naContraprova?: () => void) {
  const raiz = mkdtempSync(join(tmpdir(), 'obra-'));
  for (const p of ['src/app', 'src/casa', 'tests']) mkdirSync(join(raiz, p), { recursive: true });
  symlinkSync(join(import.meta.dirname, '..', 'node_modules'), join(raiz, 'node_modules'), 'junction');
  writeFileSync(join(raiz, 'src/app/server-main.ts'), '');
  writeFileSync(join(raiz, 'src/casa/casa.ts'), certo.replace('/ 2', '/ 3'));
  writeFileSync(join(raiz, 'tests/zero.test.ts'), '// teste anterior');
  const m = new Melhorias({ raiz, oficina: () => join(raiz, 'oficina'), rodar: async (args, { cwd }) =>
    args.includes('tests/meia.test.ts') && !ler(join(cwd, 'src/casa/casa.ts')).includes('/ 2')
      ? (naContraprova?.(), { code: 1, saida: "not ok 1 - metade\n  failureType: 'testCodeFailure'\n# fail 1" }) : { code: 0, saida: '# pass 1' } });
  const cartoes: string[] = [], relatos: string[] = [], chamadas: string[] = [], pastas: string[] = [], pedidos: string[] = [];
  const estado = { agora: Date.now(), esperaCodex: 0, erros: 0, respostas: [] as string[], limite: false, travar: false, perigo: null as string | null, falhar: false, nucleo: false, aprovar: false, antigo: false, conflito: false, recusar: false };
  const abrir = () => new Obras({
    melhorias: m, agora: () => estado.agora,
    contas: async () => (['claude', 'codex'] as const).map((ia) => ({ ia, limiteAte: ia === 'codex' && estado.esperaCodex ? new Date(estado.agora + estado.esperaCodex).toISOString() : chamadas.length >= 2 && estado.limite ? new Date(estado.agora + (ia === 'claude' ? 5000 : 9000)).toISOString() : null })),
    rodar: async (_, _p, ia, revisao, { pasta, sinal }) => {
      chamadas.push(ia + (revisao ? ' revisa' : ' faz')); pastas.push(pasta); pedidos.push(ler(join(pasta, '.pedido-da-obra.txt')));
      if (estado.travar) await new Promise((ok) => sinal.addEventListener('abort', ok));
      if (estado.erros > 0) {
        if (--estado.erros) throw new Error('ECONNRESET');
        return resposta('interrompido (tempo máximo ou cancelado)', true);
      }
      if (estado.limite) return resposta('rate limit', true);
      if (revisao) {
        if (estado.respostas.length) return resposta(estado.respostas.shift()!);
        if (estado.antigo) assert.match(ler(join(pasta, '.diferenca-da-obra.txt')), /teste existente alterado: tests\/zero.test.ts/);
        const ok = !estado.recusar; estado.recusar = false;
        return resposta(JSON.stringify({ ok, problemas: ok ? [] : ['reveja a conta'], perigo: estado.perigo }));
      }
      if (estado.falhar) { estado.falhar = false; return resposta('faltou o teste'); }
      if (estado.conflito) { estado.conflito = false; writeFileSync(join(raiz, 'src/casa/casa.ts'), '// outra versão'); }
      if (estado.antigo) writeFileSync(join(pasta, 'tests/zero.test.ts'), '// comportamento mudou');
      if (estado.nucleo) writeFileSync(join(pasta, 'src/casa/aprovacoes.ts'), '// sim');
      writeFileSync(join(pasta, 'src/casa/casa.ts'), certo);
      writeFileSync(join(pasta, 'tests/meia.test.ts'), "import { meia } from '../src/casa/casa.ts'; if (meia(4) !== 2) throw Error();");
      return resposta('A metade agora sai certa.');
    },
    aprovar: async (_b, _r, d) => { cartoes.push(d); return estado.aprovar; },
    reabrir: () => true, contar: async (o, t) => { assert.equal(o.canal, origem.canal); relatos.push(t); },
  });
  const obras = abrir();
  const comecar = (sim = true) => obras.comecar(origem, pedido, 'pequena', Promise.resolve(sim));
  const entrou = () => obras.ver()[0]?.etapa === 'reabrindo';
  return { raiz, m, obras, abrir, comecar, estado, entrou, relatos, chamadas, pastas, pedidos, cartoes };
}

test('só reaproveita sucessos da mesma obra com a cadeia intacta e sempre refaz a contraprova', async () => {
  const { raiz } = programa();
  const gravar = (p: string, texto: string, pasta = raiz) => writeFileSync(join(pasta, p), texto);
  gravar('src/a.ts', "import './b.ts'; import './casa/casa.ts'");
  gravar('src/b.ts', "import './a.ts'");
  gravar('tests/zero.test.ts', "import '../src/a.ts'");
  gravar('tests/tela.test.ts', "// lê a tela");
  const chamadas: string[] = [];
  let falhar = true;
  const m = new Melhorias({ raiz, oficina: () => join(raiz, 'oficina'), rodar: async (args, { cwd }) => {
    const t = args.at(-1)!;
    chamadas.push(t);
    if (t === 'tests/zero.test.ts' && falhar && cwd !== raiz) return { code: 1, saida: 'not ok 1 - novo erro' };
    if (t === 'tests/meia.test.ts' && !ler(join(pasta, 'src/casa/casa.ts')).includes('/ 2'))
      return { code: 1, saida: "not ok 1 - metade\n  failureType: 'testCodeFailure'\n# fail 1" };
    return { code: 0, saida: '# pass 1' };
  } });
  let pasta = '';
  for (let volta = 0; volta < 2; volta++) {
    const { id } = await m.abrirObra('dr-night', pedido, new AbortController().signal);
    pasta = m.copia(id);
    mkdirSync(join(pasta, 'src/app/tela'));
    gravar('src/app/tela/nucleo.js', '// tela', pasta);
    gravar('src/casa/casa.ts', certo, pasta);
    gravar('tests/meia.test.ts', "import '../src/casa/casa.ts'", pasta);
    chamadas.length = 0;
    assert.equal((await m.conferir(id, true)).ok, !falhar);
    assert.ok(chamadas.includes('tests/tela.test.ts'));
    falhar = false;
    chamadas.length = 0;
    gravar('src/b.ts', "import './a.ts'; // mudou", pasta);
    const r = await m.conferir(id, true);
    assert.ok(r.ok);
    assert.match(r.testes, /3 testes.*reaproveitados de 2/);
    assert.deepEqual(chamadas, ['--noEmit', 'tests/zero.test.ts', 'tests/meia.test.ts']);
    chamadas.length = 0;
    gravar('src/app/tela/nucleo.js', '// mudou', pasta);
    assert.ok((await m.conferir(id, true)).ok);
    assert.deepEqual(chamadas, ['--noEmit', 'tests/tela.test.ts', 'tests/meia.test.ts']);
    m.largar(id);
  }
});

test('casa.ts entra direto, só conta ao reabrir e aprende o tempo', async () => {
  const c = programa(); assert.equal(c.comecar().minutos, 15);
  await ate(c.entrou); assert.deepEqual(c.cartoes, []); assert.deepEqual(c.chamadas, ['codex faz', 'codex revisa']);
  assert.equal(ler(join(c.raiz, 'src/casa/casa.ts')), certo); assert.deepEqual(c.relatos, []);
  await c.obras.fechar(); c.estado.agora += 420000;
  writeFileSync(join(c.m.pasta, 'pendente.json'), '{"aberturas":1}'); c.m.abriuBem();
  const nova = c.abrir(); nova.iniciar(); await ate(() => !nova.ver().length);
  assert.match(c.relatos[0]!, /7 min/);
  assert.equal(nova.comecar(origem, pedido, 'pequena', Promise.resolve(true)).minutos, 7);
  assert.equal(nova.comecar(origem, pedido, 'media', Promise.resolve(true)).minutos, 42);
  await nova.fechar();
});

test('conferência e revisão devolvem os problemas ao trabalhador', async () => {
  const c = programa(); c.estado.falhar = c.estado.recusar = true; c.comecar();
  await ate(c.entrou); assert.deepEqual(c.chamadas, ['codex faz', 'codex faz', 'codex revisa', 'codex faz', 'codex revisa']);
});

for (const motivo of ['perigo', 'sem pedido', 'núcleo']) test('cartão com diferença por ' + motivo, async () => {
  const c = programa(); c.estado.nucleo = motivo === 'núcleo'; if (motivo === 'perigo') c.estado.perigo = 'envia dados';
  c.comecar(motivo !== 'sem pedido'); await ate(() => !c.obras.ver().length);
  assert.match(c.cartoes[0]!, /\+export const meia/); assert.match(ler(join(c.raiz, 'src/casa/casa.ts')), /\/ 3/);
});

test('o sim libera o núcleo depois da revisão do teste antigo', async () => {
  const c = programa(); c.estado.nucleo = c.estado.aprovar = c.estado.antigo = true;
  c.comecar(); await ate(c.entrou);
  assert.match(c.cartoes[0]!, /aprovacoes.ts/); assert.equal(c.cartoes.length, 1);
  assert.match(ler(join(c.raiz, 'tests/zero.test.ts')), /mudou/);
});

test('para tudo cancela a cópia ativa e limpa a fila em disco', async () => {
  const c = programa(); c.estado.travar = true; c.comecar(); c.comecar();
  await ate(() => !!c.pastas.length); assert.ok(c.obras.pararTudo()); await c.obras.fechar();
  assert.deepEqual(c.abrir().ver(), []); assert.equal(c.chamadas.length, 1);
});

test('limite das duas IAs aguarda a primeira e continua na cópia', async () => {
  const c = programa(); c.estado.limite = true; c.comecar();
  await ate(() => c.obras.ver()[0]?.etapa === 'esperando');
  assert.equal(c.obras.ver()[0]!.ate, c.estado.agora + 5000);
  c.estado.limite = false; c.estado.agora += 5000; c.obras.iniciar(); await ate(c.entrou);
  assert.equal(new Set(c.pastas).size, 1);
});

test('fechar preserva a cópia mesmo se abrir melhoria manual', async () => {
  const c = programa(); c.estado.travar = true; c.comecar(); await ate(() => !!c.pastas.length);
  await c.obras.fechar(); c.m.abrir('dr-night', 'manual'); assert.ok(existsSync(c.pastas[0]!));
  c.estado.travar = false; const nova = c.abrir(); nova.iniciar(); await ate(() => nova.ver()[0]?.etapa === 'reabrindo');
  assert.equal(new Set(c.pastas).size, 1);
});

test('a guarda desfez, a obra conta e tenta outra vez só uma', async () => {
  // @ts-expect-error a guarda é JS puro
  const { conferirAoAbrir } = await import('../src/app/melhoria-guarda.mjs');
  const c = programa(); c.comecar(); await ate(c.entrou); await c.obras.fechar();
  for (const primeira of [true, false]) {
    conferirAoAbrir(c.raiz); assert.match(conferirAoAbrir(c.raiz), /Voltei/);
    const nova = c.abrir(); nova.iniciar();
    await ate(() => primeira ? c.chamadas.length === 4 && nova.ver()[0]?.etapa === 'reabrindo' : !nova.ver().length);
    await nova.fechar();
  }
  assert.equal(c.chamadas.length, 4); assert.match(c.relatos[0]!, /tentar mais uma/); assert.match(c.relatos[1]!, /parou/);
});

test('a obra não ocupa a voz nem a parte, e a revisão só lê', async () => {
  const raiz = join(import.meta.dirname, '..'); const pasta = mkdtempSync(join(tmpdir(), 'obra-'));
  const pastaSkills = [join(raiz, 'skills'), join(raiz, 'openbot/skills')];
  const abriu = Promise.withResolvers<void>(); const soltar = Promise.withResolvers<void>();
  mkdirSync(join(pasta, 'tests'));
  writeFileSync(join(pasta, 'tests/existente.test.ts'), '');
  let permissoes: string[] = [];
  let comando!: import('../src/bots/runner.ts').Comando;
  const runner = new BotRunner({
    registro: carregarBots(join(raiz, 'bots'), pastaSkills), pastaSkills, pastaTrabalho: pasta, store: new MemoriaBotStore(),
    claudeBin: 'c', codexBin: 'x', juiz: () => null,
    executar: async (cmd) => {
      if (cmd.cwd === pasta) {
        if (cmd.bin === 'c') {
          comando = cmd;
          abriu.resolve(); await soltar.promise;
          permissoes = JSON.parse(ler(cmd.args[cmd.args.indexOf('--settings') + 1]!)).permissions.allow;
        }
        else assert.ok(cmd.args.includes('read-only'));
      }
      return { code: 0, stderr: '', morto: false, stdout: cmd.bin === 'c' ? '{"type":"result","subtype":"success","result":"feito"}' : '{"type":"item.completed","item":{"type":"agent_message","text":"ok"}}' };
    },
  });
  const obra = { pasta, sinal: new AbortController().signal, escrevendo() {} };
  const fazendo = runner.rodar(origem.bot, pedido, { parteDe: 'claude', obra });
  await abriu.promise;
  const casa = Object.assign(Object.create(Casa.prototype), { o: { orquestra: runner }, conversas: { ocupada: () => false }, garimpo: {}, meet: { andando: false } }) as Casa;
  assert.equal(casa.ocupada(), false);
  await Promise.all([runner.rodar(origem.bot, 'voz', { voz: true, modo: 'conversa' }), runner.rodar(origem.bot, 'parte', { parteDe: 'claude' })]);
  soltar.resolve(); assert.equal((await fazendo).rodada.estado, 'terminou');
  assert.deepEqual(permissoes, ['Bash(node --import tsx --test tests/existente.test.ts)']);
  assert.equal(comando.args[comando.args.indexOf('--permission-mode') + 1], 'dontAsk');
  assert.equal(comando.env.NIGHT_MELHORIAS, 'off');
  assert.equal(comando.env.NIGHT_TEST_DATABASE_URL, 'pglite:./.tmp/obra_test');
  const regras = comando.args.slice(comando.args.indexOf('--allowedTools') + 1, comando.args.indexOf('--disallowedTools'));
  assert.ok(regras.some(r => r.startsWith('Bash(node --import tsx --test tests/')));
  assert.ok(regras.includes('Bash(node node_modules/typescript/bin/tsc --noEmit -p .)'));
  assert.ok(!regras.some(r => ['Bash', 'Bash(node:*)', 'Bash(python:*)', 'WebFetch'].includes(r)));
  assert.equal((await runner.rodar(origem.bot, 'revisão', { parteDe: 'codex', modo: 'opiniao', obra })).rodada.estado, 'terminou');
});

test('conflito refaz a cópia uma vez', async () => {
  const c = programa(); c.estado.conflito = true; c.comecar(); await ate(c.entrou);
  assert.equal(new Set(c.pastas).size, 2);
});

test('na ligação só quem comanda recebe a ferramenta, responde sem esperar o juiz ou o trabalho e pode parar', async () => {
  const c = programa(); c.estado.travar = true;
  const porta = new PortaDeFerramentas({
    base: () => 'http://localhost', melhorias: c.m, obras: c.obras, origem: () => origem, autorizou: () => new Promise(() => {}),
    comando: { painel: {}, parar: async () => 'Pausa gravada.', pedidoDele: () => pedido, falando: () => true, ligacao: () => ({ aberta: () => ['dr-night'] }) },
    conectores: { listar: () => [] },
  } as unknown as ConstructorParameters<typeof PortaDeFerramentas>[0]);
  for (const comanda of [false, true]) {
    const s = (await porta.abrir({ nome: 'dr-night', comanda, conectores: [] } as any, 'voz'))!;
    const usar = async (name: string, args: object = { pedido, tamanho: 'pequena', bots: ['todos'], acao: 'parar-tudo' }) =>
      JSON.stringify(await porta.atender(s.token, { id: 1, method: 'tools/call', params: { name, arguments: args } }));
    if (!comanda) assert.match(await usar('obra_comecar'), /não tem/);
    else {
      const casa = Object.assign(Object.create(Casa.prototype), {
        telaAoVivo: { falou() {} }, eventos: { emitir() {} },
        store: { canal: async () => null, lerCanal: async () => {}, criarMensagem: async () => ({ criadoEm: new Date().toISOString() }) },
        conversas: { paradoEm: 0, vez: async (_b: string, _m: unknown, instrucao: string) => {
          assert.match(instrucao, /obra_comecar/); return { texto: await usar('obra_comecar') };
        } },
      }) as Casa;
      let fala = '';
      await casa.falarNaCall(origem.canal, pedido, [origem.bot], (_, t) => { fala = t; }, { presentes: () => [origem.bot], aberta: () => true } as any);
      assert.match(fala, /15 minutos/);
    }
    if (comanda) {
      await ate(() => !!c.pastas.length); assert.match(await usar('obra_ver'), /achando a causa/);
      for (const nome of ['parar', 'painel_fazer']) assert.match(await usar(nome), /continua.*obra_parar/);
      const id = c.obras.ver()[0]!.id;
      assert.match(await usar('obra_parar'), /Obra parada/);
      assert.ok((await usar('obra_ver')).includes(id));
      assert.match(await usar('obra_comecar', { continuar: id }), /15 minutos/);
      assert.equal(c.obras.ver()[0]?.pedido, pedido);
      assert.match(await usar('obra_parar'), /Obra parada/); await c.obras.fechar(); assert.deepEqual(c.obras.ver(), []);
    }
    s.fechar();
  }
});

test('só a parada da tela inclui a obra', async () => {
  const c = programa(); c.comecar();
  const casa = Object.assign(Object.create(Casa.prototype), { obras: c.obras, porta: { pararCodigo: () => [] }, garimpo: {} });
  await casa.pararOutros(null); await casa.pararOutros([origem.bot]);
  assert.equal(c.obras.ver().length, 1);
  await casa.pararOutros(); assert.deepEqual(c.obras.ver(), []);
  await c.obras.fechar();
});

test('espera Codex por menos de uma hora, com 60 minutos usa Claude', async () => {
  const c = programa(); c.estado.esperaCodex = 3599999; c.comecar();
  await ate(() => !!c.obras.ver()[0]?.ate || !!c.chamadas.length);
  assert.deepEqual(c.chamadas, []); assert.equal(c.obras.ver()[0]?.ate, c.estado.agora + 3599999);
  c.estado.agora += 3600000; c.estado.esperaCodex = 3600000; c.obras.iniciar();
  await ate(c.entrou); assert.deepEqual(c.chamadas, ['claude faz', 'claude revisa']);
});

const parecer = (ok: boolean, perigo: string | null = null) => JSON.stringify({ ok, problemas: ok ? [] : ['corrigir'], perigo });
test('duas falhas de processo e dois JSON inválidos não consomem as quatro revisões', async () => {
  const c = programa(); c.estado.erros = 2;
  c.estado.respostas.push('{"ok":', '{}', parecer(false), parecer(false), parecer(false), 'Segue:\n```json\n' + parecer(true) + '\n```\nfim');
  c.comecar(); await ate(() => c.entrou() || !!c.relatos.length);
  assert.ok(c.entrou()); assert.equal(c.chamadas.length, 12);
});

test('perigo de revisão recusada não exige cartão na retomada corrigida', async () => {
  const c = programa(); c.estado.respostas.push(parecer(false, 'publicar'), ...Array(3).fill(parecer(false)));
  const { id } = c.comecar(); await ate(() => !!c.relatos.length);
  assert.equal(c.chamadas.length, 8);
  const nova = c.abrir();
  assert.equal(nova.paradas()[0]?.motivo, 'corrigir');
  assert.ok(!JSON.stringify(nova.paradas()).includes('+export'));
  nova.comecar(origem, '', '', Promise.resolve(true), id);
  await ate(() => nova.ver()[0]?.etapa === 'reabrindo' || c.relatos.length === 2);
  assert.match(c.pedidos[8]!, /\+export/);
  assert.deepEqual(c.cartoes, []);
  assert.equal(nova.ver()[0]?.etapa, 'reabrindo');
});

test('histórico conserva três paradas e recusa id desconhecido', async () => {
  const c = programa();
  for (let i = 0; i < 4; i++) c.obras.parar(c.comecar().id);
  assert.equal(c.abrir().paradas().length, 3);
  assert.throws(() => c.obras.comecar(origem, '', '', Promise.resolve(true), 'outra'), /obra/i);
  await c.obras.fechar();
});

test('três pareceres truncados param sem instalar e guardam a diferença', async () => {
  const c = programa(); c.estado.respostas.push(...Array(3).fill('{"ok":true,"perigo":'));
  c.comecar(); await ate(() => !!c.relatos.length);
  assert.equal(c.chamadas.length, 4); assert.match(c.relatos[0]!, /incompleta/);
  assert.match(ler(join(c.raiz, 'src/casa/casa.ts')), /\/ 3/);
  assert.match(ler(join(c.m.pasta, 'obras.json')), /\+export/);
});

test('parar durante a espera de nova tentativa não repete', async () => {
  const c = programa(); c.estado.erros = 2; c.comecar();
  await ate(() => c.chamadas.length === 1); assert.ok(c.obras.parar());
  await c.obras.fechar(); assert.equal(c.chamadas.length, 1);
});

test('a queixa por voz chega ao juiz junto com o contexto do dono e dispensa cartão', async t => {
  const { montarCasa, ficha, fim } = await import('./casa-ajuda.ts');
  const p = programa();
  const antes = 'Estou na ligação do DarkLune com o bot Produto.';
  const queixa = 'Produto não tá falando';
  let prompt = '';
  const c = await montarCasa(async ({ porta }) => {
    const r = await porta.usar('obra_comecar', { pedido: queixa, tamanho: 'pequena' });
    return fim(r.texto);
  }, [ficha(origem.bot, { comanda: true })], {
    raizDoPrograma: p.raiz, perguntar: async texto => {
      if (texto.includes('<acao>Mudar o código')) prompt = texto;
      return JSON.stringify({ pediu: texto.includes(antes) && texto.includes('<dono>' + queixa + '</dono>') });
    },
  });
  t.after(c.fechar);
  // Mantém a porta, a conversa e o juiz reais, com o trabalhador local do teste.
  t.mock.method(c.casa.obras!, 'comecar', p.obras.comecar.bind(p.obras));
  t.after(() => p.obras.fechar());
  await c.casa.store.criarMensagem({ canal: origem.canal, autor: 'voce', texto: antes, meta: { voz: true } });
  await c.casa.falarNaCall(origem.canal, queixa, [origem.bot], () => {}, {
    aberta: () => true, sinal: new AbortController().signal, presentes: () => [origem.bot], mexer: async () => '',
  });
  await ate(() => !!prompt);
  assert.ok(prompt.includes(antes)); assert.ok(prompt.includes('<dono>' + queixa + '</dono>'));
  await ate(p.entrou); assert.deepEqual(p.cartoes, []);
});

test('a parada durante a contraprova guarda o conserto, mesmo com o código antigo na cópia', async () => {
  const c = programa(() => { c.obras.parar(); }); c.comecar();
  await ate(() => !c.obras.ver().length); await c.obras.fechar();
  assert.match(ler(join(c.m.pasta, 'obras.json')), /\+export const meia/);
});

test('segunda parada conserva a diferença anterior e o progresso da retomada', async () => {
  const c = programa(() => { c.obras.parar(); });
  c.estado.travar = true;
  const primeira = c.comecar();
  await ate(() => !!c.pastas.length);
  writeFileSync(join(c.pastas[0]!, 'src/casa/extra.ts'), '// parte anterior');
  c.obras.parar();
  c.estado.travar = false;
  const segunda = c.obras.comecar(origem, '', '', Promise.resolve(true), primeira.id);
  await ate(() => !c.obras.ver().length);
  await c.obras.fechar();
  const nova = c.abrir();
  c.estado.travar = true;
  nova.comecar(origem, '', '', Promise.resolve(true), segunda.id);
  await ate(() => c.pedidos.length === 3);
  await nova.fechar();
  assert.match(c.pedidos[2]!, /parte anterior/);
  assert.match(c.pedidos[2]!, /\+export const meia/);
});

test('após reiniciar na contraprova, a diferença recupera o conserto em disco', async () => {
  const c = programa();
  const { id } = await c.m.abrirObra(origem.bot, pedido, new AbortController().signal);
  const guarda = join(c.m.pasta, id, 'prova/src/casa');
  mkdirSync(guarda, { recursive: true });
  writeFileSync(join(guarda, 'casa.ts'), certo);
  const nova = new Melhorias({ raiz: c.raiz, oficina: () => join(c.raiz, 'oficina') });
  assert.match(nova.diferencaDaObra(id), /\+export const meia/);
  assert.equal(ler(join(nova.copia(id), 'src/casa/casa.ts')), certo);
});

test('falha ao salvar em contar não remove a próxima obra', async () => {
  const c = programa();
  c.comecar();
  const segunda = c.comecar();
  await c.obras.fechar();
  const nova = c.abrir();
  nova['fila'][0]!.falha = 'obra interrompida';
  const salvar = nova['salvar'].bind(nova);
  nova['salvar'] = () => { nova['salvar'] = salvar; throw new Error('disco cheio'); };
  c.estado.travar = true;
  nova.iniciar();
  await ate(() => !!c.relatos.length);
  await nova.fechar();
  assert.deepEqual(c.abrir().ver().map(x => x.id), [segunda.id]);
});

test('juiz que responde depois de cinco segundos ainda dispensa cartão', async () => {
  const c = programa(); const juiz = Promise.withResolvers<boolean>();
  c.obras.comecar(origem, pedido, 'pequena', juiz.promise);
  await ate(() => c.chamadas.length === 2);
  await esperar(5100);
  juiz.resolve(true);
  await ate(() => c.entrou() || !!c.relatos.length);
  assert.deepEqual(c.cartoes, []); assert.ok(c.entrou());
});
