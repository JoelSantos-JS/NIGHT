import { randomUUID } from 'node:crypto';
import { redactKeyLike } from '../agents/research.ts';
import type { RpcCliente, RpcMensagem } from '../app/voz-ao-vivo.ts';
import type { AvisoDeAjuda } from './orquestra.ts';
import { ehPapel } from './papeis.ts';

// Campos de ThreadItem e CollabAgentState do app-server v2 que interessam ao cartão.
interface Item {
  id?: string; type: string; startedAtMs?: number; completedAtMs?: number;
  tool?: string; senderThreadId?: string; receiverThreadIds?: string[]; prompt?: string;
  agentsStates?: Record<string, { status: string; message?: string }>; status?: string;
  agentThreadId?: string; agentPath?: string; kind?: string;
  text?: string; phase?: string; action?: { url?: string }; query?: string; changes?: { path: string }[];
}
interface Filho {
  aviso: AvisoDeAjuda & { desde: string };
  vistos: Set<string>;
  resposta?: string;
  turno?: string;
  /** Turnos já encerrados: um aviso atrasado deles não mexe no novo. */
  antigos: Set<string>;
  consulta?: NodeJS.Timeout;
}
interface TurnoFilho {
  id: string; rootTurnId?: string; status: string; error?: { message?: string };
  items?: Item[]; startedAt?: number; completedAt?: number;
}
interface Fio {
  id: string; parentThreadId?: string; agentNickname?: string; agentRole?: string;
  source?: { subAgent?: { thread_spawn?: { parent_thread_id: string; agent_nickname?: string; agent_role?: string } } };
}

function hora(ms?: number, desde?: string) {
  const instante = ms && Number.isFinite(new Date(ms).getTime()) ? ms : Date.now();
  // Turn.completedAt vem em segundos inteiros e o início de um item em milissegundos.
  return new Date(desde ? Math.max(Date.parse(desde), instante) : instante).toISOString();
}

const MAIS_TRABALHO = new Set(['sendInput', 'followupTask', 'resumeAgent']);

/** Só o pai, no turno atual, pode incluir um fio. Um wait pode listar filhos de pedidos anteriores. */
export class AjudantesCodex {
  private readonly filhos = new Map<string, Filho>();
  private readonly nomes = new Map<string, { apelido: string; papel?: string }>();
  private readonly pedidos = new Map<string, { texto: string; inicio: number }>();

  constructor(private readonly rpc: RpcCliente, private readonly pai: string, private readonly turnoPai: string, private readonly bot: string,
    private readonly avisar: (a: AvisoDeAjuda) => void, private readonly token?: string) {}

  private limpar(texto?: string | null) {
    if (typeof texto !== 'string') return '';
    return redactKeyLike(this.token ? texto.replaceAll(this.token, '[oculto]') : texto).trim();
  }

  private publicar(a: AvisoDeAjuda) {
    try { this.avisar({ ...a }); } catch { /* O cartão não interfere na execução. */ }
  }

  private abrir(id: string, pedido: string, inicio?: number, caminho?: string) {
    if (!id || id === this.pai || typeof id !== 'string') return;
    const antes = this.filhos.get(id);
    const objetivo = pedido || antes?.aviso.objetivo || '';
    const dados = this.nomes.get(id);
    const titulo = dados?.apelido || this.limpar(caminho).split('/').at(-1)?.replaceAll('_', ' ')
      || objetivo.split(/\r?\n|[.!?]\s/)[0] || antes?.aviso.nomeNativo || 'Codex';
    const nomeNativo = titulo.length > 60 ? titulo.slice(0, 57).trimEnd() + '…' : titulo;
    const papel = ehPapel(dados?.papel) ? dados.papel : undefined;
    if (antes) {
      const a = antes.aviso;
      if (a.nomeNativo !== nomeNativo || a.objetivo !== objetivo || a.papel !== papel) {
        Object.assign(a, { nomeNativo, objetivo, papel });
        this.publicar(a);
      }
      return antes;
    }
    const aviso = { id: 'codex-' + randomUUID(), de: this.bot, para: 'codex', nomeNativo, objetivo, papel, desde: hora(inicio) };
    const filho: Filho = { aviso, vistos: new Set(), antigos: new Set() };
    this.filhos.set(id, filho);
    this.consultar(id, filho);
    this.publicar(aviso);
    return filho;
  }

