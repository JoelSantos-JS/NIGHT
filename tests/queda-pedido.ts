import { join } from 'node:path';
import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { Orquestra } from '../src/bots/orquestra.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { BotRunner } from '../src/bots/runner.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';
import { Conversas } from '../src/casa/conversas.ts';
import { Eventos } from '../src/casa/eventos.ts';
import { CasaStore, type MensagemCasa } from '../src/casa/store.ts';

export async function abrir(pasta: string, executar: () => Promise<void>, pronta?: (m: MensagemCasa) => void) {
  const store = await CasaStore.open('pglite:' + join(pasta, 'bd_test'));
  const bots = new MemoriaBotStore();
  const runner = new BotRunner({
    registro: carregarBots('bots'), store: bots, pastaTrabalho: pasta, pastaSkills: ['skills', 'openbot/skills'],
    codexBin: 'falso', claudeBin: 'falso', juiz: () => null,
    executar: async () => {
      await executar();
      const stdout = JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Leitura concluída.' } });
      return { code: 0, stdout, stderr: '', morto: false };
    },
  });
  await runner.registrarTodos();
  const chat = new Conversas({ store, time: new Orquestra(runner, bots), eventos: new Eventos(), juntarMs: 0,
    aoResponder: (_, m) => pronta?.(m) });
  await chat.abrir();
  return { store, chat };
}

if (!isMainThread && workerData?.queda) {
  const { store, chat } = await abrir(workerData.queda, async () => {
    await chat.ferramentaNaVoz('email_enviar', {}, async marcar => {
      await marcar!();
      parentPort!.postMessage({ local: local.id, envio: envio.id });
      // O destinatário recebeu. O processo termina antes de devolver o recibo.
      return new Promise(() => setInterval(() => {}, 60000));
    }, false, 'envio', 'produto');
  });
  const canal = 'bot:chefe';
  const local = await chat.dizer(canal, 'voce', 'Ler', { digitou: true });
  await store.criarMensagem({ canal, autor: 'chefe', texto: '', estado: 'trabalhando', meta: { pedido: local.id } });
  const envio = await chat.dizer(canal, 'voce', 'Enviar', { digitou: true });
  const erro = await chat.vez('chefe', envio);
  throw Error(erro.texto);
}
