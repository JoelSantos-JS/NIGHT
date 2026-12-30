import { join } from 'node:path';
import { Guarda } from '../casa/guarda.ts';

const fontes = {
  youtube: ['youtube.com', 'youtu.be'], x: ['x.com', 'twitter.com'], hn: ['ycombinator.com', 'hn.algolia.com'],
  reddit: ['reddit.com'], github: ['github.com'], producthunt: ['producthunt.com'],
};

function fonte(origem: string) {
  const host = URL.parse(origem)?.hostname;
  if (!host) return origem.split('_')[0]!;
  return Object.entries(fontes).find(([, dominios]) => dominios.some(d => host === d || host.endsWith('.' + d)))?.[0] ?? host;
}

const arquivo = (pasta: string) => new Guarda<Record<string, number>>(join(pasta, 'espera-fontes.json'), () => ({}));

export function conferirEspera(pasta: string, origem: string) {
  const rede = fonte(origem);
  const falta = (arquivo(pasta).ler()[rede] ?? 0) - Date.now();
  if (falta > 0) throw new Error(rede + ' em espera, aguarde ' + Math.ceil(falta / 1000) + ' s');
}

export function guardarEspera(pasta: string, origem: string, erro: unknown, retryAfter?: string | null) {
  if (!(erro instanceof Error && /\b(403|429)\b|too many requests|captcha|verificação|limite de acesso/i.test(erro.message))) return;
  const rede = fonte(origem);
  const agora = Date.now();
  const ate = retryAfter && /^\d+$/.test(retryAfter) ? agora + Number(retryAfter) * 1000 : Date.parse(retryAfter ?? '');
  arquivo(pasta).mudar(voltas => {
    if ((voltas[rede] ?? 0) <= agora) voltas[rede] = ate > agora ? ate : agora + 3600000;
  });
}

export async function comFonte<T>(pasta: string, origem: string, ler: () => Promise<T>): Promise<T> {
  conferirEspera(pasta, origem);
  try { return await ler(); }
  catch (e) { guardarEspera(pasta, origem, e); throw e; }
}
