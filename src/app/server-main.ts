// `pnpm night:servidor`: o DarkLune sem voz e sem terminal, só para as telas do OpenBot e o painel.
// Se a voz ou o terminal já estiver aberto, quem sobe o servidor é ele (a janela com a trava).
import { monitorar, saude } from './saude.ts';
import { REABRE, Reabrir } from './reabrir.ts';

const registro = monitorar(process.env.NIGHT_DATA ?? 'D:/NIGHT-data');
const { createNight } = await import('./bootstrap.ts');
const { startNightServerFor } = await import('./server-start.ts');

/** Quando quem abriu foi o app de computador, conta para ele como foi. */
function avisarApp(m: { tipo: 'pronto'; painelUrl: string } | { tipo: 'erro'; motivo: string } | { tipo: 'ocupado' | 'atualizar' }): void {
  try { process.send?.(m, () => {}); } catch { /* o app já fechou */ }
}

const { memory, aviso, tasks, stuck, runsTasks, close, makeCoordinator, radar, connections, openbot, bots, dr, transcricoes, rotinas, casa } = await createNight();
if (!runsTasks) {
  console.log('Outra janela do DarkLune já roda os trabalhos; o servidor das telas sobe nela. Fechando esta.');
  avisarApp({ tipo: 'erro', motivo: 'Outra janela do DarkLune já está aberta neste computador.' });
  await close();
  await memory.close();
  process.exit(0);
}
if (aviso) console.error(aviso);
if (stuck.length) console.log(`${stuck.length} tarefa(s) estavam rodando quando o DarkLune fechou; marquei como falha.`);
tasks.on('update', (u) => { if (u.important) console.log(`night › ${u.message}`); });

const server = await startNightServerFor({ makeCoordinator, memory, ofertas: radar, tasks, conexoes: connections, openbot, bots, dr, transcricoes, rotinas, casa: casa ?? undefined });
if (!server) {
  avisarApp({ tipo: 'erro', motivo: `Não consegui abrir a porta ${process.env.NIGHT_PORT ?? 4517}. Feche o outro DarkLune e tente de novo.` });
  await close();
  await memory.close();
  process.exit(1);
}
registro.pronto(casa, () => tasks.running().length > 0);
console.log('Ctrl+C para fechar.');
avisarApp({ tipo: 'pronto', painelUrl: server.painelUrl });

let fechando = false;
const fechar = async (codigo = 0, atualizar = false) => {
  if (fechando) return;
  fechando = true;
  registro.log(atualizar ? 'atualizar' : codigo === REABRE ? 'melhoria' : 'fechar');
  await server.close();
  await tasks.shutdown(); // mata agentes vivos antes de soltar a trava
  await close();
  await memory.close();
  process.exit(codigo);
};
process.on('SIGINT', () => { void fechar(); });
process.on('SIGTERM', () => { void fechar(); });
// Mudança no próprio código: fecha quando ninguém estiver trabalhando, e o sempre-aberto.mjs abre de novo.
if (casa) {
  const c = casa;
  const reabrir = new Reabrir({ pode: process.env.NIGHT_REABRE === '1', ocupado: () => c.ocupada(), fechar: (x) => { void fechar(x); }, avisar: (x) => console.log(x) });
  c.reabrir = (porque) => reabrir.pedir(porque);
}
// Dentro do app: ele pede para fechar com calma (no Windows matar o processo não avisa), e se ele cair, o servidor sai junto.
if (process.send) {
  process.on('message', async m => {
    if (m === 'fechar') return fechar();
    if (m !== 'atualizar' || fechando) return;
    const s = await saude(casa);
    if (fechando || !s.banco || s.ocupada || casa.ocupada() || tasks.running().length) return avisarApp({ tipo: 'ocupado' });
    avisarApp({ tipo: 'atualizar' });
    await fechar(0, true);
  });
  process.on('disconnect', () => { void fechar(); });
}
