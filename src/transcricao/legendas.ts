// Legendas (fase 7): escolher a melhor legenda dos metadados do yt-dlp, ler VTT/SRT, tirar a repetição das legendas
// automáticas e juntar em parágrafos com [mm:ss].

export interface Trecho {
  inicio: number;
  fim: number;
  texto: string;
  /** 'fala' (padrão) ou 'tela' (o que o DarkLune viu no quadro). */
  tipo?: 'fala' | 'tela';
}

export interface Escolha {
  idioma: string;
  /** Legenda automática (gerada pela plataforma) ou feita por gente. */
  auto: boolean;
}

type Lista = Record<string, { ext?: string }[] | undefined>;

/**
 * Manual no idioma original; senão manual em português ou inglês; senão qualquer manual; senão a automática do idioma
 * original (o YouTube marca como "-orig"); senão automática em português ou inglês. null = sem legenda (precisa de áudio).
 */
export function escolherLegenda(meta: { language?: string | null; subtitles?: Lista | null; automatic_captions?: Lista | null }): Escolha | null {
  const manuais = Object.keys(meta.subtitles ?? {}).filter((l) => l !== 'live_chat' && (meta.subtitles![l]?.length ?? 0) > 0);
  const autos = Object.keys(meta.automatic_captions ?? {}).filter((l) => (meta.automatic_captions![l]?.length ?? 0) > 0);
  const original = meta.language?.toLowerCase() ?? null;
  const base = (l: string) => l.toLowerCase().split(/[-_]/)[0]!;
  const achar = (lista: string[], quer: (l: string) => boolean) => lista.find(quer) ?? null;
  const manual = (original && achar(manuais, (l) => base(l) === base(original)))
    ?? achar(manuais, (l) => base(l) === 'pt') ?? achar(manuais, (l) => base(l) === 'en') ?? manuais[0] ?? null;
  if (manual) return { idioma: manual, auto: false };
  // Vídeo dublado traz uma faixa -orig por idioma. Só vale a do idioma falado.
  const auto = (original && achar(autos, (l) => /-orig$/i.test(l) && base(l) === base(original)))
    ?? (original ? null : achar(autos, (l) => /-orig$/i.test(l)))
    ?? (original && achar(autos, (l) => l.toLowerCase() === original))
    ?? achar(autos, (l) => l === 'pt' || l === 'pt-BR') ?? achar(autos, (l) => l === 'en') ?? null;
  return auto ? { idioma: auto, auto: true } : null;
}

const tempo = (t: string): number => {
  const m = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/.exec(t.trim());
  if (!m) return NaN;
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]!.padEnd(3, '0')) / 1000;
};

const limparLinha = (l: string) => l
  .replace(/<\d{2}:\d{2}:\d{2}[.,]\d{3}>/g, '')
  .replace(/<\/?[a-z][^>]*>/gi, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"')
  .replace(/\s+/g, ' ').trim();

/** Lê VTT ou SRT. As legendas automáticas repetem a linha anterior em cada bloco: cada linha entra uma vez só. */
export function lerLegenda(texto: string): Trecho[] {
  const blocos = texto.replace(/\r/g, '').split(/\n{2,}/);
  const trechos: Trecho[] = [];
  const vistas: string[] = [];
  for (const bloco of blocos) {
    const linhas = bloco.split('\n');
    const i = linhas.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, b] = linhas[i]!.split('-->');
    const inicio = tempo(a!);
    const fim = tempo(b!.trim().split(/\s+/)[0]!);
    if (!Number.isFinite(inicio) || !Number.isFinite(fim)) continue;
    const novas: string[] = [];
    for (const bruta of linhas.slice(i + 1)) {
      const l = limparLinha(bruta);
      if (!l || /^\[(m[uú]sica|music|aplausos|applause)\]$/i.test(l)) continue;
      // Linha que acabou de aparecer (legenda automática rolando) não entra de novo.
      if (vistas.slice(-3).includes(l)) continue;
      vistas.push(l);
      novas.push(l);
    }
    if (novas.length) trechos.push({ inicio, fim, texto: novas.join(' ') });
  }
  return trechos;
}

export const mmss = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const seg = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${seg}` : `${String(m).padStart(2, '0')}:${seg}`;
};

/** Junta os trechos em parágrafos de até ~30 s, cada um com o [mm:ss] de onde começa. */
export function paragrafos(trechos: Trecho[], segundos = 30): Trecho[] {
  const out: Trecho[] = [];
  for (const t of trechos) {
    const ult = out.at(-1);
    if (ult && t.inicio - ult.inicio < segundos) {
      ult.texto = `${ult.texto} ${t.texto}`;
      ult.fim = t.fim;
    } else {
      out.push({ ...t });
    }
  }
  return out;
}

export const textoComTempo = (ps: Trecho[]) => ps.map((p) => `[${p.tipo === 'tela' ? 'tela ' : ''}${mmss(p.inicio)}] ${p.texto}`).join('\n\n');
