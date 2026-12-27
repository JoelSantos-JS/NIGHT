// Ferramentas conectadas (MCP): o Joel cadastra uma vez no painel, por catálogo, endereço ou programa, e cada bot usa
// só as que estão no BOT.md dele (conectores: [...]). Quem fala com o servidor é o DarkLune; o bot nunca vê o token.
//
// O cadastro fica em NIGHT_DATA/conectores.json (sem segredo); token e login ficam no cofre.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Cofre } from './cofre.ts';
import { ClienteComando, ClienteHttp, PrecisaEntrar, type ClienteMcp, type FerramentaMcp, type RespostaMcp } from './mcp-cliente.ts';
import { clientePublico, OAuthMcp } from './oauth-mcp.ts';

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
  /** Outros campos com segredo (variável do programa ou cabeçalho); o valor fica no cofre. */
  campos?: string[];
  /** Ferramentas que o Joel liberou de vez, sem perguntar (por bot: "bot/ferramenta"). */
  sempre: string[];
}

export interface DoCatalogo { id: string; nome: string; para: string; url?: string; comando?: string; args?: string[]; entrada: Conector['entrada']; campo?: string; dica: string }

/** Servidores oficiais mais usados. Só o endereço público de cada um; nada é ligado sem o Joel. */
export const CATALOGO: DoCatalogo[] = [
  { id: 'elevenlabs', nome: 'ElevenLabs', para: 'voz, efeitos, música e vídeo', url: 'https://api.elevenlabs.io/v1/mcp', entrada: 'conta', dica: 'Entre com a sua conta do ElevenLabs. Cada geração gasta créditos da sua conta, por isso o bot mostra antes e espera o seu sim.' },
  { id: 'elevenlabs-chave', nome: 'ElevenLabs', para: 'voz, efeitos e música, com a chave da sua conta', comando: 'uvx', args: ['elevenlabs-mcp'], entrada: 'token', campo: 'ELEVENLABS_API_KEY', dica: 'Precisa do programa uv instalado neste computador. A chave fica em elevenlabs.io, no seu perfil, em API Keys. Gerar gasta créditos.' },
  { id: 'higgsfield', nome: 'Higgsfield', para: 'imagem e vídeo com vários modelos', url: 'https://mcp.higgsfield.ai/mcp', entrada: 'conta', dica: 'Entre com a sua conta do Higgsfield (precisa de plano pago). Toda geração por aqui gasta créditos, mesmo em plano ilimitado, então o bot mostra antes e espera o seu sim.' },
  { id: 'canva', nome: 'Canva', para: 'artes e apresentações do Canva', url: 'https://mcp.canva.com/mcp', entrada: 'conta', dica: 'Entre com a sua conta do Canva.' },
  { id: 'notion', nome: 'Notion', para: 'páginas e bancos do Notion', url: 'https://mcp.notion.com/mcp', entrada: 'conta', dica: 'Entre com a sua conta do Notion.' },
  { id: 'linear', nome: 'Linear', para: 'tarefas do Linear', url: 'https://mcp.linear.app/mcp', entrada: 'conta', dica: 'Entre com a sua conta do Linear.' },
  { id: 'github', nome: 'GitHub', para: 'repositórios, issues e pull requests', url: 'https://api.githubcopilot.com/mcp/', entrada: 'token', campo: 'Authorization', dica: 'Crie um token em github.com, Settings, Developer settings, e cole aqui.' },
  { id: 'stripe', nome: 'Stripe', para: 'pagamentos e clientes', url: 'https://mcp.stripe.com', entrada: 'conta', dica: 'Entre com a sua conta do Stripe.' },
  { id: 'sentry', nome: 'Sentry', para: 'erros dos seus programas', url: 'https://mcp.sentry.dev/mcp', entrada: 'conta', dica: 'Entre com a sua conta do Sentry.' },
  { id: 'vercel', nome: 'Vercel', para: 'sites e publicações na Vercel', url: 'https://mcp.vercel.com', entrada: 'conta', dica: 'Entre com a sua conta da Vercel.' },
  { id: 'supabase', nome: 'Supabase', para: 'banco de dados do Supabase', url: 'https://mcp.supabase.com/mcp', entrada: 'conta', dica: 'Entre com a sua conta do Supabase.' },
  { id: 'composio', nome: 'Composio (Gmail, Drive, Agenda, Instagram e outros)', para: 'mais de cem apps de uma vez', entrada: 'token', campo: 'x-api-key', dica: 'No site do Composio, conecte os apps, copie o endereço MCP e a chave, e cole os dois aqui.' },
];

/**
 * O que aparece em "Conectar em um passo". O ElevenLabs só deixa entrar com a conta um programa que tem um endereço público
 * (NIGHT_CLIENTE_MCP); sem ele o botão só daria erro, então fica a entrada pela chave.
 */
