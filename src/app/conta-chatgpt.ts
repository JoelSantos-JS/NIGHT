// "Entrar com o ChatGPT" para a voz, sem passar pelo Codex: o mesmo login de navegador que o Codex usa (OAuth 2 com
// PKCE), respondido em http://localhost:1455/auth/callback, e a chamada que abre a voz ao vivo. Trazido do Soaken.
//
// As chaves ficam no cofre deste computador e nunca vão para a tela, para um bot nem para o log. É um login só do
// DarkLune: não lê nem mexe no do Codex (a chave de renovar vale uma vez só; dividir derrubaria um dos dois).

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { MedidaVoz } from './medida-voz.ts';
import { lerConsumoVoz } from '../agents/consumo.ts';

type ConsumoVoz = ReturnType<typeof lerConsumoVoz> & { minutosDeVoz?: number };
const CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann';
const ORIGEM = 'darklune';
const VERSAO = '0.1.0';
const PORTA = 1455;
const VOLTA = '/auth/callback';
const PRAZO_LOGIN_MS = 5 * 60_000;
/** Renova um pouco antes de vencer: ligação nenhuma começa com chave morrendo. */
const MARGEM_MS = 2 * 60_000;
export const URL_DA_VOZ = 'https://chatgpt.com/backend-api/codex/realtime/calls?intent=quicksilver&architecture=avas';
/** Da mais nova para a que sempre funcionou: a conta que recusar uma segue na próxima. */
export const MODELOS_DA_VOZ = ['gpt-live-1.2', 'gpt-live-1-codex'];
/** Voz que toda conta tem: a reserva quando a conta recusa a do bot. */
export const VOZ_RESERVA = 'cove';
/** Erros da oferta, da voz ou da conexão não dizem nada sobre o modelo. */
export function recusouModelo(detalhe: string): boolean {
  return /\b(?:invalid_model|unsupported_model|model_(?:not_found|unsupported|not_supported|not_allowed|not_available|access_denied|permission_denied|unavailable))\b/i.test(detalhe)
    || /(?:invalid|unsupported|unknown) model\b|\bmodel\b[^\n]{0,80}(?:not (?:available|supported|allowed|found)|does not exist|access denied)|(?:no|not have) access to (?:the )?model\b/i.test(detalhe);
}

const SDP_MAX = 262_144;

export type MotivoDaConta = 'login' | 'limite' | 'sem-voz' | 'conexao' | 'prazo' | 'ocupado';
const FRASE: Record<MotivoDaConta, string> = {
  login: 'O login do ChatGPT para a voz venceu. Entre de novo em Ajustes, Voz.',
  limite: 'O limite de voz da sua conta do ChatGPT acabou por agora. Tente mais tarde ou escreva.',
  'sem-voz': 'A conta do ChatGPT não liberou a voz ao vivo agora.',
  conexao: 'Não consegui falar com o ChatGPT. Confira a internet e tente de novo.',
  prazo: 'O ChatGPT demorou demais para abrir a voz. Tente de novo.',
  ocupado: 'Outro programa está no meio de um login do ChatGPT neste computador. Termine ou feche o outro e tente de novo.',
};
export class FalhaDaConta extends Error { constructor(readonly motivo: MotivoDaConta) { super(FRASE[motivo]); } }

export interface ChavesDaConta { access: string; refresh: string; vence: number; conta: string }
export interface GuardaDaConta { ler(): string | null; guardar(v: string): void; tirar(): void }
export interface OpcoesDaConta { guarda: GuardaDaConta; fetch?: typeof fetch; auth?: string; porta?: number; agora?: () => number }

function dentroDoToken(token: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'));
    return v && typeof v === 'object' ? v as Record<string, unknown> : {};
  } catch { return {}; }
}
const idDaConta = (token: string): unknown => (dentroDoToken(token)['https://api.openai.com/auth'] as { chatgpt_account_id?: unknown } | undefined)?.chatgpt_account_id;

export function chavesDe(json: unknown, agora: number, antes?: ChavesDaConta): ChavesDaConta {
  const b = json && typeof json === 'object' ? json as Record<string, unknown> : {};
  const t = (k: string) => (typeof b[k] === 'string' ? b[k] as string : '');
  const access = t('access_token'); const refresh = t('refresh_token') || antes?.refresh || ''; const dura = Number(b.expires_in);
  if (!access || !refresh || !(dura > 0)) throw new FalhaDaConta('login');
  const conta = String(idDaConta(access) ?? idDaConta(t('id_token')) ?? antes?.conta ?? '');
  if (!conta) throw new FalhaDaConta('sem-voz');
  return { access, refresh, vence: agora + dura * 1000, conta };
}

