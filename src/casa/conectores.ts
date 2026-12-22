// Ferramentas conectadas (MCP): o Joel cadastra uma vez no painel, por catálogo, endereço ou programa, e cada bot usa
// só as que estão no BOT.md dele (conectores: [...]). Quem fala com o servidor é o DarkLune; o bot nunca vê o token.
//
// O cadastro fica em NIGHT_DATA/conectores.json (sem segredo); token e login ficam no cofre.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Cofre } from './cofre.ts';
import { ClienteComando, ClienteHttp, PrecisaEntrar, type ClienteMcp, type FerramentaMcp, type RespostaMcp } from './mcp-cliente.ts';
import { OAuthMcp } from './oauth-mcp.ts';

export interface Conector {
  id: string;
  nome: string;
  tipo: 'endereco' | 'programa';
  url?: string;
  comando?: string;
  args?: string[];
  entrada: 'nenhuma' | 'token' | 'conta';
  /** Onde o token vai: cabeçalho (endereço) ou variável de ambiente (programa). */
  campo?: string;
  /** Ferramentas que o Joel liberou de vez, sem perguntar (por bot: "bot/ferramenta"). */
  sempre: string[];
}

export interface DoCatalogo { id: string; nome: string; para: string; url?: string; comando?: string; args?: string[]; entrada: Conector['entrada']; campo?: string; dica: string }

/** Servidores oficiais mais usados. Só o endereço público de cada um; nada é ligado sem o Joel. */
export const CATALOGO: DoCatalogo[] = [
  { id: 'notion', nome: 'Notion', para: 'páginas e bancos do Notion', url: 'https://mcp.notion.com/mcp', entrada: 'conta', dica: 'Entre com a sua conta do Notion.' },
  { id: 'linear', nome: 'Linear', para: 'tarefas do Linear', url: 'https://mcp.linear.app/mcp', entrada: 'conta', dica: 'Entre com a sua conta do Linear.' },
  { id: 'github', nome: 'GitHub', para: 'repositórios, issues e pull requests', url: 'https://api.githubcopilot.com/mcp/', entrada: 'token', campo: 'Authorization', dica: 'Crie um token em github.com, Settings, Developer settings, e cole aqui.' },
  { id: 'stripe', nome: 'Stripe', para: 'pagamentos e clientes', url: 'https://mcp.stripe.com', entrada: 'conta', dica: 'Entre com a sua conta do Stripe.' },
  { id: 'sentry', nome: 'Sentry', para: 'erros dos seus programas', url: 'https://mcp.sentry.dev/mcp', entrada: 'conta', dica: 'Entre com a sua conta do Sentry.' },
  { id: 'vercel', nome: 'Vercel', para: 'sites e publicações na Vercel', url: 'https://mcp.vercel.com', entrada: 'conta', dica: 'Entre com a sua conta da Vercel.' },
  { id: 'supabase', nome: 'Supabase', para: 'banco de dados do Supabase', url: 'https://mcp.supabase.com/mcp', entrada: 'conta', dica: 'Entre com a sua conta do Supabase.' },
  { id: 'composio', nome: 'Composio (Gmail, Drive, Agenda, Instagram e outros)', para: 'mais de cem apps de uma vez', entrada: 'token', campo: 'x-api-key', dica: 'No site do Composio, conecte os apps, copie o endereço MCP e a chave, e cole os dois aqui.' },
];

const ID = /^[a-z][a-z0-9-]{1,30}$/;

export interface EstadoDoConector extends Conector { pronto: boolean; falta: string | null; ferramentas: number | null }

export class Conectores {
  private readonly arquivo: string;
  private readonly clientes = new Map<string, ClienteMcp>();
  private readonly listas = new Map<string, { em: number; lista: FerramentaMcp[] }>();
  private readonly erros = new Map<string, string>();
  private readonly www = new Map<string, string>();
  readonly oauth: OAuthMcp;

  constructor(pasta: string, private readonly cofre: Cofre) {
    this.arquivo = path.join(pasta, 'conectores.json');
    this.oauth = new OAuthMcp(cofre);
  }

  private ler(): Conector[] { return existsSync(this.arquivo) ? JSON.parse(readFileSync(this.arquivo, 'utf8')) as Conector[] : []; }
  private gravar(v: Conector[]): void {
    mkdirSync(path.dirname(this.arquivo), { recursive: true });
    writeFileSync(`${this.arquivo}.novo`, `${JSON.stringify(v, null, 2)}\n`);
    renameSync(`${this.arquivo}.novo`, this.arquivo);
  }
  achar(id: string): Conector | null { return this.ler().find((c) => c.id === id) ?? null; }
  ids(): string[] { return this.ler().map((c) => c.id); }

  listar(): EstadoDoConector[] {
    return this.ler().map((c) => {
      const falta = c.entrada === 'conta' && !this.oauth.entrou(c.id) ? 'entre com a conta'
        : c.entrada === 'token' && !this.cofre.ler(`conector:${c.id}:token`) ? 'falta o token' : this.erros.get(c.id) ?? null;
      return { ...c, pronto: falta === null, falta, ferramentas: this.listas.get(c.id)?.lista.length ?? null };
    });
  }