export const catalogoDeAgora = (): DoCatalogo[] => CATALOGO.filter((c) => c.id !== (clientePublico() ? 'elevenlabs-chave' : 'elevenlabs'));

/** O programa do ElevenLabs abre com qualquer chave e só falha na hora de usar: a chave é conferida no próprio serviço. */
async function conferirChave(c: Conector, chave: string | null, pedir: typeof fetch): Promise<void> {
  if (c.campo !== 'ELEVENLABS_API_KEY' || !c.args?.includes('elevenlabs-mcp') || !chave) return;
  const r = await pedir('https://api.elevenlabs.io/v1/user', { headers: { 'xi-api-key': chave }, redirect: 'error', signal: AbortSignal.timeout(15_000) }).catch(() => null);
  // Chave boa sem permissão de ler a conta também responde 401, com outro motivo: só recusa o que é chave errada.
  if (r?.status === 401 && /invalid_api_key/.test(await r.text().catch(() => ''))) throw new Error('o ElevenLabs não aceitou a chave');
}

const partes = (nome: string) => nome.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split(/[^a-z0-9]+/);
const MEXE = new Set('create creates generate send delete remove publish buy pay purchase checkout order post upload update edit cancel transfer subscribe book invite share clone dub make run write render upscale animate compose charge refund deploy process'.split(' '));
const GERA = new Set('generate generation speech tts sfx sound music video image images dub dubbing clone upscale animate render credits compose voiceover motion'.split(' '));
/** Só lê, segundo o servidor, e o nome não diz o contrário: roda direto. O resto espera o sim. */
export const precisaDoSim = (f: FerramentaMcp): boolean => f.annotations?.readOnlyHint !== true || partes(f.name).some((p) => MEXE.has(p));
/** Ferramenta com cara de criar mídia: costuma gastar crédito da conta, e o pedido de sim avisa. */
export const podeGastar = (f: FerramentaMcp): boolean => precisaDoSim(f) && partes(f.name).some((p) => GERA.has(p));

const ID = /^[a-z][a-z0-9-]{1,30}$/;

export interface EstadoDoConector extends Conector { pronto: boolean; temAcesso: boolean; falta: string | null; ferramentas: number | null }

export class Conectores {
  private readonly arquivo: string;
  private readonly clientes = new Map<string, ClienteMcp>();
  private readonly listas = new Map<string, { em: number; lista: FerramentaMcp[] }>();
  private readonly erros = new Map<string, string>();
  private readonly www = new Map<string, string>();
  private readonly geracoes = new Map<string, number>();
  readonly oauth: OAuthMcp;

  constructor(pasta: string, private readonly cofre: Cofre, private readonly pedir: typeof fetch = fetch) {
    this.arquivo = path.join(pasta, 'conectores.json');
    this.oauth = new OAuthMcp(cofre);
  }

  // O id reservado não passa pela validação de apps e nunca entra na lista de servidores MCP.
  telasLiberadas(): string[] { return this.registros().find((c) => c.id === '@tela')?.sempre ?? []; }
  liberarTela(bot: string, sim: boolean): void {
    const outros = this.telasLiberadas().filter((b) => b !== bot);
    this.gravar(this.ler(), sim ? [...outros, bot] : outros);
  }
  private ler(): Conector[] { return this.registros().filter((c) => c.id !== '@tela'); }
  private registros(): Conector[] { return existsSync(this.arquivo) ? JSON.parse(readFileSync(this.arquivo, 'utf8')) as Conector[] : []; }
  private gravar(v: Conector[], telas = this.telasLiberadas()): void {
    if (telas.length) v.push({ id: '@tela', nome: 'Tela', tipo: 'programa', entrada: 'nenhuma', sempre: telas });
    mkdirSync(path.dirname(this.arquivo), { recursive: true });
    writeFileSync(`${this.arquivo}.novo`, `${JSON.stringify(v, null, 2)}\n`);
    renameSync(`${this.arquivo}.novo`, this.arquivo);
  }
  private doCampo(id: string, campo: string): string { return `conector:${id}:campo:${campo}`; }
  /** Os outros campos com segredo, prontos para mandar. */
  private outros(c: Conector): Record<string, string> { return Object.fromEntries((c.campos ?? []).flatMap((x) => { const v = this.cofre.ler(this.doCampo(c.id, x)); return v ? [[x, v]] : []; })); }
  achar(id: string): Conector | null { return this.ler().find((c) => c.id === id) ?? null; }
  chaveDoElevenLabs(): string | null { const c = this.ler().find((x) => x.campo === 'ELEVENLABS_API_KEY'); return c ? this.cofre.ler(`conector:${c.id}:token`) : null; }
  ids(): string[] { return this.ler().map((c) => c.id); }

