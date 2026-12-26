// Entrar numa ferramenta conectada com a conta do Joel (OAuth 2.1 com PKCE, como o MCP define): o DarkLune descobre onde
// se entra, se apresenta, abre a página do serviço no navegador do Joel e guarda o acesso no cofre. A senha fica só
// na página do serviço; o DarkLune nunca vê.

import { createHash, randomBytes } from 'node:crypto';
import type { Cofre } from './cofre.ts';

interface Entrada { cliente: string; segredo?: string; tokenUrl: string; recurso: string; acesso: string; renova?: string; vence: number }
interface Pendente { conector: string; verificador: string; cliente: string; segredo?: string; tokenUrl: string; recurso: string; volta: string; ate: number }

const b64 = (b: Buffer) => b.toString('base64url');
const json = async (url: string, init?: RequestInit): Promise<any> => {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000), headers: { Accept: 'application/json', ...init?.headers } });
  if (!r.ok) throw new Error(`${new URL(url).host} respondeu ${r.status}`);
  return r.json();
};
const seguro = (url: unknown, oque: string): string => {
  const u = new URL(String(url));
  if (u.protocol !== 'https:' && !/^(127\.0\.0\.1|localhost)$/.test(u.hostname)) throw new Error(`o endereço de ${oque} não é seguro (https)`);
  return u.href;
};

/** Alguns serviços só aceitam quem se apresenta por um endereço público (CIMD). Quando o DarkLune tiver um, vai aqui. */
export const clientePublico = (): string | null => { const u = process.env.NIGHT_CLIENTE_MCP?.trim(); return u?.startsWith('https://') ? u : null; };

export class OAuthMcp {
  private readonly pendentes = new Map<string, Pendente>();
  private readonly geracoes = new Map<string, number>();
  private geracao(id: string): number { return this.geracoes.get(id) ?? 0; }
  constructor(private readonly cofre: Cofre, private readonly agora: () => number = Date.now) {}
  private chave(conector: string) { return `conector:${conector}:oauth`; }

