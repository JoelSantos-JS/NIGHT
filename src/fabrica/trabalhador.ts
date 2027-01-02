// O trabalhador da fábrica: pega o primeiro da fila e leva até o vídeo pronto para conferir. Um por vez.
// Quem faz de verdade é o agente de vídeo; aqui se decide quando começar, o que perguntar e quando tentar de novo.
import type { Job } from '../core/types.ts';
import type { Elenco, PersonagemDoPedido } from './elenco.ts';
import { jaFeitos } from './variedade.ts';
import { type Etapa, type Fabrica, type Video } from './fila.ts';

export interface OficinaDeVideo {
  /** Registra o trabalho. A mesma chave devolve o mesmo trabalho. */
  criar(chave: string, params: Record<string, unknown>): Promise<Job>;
  ver(id: string): Promise<Job | null>;
  /** Roda até terminar, esperar ou passar do tempo de uma tentativa. */
  rodar(id: string): Promise<Job>;
  cancelar(id: string): Promise<unknown>;
  /** Roteiro guardado de um trabalho, para não escrever de novo. */
  roteiro(id: string): Promise<Record<string, unknown> | null>;
  /** O MP4 final; se o final foi barrado, a prévia com o motivo. */
  saida(id: string): Promise<{ arquivo: string; caminho: string; previa: boolean; duracao?: number } | null>;
  /** Uma frase curta na voz do personagem, em WAV. */
  amostra?(p: PersonagemDoPedido, idioma: 'pt' | 'en'): Promise<Buffer>;
}
export interface OpcoesDoTrabalhador {
  fabrica: Fabrica; oficina: OficinaDeVideo; elenco?: Elenco;
  /** O que os números do canal já mostraram, para o roteirista. */
  aprendido?: () => string;
  agora?: () => number;
  /** Alguma coisa pesada já usa o computador: ligação, turno da noite com o bot Vídeo. */
  ocupado?: () => boolean;
  avisar?: (v: Video, texto: string) => void;
}

const MIN = 60_000;
const DO_TEXTO: [RegExp, Etapa][] = [[/roteiriz/, 'roteiro'], [/imagens/, 'cenas'], [/narrando/, 'voz'], [/renderizando|revisando|parecer/, 'animacao']];
const PERGUNTAS: Record<string, string> = {
  voz: 'Falta a voz do DarkLune neste computador. Instale como explica services/speech/README.md e toque em Tentar de novo.',
  flow: 'Faltam imagens das cenas. Salve as imagens na pasta do vídeo e toque em Tentar de novo.',
  gerador: 'Falta uma conta do Codex ou do Claude para escrever o roteiro. Entre em Ajustes, Contas.',
};

export function pedidoDoVideo(v: Video, anterior?: Record<string, unknown> | null, extra: { elenco?: PersonagemDoPedido[]; notas?: string[] } = {}): Record<string, unknown> {
  const falado = anterior && Array.isArray(anterior.cenas)
    ? (anterior.cenas as { narracao?: unknown; falas?: { de: string; texto: string }[] }[]).map((c) => c.falas?.map((f) => `${f.de}: ${f.texto}`).join('\n') ?? String(c.narracao ?? '')).join('\n') : '';
  const tema = [
    v.titulo, v.ideia,
    v.pedido ? `Esta é uma nova versão. Mude só o que o dono pediu: ${v.pedido}` : '',
    v.pedido && falado ? `Roteiro da versão anterior:\n${falado.slice(0, 6000)}` : '',
    ...(extra.notas ?? []),
  ].filter(Boolean).join('\n\n');
  return {
    ...(extra.elenco?.length && v.modelo === 'conversa-2d' ? { elenco: extra.elenco } : {}),
    topic: tema,
    brief: {
      idioma: v.idioma === 'en' ? 'en' : 'pt-BR', formato: v.formato === 'deitado' ? 'horizontal' : 'vertical',
      plataforma: v.formato === 'deitado' ? 'youtube' : 'shorts', duracaoAlvoSeg: v.segundos, estilo: v.modelo,
      ...(v.canal ? { publico: `Quem acompanha o canal ${v.canal}` } : {}),
    },
  };
}

/** Quem falou, onde, e a última frase. */
export function resumoDoRoteiro(m: Record<string, unknown> | null) {
  const cenas = (Array.isArray(m?.cenas) ? m.cenas : []) as { narracao?: unknown; cenario?: unknown; falas?: { de: string; texto: string }[] }[];
  if (!cenas.length) return null;
  const fim = cenas.at(-1)!;
  return {
    quem: [...new Set(cenas.flatMap((c) => c.falas?.map((f) => f.de) ?? []))],
    onde: cenas.flatMap((c) => (typeof c.cenario === 'string' && c.cenario ? [c.cenario] : [])),
    final: (fim.falas?.at(-1)?.texto ?? String(fim.narracao ?? '')).slice(0, 220),
  };
}

export class Trabalhador {
  private atual: { id: string; trabalho: string; sinal: { pausado: boolean } } | null = null;
  private rodando: Promise<void> | null = null;
  private esperarAte = 0;
  private timer?: NodeJS.Timeout;
  private fechado = false;
  private readonly agora: () => number;

  constructor(private readonly o: OpcoesDoTrabalhador) { this.agora = o.agora ?? Date.now; }

  iniciar(ms = 4000) {
    this.o.fabrica.retomarDepoisDeAbrir();
    this.timer = setInterval(() => this.tick(), ms);
    this.timer.unref();
    this.tick();
  }