  listar(): EstadoDoConector[] {
    return this.ler().map((c) => {
      const semAcesso = c.entrada === 'conta' && !this.oauth.entrou(c.id) ? 'entre com a conta'
        : c.entrada === 'token' && !(c.campo && this.cofre.ler(`conector:${c.id}:token`)) && !((c.campos ?? []).length && (c.campos ?? []).every((x) => this.cofre.ler(this.doCampo(c.id, x)))) ? 'falta o token' : null;
      const falta = semAcesso ?? this.erros.get(c.id) ?? null;
      return { ...c, pronto: falta === null, temAcesso: semAcesso === null, falta, ferramentas: this.listas.get(c.id)?.lista.length ?? null };
    });
  }

  /** Cadastra ou muda. Só pelo painel: um programa local roda com o usuário do Joel. */
  salvar(d: { id: string; nome: string; url?: string; comando?: string; args?: string[]; entrada: string; campo?: string; token?: string; segredos?: Record<string, string> }): Conector {
    if (!ID.test(d.id)) throw new Error('id inválido: minúsculas, números e hífen');
    if (d.id === 'night') throw new Error('esse nome é do próprio DarkLune');
    const nome = d.nome.trim().slice(0, 80) || d.id;
    if (d.entrada !== 'nenhuma' && d.entrada !== 'token' && d.entrada !== 'conta') throw new Error('entrada inválida');
    const url = d.url?.trim() || undefined;
    const comando = d.comando?.trim() || undefined;
    if (Boolean(url) === Boolean(comando)) throw new Error('ponha um endereço ou um programa');
    if (url) {
      const u = new URL(url);
      if (u.protocol !== 'https:' && !/^(127\.0\.0\.1|localhost)$/.test(u.hostname)) throw new Error('o endereço tem que começar com https://');
      if (u.username || u.password) throw new Error('não ponha senha no endereço; use o campo do token');
    }
    if (comando && d.entrada === 'conta') throw new Error('programa local não entra com conta');
    const campo = d.campo?.trim() || (url ? 'Authorization' : '');
    if (d.entrada === 'token' && (campo || !Object.keys(d.segredos ?? {}).length) && !/^[A-Za-z][A-Za-z0-9_-]{0,60}$/.test(campo)) throw new Error('diga em que campo o token vai');
    const segredos = Object.entries(d.segredos ?? {}).filter(([, v]) => typeof v === 'string' && v.trim());
    if (segredos.length > 20) throw new Error('Este app tem mais de 20 campos preenchidos. Confira a configuração.');
    if ((d.args ?? []).length > 40) throw new Error('Este programa tem mais de 40 argumentos. Confira a configuração.');
    for (const [k] of segredos) if (!/^[A-Za-z][A-Za-z0-9_-]{0,60}$/.test(k)) throw new Error(`o campo "${k.slice(0, 40)}" tem um nome inválido`);
    const antes = this.achar(d.id);
    const mesmo = antes !== null
      && antes.url === url
      && antes.comando === comando
      && (!comando || JSON.stringify(antes.args ?? []) === JSON.stringify(d.args ?? []));
    const campos = [...new Set([...(mesmo ? antes.campos ?? [] : []), ...segredos.map(([k]) => k)])];
    const c: Conector = {
      id: d.id, nome, tipo: url ? 'endereco' : 'programa', ...(url ? { url } : {}), ...(comando ? { comando, args: (d.args ?? []).map(String).slice(0, 40) } : {}),
      entrada: d.entrada, ...(d.entrada === 'token' ? { campo } : {}), ...(campos.length ? { campos } : {}),
      // Mudou para onde fala: o que estava liberado de vez não vale para o novo.
      sempre: mesmo ? antes.sempre : [],
    };
    if (antes && !mesmo) this.limpar(antes);
    if (d.token?.trim()) this.cofre.guardar(`conector:${c.id}:token`, d.token.trim());
    for (const [k, v] of segredos) this.cofre.guardar(this.doCampo(c.id, k), v.trim());
    this.gravar([...this.ler().filter((x) => x.id !== c.id), c]);
    this.esquecer(c.id);
    return c;
  }
  private limpar(c: Conector): void {
    this.cofre.tirar(`conector:${c.id}:token`);
    for (const x of c.campos ?? []) this.cofre.tirar(this.doCampo(c.id, x));
    this.www.delete(c.id);
    this.oauth.sair(c.id);
  }
  tirar(id: string): void {
    const c = this.achar(id);
    this.gravar(this.ler().filter((x) => x.id !== id));
    if (c) this.limpar(c);
    this.esquecer(id);
  }
  /** Escolheu "minha conta", mas o servidor é aberto: passa a "não precisa" em vez de pedir uma entrada que não existe. */
  async abrirSemConta(id: string): Promise<number | null> {
    const c = this.achar(id);
    if (c?.entrada !== 'conta') return null;
    if (this.oauth.entrou(id)) return null;
    const lista = await this.ferramentas(id, true).catch(() => null);
    if (!lista) return null;
    this.gravar(this.ler().map((x) => (x.id === id ? { ...x, entrada: 'nenhuma' } : x)));
    return lista.length;
  }
  private esquecer(id: string): void {
    this.geracoes.set(id, (this.geracoes.get(id) ?? 0) + 1);
    this.clientes.get(id)?.fechar();
    this.clientes.delete(id);
    this.listas.delete(id);
    this.erros.delete(id);
  }

