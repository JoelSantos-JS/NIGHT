import { appendFileSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ehRitmo, type Ritmo } from './voz-bots.ts';

/** Só códigos conhecidos no log. Nunca escreva nele o erro, a sessão ou a transcrição. */
export function registroVoz(pasta?: string) {
  const arquivo = pasta && join(pasta, 'ligacao.log');
  const escolha = pasta && join(pasta, 'ritmo.txt');
  const volta = pasta && join(pasta, 'retomada.json');
  // Até o painel confirmar o novo id, a resposta da abertura pode ter se perdido.
  let ultima: { id: string; anterior: string; ate: number } | undefined;
  try { if (volta) ultima = JSON.parse(readFileSync(volta, 'utf8')); } catch { /* sem retomada */ }
  function autorizar(id: string, anterior = '') {
    if (ultima?.id === id && ultima.anterior === anterior && ultima.ate > Date.now() + 150_000) return;
    ultima = { id, anterior, ate: Date.now() + 180_000 };
    try { if (volta) writeFileSync(volta, id ? JSON.stringify(ultima) : '{}', { mode: 0o600 }); }
    catch { /* sem disco a autorização só vale neste processo */ }
  }
  function permite(id: unknown): boolean {
    return typeof id === 'string' && !!id && !!ultima && ultima.ate > Date.now() && (ultima.id === id || ultima.anterior === id);
  }
  let ritmo: Ritmo | undefined;
  try {
    const r = escolha && readFileSync(escolha, 'utf8');
    if (ehRitmo(r)) ritmo = r;
  } catch { /* primeira ligação */ }
  function salvar(r: Ritmo) {
    ritmo = r;
    try { if (escolha) writeFileSync(escolha, r); } catch { /* vale nesta execução */ }
  }
  function anotar(evento: string, motivo: string) {
    if (!arquivo) return;
    try {
      if ((statSync(arquivo, { throwIfNoEntry: false })?.size ?? 0) >= 64 * 1024) renameSync(arquivo, arquivo + '.1');
      appendFileSync(arquivo, new Date().toISOString() + ' ' + evento + ' ' + motivo + '\n');
    } catch { /* o registro não derruba a voz */ }
  }
  let timer: NodeJS.Timeout | undefined, queda = '';
  function abrir(retomou: boolean) {
    anotar('abertura', retomou ? 'retomada' : 'painel');
    let anterior = performance.now();
    timer = setInterval(() => {
      const agora = performance.now(), atraso = Math.round(agora - anterior - 500);
      anterior = agora;
      if (atraso > 1000) anotar('atraso', atraso + 'ms');
    }, 500).unref();
  }
  function informar(motivo: unknown) {
    if (!timer) return;
    if (motivo === 'voltou' && queda) { anotar('volta', queda); queda = ''; }
    if (!queda && typeof motivo === 'string' && ['failed', 'disconnected', 'canal', 'eventos', 'servidor'].includes(motivo)) {
      queda = motivo;
      anotar('queda', queda);
    }
  }
  function fechar(erro: boolean | 'limite') {
    if (erro === 'limite') anotar('fim', 'limite');
    else if (timer) anotar('fim', erro ? 'falha' : queda || 'encerrada');
    clearInterval(timer);
    timer = undefined;
    queda = '';
  }
  return { abrir, fechar, informar, salvar, autorizar, permite, get ritmo() { return ritmo; } };
}
