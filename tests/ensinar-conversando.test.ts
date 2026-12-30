import { segueEnsinando } from '../src/casa/comprovantes.ts';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promptDoBot } from '../src/bots/prompt.ts';
import { lerBot } from '../src/bots/registry.ts';
import { Principal, type OpcoesDoPrincipal } from '../src/casa/principal.ts';
import { PainelDoLider } from '../src/casa/painel-do-lider.ts';
import { EnsinoPorConversa } from '../src/casa/ensinar-conversando.ts';
import { Habilidades } from '../src/casa/habilidades.ts';
import { PortaDeFerramentas, type OpcoesDaPorta } from '../src/casa/porta-de-ferramentas.ts';

const raiz = join(import.meta.dirname, '..');
const rascunho = { nome: 'triagem', descricao: 'Use quando precisar separar fichas de estoque.',
  texto: 'Separe as fichas de estoque. Com saldo positivo, libere. Sem saldo, aguarde reposição.',
  quando: 'seg-sex', hora: '09:00' };

function casa() {
  const data = mkdtempSync(join(tmpdir(), 'ensino-'));
  const h = new Habilidades(join(data, 'habilidades'), [join(raiz, 'skills')]);
  const eventos: string[] = [];
  const arquivo = join(data, 'ensino.json');
  const estado = { conferencias: 0, cartoes: 0, quer: true, falhar: false, semTela: false, pedido: 'Quero te ensinar como faço.' };
  async function abrir(nome: string, voz = false, direta = true) {
    const conversa = new EnsinoPorConversa(arquivo);
    const porta = new PortaDeFerramentas({
      base: () => 'local', conectores: { listar: () => [] },
      comando: {
        principal: { criarHabilidade: async (_: string, nome: string) => ({ id: 'h', resumo: nome }) },
        painel: new PainelDoLider({ ler: async () => ({}), fazer: async acao => { eventos.push(acao); return { texto: 'Feito' }; } }),
        falando: () => true, pedidoDele: () => estado.pedido, aoMudarTime() {},
        dizer: async (canal: string, _: string, t: string) => {
          if (estado.semTela) throw Error('sem tela');
          eventos.push(canal + ' ' + t);
        },
        rotina: async (bot: string, r: typeof rascunho, id?: string) => { if (r.nome === 'triagem') assert.equal(id, 'm'); eventos.push('rotina ' + bot + ' ' + r.hora); return 'Ligada.'; },
      },
      aprovacoes: { pedir: () => { estado.cartoes++; return 'nao'; } },
      oficina: { lerHabilidade: (n: string) => h.ler(n)?.texto },
      ensino: { conversa, aberto: () => false, guardar: async (b: string, n: string, md: string, conversa: boolean) => {
        assert.equal(conversa, true);
        h.escrever(n, md);
        eventos.push('ligou ' + b);
        return { id: 'm', resumo: n };
      } },
      autorizou: async () => estado.quer,
      conferirAcao: async () => { estado.conferencias++; return JSON.stringify({ autorizou: estado.quer }); },
      perguntar: async (p: string) => {
        const dados = JSON.parse(p.split('\n').at(-1)!);
        if (dados.saidas) return JSON.stringify({ certo: true, errado: false });
        assert.ok(!('esperado' in dados));
        assert.match(dados.metodo, /saldo positivo/);
        eventos.push('simulou ' + dados.entrada);
        return dados.entrada === 'saldo 8' || estado.falhar ? 'liberar' : 'aguardar';
      },
    } as unknown as OpcoesDaPorta);
    const bot = lerBot(join(raiz, 'bots', nome, 'BOT.md'));
    const s = (await porta.abrir(bot, 'tarefa', { voz, direta }))!;
    if (direta) assert.match(promptDoBot(bot, { voz, pasta: data, skills: [], ferramentas: s.ferramentas }), /ensinar: só para o dono/);
    const usar = async (acao: string, dados: object = {}, ferramenta = 'ensinar') => {
      const r = await porta.atender(s.token, { id: 1, method: 'tools/call', params: { name: ferramenta, arguments: { acao, ...dados } } }) as any;
      const t = r.result.content[0].text;
      if (r.result.isError) throw Error(t);
      return t as string;
    };
    return { ...s, usar, conversa };
  }
  return { abrir, estado, eventos, h };
}

async function ateResumo(c: ReturnType<typeof casa>) {
  const s = await c.abrir('produto', true);
  assert.match(await s.usar('iniciar'), /Aprender com o dono/);
  assert.match(await s.usar('meta', { texto: 'Separar fichas de estoque.' }), /processo/);
  assert.match(await s.usar('processo', { texto: 'Libero quando tem saldo.' }), /resumo/);
  await s.usar('resumo', { texto: 'Você separa por saldo.', pergunta: 'O que faço com saldo zero?' });
  s.fechar();
}