  /** Cadastra ou muda. Só pelo painel: um programa local roda com o usuário do Joel. */
  salvar(d: { id: string; nome: string; url?: string; comando?: string; args?: string[]; entrada: string; campo?: string; token?: string }): Conector {
    if (!ID.test(d.id)) throw new Error('id inválido: minúsculas, números e hífen');
    if (d.id === 'night') throw new Error('esse nome é do próprio DarkLune');
    const nome = d.nome.trim().slice(0, 80) || d.id;
    if (d.entrada !== 'nenhuma' && d.entrada !== 'token' && d.entrada !== 'conta') throw new Error('entrada inválida');
    const url = d.url?.trim();
    const comando = d.comando?.trim();
    if (Boolean(url) === Boolean(comando)) throw new Error('ponha um endereço ou um programa');
    if (url) {
      const u = new URL(url);
      if (u.protocol !== 'https:' && !/^(127\.0\.0\.1|localhost)$/.test(u.hostname)) throw new Error('o endereço tem que começar com https://');
      if (u.username || u.password) throw new Error('não ponha senha no endereço; use o campo do token');
    }
    if (comando && d.entrada === 'conta') throw new Error('programa local não entra com conta');
    const campo = d.campo?.trim() || (url ? 'Authorization' : '');
    if (d.entrada === 'token' && !/^[A-Za-z][A-Za-z0-9_-]{0,60}$/.test(campo)) throw new Error('diga em que campo o token vai');
    const antes = this.achar(d.id);
    const c: Conector = {
      id: d.id, nome, tipo: url ? 'endereco' : 'programa', ...(url ? { url } : {}), ...(comando ? { comando, args: (d.args ?? []).map(String).slice(0, 40) } : {}),
      entrada: d.entrada, ...(d.entrada === 'token' ? { campo } : {}),
      // Mudou para onde fala: o que estava liberado de vez não vale para o novo.
      sempre: antes && antes.url === url && antes.comando === comando ? antes.sempre : [],
    };
    if (antes && (antes.url !== url || antes.comando !== comando)) { this.cofre.tirar(`conector:${c.id}:token`); this.oauth.sair(c.id); }
    if (d.token?.trim()) this.cofre.guardar(`conector:${c.id}:token`, d.token.trim());
    this.gravar([...this.ler().filter((x) => x.id !== c.id), c]);
    this.esquecer(c.id);
    return c;
  }
  tirar(id: string): void {
    this.gravar(this.ler().filter((c) => c.id !== id));
    this.cofre.tirar(`conector:${id}:token`);
    this.oauth.sair(id);
    this.esquecer(id);
  }
  private esquecer(id: string): void { this.clientes.get(id)?.fechar(); this.clientes.delete(id); this.listas.delete(id); this.erros.delete(id); }

  liberar(id: string, chave: string, sim: boolean): void {
    this.gravar(this.ler().map((c) => (c.id === id ? { ...c, sempre: sim ? [...new Set([...c.sempre, chave])] : c.sempre.filter((s) => s !== chave) } : c)));
  }

  private cliente(c: Conector): ClienteMcp {
    let k = this.clientes.get(c.id);
    if (!k) {
      const token = () => this.cofre.ler(`conector:${c.id}:token`);
      k = c.tipo === 'endereco'
        ? new ClienteHttp(c.url!, async (): Promise<Record<string, string>> => {
          if (c.entrada === 'conta') { const a = await this.oauth.acesso(c.id); return a ? { Authorization: `Bearer ${a}` } : {}; }
          const t = c.entrada === 'token' ? token() : null;
          return t ? { [c.campo!]: c.campo!.toLowerCase() === 'authorization' && !/^\w+ /.test(t) ? `Bearer ${t}` : t } : {};
        })
        : new ClienteComando(c.comando!, c.args ?? [], c.entrada === 'token' && token() ? { [c.campo!]: token()! } : {});
      this.clientes.set(c.id, k);
    }
    return k;
  }

  /** As ferramentas do conector (guardadas por 10 minutos). */
  async ferramentas(id: string, novo = false): Promise<FerramentaMcp[]> {
    const c = this.achar(id);
    if (!c) throw new Error(`a ferramenta ${id} não está cadastrada`);
    const g = this.listas.get(id);
    if (g && !novo && Date.now() - g.em < 600_000) return g.lista;
    try {
      const lista = await this.cliente(c).listar();
      this.listas.set(id, { em: Date.now(), lista });
      this.erros.delete(id);
      return lista;
    } catch (err) {
      this.clientes.get(id)?.fechar();
      this.clientes.delete(id);
      if (err instanceof PrecisaEntrar) this.www.set(id, err.www);
      this.erros.set(id, err instanceof PrecisaEntrar ? (c.entrada === 'token' ? 'o token não foi aceito' : 'entre com a conta') : (err as Error).message.slice(0, 200));
      throw err;
    }
  }
  async chamar(id: string, ferramenta: string, args: Record<string, unknown>): Promise<RespostaMcp> {
    const c = this.achar(id);
    if (!c) throw new Error(`a ferramenta ${id} não está cadastrada`);
    try {
      return await this.cliente(c).chamar(ferramenta, args);
    } catch (err) {
      this.clientes.get(id)?.fechar();
      this.clientes.delete(id);
      throw err;
    }
  }
  /** Endereço para o Joel entrar com a conta dele. */
  async entrar(id: string, volta: string): Promise<string> {
    const c = this.achar(id);
    if (!c?.url) throw new Error('essa ferramenta não entra com conta');
    if (!this.www.has(id)) await this.cliente(c).listar().catch((e) => { if (e instanceof PrecisaEntrar) this.www.set(id, e.www); });
    this.clientes.delete(id);
    return this.oauth.comecar(id, c.url, volta, this.www.get(id) ?? '');
  }
  async voltou(estado: string, codigo: string): Promise<string> {
    const id = await this.oauth.terminar(estado, codigo);
    this.esquecer(id);
    return id;
  }
  fechar(): void { for (const id of [...this.clientes.keys()]) this.esquecer(id); }
}