  /** Devolve a execução que começou, ou a que já estava em andamento. */
  tick(): Promise<void> | null {
    const f = this.o.fabrica;
    if (this.atual && !this.atual.sinal.pausado) {
      // Pausou ou arquivou na tela: o agente para no fim da etapa.
      const v = f.ver().videos.find((x) => x.id === this.atual!.id);
      if (v?.estado !== 'fazendo') {
        this.atual.sinal.pausado = true;
        void this.o.oficina.cancelar(this.atual.trabalho).catch(() => undefined);
      }
    }
    if (this.rodando || this.fechado || !f.ligada || this.agora() < this.esperarAte || this.o.ocupado?.()) return this.rodando;
    const v = f.proximo();
    if (!v) return null;
    this.rodando = this.fazer(v)
      .catch((e) => { f.falhar(v.id, e instanceof Error ? e.message : String(e)); })
      .finally(() => { this.atual = null; this.rodando = null; });
    return this.rodando;
  }

  /** O agente conta onde está; a fila mostra. */
  andou(trabalho: string, mensagem: string) {
    if (this.atual?.trabalho !== trabalho || this.atual.sinal.pausado) return;
    const etapa = DO_TEXTO.find(([r]) => r.test(mensagem))?.[1];
    if (etapa) this.o.fabrica.avancar(this.atual.id, etapa);
  }

  async parar() { this.fechado = true; clearInterval(this.timer); }

  private async preparar(v: Video): Promise<Job> {
    const { oficina } = this.o;
    const anterior = v.trabalho ? await oficina.ver(v.trabalho) : null;
    // Espera, queda e tempo esgotado continuam no mesmo trabalho: o que ficou pronto não é refeito.
    if (anterior && !['failed', 'cancelled', 'succeeded'].includes(anterior.status)) return anterior;
    if (anterior?.status === 'succeeded') return anterior;
    const chave = `fabrica:${v.id}:${v.versoes.length}:${anterior ? anterior.id : 'novo'}`;
    const roteiro = anterior ? await oficina.roteiro(anterior.id) : null;
    const passada = !anterior && v.versoes.length ? await oficina.roteiro(v.versoes.at(-1)!.trabalho) : null;
    return oficina.criar(chave, { ...pedidoDoVideo(v, passada, { elenco: this.elencoDe(v, passada), notas: [jaFeitos(v, this.o.fabrica.todos()), this.o.aprendido?.() ?? ''] }), ...(roteiro ? { roteiroDe: anterior!.id } : {}) });
  }

  /** Versão nova mantém as mesmas pessoas da anterior, com a ficha que elas tinham. */
  private elencoDe(v: Video, passada: Record<string, unknown> | null): PersonagemDoPedido[] | undefined {
    const atual = this.o.elenco?.paraVideo(v);
    const antes = passada && Array.isArray(passada.personagens) ? passada.personagens as PersonagemDoPedido[] : null;
    if (!antes?.length) return atual;
    const jeitos = new Map(this.o.elenco?.ver().personagens.map((p) => [p.id, p.jeito]));
    return antes.map((p) => ({ ...p, jeito: jeitos.get(p.id) ?? '' }));
  }

  private async fazer(v: Video): Promise<void> {
    const { fabrica: f, oficina } = this.o;
    const job = await this.preparar(v);
    if (f.ver().videos.find((x) => x.id === v.id)?.estado !== 'fila') return;
    f.comecar(v.id, job.id);
    const sinal = { pausado: false };
    this.atual = { id: v.id, trabalho: job.id, sinal };
    let fim = job.status === 'succeeded' ? job : await oficina.rodar(job.id);
    // Passou dos 30 minutos de uma tentativa, mas o agente segue vivo: acompanha até o fim.
    for (let i = 0; i < 5 && fim.status === 'retryable' && /tempo esgotado/.test(fim.error ?? '') && !sinal.pausado && !this.fechado; i++) fim = await oficina.rodar(job.id);
    if (sinal.pausado || this.fechado) return;
    if (fim.status === 'succeeded') {
      const s = await oficina.saida(job.id);
      if (!s) { f.falhar(v.id, 'O trabalho terminou sem o arquivo de vídeo.'); return; }
      const resumo = resumoDoRoteiro(await oficina.roteiro(job.id));
      f.concluir(v.id, s.arquivo, s.previa ? 'O vídeo ficou só na prévia: a revisão automática barrou o final. Confira e diga o que mudar.' : undefined, { ...(s.duracao ? { duracao: s.duracao } : {}), ...(resumo ? { resumo } : {}) });
      if (resumo) this.o.elenco?.usou(resumo.quem, v.id);
      this.o.avisar?.(f.um(v.id), 'O vídeo está pronto para você conferir.');
      return;
    }
    if (fim.status === 'waiting') {
      if (fim.waitingFor === 'conta') {
        this.esperarAte = this.agora() + 10 * MIN;
        f.devolver(v.id, 'As contas de IA estão no limite. Continua sozinho quando uma voltar.');
        return;
      }
      const texto = PERGUNTAS[fim.waitingFor ?? ''] ?? `Este vídeo espera: ${fim.waitingFor ?? 'algo de fora'}.`;
      f.perguntar(v.id, texto);
      this.o.avisar?.(f.um(v.id), texto);
      return;
    }
    if (!f.falhar(v.id, fim.error ?? 'O vídeo parou sem dizer o motivo.')) this.o.avisar?.(f.um(v.id), 'Um vídeo da fábrica não deu certo.');
  }
}