const PAGINA = (titulo: string, texto: string) => `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>${titulo}</title>
<body style="font-family:system-ui;background:#0b0b0d;color:#f2f2f4;display:grid;place-items:center;height:100vh;margin:0">
<main style="text-align:center"><h1 style="font-size:20px">${titulo}</h1><p>${texto}</p></main></body></html>`;

interface Entrando { server: Server; state: string; segredo: string; volta: string; timer: NodeJS.Timeout; fim: (ok: boolean) => void; url: string }

export class ContaChatGpt {
  private entrando: Entrando | null = null;
  private renovando: Promise<ChavesDaConta> | null = null;
  /** Muda quando a pessoa entra ou sai: renovação pedida antes disso não grava nem apaga nada. */
  private geracao = 0;
  private login = new AbortController();
  private readonly pedir: typeof fetch;
  private readonly auth: string;
  private readonly agora: () => number;

  constructor(private readonly o: OpcoesDaConta) {
    this.pedir = o.fetch ?? fetch; this.auth = o.auth ?? 'https://auth.openai.com'; this.agora = o.agora ?? Date.now;
  }

  private ler(): ChavesDaConta | null {
    try {
      const v = JSON.parse(this.o.guarda.ler() ?? 'null') as ChavesDaConta | null;
      return v?.access && v.refresh && v.conta ? v : null;
    } catch { return null; }
  }
  get versaoDaConta(): number { return this.geracao; }
  get fimDoLogin(): AbortSignal { return this.login.signal; }
  get entrou(): boolean { return this.ler() !== null; }
  get noMeio(): boolean { return this.entrando !== null; }

  mesmaConta(id: string): boolean { return !!id && this.ler()?.conta === id; }

  private medida = new MedidaVoz();
  private proxima = 0;
  /** A espera longa dos eventos não fica presa na consulta do consumo. */
  acompanhar(compartilhada: () => boolean) {
    if (this.agora() >= this.proxima) {
      const vez = this.proxima = this.agora() + 60_000;
      void this.consumo(true).then(d => {
        if (!d || this.proxima !== vez) return;
        this.medida.medir(d, compartilhada());
        if (!d.limite) d.minutosDeVoz = this.medida.minutos(d);
      });
    }
    return this.ultima?.janelas.filter(j => !j.volta || Date.parse(j.volta) > this.agora());
  }

  pausarMedida() { this.proxima = 0; this.medida.pausar(); }

  private ultima: ConsumoVoz | null = null;
  private lendo: Promise<ConsumoVoz | null> | null = null;
  async consumo(forcar = false): Promise<ConsumoVoz | null> {
    if (!this.entrou) return null;
    if (this.lendo) return this.lendo;
    const agora = this.agora(), d = this.ultima;
    if (!forcar && d && agora >= Date.parse(d.em) && agora - Date.parse(d.em) < 60_000 &&
        !d.janelas.some(j => j.volta && Date.parse(j.volta) <= agora)) return d;
    const login = this.fimDoLogin;
    const controle = new AbortController();
    const signal = AbortSignal.any([login, controle.signal]);
    const consultar = async () => {
      const c = await this.chaves();
      signal.throwIfAborted();
      const r = await this.pedir('https://chatgpt.com/backend-api/wham/usage', {
        method: 'GET', redirect: 'error', signal,
        headers: { Authorization: 'Bearer ' + c.access, 'chatgpt-account-id': c.conta },
      });
      return r.ok ? r.json() : null;
    };
    // O prazo inclui a espera pela renovação, sem cancelar a chave de uso único.
    let timer: NodeJS.Timeout;
    const prazo = new Promise<null>(ok => { timer = setTimeout(() => { controle.abort(); ok(null); }, 10_000); });
    this.lendo = Promise.race([consultar().catch(() => null), prazo]).then(v => {
      if (login.aborted || !this.entrou) return null;
      const uso = lerConsumoVoz(v, this.agora());
      return this.ultima = { ...uso, minutosDeVoz: uso.limite ? undefined : this.medida.minutos(uso) };
    }).finally(() => { clearTimeout(timer); if (!login.aborted) this.lendo = null; });
    return this.lendo;
  }