  liberar(id: string, chave: string, sim: boolean): void {
    this.gravar(this.ler().map((c) => (c.id === id ? { ...c, sempre: sim ? [...new Set([...c.sempre, chave])] : c.sempre.filter((s) => s !== chave) } : c)));
  }

  private cliente(c: Conector): ClienteMcp {
    let k = this.clientes.get(c.id);
    if (!k) {
      const token = () => this.cofre.ler(`conector:${c.id}:token`);
      k = c.tipo === 'endereco'
        ? new ClienteHttp(c.url!, async (): Promise<Record<string, string>> => {
          if (c.entrada === 'conta') { const a = await this.oauth.acesso(c.id); return { ...this.outros(c), ...(a ? { Authorization: `Bearer ${a}` } : {}) }; }
          const t = c.entrada === 'token' ? token() : null;
          return { ...this.outros(c), ...(t ? { [c.campo!]: c.campo!.toLowerCase() === 'authorization' && !/^\w+ /.test(t) ? `Bearer ${t}` : t } : {}) };
        })
        : new ClienteComando(c.comando!, c.args ?? [], { ...this.outros(c), ...(c.entrada === 'token' && c.campo && token() ? { [c.campo]: token()! } : {}) });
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
    const cliente = this.cliente(c);
    try {
      if (novo) {
        await conferirChave(c, this.cofre.ler(`conector:${c.id}:token`), this.pedir);
        if (this.clientes.get(id) !== cliente) throw new Error('Esta conexão foi encerrada.');
      }
      const lista = await cliente.listar();
      if (this.clientes.get(id) !== cliente) throw new Error('Esta conexão foi encerrada.');
      this.listas.set(id, { em: Date.now(), lista });
      this.erros.delete(id);
      return lista;
    } catch (err) {
      if (this.clientes.get(id) !== cliente) throw err;
      cliente.fechar();
      this.clientes.delete(id);
      this.listas.delete(id);
      if (err instanceof PrecisaEntrar) this.www.set(id, err.www);
      this.erros.set(id, err instanceof PrecisaEntrar ? (c.entrada === 'token' ? 'o token não foi aceito' : 'entre com a conta') : (err as Error).message.slice(0, 200));
      throw err;
    }
  }
  async chamar(id: string, ferramenta: string, args: Record<string, unknown>): Promise<RespostaMcp> {
    const c = this.achar(id);
    if (!c) throw new Error(`a ferramenta ${id} não está cadastrada`);
    const cliente = this.cliente(c);
    try {
      const r = await cliente.chamar(ferramenta, args);
      if (this.clientes.get(id) === cliente) this.erros.delete(id);
      return r;
    } catch (err) {
      if (this.clientes.get(id) !== cliente) throw err;
      cliente.fechar();
      this.clientes.delete(id);
      // Um pedido errado do bot não quer dizer que o app caiu: só o acesso recusado marca o app.
      if (err instanceof PrecisaEntrar) {
        this.listas.delete(id);
        this.www.set(id, err.www);
        this.erros.set(id, c.entrada === 'token' ? 'o token não foi aceito' : 'entre com a conta');
      }
      throw err;
    }
  }
  /** Endereço para o Joel entrar com a conta dele. */
  async entrar(id: string, volta: string): Promise<string> {
    const c = this.achar(id);
    if (!c?.url) throw new Error('essa ferramenta não entra com conta');
    if (!this.www.has(id)) {
      const geracao = this.geracoes.get(id);
      const cliente = this.cliente(c);
      const erro = await cliente.listar().then(() => null, (e) => e);
      if (geracao !== this.geracoes.get(id) || this.clientes.get(id) !== cliente) throw new Error('Esta tentativa de entrada foi cancelada.');
      if (erro instanceof PrecisaEntrar) this.www.set(id, erro.www);
    }
    this.clientes.get(id)?.fechar();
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
