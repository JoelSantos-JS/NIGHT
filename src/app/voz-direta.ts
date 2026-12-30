// A voz ligada direto na conta do ChatGPT, do jeito do Soaken: sem abrir o Codex e sem um modelo no meio só para
// repassar. Fala a mesma língua que VozAoVivo já usava com o Codex, então a ligação, a fila de falas e os freios são os
// mesmos. O que muda é o caminho: os recados vão e voltam pelo canal de dados da ligação, que é do navegador.

import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { recusouModelo, VOZ_RESERVA, type ContaChatGpt } from './conta-chatgpt.ts';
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
export const recado = (texto: string, channel: 'commentary' | 'speakable'): EventoDoCanal[] => pedacos(texto).map((t) => ({ type: 'session.context.append', channel, content: conteudo(t) }));

/** O que o navegador pode contar da ligação. O resto do que passa no canal não vem para cá. */
export const DO_NAVEGADOR = ['canal.aberto', 'som.iniciou', 'som.acabou', 'som.aguardando', 'delegation.created', 'turn.created', 'turn.done', 'session.closed', 'error'];

/** A voz nova marca risada e suspiro entre colchetes. Na transcrição vira palavra de gente. */
const SONS: Record<string, string> = { laugh: 'risos', laughs: 'risos', laughter: 'risos', chuckle: 'risos', chuckles: 'risos', giggle: 'risos', sigh: 'suspiro', sighs: 'suspiro' };
export const sonsDaFala = (t: string): string => t.replace(/<break\b[^>]*>/gi, '')
  .replace(/\s*\[([\p{L} ]{2,20})\]/gu, (_, s: string) => { const nome = SONS[s.trim().toLowerCase()]; return nome ? ` (${nome})` : ''; }).trim();

export class VozDireta extends EventEmitter implements RpcCliente {
  readonly direta = true;
  private readonly thread = randomUUID();
  private regra = '';
  private viva = true;
  private versaoDaConta?: number;
  private readonly vistos = new Set<string>();
  private marca = '';