test('da ligação para outra conversa e outra porta, ensaia sem gabarito, mostra antes de ligar e agenda no bot original', async () => {
  const c = casa();
  await ateResumo(c);
  c.estado.pedido = 'Voltando ao estoque, com zero tem que esperar.';
  const s = await c.abrir('marketing');
  assert.match(s.ferramentas.join(' '), /ensino em aberto/);
  assert.match(await s.usar('ver'), /O que faço com saldo zero/);
  await s.usar('detalhe', { texto: 'Com zero, aguarde.' });
  await s.usar('certo', { texto: 'saldo 8', esperado: 'liberar' });
  await assert.rejects(s.usar('testar', rascunho), /errado/);
  s.fechar();
  const t = await c.abrir('produto');
  const ficha = JSON.parse((await t.usar('ver')).split('\n').at(-1)!);
  assert.equal(ficha.proximo, 'errado');
  assert.equal(ficha.ficha.pergunta, undefined);
  assert.match(ficha.ficha.detalhes[0], /Com zero/);
  await assert.rejects(t.usar('errado', { texto: 'saldo 8', esperado: 'aguardar' }), /diferentes/);
  await t.usar('errado', { texto: 'saldo 0', esperado: 'aguardar' });
  await assert.rejects(t.usar('guardar', rascunho), /primeiro/);
  await t.usar('testar', rascunho);
  await assert.rejects(t.usar('', rascunho, 'habilidade_criar'), /ensaio/);
  await assert.rejects(t.usar('', rascunho, 'rotina_criar'), /ensaio/);
  assert.equal(c.h.ler('triagem'), null);
  t.fechar();
  const volta = await c.abrir('marketing');
  assert.match(await volta.usar('guardar', { texto: 'texto trocado' }), /Ligada/);
  assert.deepEqual(c.eventos.slice(0, 3), ['bot:produto Você separa por saldo.', 'simulou saldo 8', 'simulou saldo 0']);
  assert.match(c.eventos[3]!, /Saída: liberar[\s\S]*Saída: aguardar/);
  assert.deepEqual(c.eventos.slice(4), ['ligou produto', 'rotina produto 09:00']);
  assert.ok(c.h.ler('triagem')!.texto.includes(rascunho.texto));
  assert.equal(volta.conversa.atual(), null);
  volta.fechar();
});

test('falha, resultado sem exibição ou correção invalidam o ensaio', async () => {
  const c = casa();
  await ateResumo(c);
  const s = await c.abrir('produto');
  await s.usar('detalhe', { texto: 'Aguarde.' });
  await s.usar('certo', { texto: 'saldo 8', esperado: 'liberar' });
  await s.usar('errado', { texto: 'saldo 0', esperado: 'aguardar' });
  c.estado.falhar = true;
  assert.match(await s.usar('testar', rascunho), /falhou/);
  await assert.rejects(s.usar('guardar'), /Faltam/);
  c.estado.falhar = false;
  c.estado.semTela = true;
  await assert.rejects(s.usar('testar', rascunho), /sem tela/);
  await assert.rejects(s.usar('guardar'), /Faltam/);
  c.estado.semTela = false;
  await s.usar('testar', rascunho);
  await s.usar('errado', { texto: 'saldo -1', esperado: 'aguardar' });
  await assert.rejects(s.usar('guardar'), /primeiro/);
  await assert.rejects(s.usar('testar', { ...rascunho, hora: '30:00' }), /hora/);
  await s.usar('testar', rascunho);
  await s.usar('detalhe', { texto: 'Mude também a ordem das fichas.' });
  await assert.rejects(s.usar('guardar'), /primeiro/);
  assert.equal(c.h.ler('triagem'), null);
  s.fechar();
});

test('pedido comum, delegação e material externo não viram ensino', async () => {
  const c = casa();
  c.estado.quer = false;
  c.estado.pedido = 'Prepare a apresentação sobre ensino.';
  const s = await c.abrir('produto');
  await assert.rejects(s.usar('iniciar'), /pedido comum/);
  c.estado.quer = true;
  s.leuDeFora();
  await assert.rejects(s.usar('iniciar'), /material de fora/);
  assert.equal(s.conversa.atual(), null);
  s.fechar();
  const outro = await c.abrir('produto', false, false);
  await assert.rejects(outro.usar('iniciar'), /não tem a ferramenta/);
  outro.fechar();
  assert.deepEqual(c.eventos, []);
});

