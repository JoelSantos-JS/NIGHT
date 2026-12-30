import { colherOperacao } from './operacao.ts';
import { channel } from 'node:diagnostics_channel';
import { url } from 'node:inspector';
import type { ChildProcess } from 'node:child_process';
import { capacidade } from '../bots/capacidade.ts';
import type { Casa } from '../casa/casa.ts';
// @ts-expect-error o supervisor é JS puro, inclusive no modo de recuperação
import { registrar } from './sempre-aberto.mjs';

let atrasoMs = 0, picoMs = 0, quedas = 0;

export function monitorar(pasta: string) {
  const log = (evento: string, n?: number, ativos?: string[]) => registrar(pasta, evento, n, ativos);
  let atividades = (): string[] => ['abertura'];
  log('abrindo');
  // Monitorar sem engolir a exceção ou mudar a política de rejeições do Node.
  const erro = (_: Error, origem: string) => log(origem === 'unhandledRejection' ? 'rejeição' : 'erro');
  const saida = (codigo: number) => log('saída', codigo);
  process.on('uncaughtExceptionMonitor', erro);
  process.on('exit', saida);
  const filhos = channel('child_process');
  const observar = (mensagem: unknown) => {
    const filho = (mensagem as { process: ChildProcess }).process;
    filho.once('close', codigo => { if (codigo !== 0 && !filho.killed) { quedas++; log('filho', codigo ?? -1); } });
  };
  filhos.subscribe(observar);
  colherOperacao();
  let anterior = performance.now(), aviso = anterior, rodava = atividades();
  const timer = setInterval(() => {
    const agora = performance.now();
    const operacao = colherOperacao();
    atrasoMs = Math.round(Math.max(operacao?.ms ?? 0, agora - anterior - 50));
    picoMs = Math.max(picoMs, atrasoMs);
    anterior = agora;
    if (atrasoMs <= 200 && agora - aviso < 1000) return;
    const atual = atividades();
    if (atrasoMs > 200) {
      const causa = operacao && operacao.ms >= atrasoMs / 2 ? operacao.nome : 'não-identificada';
      log('atraso', atrasoMs, [...rodava, ...atual, causa]);
    }
    if (agora - aviso < 1000) return;
    aviso = agora;
    rodava = atual;
    if (process.connected) process.send?.({ tipo: 'vivo', depurando: !!url(), ligacao: atual.includes('ligação'), trabalhando: !atual.includes('livre') && !atual.includes('abertura') }, () => {});
  }, 50).unref();
  return {
    log,
    parar() {
      clearInterval(timer);
      filhos.unsubscribe(observar);
      process.off('uncaughtExceptionMonitor', erro);
      process.off('exit', saida);
    },
    pronto(c: Casa, codigo: () => boolean) {
      atividades = () => {
        const lista = [c.emLigacao() && 'ligação', c.conversas.ocupada() && 'conversa', c.o.orquestra.rodando().length && 'bots',
          c.garimpo.andando && 'garimpo', c.meet.andando && 'reunião', codigo() && 'código'].filter(Boolean) as string[];
        return lista.length ? lista : ['livre'];
      };
      log('pronto');
    },
  };
}

export async function saude(casa: Casa, limiteMs = 4000) {
  let timer: NodeJS.Timeout | undefined;
  const limite = new Promise<null>(ok => { timer = setTimeout(() => ok(null), limiteMs); });
  const filas = await Promise.race([casa.store.filas(), limite]).catch(() => null).finally(() => clearTimeout(timer));
  const ia = capacidade.esperas().reduce((s, e) => s + e.quantidade, 0);
  const memoriaMB = Math.round(process.memoryUsage.rss() / 1024 ** 2);
  const ocupada = casa.ocupada() || !!(ia || filas?.ativas || filas?.conversas || filas?.codigo);
  const banco = !!filas;
  const diagnostico = [
    'DarkLune', 'Node ' + process.version, process.platform, banco ? 'banco OK' : 'banco indisponível',
    'atraso ' + atrasoMs + ' ms (pico ' + picoMs + ' ms)', memoriaMB + ' MB', 'quedas de filhos ' + quedas,
    'IA na fila ' + ia, ...(filas ? ['conversas na fila ' + filas.conversas, 'código na fila ' + filas.codigo, 'em execução ' + filas.ativas] : []),
  ].join(' · ');
  return { vivo: true, banco, atrasoMs, picoMs, memoriaMB, ocupada, ligacao: casa.emLigacao(), filas: { ...filas, ia }, diagnostico };
}

export function recuperacao(interrompidas: number, retomadas: number, codigo: number, trabalhos: number, garimpo: boolean) {
  const ligacao = process.env.NIGHT_QUEDA === 'ligacao';
  if (!interrompidas && !retomadas && !codigo && !trabalhos && !garimpo && !ligacao)
    return process.env.NIGHT_QUEDA === '1' ? 'O servidor voltou sozinho após uma queda.' : undefined;
  const parada = [garimpo && 'garimpo parado', ligacao && 'ligação interrompida'].filter(Boolean).join(' e ');
  return `O servidor voltou · respostas interrompidas ${interrompidas}, de volta à fila ${retomadas}, trabalhos retomados ${trabalhos}, tarefas de código ${codigo} para conferir${parada ? ' · ' + parada : ''}.`;
}
