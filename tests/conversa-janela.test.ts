import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const fonte = readFileSync('src/app/tela/conversa.js', 'utf8');
const turno = () => new Promise<void>(ok => setImmediate(ok));
const nada = () => {};
const canal = { id: 'grupo', tipo: 'grupo', bots: [] };
const evento = { tipo: 'mensagem', canal: canal.id, id: '1' };
const pagina = (fim: number, ativa = false) => ({
  canal, cursos: [], vivos: [],
  mensagens: Array.from({ length: Math.min(60, fim) }, (_, i) => {
    const seq = Math.max(1, fim - 59) + i;
    const trabalhando = ativa && seq === 1;
    return { seq, id: String(seq), meta: {}, estado: trabalhando ? 'trabalhando' : 'feita', mudouEm: trabalhando ? 1 : 2 };
  }),
});

function montar(ler: Function) {
  let linhas: Linha[] = [], reduzir = nada, subir!: Function;
  const leituras: string[] = [];
  class Linha {
    constructor(public id: string, public estado: string) {}
    contains = () => false;
    querySelectorAll = () => [];
    getBoundingClientRect = () => ({ bottom: 30 });
    replaceWith(nova: Linha) { linhas[linhas.indexOf(this)] = nova; }
  }
  const rola = {
    scrollHeight: 1800, clientHeight: 300, scrollTop: 1500,
    getBoundingClientRect: () => ({ top: 0 }),
    addEventListener(_: string, f: Function) { subir = f; },
  };
  const lista = { addEventListener: nada };
  const tela = runInNewContext(fonte.slice(fonte.indexOf('function painel('), fonte.indexOf('export const EXEMPLOS')) + '\npainel', {
    ler, app: { resumo: { pessoa: 'visita' } }, andando: () => false,
    document: { visibilityState: 'visible', addEventListener: nada },
    async fazer() { leituras.push(linhas.find(l => l.id === '1')?.estado ?? 'ausente'); },
    h: (tag: string) => tag === 'div.rola' ? rola : tag === 'div.msgs' ? lista : null,
    linhaDeMensagem: (m: Linha) => new Linha(m.id, m.estado),
    trocar(_: unknown, ...itens: Linha[]) { linhas = itens.filter(Boolean); },
    guardarLeitura: () => nada, juntar: nada, dia: nada, compositor: () => ({ foco: nada }),
    setInterval: nada, clearTimeout: nada, setTimeout(f: typeof nada) { reduzir = f; },
  })({}, canal);
  return {
    tela, leituras, linhas: () => linhas,
    repousar() { const f = reduzir; reduzir = nada; f(); },
    async subir() { rola.scrollTop = 0; await subir(); },
  };
}

test('depois do repouso, a resposta antiga aparece antes de marcar como lida', async () => {
  const pedidos: string[] = [];
  const p = montar(async (rota: string, q: { id?: string }) => {
    pedidos.push(rota + '/' + (q.id ?? ''));
    return rota === 'mensagem' ? pagina(1).mensagens[0] : pagina(61);
  });
  await p.tela.carregar(true, pagina(60, true));
  await p.tela.carregar(true, pagina(61));
  p.repousar();
  p.leituras.length = 0;
  p.tela.ouvir(evento);
  await turno();
  p.repousar();
  assert.deepEqual(p.leituras, ['feita']);
  assert.deepEqual(pedidos, ['mensagem/1']);
  assert.equal(p.linhas().find(l => l.id === '1')?.estado, 'feita');
});

test('subir durante a conclusão não duplica a mensagem nem restaura a versão antiga', async () => {
  const anterior = Promise.withResolvers<ReturnType<typeof pagina>>();
  const p = montar(async (rota: string) => rota === 'mensagem' ? pagina(1).mensagens[0] : anterior.promise);
  await p.tela.carregar(true, pagina(60, true));
  await p.tela.carregar(true, pagina(119));
  p.repousar();
  assert.equal(p.linhas().length, 61);
  const busca = p.subir();
  p.tela.ouvir(evento);
  await turno();
  anterior.resolve(pagina(59, true));
  await busca;
  assert.equal(p.linhas().length, 119);
  assert.equal(p.linhas()[0]?.estado, 'feita');
});

test('a reconexão só marca a leitura após recuperar a conclusão fora da página', async () => {
  const p = montar(async (rota: string) => rota === 'mensagem' ? pagina(1).mensagens[0] : pagina(160));
  await p.tela.carregar(true, pagina(60, true));
  p.leituras.length = 0;
  await p.tela.reconectar();
  await turno();
  assert.deepEqual(p.leituras, ['feita']);
});

test('a reconexão recupera 61 a 100 ao subir, inclusive com uma ativa fora da página', async () => {
  const p = montar(async (rota: string, q: { antes?: number }) =>
    rota === 'mensagem' ? pagina(1, true).mensagens[0] : pagina(q.antes ? q.antes - 1 : 160, true));
  await p.tela.carregar(true, pagina(60, true));
  await p.subir(); // Antes da queda, a tela já sabia que não havia nada antes da 1.
  await p.tela.reconectar();
  await p.subir();
  await p.subir();
  assert.equal(p.linhas().length, 160);
  assert.deepEqual(p.linhas().map(l => l.id), Array.from({ length: 160 }, (_, i) => String(i + 1)));
});

test('a conclusão entre a consulta e a montagem chega ao fio uma vez', async () => {
  const pendente = Promise.withResolvers<ReturnType<typeof pagina>>();
  const pedidos: string[] = [];
  const fio = montar(async (rota: string) => { pedidos.push(rota); return pagina(1).mensagens[0]; });
  const { conversa, abrirFio } = runInNewContext(
    fonte.slice(fonte.indexOf('export function recomporRascunhos')).replaceAll('export ', '') + '\n({ conversa, abrirFio })', {
      app: { resumo: { pessoa: 'visita' } }, ler: (_: string, q: { fio?: string }) => q.fio ? pendente.promise : pagina(1),
      $: () => ({ replaceChildren: nada, classList: { add: nada } }),
      h: nada, juntar: nada, icone: nada, iconeBtn: nada, rosto: nada, nomeDaConversa: nada, nomeDe: nada,
      painel: (_: unknown, _canal: unknown, raiz: string) => raiz ? fio.tela : { carregar: nada, foco: nada, ouvir: nada },
    });
  const principal = await conversa({ isConnected: true }, canal.id);
  const abertura = abrirFio({ canal: canal.id, id: '1' });
  principal.ouvir(evento);
  pendente.resolve(pagina(1, true));
  await abertura;
  await turno();
  assert.equal(fio.linhas()[0]?.estado, 'feita');
  assert.deepEqual(pedidos, ['mensagem']);
});