test('ensaio reprovado protege só o mesmo nome, inclusive no painel', async () => {
  const c = casa();
  await ateResumo(c);
  const s = await c.abrir('dr-night');
  await s.usar('detalhe', { texto: 'Aguarde.' });
  await s.usar('certo', { texto: 'saldo 8', esperado: 'liberar' });
  await s.usar('errado', { texto: 'saldo 0', esperado: 'aguardar' });
  c.estado.falhar = true;
  assert.match(await s.usar('testar', rascunho), /falhou/);
  const painel = (nome: string) => s.usar('habilidade-escrever', { dados: { nome, texto: rascunho.texto } }, 'painel_fazer');
  await assert.rejects(painel(' triagem '), /ensaio/);
  await assert.rejects(s.usar('rotina-salvar', { dados: rascunho }, 'painel_fazer'), /ensaio/);
  await s.usar('detalhe', { texto: 'Com saldo negativo, aguarde.' });
  await assert.rejects(painel('triagem'), /ensaio/);
  assert.match(await painel('outra'), /Feito/);
  assert.match(await s.usar('', { ...rascunho, nome: 'pedido' }, 'habilidade_criar'), /Criada/);
  assert.match(await s.usar('', { ...rascunho, nome: 'outra' }, 'rotina_criar'), /Ligada/);
  s.fechar();
});

test('ver é livre e a retomada depende da fala atual, uma conferência por sessão', async () => {
  const c = casa();
  await ateResumo(c);
  c.estado.quer = false;
  c.estado.pedido = 'Monte o calendário.';
  const s = await c.abrir('marketing');
  const antes = await s.usar('ver');
  assert.equal(c.estado.conferencias, 1);
  for (const acao of ['detalhe', 'guardar', 'cancelar']) await assert.rejects(s.usar(acao, { texto: 'ok' }), /pedido comum/);
  assert.equal(await s.usar('ver'), antes);
  assert.equal(c.estado.conferencias, 2);
  s.fechar();
  c.estado.quer = true;
  c.estado.pedido = 'Vamos continuar a triagem.';
  const volta = await c.abrir('produto');
  await volta.usar('detalhe', { texto: 'Aguarde.' });
  await volta.usar('certo', { texto: 'saldo 8', esperado: 'liberar' });
  assert.equal(c.estado.conferencias, 3);
  volta.fechar();
});

test('com ensino aberto, contar um caso não precisa ser um pedido', async () => {
  const pedidos: string[] = [];
  const juiz = async (p: string) => { pedidos.push(p); return '{"autorizou":true}'; };
  assert.equal(await segueEnsinando(juiz, 'O cliente achou caro e eu parcelei.', { proximo: 'certo' }), true);
  assert.match(pedidos[0]!, /faz parte desse ensino/);
  assert.match(pedidos[0]!, /"proximo":"certo"/);
  assert.doesNotMatch(pedidos[0]!, /pediu claramente/);
  assert.equal(await segueEnsinando(async () => 'erro', 'fala', {}), false);
});

test('arquivar e restaurar pelo painel só pedem cartão sem ordem do dono', async () => {
  const c = casa();
  const s = await c.abrir('dr-night');
  for (const acao of ['habilidade-guardar', 'habilidade-restaurar']) {
    const fazer = () => s.usar(acao, { dados: { nome: 'guia', ...(acao.endsWith('restaurar') && { versao: 'guia-123' }) } }, 'painel_fazer');
    c.estado.quer = true;
    assert.match(await fazer(), /Feito/);
    c.estado.quer = false;
    assert.match(await fazer(), /não aprovou/);
  }
  assert.equal(c.estado.cartoes, 2);
  assert.deepEqual(c.eventos, ['habilidade-guardar', 'habilidade-restaurar']);
  s.fechar();
});

test('a rotina ensinada ganha nome livre e desfazer preserva a antiga mesmo após reiniciar', async () => {
  const bot = lerBot(join(raiz, 'bots', 'produto', 'BOT.md'));
  const antiga = '- triagem: todo-dia 08:00 | Separar pedidos antigos';
  bot.secoes.Rotinas = antiga;
  bot.skills = ['triagem'];
  const md = 'método';
  const op = {
    bots: () => [bot],
    habilidades: { minhas: join(mkdtempSync(join(tmpdir(), 'metodo-')), 'habilidades'), ler: () => ({ texto: md }), guardar() {} },
    store: { mudanca: async () => ({ tipo: 'habilidade-nova', quem: bot.nome, alvo: 'triagem', depois: md, antes: null }), desfazerMudanca() {} },
    salvarBot: async (f: Parameters<OpcoesDoPrincipal['salvarBot']>[0]) => { bot.skills = f.skills; Object.assign(bot.secoes, f.secoes); return bot; }, aoMudar() {},
  } as unknown as OpcoesDoPrincipal;
  const nome = await new Principal(op).rotinaEnsinada('mudanca', bot.nome, { ...rascunho, pedido: 'Use a habilidade triagem.' });
  assert.equal(nome, 'triagem-2');
  assert.equal(bot.secoes.Rotinas, antiga + '\n- triagem-2: seg-sex 09:00 | Use a habilidade triagem.');
  await new Principal(op).desfazer('mudanca');
  assert.equal(bot.secoes.Rotinas, antiga);
  assert.deepEqual(bot.skills, []);
});