  /** O pai pediu mais ao mesmo ajudante: a ficha volta a trabalhar e a resposta nova substitui a anterior. */
  private reabrir(threadId: string, f: Filho, turno?: string) {
    if (!f.aviso.fim) return;
    if (f.turno) f.antigos.add(f.turno);
    f.turno = turno;
    f.resposta = undefined;
    delete f.aviso.fim;
    clearTimeout(f.consulta);
    this.consultar(threadId, f);
    this.publicar(f.aviso);
  }

  // Se o servidor só notificar o pai, leia o último turno do filho, sem retomar nem alterar o fio.
  // A primeira ferramenta ao vivo dispensa novas leituras. Nenhuma delas segura a resposta do pai.
  private consultar(threadId: string, f: Filho) {
    f.consulta = setTimeout(async () => {
      try {
        const r = await this.rpc.pedir('thread/turns/list', { threadId, limit: 1, itemsView: 'full' }, 2000);
        if (!f.consulta || f.aviso.fim) return;
        const turno: TurnoFilho | undefined = Array.isArray(r.data) ? r.data[0] : undefined;
        // Um filho pode ter herdado o histórico do pai antes de começar a própria vez.
        if (turno?.id && !f.antigos.has(turno.id) && turno.id !== this.turnoPai && (turno.rootTurnId === this.turnoPai ||
          (!turno.rootTurnId && turno.startedAt && turno.startedAt >= Math.floor(Date.parse(f.aviso.desde) / 1000)))) {
          this.lerTurno(f, turno);
        }
      } catch { /* O estado e a entrega ainda podem vir no wait do pai. */ }
      if (f.consulta && !f.aviso.fim) this.consultar(threadId, f);
    }, 3000).unref();
  }

  private lerTurno(f: Filho, turno: TurnoFilho) {
    if (f.turno && f.turno !== turno.id) return;
    f.turno = turno.id;
    if (Array.isArray(turno.items)) for (const i of turno.items) if (i?.type) this.item(f, i, true);
    if (turno.status !== 'inProgress') {
      this.finalizar(f, turno.status === 'completed', turno.error?.message, turno.completedAt && turno.completedAt * 1000);
    }
  }

  private finalizar(f: Filho, feito: boolean, mensagem?: string, em?: number) {
    const a = f.aviso;
    const texto = this.limpar(mensagem) || (feito ? f.resposta : '') || '';
    // Fechar um fio já concluído não desfaz a entrega. O wait pode trazer a resposta que faltava.
    if (a.fim && (a.fim.texto || !texto || (a.fim.status === 'pronto' && !feito))) return;
    clearTimeout(f.consulta);
    a.fim = { status: feito ? 'pronto' : 'bloqueado', texto, em: a.fim?.em ?? hora(em, a.desde) };
    this.publicar(a);
  }

  doPai(m: RpcMensagem) {
    if (m.method !== 'item/started' && m.method !== 'item/completed') return;
    const i = m.params?.item as Item | undefined;
    const inicio = i?.startedAtMs ?? (m.params?.startedAtMs as number | undefined);
    const fim = i?.completedAtMs ?? (m.params?.completedAtMs as number | undefined);
    if (i?.type === 'subAgentActivity' && i.agentThreadId) {
      if (i.kind === 'started') this.abrir(i.agentThreadId, '', inicio, i.agentPath);
      const f = this.filhos.get(i.agentThreadId);
      if (f && (i.kind === 'completed' || i.kind === 'interrupted')) this.finalizar(f, i.kind === 'completed', undefined, fim);
      return;
    }
    if (i?.type !== 'collabAgentToolCall' || (i.senderThreadId && i.senderThreadId !== this.pai)) return;
    if (MAIS_TRABALHO.has(i.tool ?? '')) {
      // Só no começo da chamada: no fim dela o ajudante pode até já ter respondido.
      if (m.method === 'item/started') for (const id of i.receiverThreadIds ?? []) {
        const f = this.filhos.get(id);
        if (f) this.reabrir(id, f);
      }
      return;
    }
    const criar = i.tool === 'spawnAgent';
    const antes = criar && i.id ? this.pedidos.get(i.id) : undefined;
    const pedido = criar ? this.limpar(i.prompt).slice(0, 300) || antes?.texto || '' : '';
    const desde = inicio ?? antes?.inicio ?? Date.now();
    if (criar && i.id) this.pedidos.set(i.id, { texto: pedido, inicio: desde });
    const destinos = Array.isArray(i.receiverThreadIds) ? i.receiverThreadIds : [];
    const ids = new Set(criar && destinos.length ? destinos : [...destinos, ...Object.keys(i.agentsStates ?? {})]);
    for (const id of ids) {
      const f = criar ? this.abrir(id, pedido, desde) : this.filhos.get(id);
      if (!f) continue;
      const estado = i.agentsStates?.[id];
      if (estado?.status === 'completed') this.finalizar(f, true, estado.message, fim);
      else if (['errored', 'interrupted', 'shutdown', 'notFound'].includes(estado?.status ?? '') ||
        (criar && (i.status === 'failed' || i.status === 'interrupted')) ||
        (i.status === 'completed' && (i.tool === 'closeAgent' || i.tool === 'interruptAgent'))) {
        this.finalizar(f, false, estado?.message, fim);
      }
    }
  }

