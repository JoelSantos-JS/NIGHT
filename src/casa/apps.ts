// "Conecta qualquer app": a lista pública e oficial de servidores MCP (registry.modelcontextprotocol.io). A busca só lê;
// nada é ligado nem instalado sem o Joel tocar em conectar. Quem publicou aparece como o registro conferiu (domínio ou
// conta do GitHub), porque qualquer um pode publicar um servidor com o nome de um app famoso.


export const REGISTRO = 'https://registry.modelcontextprotocol.io/v0.1/servers';

export interface CampoDoApp { nome: string; para: string; segredo: boolean; obrigatorio: boolean }
export interface AppAchado {
  id: string; nome: string; para: string; quem: string; site?: string;
  url?: string; comando?: string; args?: string[];
  entrada: 'conta' | 'token' | 'nenhuma';
  campos: CampoDoApp[];
}

/** "io.elevenlabs/mcp" foi conferido pelo domínio elevenlabs.io; "io.github.fulano/x", pela conta do GitHub. */
export function quemPublicou(nome: string): string {
  const ns = nome.split('/')[0]!;
  const gh = /^io\.github\.(.+)$/i.exec(ns);
  return gh ? `${gh[1]} no GitHub` : ns.split('.').reverse().join('.');
}
export const idDoApp = (nome: string): string => nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 30) || 'app';

const campos = (l: unknown): CampoDoApp[] => (Array.isArray(l) ? l : []).filter((x) => typeof x?.name === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,60}$/.test(x.name))
  .map((x) => ({ nome: x.name, para: String(x.description ?? '').replace(/\s+/g, ' ').slice(0, 200), segredo: x.isSecret === true, obrigatorio: x.isRequired === true })).slice(0, 12);

/** Uma entrada do registro vira algo que dá para conectar; null = só roda de um jeito que o DarkLune não abre (docker). */
export function lerServidor(e: any): AppAchado | null {
  const s = e?.server;
  if (typeof s?.name !== 'string') return null;
  const oficial = e?._meta?.['io.modelcontextprotocol.registry/official'];
  if (oficial && (oficial.isLatest === false || oficial.status !== 'active')) return null;
  const nome = String(s.title ?? s.name.split('/')[1] ?? s.name).slice(0, 60);
  const base = { id: idDoApp(nome), nome, para: String(s.description ?? '').replace(/\s+/g, ' ').slice(0, 220), quem: quemPublicou(s.name), ...(/^https:\/\//.test(s.websiteUrl ?? '') ? { site: String(s.websiteUrl).slice(0, 300) } : {}) };
  const remoto = (Array.isArray(s.remotes) ? s.remotes : []).find((r: any) => r?.type === 'streamable-http' && /^https:\/\/[^{}]+$/.test(r.url ?? ''));
  if (remoto) {
    const c = campos(remoto.headers);
    return { ...base, url: remoto.url, entrada: c.some((x) => x.obrigatorio) ? 'token' : 'conta', campos: c };
  }
  for (const p of Array.isArray(s.packages) ? s.packages : []) {
    if (p?.transport?.type !== 'stdio' || typeof p.identifier !== 'string' || !/^[@\w][\w@./-]*$/.test(p.identifier) || (p.version && !/^[\w.+-]+$/.test(p.version))) continue;
    const c = campos(p.environmentVariables);
    const v = p.version ? `@${p.version}` : '';
    const roda = p.registryType === 'npm' ? { comando: 'npx', args: ['-y', `${p.identifier}${v}`] } : p.registryType === 'pypi' ? { comando: 'uvx', args: [`${p.identifier}${v}`] } : null;
    if (roda) return { ...base, ...roda, entrada: c.length ? 'token' : 'nenhuma', campos: c };
  }
  return null;
}

export async function buscarApps(palavras: string, pedir: typeof fetch = fetch): Promise<AppAchado[]> {
  const q = palavras.trim().slice(0, 80);
  if (q.length < 2) return [];
  const r = await pedir(`${REGISTRO}?${new URLSearchParams({ search: q.replace(/\s+/g, '-').toLowerCase(), limit: '60', version: 'latest' })}`, { signal: AbortSignal.timeout(15_000), headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error(`a lista de apps respondeu ${r.status}; tente de novo ou cole o endereço`);
  const l = ((await r.json()) as any).servers;
  const perto = q.toLowerCase().replace(/[^a-z0-9]/g, '');
  const nota = (a: AppAchado) => (a.quem.replace(/[^a-z0-9.]/g, '').split('.').includes(perto) ? 4 : 0) + (a.nome.toLowerCase().replace(/[^a-z0-9]/g, '') === perto ? 2 : 0) + (a.url ? 1 : 0);
  return (Array.isArray(l) ? l : []).flatMap((x: unknown) => { const a = lerServidor(x); return a ? [a] : []; }).sort((a, b) => nota(b) - nota(a)).slice(0, 12);
}