  /** Os dois lugares em que um servidor diz como se entra nele, na ordem do padrão. */
  private async descobrir(url: string, www: string): Promise<{ autorizar: string; token: string; registrar?: string; recurso: string; escopo?: string; porEndereco?: boolean }> {
    const u = new URL(url);
    const dica = /resource_metadata="([^"]+)"/.exec(www)?.[1];
    const caminho = u.pathname === '/' ? '' : u.pathname;
    let recurso = url;
    let base = u.origin;
    let escopo: string | undefined;
    for (const tenta of [dica, `${u.origin}/.well-known/oauth-protected-resource${caminho}`, `${u.origin}/.well-known/oauth-protected-resource`]) {
      if (!tenta) continue;
      try {
        const m = await json(seguro(tenta, 'entrada'));
        if (Array.isArray(m.authorization_servers) && m.authorization_servers[0]) base = seguro(m.authorization_servers[0], 'entrada');
        if (typeof m.resource === 'string') recurso = m.resource;
        if (Array.isArray(m.scopes_supported)) escopo = m.scopes_supported.join(' ');
        break;
      } catch { /* tenta o próximo */ }
    }
    const b = new URL(base);
    const p = b.pathname === '/' ? '' : b.pathname.replace(/\/$/, '');
    for (const tenta of [`${b.origin}/.well-known/oauth-authorization-server${p}`, `${b.origin}/.well-known/openid-configuration${p}`, `${b.origin}${p}/.well-known/openid-configuration`]) {
      try {
        const m = await json(tenta);
        if (!m.authorization_endpoint || !m.token_endpoint) continue;
        return { autorizar: seguro(m.authorization_endpoint, 'entrada'), token: seguro(m.token_endpoint, 'acesso'), ...(m.registration_endpoint ? { registrar: seguro(m.registration_endpoint, 'cadastro') } : {}), recurso, ...(escopo ? { escopo } : {}), ...(m.client_id_metadata_document_supported === true ? { porEndereco: true } : {}) };
      } catch { /* tenta o próximo */ }
    }
    throw new Error('esse serviço não diz como entrar com a conta; use um token');
  }

  /** Devolve o endereço para o Joel abrir. `volta` é a página do DarkLune que recebe o código. */
  async comecar(conector: string, url: string, volta: string, www = ''): Promise<string> {
    const geracao = this.geracao(conector) + 1;
    this.geracoes.set(conector, geracao);
    for (const [k, p] of this.pendentes) {
      if (p.conector === conector) this.pendentes.delete(k);
    }
    const d = await this.descobrir(url, www);
    if (geracao !== this.geracao(conector)) throw new Error('Esta tentativa de entrada foi cancelada.');
    const publico = d.porEndereco ? clientePublico() : null;
    if (!d.registrar && !publico) throw new Error('esse serviço ainda não deixa o DarkLune entrar pela conta; conecte com a chave');
    const c = publico ? { client_id: publico } as any : await json(d.registrar!, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'DarkLune', redirect_uris: [volta], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }) });
    if (typeof c.client_id !== 'string') throw new Error('o serviço não aceitou o cadastro do DarkLune');
    if (geracao !== this.geracao(conector)) throw new Error('Esta tentativa de entrada foi cancelada.');
    const estado = b64(randomBytes(24));
    const verificador = b64(randomBytes(48));
    for (const [k, p] of this.pendentes) if (p.ate < this.agora()) this.pendentes.delete(k);
    this.pendentes.set(estado, { conector, verificador, cliente: c.client_id, ...(typeof c.client_secret === 'string' ? { segredo: c.client_secret } : {}), tokenUrl: d.token, recurso: d.recurso, volta, ate: this.agora() + 15 * 60_000 });
    const a = new URL(d.autorizar);
    for (const [k, v] of Object.entries({ response_type: 'code', client_id: c.client_id, redirect_uri: volta, state: estado, code_challenge: b64(createHash('sha256').update(verificador).digest()), code_challenge_method: 'S256', resource: d.recurso, ...(d.escopo ? { scope: d.escopo } : {}) })) a.searchParams.set(k, v as string);
    return a.href;
  }

  /** A volta do serviço: troca o código pelo acesso. O estado vale uma vez. */
  async terminar(estado: string, codigo: string): Promise<string> {
    const p = this.pendentes.get(estado);
    this.pendentes.delete(estado);
    if (!p || p.ate < this.agora()) throw new Error('esse pedido de entrada venceu; comece de novo em Ferramentas');
    // Uma renovação da conta antiga que ainda está no caminho não pode gravar por cima desta.
    this.geracoes.set(p.conector, this.geracao(p.conector) + 1);
    await this.trocar(p.conector, p, { grant_type: 'authorization_code', code: codigo, redirect_uri: p.volta, code_verifier: p.verificador });
    return p.conector;
  }

  private async trocar(conector: string, p: Pick<Pendente, 'cliente' | 'segredo' | 'tokenUrl' | 'recurso'>, corpo: Record<string, string>, renovaVelho?: string): Promise<Entrada> {
    const geracao = this.geracao(conector);
    const t = await json(p.tokenUrl, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ ...corpo, client_id: p.cliente, resource: p.recurso, ...(p.segredo ? { client_secret: p.segredo } : {}) }).toString() });
    if (typeof t.access_token !== 'string') throw new Error('o serviço não deu o acesso');
    const e: Entrada = { cliente: p.cliente, ...(p.segredo ? { segredo: p.segredo } : {}), tokenUrl: p.tokenUrl, recurso: p.recurso, acesso: t.access_token, ...(t.refresh_token ?? renovaVelho ? { renova: t.refresh_token ?? renovaVelho } : {}), vence: this.agora() + (Number(t.expires_in) > 0 ? Number(t.expires_in) : 3600) * 1000 };
    if (geracao !== this.geracao(conector)) throw new Error('Esta conexão foi encerrada.');
    this.cofre.guardar(this.chave(conector), JSON.stringify(e));
    return e;
  }

  entrou(conector: string): boolean {
    const g = this.cofre.ler(this.chave(conector));
    if (!g) return false;
    const e = JSON.parse(g) as Entrada;
    return !!e.acesso && (e.vence > this.agora() || !!e.renova);
  }
  sair(conector: string): void {
    this.geracoes.set(conector, this.geracao(conector) + 1);
    for (const [estado, p] of this.pendentes) {
      if (p.conector === conector) this.pendentes.delete(estado);
    }
    this.cofre.tirar(this.chave(conector));
  }

  /** O acesso de agora, renovado quando está para vencer. null = não entrou. */
  async acesso(conector: string): Promise<string | null> {
    const g = this.cofre.ler(this.chave(conector));
    if (!g) return null;
    const e = JSON.parse(g) as Entrada;
    if (!e.renova) return e.vence > this.agora() ? e.acesso : null;
    if (e.vence - 60_000 > this.agora()) return e.acesso;
    return (await this.trocar(conector, e, { grant_type: 'refresh_token', refresh_token: e.renova }, e.renova)).acesso;
  }
}
