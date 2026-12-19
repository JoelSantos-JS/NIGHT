// Transcrição de vídeos (fase 7, primeiro passo: só legendas). Um link vira texto com tempo, resumo em português e
// entra na base que o Joel e os bots consultam. Uma de cada vez; cada etapa grava um arquivo e é pulada na retomada.
// Sem legenda, fica em espera: o áudio e a leitura da tela são os próximos passos da fase 7.

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Executar } from '../bots/runner.ts';
import { lerLink } from './fonte.ts';
import { escolherLegenda, lerLegenda, mmss, paragrafos, textoComTempo, type Trecho } from './legendas.ts';
import { lerResumo, promptDoResumo, type Resumidor, type Resumo } from './resumo.ts';
import type { Transcricao, TranscricaoStore } from './store.ts';
import { baixarLegenda, FalhaDoYtDlp, metadados, type Metadados } from './ytdlp.ts';

export interface TranscricaoOptions {
  store: TranscricaoStore;
  /** NIGHT_DATA/transcricoes: uma pasta por transcrição, apagada quando ela fica pronta. */
  pasta: string;
  executar: Executar;
  resumidor: Resumidor | null;
  /** Limite de duração (padrão 90 min). */
  maxSegundos?: number;
}

/** O que o coordenador, a voz e o MCP usam. */
export interface TranscricoesLike {
  pedir(texto: string): Promise<{ texto: string; depois?: Promise<string> }>;
  status(numero: number): Promise<string>;
  cancelar(numero: number): Promise<string>;
  buscar(texto: string, limite?: number): Promise<string>;
  texto(numero: number, deS?: number, ateS?: number): Promise<string>;
}

