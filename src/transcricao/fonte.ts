// Transcrição de vídeos (fase 7): de onde vem o vídeo. Só hosts conhecidos, link limpo, sem playlist.

export type Fonte = 'youtube' | 'x' | 'instagram' | 'tiktok';

export interface LinkDeVideo {
  fonte: Fonte;
  /** Id do vídeo na plataforma: o mesmo link de novo devolve a transcrição que já existe. */
  externalId: string;
  /** Link limpo (sem rastreio, sem playlist, sem tempo). */
  url: string;
}

const HOST = /^(?:www\.|m\.|mobile\.|vm\.|vt\.)?(youtube\.com|youtu\.be|x\.com|twitter\.com|instagram\.com|tiktok\.com)$/i;

/** Acha o primeiro link de vídeo no texto (para o roteador). */
export function acharLinkDeVideo(texto: string): LinkDeVideo | null {
  for (const bruto of texto.match(/https?:\/\/[^\s<>"']+/gi) ?? []) {
    const l = lerLink(bruto.replace(/[.,;)\]]+$/, ''));
    if (l) return l;
  }
  return null;
}

/** Valida e limpa o link. null = não é vídeo de host conhecido (o roteador deixa para a pesquisa). */
export function lerLink(bruto: string): LinkDeVideo | null {
  let u: URL;
  try {
    u = new URL(bruto.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.username || u.password || u.port) return null;
  const host = HOST.exec(u.hostname)?.[1]?.toLowerCase();
  if (!host) return null;
  const partes = u.pathname.split('/').filter(Boolean);
  if (host === 'youtu.be') {
    const id = partes[0];
    return id && /^[\w-]{6,20}$/.test(id) ? { fonte: 'youtube', externalId: id, url: `https://www.youtube.com/watch?v=${id}` } : null;
  }
  if (host === 'youtube.com') {
    const id = partes[0] === 'watch' ? u.searchParams.get('v') : ['shorts', 'live', 'embed'].includes(partes[0] ?? '') ? partes[1] : null;
    return id && /^[\w-]{6,20}$/.test(id) ? { fonte: 'youtube', externalId: id, url: `https://www.youtube.com/watch?v=${id}` } : null;
  }
  if (host === 'x.com' || host === 'twitter.com') {
    const i = partes.indexOf('status');
    const id = i >= 0 ? partes[i + 1] : null;
    return id && /^\d{5,25}$/.test(id) ? { fonte: 'x', externalId: id, url: `https://x.com/${partes[0] === 'i' ? 'i/web' : partes[0]}/status/${id}` } : null;
  }
  if (host === 'instagram.com') {
    const i = partes.findIndex((p) => ['reel', 'reels', 'p', 'tv'].includes(p));
    const id = i >= 0 ? partes[i + 1] : null;
    return id && /^[\w-]{5,40}$/.test(id) ? { fonte: 'instagram', externalId: id, url: `https://www.instagram.com/reel/${id}/` } : null;
  }
  // TikTok: /@usuario/video/<id>; link curto (vm.tiktok.com/XXXX) fica como está e o yt-dlp resolve.
  const i = partes.indexOf('video');
  if (i >= 0 && /^\d{8,25}$/.test(partes[i + 1] ?? '')) return { fonte: 'tiktok', externalId: partes[i + 1]!, url: `https://www.tiktok.com/${partes[0]}/video/${partes[i + 1]}` };
  if (/^(vm|vt)\./i.test(u.hostname) && /^[\w-]{5,20}$/.test(partes[0] ?? '')) return { fonte: 'tiktok', externalId: `curto:${partes[0]}`, url: `https://${u.hostname.toLowerCase()}/${partes[0]}/` };
  return null;
}