  private legenda(texto: string): string {
    const junto = this.marca + texto;
    // A voz pode fechar a marca só no próximo trecho.
    this.marca = junto.match(/(?:\[[\p{L} ]{0,20}|<(?:break\b[^>]{0,80}|brea|bre|br|b)?)$/iu)?.[0] ?? '';
    return sonsDaFala(junto.slice(0, junto.length - this.marca.length));
  }
  /** A voz com que abriu de verdade (a conta pode recusar a do bot). */
  voz: string | null = null;
  /** O modelo que a conta aceitou. */
  modelo: string | null = null;

  constructor(private readonly conta: Pick<ContaChatGpt, 'abrirVoz'> & Partial<Pick<ContaChatGpt, 'recusouNaAbertura' | 'versaoDaConta'>>) { super(); }

  preparar(regra: string): void { this.regra = regra; }
  iniciar(): void { /* não há processo para abrir */ }

  async pedir(method: string, params: object): Promise<Record<string, unknown>> {
    const p = params as { text?: string; turnoPapo?: string; entregaId?: number; contar?: boolean; voice?: string; transport?: { sdp?: string } };
    switch (method) {
      case 'config/read': return { config: { mcp_servers: {} } };
      case 'thread/start': return { thread: { id: this.thread } };
      case 'thread/realtime/start': {
        this.versaoDaConta = this.conta.versaoDaConta;
        const r = await this.conta.abrirVoz(p.transport?.sdp ?? '', this.regra, p.voice ?? VOZ_RESERVA);
        this.voz = r.voz;
        this.modelo = r.modelo ?? null;
        setImmediate(() => this.notificar('thread/realtime/sdp', { sdp: r.sdp }));
        return {};
      }
      // As instruções da abertura às vezes são ignoradas; este canal é lido (o Soaken mediu isso).
      case 'thread/realtime/appendText': this.mandar(recado(`Isto é quem você é nesta conversa inteira. Leia em silêncio e não responda a este recado.\n${p.text ?? ''}`, 'commentary')); return {};
      case 'thread/realtime/commentary': this.mandar(recado(p.text ?? '', 'commentary')); return {};
      case 'thread/realtime/responder': {
        // O painel distingue uma resposta livre de uma leitura literal.
        this.mandar(recado(p.text ?? '', 'speakable').map(e => ({ ...e, livre: true })));
        return {};
      }
      case 'thread/realtime/appendSpeech': {
        const instrucao = p.contar
          ? 'Conte em uma frase o resultado e o que ainda falta, se houver. Dados: '
          : 'Fale agora, em voz alta, exatamente isto e nada mais: ';
        const partes = recado(instrucao + (p.text ?? ''), 'speakable');
        // Sinal local para o painel manter os pedaços de uma resposta juntos.
        this.mandar(partes.map((e, i) => ({
          ...e, ...(p.turnoPapo ? { turnoPapo: p.turnoPapo } : {}), ...(p.entregaId ? { entregaId: p.entregaId } : {}),
          ...(i + 1 < partes.length ? { continua: true } : {}),
        })));
        return {};
      }
      default: return {};
    }
  }
  avisar(): void { /* nada a avisar */ }

  responder(id: number | string, result: object): void {
    const t = ((result as { contentItems?: { text?: string }[] }).contentItems ?? []).map((c) => c.text ?? '').join('\n').trim();
    const calado = (result as { calado?: boolean }).calado === true;
    const longa = t.startsWith('[resposta longa]');
    const texto = calado ? t : longa ? `Conte o resultado em uma frase simples, só com o que está aqui:\n${t.replace('[resposta longa]', '').trim()}`
      : `Responda agora, em voz alta, só com isto, sem acrescentar nada: ${t}`;
    this.mandar(pedacos(texto).map((x) => ({ type: 'delegation.context.append', delegation_item_id: String(id), channel: calado ? 'commentary' : 'speakable', content: conteudo(x) })));
  }
  responderErro(id: number | string, _code: number, message: string): void { this.responder(id, { contentItems: [{ text: message }] }); }

  /** Refaz só o áudio perdido ou recusado, preservando a ligação e os outros canais. */
  async reabrir(sdp: string): Promise<string> {
    if (!this.viva || this.versaoDaConta !== this.conta.versaoDaConta) throw new Error('não há ligação aberta');
    const r = await this.conta.abrirVoz(sdp, this.regra, this.voz ?? VOZ_RESERVA);
    if (!this.viva || this.versaoDaConta !== this.conta.versaoDaConta) throw new Error('não há ligação aberta');
    this.modelo = r.modelo ?? null;
    this.voz = r.voz;
    await this.pedir('thread/realtime/appendText', { text: this.regra });
    return r.sdp;
  }

  /** O corte é local. Um recado extra pode tomar a vez de quem interrompeu. */
  cortar(): void { this.mandar([{ type: 'som.cortar' }]); }

  private mandar(eventos: EventoDoCanal[]): void { if (this.viva) for (const e of eventos) this.emit('canal', e); }
  private notificar(method: string, params: object): void { if (this.viva) this.emit('notificacao', { method, params: { ...params, threadId: this.thread } } satisfies RpcMensagem); }

  /** Chegou pelo canal de dados do navegador. */
  doNavegador(e: EventoDoCanal): void {
    if (e.type === 'delegation.created') {
      const item = e.item as { id?: unknown; turn_id?: unknown; user_bidi_turn_id?: unknown; tarefa?: unknown; comando?: unknown; soSilencio?: unknown; jaDisse?: unknown; content?: { text?: unknown }[] } | undefined;
      if (typeof item?.id !== 'string' || this.vistos.has(item.id)) return;
      this.vistos.add(item.id);
      const pedido = typeof item.content?.[0]?.text === 'string' ? item.content[0].text.slice(0, 4000) : '';
      this.emit('pedido', { id: item.id, method: 'item/tool/call', params: {
        threadId: this.thread, turnId: item.turn_id ?? item.user_bidi_turn_id ?? e.turn_id,
        turnoOriginal: item.user_bidi_turn_id, comando: item.comando, soSilencio: item.soSilencio === true, jaDisse: typeof item.jaDisse === 'string' ? item.jaDisse.slice(0, 600) : undefined,
        namespace: 'night', tool: 'pedir_ao_night', arguments: { pedido, ...(item.tarefa === true ? { tarefa: true } : {}) },
      } } satisfies RpcMensagem);
    } else if (e.type === 'turn.created' || e.type === 'turn.done') {
      const t = e.turn as { id?: unknown; role?: unknown; transcript?: unknown; papo?: boolean } | undefined;
      if (!t || (t.role !== 'user' && t.role !== 'assistant')) return;
      const terminou = e.type === 'turn.done';
      if (typeof t.id === 'string') {
        const chave = `${e.type}:${t.id}`;
        if (this.vistos.has(chave) || this.vistos.has(`turn.done:${t.id}`)) return;
        this.vistos.add(chave);
      }
      const papo = t.role === 'assistant' ? t.papo : undefined;
      this.notificar('thread/realtime/turn', { id: t.id, role: t.role, terminou, papo });
      if (terminou && (t.role === 'user' || typeof t.transcript === 'string')) {
        this.notificar('thread/realtime/transcript/done', { id: t.id, role: t.role, papo, text: typeof t.transcript === 'string' ? (t.role === 'assistant' ? this.legenda(t.transcript) : t.transcript).slice(0, 4000) : '' });
      }
    } else if (e.type === 'session.closed') this.notificar('thread/realtime/closed', {});
    else if (e.type === 'error' && e.antes === true && recusouModelo(String((e.error as { code?: unknown })?.code))) {
      if (!this.viva || this.versaoDaConta !== this.conta.versaoDaConta) return;
      this.conta.recusouNaAbertura?.(this.modelo);
    } else if (e.type === 'error') console.error(`[voz] aviso do ChatGPT: ${String((e.error as { code?: unknown } | undefined)?.code ?? 'sem código').slice(0, 80)}`);
  }

  parar(): void { this.viva = false; this.removeAllListeners(); }
}