  /** Abre a volta neste computador e devolve o endereço para abrir no navegador. Clicar de novo devolve o mesmo. */
  async entrar(): Promise<{ url: string; fim: Promise<boolean> }> {
    if (this.entrando) return { url: this.entrando.url, fim: Promise.resolve(false) };
    const segredo = randomBytes(32).toString('base64url'); const state = randomBytes(24).toString('base64url');
    const porta = this.o.porta ?? PORTA; const volta = `http://localhost:${porta}${VOLTA}`;
    let fim!: (ok: boolean) => void; const acabou = new Promise<boolean>((ok) => { fim = ok; });
    const server = createServer((req, res) => void this.voltou(req, res));
    await new Promise<void>((ok, falha) => {
      server.once('error', (e: NodeJS.ErrnoException) => falha(new FalhaDaConta(e.code === 'EADDRINUSE' ? 'ocupado' : 'conexao')));
      server.listen(porta, '127.0.0.1', ok);
    });
    const url = `${this.auth}/oauth/authorize?${new URLSearchParams({
      response_type: 'code', client_id: CLIENT_ID, redirect_uri: volta, scope: 'openid profile email offline_access',
      code_challenge: createHash('sha256').update(segredo).digest('base64url'), code_challenge_method: 'S256', state,
      id_token_add_organizations: 'true', codex_cli_simplified_flow: 'true', originator: ORIGEM,
    })}`;
    const timer = setTimeout(() => this.acabarLogin(false), PRAZO_LOGIN_MS); timer.unref();
    this.entrando = { server, state, segredo, volta, timer, fim, url };
    return { url, fim: acabou };
  }

  /** Quem usa a conta agora (a ligação aberta) desliga junto. */
  aoSair: (() => void) | null = null;
  sair(): void { this.acabarLogin(false); this.virar(); this.o.guarda.tirar(); this.aoSair?.(); }
  parar(): void { this.acabarLogin(false); }
  private virar(): void {
    this.ultima = this.lendo = null;
    this.proxima = 0;
    this.medida = new MedidaVoz();
    this.geracao++; this.renovando = null; this.modeloDaVoz = 0; this.contaDaVoz = null;
    const anterior = this.login;
    this.login = new AbortController();
    anterior.abort(new Error('A conta da voz mudou.'));
  }

  /** Chave boa para usar agora, renovada se precisar. */
  async chaves(): Promise<ChavesDaConta> {
    const c = this.ler();
    if (!c) throw new FalhaDaConta('login');
    if (c.vence - MARGEM_MS > this.agora()) return c;
    if (!this.renovando) {
      const minha: Promise<ChavesDaConta> = this.renovar(c).finally(() => { if (this.renovando === minha) this.renovando = null; });
      this.renovando = minha;
    }
    return this.renovando;
  }

  private async renovar(c: ChavesDaConta): Promise<ChavesDaConta> {
    const g = this.geracao;
    const r = await this.token({ grant_type: 'refresh_token', refresh_token: c.refresh, client_id: CLIENT_ID });
    if (g !== this.geracao) throw new FalhaDaConta('login');
    if (r.status === 400 || r.status === 401) { this.o.guarda.tirar(); throw new FalhaDaConta('login'); }
    if (!r.ok) throw new FalhaDaConta('conexao');
    const novas = chavesDe(await r.json().catch(() => null), this.agora(), c);
    if (g !== this.geracao) throw new FalhaDaConta('login');
    this.o.guarda.guardar(JSON.stringify(novas));
    return novas;
  }