const corta = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 3)}...` : s);
const minutos = (s: number | null) => (s ? `${Math.round(s / 60)} min` : 'duração desconhecida');

export class TranscricaoServico implements TranscricoesLike {
  private fila: Promise<unknown> = Promise.resolve();
  private readonly controles = new Map<string, AbortController>();

  constructor(private readonly o: TranscricaoOptions) {}

  async pedir(texto: string): Promise<{ texto: string; depois?: Promise<string> }> {
    const bruto = texto.match(/https?:\/\/[^\s<>"']+/i)?.[0]?.replace(/[.,;)\]]+$/, '');
    const link = bruto ? lerLink(bruto) : null;
    if (!link) return { texto: 'Mande o link de um vídeo do YouTube, X, Instagram ou TikTok (um vídeo só, sem lista).' };
    const velha = await this.o.store.porExterno(link.fonte, link.externalId);
    if (velha?.estado === 'pronta') return { texto: `A transcrição ${velha.numero} já existe: "${velha.titulo}". ${corta(velha.resumoPt, 400)}` };
    if (velha?.estado === 'trabalhando' && this.controles.has(velha.id)) return { texto: `A transcrição ${velha.numero} desse vídeo já está em andamento.` };
    const t = await this.o.store.iniciar({ fonte: link.fonte, externalId: link.externalId, url: link.url });
    const controle = new AbortController();
    this.controles.set(t.id, controle);
    const antes = this.fila;
    const depois = antes.catch(() => {}).then(() => this.rodar(t, controle.signal)).finally(() => this.controles.delete(t.id));
    this.fila = depois.catch(() => {});
    const esperando = this.controles.size > 1 ? ' Vai depois da que está rodando.' : '';
    return { texto: `Comecei a transcrição ${t.numero} (${link.fonte}). Te aviso com o resumo.${esperando}`, depois };
  }

  private async rodar(t: Transcricao, sinal: AbortSignal): Promise<string> {
    const pasta = path.join(this.o.pasta, String(t.numero));
    mkdirSync(pasta, { recursive: true });
    const arq = (n: string) => path.join(pasta, n);
    try {
      if (sinal.aborted) throw new FalhaDoYtDlp('outro', 'cancelada');
      // 1) Metadados
      let meta: Metadados;
      if (existsSync(arq('meta.json'))) meta = JSON.parse(readFileSync(arq('meta.json'), 'utf8')) as Metadados;
      else {
        meta = await metadados(this.o.executar, t.url!, pasta, sinal);
        writeFileSync(arq('meta.json'), JSON.stringify({ title: meta.title, uploader: meta.uploader ?? meta.channel ?? null, duration: meta.duration ?? null, language: meta.language ?? null, subtitles: meta.subtitles ?? {}, automatic_captions: meta.automatic_captions ?? {} }));
      }
      const max = this.o.maxSegundos ?? 90 * 60;
      if ((meta.duration ?? 0) > max) {
        await this.o.store.estado(t.id, 'falhou', `vídeo de ${minutos(meta.duration ?? null)}; o limite é ${minutos(max)}`);
        return `A transcrição ${t.numero} não rodou: o vídeo tem ${minutos(meta.duration ?? null)} e o limite é ${minutos(max)}.`;
      }
      // 2) Legenda
      const escolha = escolherLegenda(meta);
      if (!escolha) {
        await this.o.store.estado(t.id, 'espera', 'sem legenda: precisa do áudio (próximo passo da fase 7)');
        return `A transcrição ${t.numero} ficou em espera: "${meta.title ?? 'vídeo'}" não tem legenda, e transcrever o áudio ainda não está ligado.`;
      }
      let legenda = readdirSync(pasta).find((f) => /^legenda\..+\.(vtt|srt)$/i.test(f));
      if (!legenda) legenda = path.basename(await baixarLegenda(this.o.executar, t.url!, escolha, pasta, sinal));
      // 3) Texto com tempo
      let trechos: Trecho[];
      if (existsSync(arq('trechos.json'))) trechos = JSON.parse(readFileSync(arq('trechos.json'), 'utf8')) as Trecho[];
      else {
        trechos = paragrafos(lerLegenda(readFileSync(arq(legenda), 'utf8')));
        writeFileSync(arq('trechos.json'), JSON.stringify(trechos));
      }
      if (!trechos.length) {
        await this.o.store.estado(t.id, 'falhou', 'legenda vazia');
        return `A transcrição ${t.numero} falhou: a legenda veio vazia.`;
      }
      if (sinal.aborted) throw new FalhaDoYtDlp('outro', 'cancelada');
      const texto = textoComTempo(trechos);
      // 4) Resumo (a transcrição vai como dado)
      let resumo: Resumo | null = null;
      if (existsSync(arq('resumo.json'))) resumo = JSON.parse(readFileSync(arq('resumo.json'), 'utf8')) as Resumo;
      else if (this.o.resumidor) {
        const prompt = promptDoResumo({ titulo: meta.title ?? '', autor: meta.uploader ?? null, idioma: escolha.idioma, texto });
        for (let tentativa = 0; tentativa < 2 && !resumo; tentativa++) {
          try { resumo = lerResumo(await this.o.resumidor.perguntar(prompt)); } catch { resumo = null; }
        }
        if (resumo) writeFileSync(arq('resumo.json'), JSON.stringify(resumo));
      }
      // 5) Salvar e apagar os arquivos temporários
      const salva = await this.o.store.salvar(t.id, {
        titulo: meta.title ?? '', autor: meta.uploader ?? null, duracaoS: meta.duration ? Math.round(meta.duration) : null, idioma: escolha.idioma,
        origemTexto: escolha.auto ? 'legenda-auto' : 'legenda', texto, resumoPt: resumo?.resumo ?? '', pontos: resumo?.pontos ?? [],
        tags: resumo?.tags ?? [], uso: resumo?.uso ?? '',
      }, trechos);
      rmSync(pasta, { recursive: true, force: true });
      return mensagemDePronta(salva);
    } catch (err) {
      if (sinal.aborted) {
        await this.o.store.estado(t.id, 'cancelada', 'cancelada pelo Joel');
        return `A transcrição ${t.numero} foi cancelada.`;
      }
      const f = err instanceof FalhaDoYtDlp ? err : new FalhaDoYtDlp('outro', (err as Error).message);
      await this.o.store.estado(t.id, f.tipo === 'login' ? 'espera' : 'falhou', f.message);
      return `A transcrição ${t.numero} ${f.tipo === 'login' ? 'ficou em espera' : 'falhou'}: ${f.message}`;
    }
  }

  async status(numero: number): Promise<string> {
    const t = await this.o.store.porNumero(numero);
    if (!t) return `Não existe a transcrição ${numero}.`;
    if (t.estado === 'pronta') return mensagemDePronta(t);
    const nome = { trabalhando: 'em andamento', espera: 'em espera', falhou: 'falhou', cancelada: 'cancelada', pronta: 'pronta' }[t.estado];
    return `A transcrição ${numero} está ${nome}${t.erro ? `: ${t.erro}` : ''}.`;
  }

  async cancelar(numero: number): Promise<string> {
    const t = await this.o.store.porNumero(numero);
    if (!t) return `Não existe a transcrição ${numero}.`;
    const c = this.controles.get(t.id);
    if (!c) return `A transcrição ${numero} não está rodando (está ${t.estado}).`;
    c.abort();
    return `Cancelei a transcrição ${numero}.`;
  }

  async buscar(texto: string, limite = 3): Promise<string> {
    const achados = await this.o.store.buscar(texto, limite);
    if (!achados.length) return `Nenhum vídeo da base fala de "${corta(texto, 80)}".`;
    return achados.map(({ transcricao: t, trechos }) => {
      const partes = trechos.map((p) => `[${mmss(p.inicio)}] ${corta(p.texto, 160)}`).join(' ');
      return `${t.numero}) "${t.titulo}"${t.url ? ` (${t.url})` : ''}: ${corta(t.resumoPt || t.texto, 300)}${partes ? ` Trechos: ${partes}` : ''}`;
    }).join('\n');
  }

  async texto(numero: number, deS = 0, ateS = 1e9): Promise<string> {
    const t = await this.o.store.porNumero(numero);
    if (!t || t.estado !== 'pronta') return `A transcrição ${numero} não está pronta.`;
    const ps = await this.o.store.trechos(t.id, deS, ateS);
    return ps.length ? textoComTempo(ps) : 'Nada falado nesse intervalo.';
  }
}

export function mensagemDePronta(t: Transcricao): string {
  const pontos = t.pontos.slice(0, 3).map((p) => `[${mmss(p.t)}] ${p.texto}`).join(' ');
  const fonte = t.origemTexto === 'legenda-auto' ? 'legenda automática' : 'legenda';
  return `Transcrição ${t.numero} pronta: "${t.titulo}" (${minutos(t.duracaoS)}, ${fonte}). ${t.resumoPt || 'Sem resumo (o modelo não respondeu); o texto está na base.'}${pontos ? ` Pontos: ${pontos}` : ''}${t.uso && t.uso.toLowerCase() !== 'nada' ? ` Para o NIGHT: ${t.uso}` : ''}`.replace(/\s+/g, ' ').trim();
}