  private item(f: Filho, i: Item, completo: boolean) {
    if (i.type === 'agentMessage') {
      if (completo && (!i.phase || i.phase === 'final_answer') && i.text) f.resposta = this.limpar(i.text);
      return;
    }
    if (i.id && f.vistos.has(i.id)) return;
    const passo = (ferramenta: string) => this.publicar({ ...f.aviso, ferramenta });
    if (i.type === 'webSearch') passo('web_search: ' + this.limpar(i.action?.url || i.query));
    else if (i.type === 'commandExecution') passo('comando');
    else if (i.type === 'fileChange' && Array.isArray(i.changes) && i.changes.length) {
      for (const c of i.changes) passo('arquivo: ' + this.limpar(c?.path));
    } else return;
    if (i.id) f.vistos.add(i.id);
  }

  doFilho(m: RpcMensagem) {
    const p = m.params;
    if (!p) return;
    if (m.method === 'thread/started') {
      // Pode chegar antes do resultado de spawnAgent. Guarde só a identificação até o pai confirmar.
      const t = p.thread as Fio | undefined;
      const origem = t?.source?.subAgent?.thread_spawn;
      if (!t?.id || (t.parentThreadId ?? origem?.parent_thread_id) !== this.pai) return;
      this.nomes.set(t.id, { apelido: this.limpar(t.agentNickname ?? origem?.agent_nickname), papel: t.agentRole ?? origem?.agent_role });
      if (this.filhos.has(t.id)) this.abrir(t.id, '');
      return;
    }
    const f = this.filhos.get(p.threadId as string);
    if (!f) return;
    if (!['turn/started', 'turn/completed', 'thread/closed', 'error', 'item/started', 'item/completed'].includes(m.method ?? '')) return;
    const turno = p.turn as TurnoFilho | undefined;
    const id = turno?.id ?? p.turnId;
    if (typeof id === 'string') {
      if (f.antigos.has(id)) return;
      if (m.method === 'turn/started' && f.aviso.fim && f.turno && id !== f.turno) this.reabrir(p.threadId as string, f, id);
      f.turno ??= id;
      if (id !== f.turno) return;
    }
    if (f.aviso.fim) {
      const i = p.item as Item | undefined;
      if (f.aviso.fim.status === 'pronto' && !f.aviso.fim.texto && m.method === 'item/completed' && i?.type === 'agentMessage') {
        this.item(f, i, true);
        if (f.resposta) this.finalizar(f, true);
      }
      return;
    }
    if (m.method === 'turn/completed' && turno) {
      this.lerTurno(f, turno);
    } else if (m.method === 'thread/closed' || (m.method === 'error' && !p.willRetry)) {
      this.finalizar(f, false, (p.error as { message?: string })?.message);
    } else if ((m.method === 'item/started' || m.method === 'item/completed') && p.item) {
      clearTimeout(f.consulta);
      f.consulta = undefined;
      this.item(f, p.item as Item, m.method === 'item/completed');
    }
  }

  encerrar() {
    for (const f of this.filhos.values()) if (!f.aviso.fim) this.finalizar(f, false);
    this.filhos.clear();
    this.nomes.clear();
    this.pedidos.clear();
  }
}
