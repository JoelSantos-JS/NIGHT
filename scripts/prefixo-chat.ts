// node --experimental-transform-types --no-warnings scripts/prefixo-chat.ts [--virar-dia]
// Dois thread/start reais na montagem, RPC e serviços simulados. Nunca imprime o conteúdo.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { mock } from 'node:test';
import type { RpcCliente } from '../src/app/voz-ao-vivo.ts';
import { linhaDoGenero } from '../src/bots/genero.ts';
import { medirChat } from '../src/bots/preparo-chat.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { BotRunner } from '../src/bots/runner.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';
import { rascunhoDaConversa } from '../src/casa/conversas.ts';
import { mapaDoPrograma } from '../src/casa/mapa.ts';
import { PortaDeFerramentas, type OpcoesDaPorta } from '../src/casa/porta-de-ferramentas.ts';
import { ID_PRINCIPAL } from '../src/core/nome.ts';

const registro = carregarBots('bots');
const bot = registro.bots.get(ID_PRINCIPAL)!;
const bots = [...registro.bots.values()];
const porta = new PortaDeFerramentas({
  base: () => 'local', conectores: { listar: () => [] },
  comando: { pedidoDele: () => 'Exemplo', falando: () => true, painel: {}, ligacao: () => null },
  arquivos: {}, chrome: {}, tela: { disponivel: () => true }, navegadores: { disponivel: () => true },
  obras: {}, oficina: {}, apps: {}, prazos: {}, sites: {}, licoes: {}, vigiar: {}, painel: {}, principiosMetas: {},
  videos: { aprender: {}, turma: {} }, parte: () => {}, juntas: () => {}, aoMostrar: () => {},
} as unknown as OpcoesDaPorta);

type Fio = { cwd: string; developerInstructions: string;
  config: { mcp_servers: { night: { http_headers: { Authorization: string } } } } };
const amostras: { instrucoes: string; ferramentas: string; bruto: string; config: string; turno: string; entrada: string }[] = [];
let visivel = false, inicio = 0;
class Local extends EventEmitter implements RpcCliente {
  iniciar() {}
  avisar() {}
  responder() {}
  responderErro() {}
  parar() {}
  async pedir(method: string, params: object) {
    if (method === 'thread/start') {
      const { developerInstructions: instrucoes, ...fio } = params as Fio;
      const cabecalho = fio.config.mcp_servers.night.http_headers;
      const token = cabecalho.Authorization.slice('Bearer '.length);
      const { result } = await porta.atender(token, { id: 1, method: 'tools/list' }) as { result: { tools: object[] } };
      const ferramentas = JSON.stringify(result.tools);
      const bruto = JSON.stringify(fio);
      const config = bruto.replace(token, '[oculto]');
      assert.ok(![instrucoes, ferramentas, config].some(s => s.includes(token)));
      amostras.push({ instrucoes, ferramentas, bruto, config, turno: '', entrada: '' });
      return { thread: { id: String(amostras.length), ephemeral: false }, cwd: fio.cwd,
        approvalPolicy: 'never', sandbox: { type: 'workspaceWrite' } };
    }
    if (method === 'mcpServerStatus/list') return { data: [{ name: 'night', tools: { local: {} } }] };
    if (method === 'turn/start') {
      console.log('Até turn/start local (ms):', Math.round(performance.now() - inicio));
      const { threadId, input, ...turno } = params as { threadId: string; input: [{ text: string }]; model: string; effort: string };
      const amostra = amostras.at(-1)!;
      amostra.entrada = input[0].text;
      amostra.turno = JSON.stringify(turno);
      const enviar = (method: string, dados: object) => this.emit('notificacao',
        { method, params: { threadId, turnId: 't', ...dados } });
      const item = { type: 'agentMessage', id: 'a', phase: 'final_answer' };
      enviar('turn/started', { turn: { id: 't' } });
      enviar('item/started', { item });
      visivel = false;
      for (const delta of ['O', 'i.']) enviar('item/agentMessage/delta', { itemId: item.id, delta });
      console.log('Rascunho visível já no segundo trecho:', visivel);
      enviar('item/completed', { item: { ...item, text: 'Oi.' } });
      enviar('turn/completed', { turn: { id: 't', status: 'completed' } });
      return { turn: { id: 't' } };
    }
    return {};
  }
}

const pastaTrabalho = await mkdtemp(join(process.cwd(), '.prefixo-'));
process.env.CODEX_HOME = process.env.TEMP = process.env.TMP = process.env.TMPDIR = pastaTrabalho;
const runner = new BotRunner({
  registro, pastaTrabalho, pastaSkills: ['skills', 'openbot/skills'], store: new MemoriaBotStore(),
  codexBin: 'local', claudeBin: 'local', juiz: () => null, maxVoltas: 0, criarRpcChat: () => new Local(),
  executar: async () => assert.fail('Exec desativado'),
  casa: {
    unica: () => true, porta: (b, id, op) => porta.abrir(b, id, op),
    genero: nome => linhaDoGenero({ nome, genero: 'masculino' }),
    mapa: async (_, contatos) => mapaDoPrograma({ bots, contatos, trabalhando: [], ligacao: null,
      esperandoSim: 0, rotinasLigadas: amostras.length, contas: [], codigo: true }),
    aoMudar: v => { if (v.parcial && rascunhoDaConversa(v.parcial)) visivel = true; },
  },
});
try {
  mock.timers.enable({ apis: ['Date'], now: new Date(2030, 0, 1, 12).getTime() });
  for (const pedido of ['Imagine uma praça.', 'Imagine uma ponte.']) {
    inicio = performance.now();
    await medirChat(String(amostras.length + 1), inicio, () =>
      runner.rodar(bot.nome, pedido, { modo: 'conversa', direta: true, sessao: { id: null } }));
    mock.timers.tick(process.argv.includes('--virar-dia') ? 86400000 : 60000);
  }
} finally {
  mock.timers.reset();
  runner.chat.fechar();
  await rm(pastaTrabalho, { recursive: true, force: true });
}
assert.equal(amostras.length, 2);
const a = amostras[0]!, b = amostras[1]!;
function comparar(campo: string, x: string, y: string) {
  const u = Buffer.from(x), v = Buffer.from(y);
  let i = 0;
  while (i < u.length && u[i] === v[i]) i++;
  const onde = i === u.length && i === v.length ? 'iguais' :
    `primeira diferença no byte ${i}, linha ${u.subarray(0, i).toString().split('\n').length}`;
  console.log(`${campo}: ${u.length} / ${v.length} bytes, ${onde}`);
}
console.log('Bytes desde zero. Fio sem instruções, bruto inclui Authorization, config oculta o token. Turno sem id nem entrada.');
for (const campo of ['instrucoes', 'ferramentas', 'bruto', 'config', 'turno', 'entrada'] as const) comparar(campo, a[campo], b[campo]);
for (const titulo of ['Falar com outros bots', 'Liberdade', 'Regras do DarkLune', 'Conversa', 'Skills', 'Ferramentas do DarkLune']) {
  const bloco = (s: string) => s.split('\n\n').find(b => b.startsWith('# ' + titulo)) ?? '';
  comparar(titulo, bloco(a.instrucoes), bloco(b.instrucoes));
}
assert.ok(a.entrada && b.entrada && a.bruto !== b.bruto, 'Esperava dois fios e tokens independentes.');
for (const campo of ['instrucoes', 'ferramentas', 'config', 'turno'] as const)
  assert.ok(a[campo] === b[campo], 'O trecho fixo variou em ' + campo);
