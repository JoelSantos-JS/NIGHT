// A voz ligada direto na conta do ChatGPT, do jeito do Soaken: sem abrir o Codex e sem um modelo no meio só para
// repassar. Fala a mesma língua que VozAoVivo já usava com o Codex, então a ligação, a fila de falas e os freios são os
// mesmos. O que muda é o caminho: os recados vão e voltam pelo canal de dados da ligação, que é do navegador.

import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { VOZ_RESERVA, type ContaChatGpt } from './conta-chatgpt.ts';
import type { RpcCliente, RpcMensagem } from './voz-ao-vivo.ts';

export type EventoDoCanal = Record<string, unknown>;
const MAX_BYTES = 500;

/** Pedaços de até 500 bytes, sem quebrar letra: é o que o canal aceita. */
export function pedacos(texto: string, max = MAX_BYTES): string[] {
  const out: string[] = []; let atual = ''; let n = 0;
  for (const ch of texto) {
    const b = Buffer.byteLength(ch);
    if (n + b > max && atual) { out.push(atual); atual = ''; n = 0; }
    atual += ch; n += b;
  }
  if (atual) out.push(atual);
  return out;
}
const conteudo = (text: string) => [{ type: 'input_text', text }];
const recado = (texto: string, channel: 'commentary' | 'speakable'): EventoDoCanal[] => pedacos(texto).map((t) => ({ type: 'session.context.append', channel, content: conteudo(t) }));

/** O que o navegador pode contar da ligação. O resto do que passa no canal não vem para cá. */
export const DO_NAVEGADOR = ['delegation.created', 'turn.done', 'session.closed', 'error'];

export class VozDireta extends EventEmitter implements RpcCliente {
  readonly direta = true;
  private readonly thread = randomUUID();
  private regra = '';
  private viva = true;
  private readonly vistos = new Set<string>();
  /** A voz com que abriu de verdade (a conta pode recusar a do bot). */
  voz: string | null = null;

  constructor(private readonly conta: Pick<ContaChatGpt, 'abrirVoz'>) { super(); }

  preparar(regra: string): void { this.regra = regra; }
  iniciar(): void { /* não há processo para abrir */ }

  async pedir(method: string, params: object): Promise<Record<string, unknown>> {
    const p = params as { text?: string; voice?: string; transport?: { sdp?: string } };
    switch (method) {
      case 'config/read': return { config: { mcp_servers: {} } };
      case 'thread/start': return { thread: { id: this.thread } };
      case 'thread/realtime/start': {
        const r = await this.conta.abrirVoz(p.transport?.sdp ?? '', this.regra, p.voice ?? VOZ_RESERVA);
        this.voz = r.voz;
        setImmediate(() => this.notificar('thread/realtime/sdp', { sdp: r.sdp }));
        return {};
      }
      // As instruções da abertura às vezes são ignoradas; este canal é lido (o Soaken mediu isso).
      case 'thread/realtime/appendText': this.mandar(recado(`Isto é quem você é nesta conversa inteira. Leia em silêncio e não responda a este recado.\n${p.text ?? ''}`, 'commentary')); return {};
      case 'thread/realtime/appendSpeech': this.mandar(recado(`Fale agora, em voz alta, exatamente isto e nada mais: ${p.text ?? ''}`, 'speakable')); return {};
      default: return {};
    }
  }
  avisar(): void { /* nada a avisar */ }

  responder(id: number | string, result: object): void {
    const t = ((result as { contentItems?: { text?: string }[] }).contentItems ?? []).map((c) => c.text ?? '').join('\n').trim();
    const longa = t.startsWith('[resposta longa]');
    const texto = longa ? `Conte isto em voz alta agora, em no máximo três frases simples, só com o que está aqui, e diga que o resto está no painel:\n${t.replace('[resposta longa]', '').trim()}`
      : `Responda agora, em voz alta, só com isto, sem acrescentar nada: ${t}`;
    this.mandar(pedacos(texto).map((x) => ({ type: 'delegation.context.append', delegation_item_id: String(id), channel: 'speakable', content: conteudo(x) })));
  }
  responderErro(id: number | string, _code: number, message: string): void { this.responder(id, { contentItems: [{ text: message }] }); }

  private mandar(eventos: EventoDoCanal[]): void { if (this.viva) for (const e of eventos) this.emit('canal', e); }
  private notificar(method: string, params: object): void { if (this.viva) this.emit('notificacao', { method, params: { ...params, threadId: this.thread } } satisfies RpcMensagem); }

  /** Chegou pelo canal de dados do navegador. */
  doNavegador(e: EventoDoCanal): void {
    if (e.type === 'delegation.created') {
      const item = e.item as { id?: unknown; content?: { text?: unknown }[] } | undefined;
      if (typeof item?.id !== 'string' || this.vistos.has(item.id)) return;
      this.vistos.add(item.id);
      const pedido = typeof item.content?.[0]?.text === 'string' ? item.content[0].text.slice(0, 4000) : '';
      this.emit('pedido', { id: item.id, method: 'item/tool/call', params: { threadId: this.thread, namespace: 'night', tool: 'pedir_ao_night', arguments: { pedido } } } satisfies RpcMensagem);
    } else if (e.type === 'turn.done') {
      const t = e.turn as { id?: unknown; role?: unknown; transcript?: unknown } | undefined;
      if (typeof t?.transcript !== 'string' || (t.role !== 'user' && t.role !== 'assistant')) return;
      if (typeof t.id === 'string') { if (this.vistos.has(t.id)) return; this.vistos.add(t.id); }
      this.notificar('thread/realtime/transcript/done', { role: t.role, text: t.transcript.slice(0, 4000) });
    } else if (e.type === 'session.closed') this.notificar('thread/realtime/closed', {});
    else if (e.type === 'error') console.error(`[voz] aviso do ChatGPT: ${String((e.error as { code?: unknown } | undefined)?.code ?? 'sem código').slice(0, 80)}`);
  }

  parar(): void { this.viva = false; this.removeAllListeners(); }
}