  private token(campos: Record<string, string>): Promise<Response> {
    return this.pedir(`${this.auth}/oauth/token`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(campos).toString(), signal: AbortSignal.timeout(30_000),
    }).catch(() => { throw new FalhaDaConta('conexao'); });
  }

  private async voltou(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const e = this.entrando; const url = new URL(req.url ?? '/', 'http://localhost');
    if (!e || url.pathname !== VOLTA) { res.writeHead(404).end(); return; }
    const diz = (status: number, titulo: string, texto: string) => { res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(PAGINA(titulo, texto)); };
    // Volta velha ou forjada não derruba o login de verdade.
    if (url.searchParams.get('state') !== e.state) return diz(400, 'Login não reconhecido', 'Volte ao DarkLune e tente entrar de novo.');
    const code = url.searchParams.get('code');
    if (!code) { diz(400, 'Login cancelado', 'Volte ao DarkLune e tente entrar de novo.'); this.acabarLogin(false); return; }
    try {
      const r = await this.token({ grant_type: 'authorization_code', client_id: CLIENT_ID, code, code_verifier: e.segredo, redirect_uri: e.volta });
      if (!r.ok) throw new FalhaDaConta('login');
      const novas = chavesDe(await r.json().catch(() => null), this.agora());
      if (this.entrando !== e) return diz(400, 'Login cancelado', 'Volte ao DarkLune e tente entrar de novo.');
      this.virar(); this.o.guarda.guardar(JSON.stringify(novas));
      diz(200, 'Voz conectada', 'Pode fechar esta aba e voltar ao DarkLune.');
      this.acabarLogin(true);
    } catch {
      diz(500, 'Não deu para concluir o login', 'Volte ao DarkLune e tente entrar de novo.');
      if (this.entrando === e) this.acabarLogin(false);
    }
  }
  private acabarLogin(ok: boolean): void {
    const e = this.entrando; if (!e) return;
    this.entrando = null; clearTimeout(e.timer); e.server.close(); e.server.closeIdleConnections?.(); e.fim(ok);
  }

  /** Troca a oferta do navegador pela resposta da OpenAI. O áudio vai direto entre os dois; a chave fica aqui. */
  private modeloDaVoz = 0;
  private contaDaVoz: string | null = null;
  /** A conta às vezes aceita a ligação e só recusa depois, pelo canal. A próxima tentativa usa o modelo seguinte. */
  recusouNaAbertura(modelo: string | null): void {
    const n = MODELOS_DA_VOZ.indexOf(modelo ?? '');
    if (n < 0 || n + 1 >= MODELOS_DA_VOZ.length) return;
    console.error(`[voz] ${modelo} recusado depois de abrir`);
    this.modeloDaVoz = Math.max(this.modeloDaVoz, n + 1);
  }

  async abrirVoz(sdp: string, regra: string, voz: string): Promise<{ sdp: string; voz: string; modelo?: string }> {
    const geracao = this.geracao;
    const c = await this.chaves();
    if (geracao !== this.geracao) throw new FalhaDaConta('login');
    if (this.contaDaVoz && this.contaDaVoz !== c.conta) this.modeloDaVoz = 0;
    this.contaDaVoz = c.conta;
    const qual = this.modeloDaVoz, modelo = MODELOS_DA_VOZ[qual]!;
    const r = await this.pedir(URL_DA_VOZ, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${c.access}`, 'chatgpt-account-id': c.conta, 'OpenAI-Alpha': 'quicksilver=v2',
        'session-id': randomUUID(), 'thread-id': randomUUID(), 'x-session-id': randomUUID(),
        originator: ORIGEM, version: VERSAO, 'User-Agent': `DarkLune/${VERSAO}`, 'Content-Type': 'application/json',
      },
      // Só estes campos: a voz da conta recusa a sessão inteira se vier um que ela não conhece.
      body: JSON.stringify({ sdp, session: { model: modelo, instructions: regra, audio: { output: { voice: voz } }, delegation: { type: 'client', ack_filler: false } } }),
      signal: AbortSignal.timeout(22_000),
    }).catch((e: Error) => { throw new FalhaDaConta(e.name === 'TimeoutError' ? 'prazo' : 'conexao'); });
    const texto = await r.text().catch(() => '');
    if (geracao !== this.geracao || this.contaDaVoz !== c.conta) throw new FalhaDaConta('login');
    if (!r.ok) {
      const d = texto.slice(0, 2000);
      if (r.status === 401) throw new FalhaDaConta('login');
      if (r.status === 429 || /usage limit|rate.?limit|quota/i.test(d)) throw new FalhaDaConta('limite');
      if (voz !== VOZ_RESERVA && [400, 403, 422].includes(r.status) && (/voice/i.test(d) || d.toLowerCase().includes(voz))) return this.abrirVoz(sdp, regra, VOZ_RESERVA);
      if (qual + 1 < MODELOS_DA_VOZ.length && [400, 403, 404, 422].includes(r.status) && recusouModelo(d)) {
        console.error(`[voz] ${modelo} recusado (${r.status}): ${d.replace(/\s+/g, ' ').slice(0, 200)}`);
        this.modeloDaVoz = qual + 1;
        return this.abrirVoz(sdp, regra, voz);
      }
      throw new FalhaDaConta([400, 403, 404].includes(r.status) ? 'sem-voz' : 'conexao');
    }
    if (!texto.startsWith('v=0') || texto.length > SDP_MAX) throw new FalhaDaConta('sem-voz');
    return { sdp: texto, voz, modelo };
  }
}
