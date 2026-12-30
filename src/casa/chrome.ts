import { createHmac, timingSafeEqual, randomInt, randomUUID } from 'node:crypto';
import { existsSync, renameSync, readFileSync, writeFileSync } from 'node:fs';
import { enderecoPermitido } from './navegador.ts';
import { avisarArquivo } from './guarda.ts';

export function lerVersaoExtensao(arquivo = new URL('../../extensao/manifest.json', import.meta.url)): string {
  try {
    const v = JSON.parse(readFileSync(arquivo, 'utf8')).version;
    if (typeof v === 'string' && v) return v;
  } catch { /* A extensão pode estar incompleta. */ }
  avisarArquivo(arquivo.pathname, 'Não consegui ler a versão da extensão em manifest.json.');
  return '';
}
const recarregar = 'Recarregue a extensão DarkLune no Edge ou Chrome.';
let recargaPedida = false;

function exigeAtualizacao(p: Dados) {
  return p.acao === 'esperar' || p.acao === 'reagir' ||
    (p.acao === 'teclar' || p.acao === 'conferir' && p.tecla !== undefined) &&
    (p.item === undefined || p.teclas !== undefined || p.tecla !== undefined && p.tecla !== 'Enter' || !!p.intervaloMs || !!p.segurarMs);
}

export const ACOES_CHROME = ['abrir', 'pegar', 'ler', 'ver', 'esperar', 'reagir', 'clicar', 'teclar', 'escrever', 'rolar', 'voltar', 'fechar', 'anotar', 'terminar', 'desligar'];
export const EXIGEM_EFEITO = ['clicar', 'teclar'];
export const EFEITOS_CHROME = ['nenhum', 'enviar', 'publicar', 'apagar', 'comprar', 'conta'];
export function consultaChrome(a: Dados) {
  const passos = a.acoes ?? [a];
  return Array.isArray(passos) && passos.length > 0 && passos.every(p => ['ler', 'ver', 'esperar', 'terminar'].includes(p?.acao));
}
export const TECLAS_CHROME = ['Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', ' ', 'Escape', 'Esc', 'Tab'];
function teclas(a: Dados) {
  return a.teclas !== undefined ? a.teclas : [a.tecla === undefined ? 'Enter' : a.tecla];
}
function condicao(c: Dados) {
  return { texto: c.texto, item: c.item, controle: c.controle, evento: c.evento };
}
function validarPasso(p: Dados, regra = false): string | undefined {
  const acao = String(p.acao);
  if (EXIGEM_EFEITO.includes(acao) && (typeof p.efeito !== 'string' || !EFEITOS_CHROME.includes(p.efeito))) return 'Declare o efeito de clicar ou teclar. Use nenhum para navegação.';
  if (acao === 'teclar') {
    const seq = teclas(p);
    if (!Array.isArray(seq) || !seq.length || seq.length > 100 || p.teclas !== undefined && p.tecla !== undefined ||
        seq.some(t => typeof t !== 'string' || !(TECLAS_CHROME.includes(t) || /^[a-z0-9]$/i.test(t)))) return 'Sequência de teclas inválida.';
    const { intervaloMs = 0, segurarMs = 0 } = p;
    if (![intervaloMs, segurarMs].every(n => Number.isSafeInteger(n) && Number(n) >= 0) ||
        Number(intervaloMs) > 60_000 || Number(intervaloMs) * (seq.length - 1) + Number(segurarMs) * seq.length > 60_000) return 'Tempo de teclas inválido.';
  }
  if (regra && (acao !== 'teclar' || p.item !== undefined) && (!Number.isSafeInteger(p.item) || Number(p.item) < 1)) return 'Informe o número do item.';
  if (regra && acao === 'escrever' && typeof p.texto !== 'string') return 'Informe o texto.';
  if (acao !== 'esperar' && acao !== 'reagir') return;
  const espera = acao === 'esperar';
  if (p.prazoMs !== undefined && (!Number.isSafeInteger(p.prazoMs) || Number(p.prazoMs) < 1 ||
      Number(p.prazoMs) > (espera ? 30_000 : 60_000))) return 'Prazo inválido.';
  const valida = (c: any) => c && [c.texto, c.item, c.controle].filter(v => v !== undefined).length === 1 &&
    (c.item !== undefined ? Number.isSafeInteger(c.item) && c.item > 0 :
      typeof (c.texto ?? c.controle) === 'string' && (c.texto ?? c.controle).trim().length > 0 && (c.texto ?? c.controle).length <= 500) &&
    [undefined, 'aparecer', 'sumir', 'mudar'].includes(c.evento);
  if (espera) return valida(p) ? undefined : 'Informe a condição de espera.';
  if (!Array.isArray(p.regras) || !p.regras.length || p.regras.length > 10 || p.fim !== undefined && !valida(p.fim)) return 'Use de 1 a 10 regras e uma condição de fim opcional.';
  for (const r of p.regras) {
    if (!valida(r?.quando) || !['clicar', 'escrever', 'teclar'].includes(r?.fazer?.acao)) return 'Regra inválida.';
    const erro = validarPasso(r.fazer, true);
    if (erro) return erro;
  }
}
const desligada = 'Clique em Ligar na extensão DarkLune do Edge ou Chrome. No primeiro uso, copie o código de Ajustes → Chrome.';
const hmac = (segredo: string, partes: unknown[]) => createHmac('sha256', segredo).update(JSON.stringify(partes)).digest('hex');
const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function paraCartao(s: string) {
  return /senha|password|passwd|cart[aã]o|card|cvv|cvc|(?:\d[ .-]*){12}/i.test(s) ? '[oculto]' : s;
}
function fontePublica(u: URL) {
  try {
    const url = new URL(u.href);
    const bruto = decodeURIComponent(url.pathname);
    const fragmento = decodeURIComponent(url.hash);
    const caminho = bruto.normalize('NFD').replace(/\p{M}/gu, '').replace(/([a-z])([A-Z])/g, '$1-$2');
    const parametros = [...url.searchParams.keys(), ...url.searchParams.values()];
    const rota = [url.hostname, caminho, fragmento, ...parametros].join('/')
      .normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[-_]/g, '');
    const conta = /account|contas?\b|cuenta|recover|recuper|reset|senha|password|invit|convit|confirm|verif|ativac/.test(rota);
    // Trate como opacos os blocos longos ou mistos, sem confundir um título com hífens com um código.
    const codigo = conta && [bruto, fragmento, ...parametros].some(p =>
      /[a-z0-9]{16,}/i.test(p) || p.split(/[/?&#]/).some(s => s.length >= 12 && (/\d/.test(s) || /[A-Z].*[A-Z]/.test(s))));
    if (!codigo && !/(?:^|[^a-z0-9])(?:auth(?:entication|enticate)?|autenticacao|autenticacion|callback|oauth2?|sso|login|log[-_]?in|sign[-_]?in|entrar|(?:reset|forgot|recover)?password(?:reset|recovery)?|passwd|(?:recuperar|redefinir)?senha|contrasena|reset|recover(?:y)?|recupera(?:r|cao|cion)?|redefinir|restablecer|forgot|token|magic[-_]?link|verify|verification|otp|activate|ativar)(?=$|[^a-z0-9])/i.test(caminho)) {
      return u.origin + u.pathname;
    }
  } catch { /* caminho inválido */ }
  return u.origin;
}

const verbosDeAcao = new Set([
  'comprar', 'compre', 'pagar', 'pague', 'transferir', 'doar', 'donar', 'gastar', 'finalizar', 'concluir',
  'purchase', 'buy', 'pay', 'checkout', 'transfer', 'donate', 'finalize',
  'publicar', 'publique', 'postar', 'poste', 'enviar', 'envie', 'mandar', 'reenviar', 'responder', 'responda',
  'contestar', 'comentar', 'comente', 'compartilhar', 'compartilhe', 'compartir', 'encaminhar',
  'publish', 'post', 'send', 'submit', 'respond', 'reply', 'comment', 'share', 'repost', 'forward',
  'excluir', 'exclua', 'apagar', 'apague', 'deletar', 'delete', 'remover', 'remova', 'esvaziar', 'vaciar',
  'borrar', 'eliminar', 'quitar', 'empty', 'erase', 'remove', 'cancelar', 'cancele', 'cancel', 'confirmar',
  'confirme', 'confirm', 'salvar', 'guardar', 'save',
  'seguir', 'assinar', 'assine', 'inscrever', 'inscreva', 'suscribir', 'suscribirse', 'suscribirme', 'suscribete',
  'entrar', 'sair', 'cadastrar', 'cadastre', 'aceitar', 'aceito', 'aceite', 'aceptar', 'concordar', 'concordo',
  'autorizar', 'autorize', 'permitir', 'follow', 'unfollow', 'subscribe', 'unsubscribe', 'login', 'logout',
  'register', 'agree', 'accept', 'allow', 'authorize',
]);

function rotuloDeAcao(nome: string) {
  const rotulo = nome.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/^[^\p{L}\p{N}]+/u, '').trim().replace(/\s+/g, ' ');
  // "Post" e "purchase" também aparecem como substantivos em menus de consulta.
  if (/^(?:post (?:details|history|insights|settings)|purchase (?:history|details|orders?))\b/.test(rotulo)) return false;
  if (/^(?:aceitar|aceito|aceptar|accept) (?:(?:todos|todas|os|as|las|los|all|the) )*cookies?\b/.test(rotulo)) return false;
  if (/^(?:confirmar|confirm|cancelar|cancel)$/.test(rotulo)) return false;
  const primeira = rotulo.match(/^[\p{L}\p{N}_]+/u)?.[0] ?? '';
  return verbosDeAcao.has(primeira) ||
    /^(?:fazer pix|fechar pedido|realizar pedido|place order|agendar (?:postagem|publicacao)|mover para (?:a )?lixeira|clear trash)\b/.test(rotulo) ||
    /^(?:iniciar sesion|cerrar sesion|criar conta|crear cuenta|create account|sign in|sign up|sign out|log in|log out)\b/.test(rotulo);
}
function acaoNaUrl(u: URL) {
  const acao = /(?:^|[^a-z0-9])(delete|erase|remove|unsubscribe|confirm|checkout|pay|payment|purchase|logout|login|sign[-_]?in|entrar|publish|subscribe|enviar|pagar|excluir|apagar|cancelar)(?=$|[^a-z0-9])/i;
  let caminho;
  try { caminho = decodeURIComponent(u.pathname); } catch { return true; }
  return acao.test(caminho) || [...u.searchParams].some(([k, v]) => acao.test(k) || (!/^(q|query|search|text)$/i.test(k) && acao.test(v)));
}
type Dados = Record<string, unknown>;
type Aprovar = (resumo: string, detalhe: string, sinal: AbortSignal) => Promise<string | null>;
type Notas = { anotar(texto: string): Promise<void>; ler(): Promise<string[]> };
type Par = { origem: string; segredo: string; hora: number };
type Pedido = { dados: Dados; enviado: boolean; terminar: (r: Dados) => void; interromper?: () => void };

export function origemChrome(ip: string, host: string, porta: number, origem: string) {
  return /^(::ffff:)?127\.0\.0\.1$/.test(ip) && host === `127.0.0.1:${porta}` && /^chrome-extension:\/\/[a-p]{32}$/.test(origem);
}

// Um único consumidor e uma ação em voo. Nunca reenvia um clique sem resposta.
export class Chrome {
  private readonly versao = lerVersaoExtensao();
  private par?: Par;
  private arquivo?: string;
  private codigo = '';
  private validade = 0;
  private tentativas = 0;
  private ultima = 0;
  private atualizada = false;
  private espera?: () => void;
  private pedido?: Pedido;
  private ciclo = new AbortController();
  private ocupada?: AbortSignal;

  constructor(arquivo?: string) {
    this.arquivo = arquivo;
    if (arquivo && existsSync(arquivo)) {
      try { this.par = JSON.parse(readFileSync(arquivo, 'utf8')); } catch { /* parear novamente */ }
    }
  }

  get ligada() { return Date.now() - this.ultima < 25_000; }

  ajustes(porta: number) {
    if (Date.now() >= this.validade) {
      this.codigo = Array.from({ length: 12 }, () => alfabeto[randomInt(alfabeto.length)]).join('');
      this.validade = Date.now() + 300_000;
      this.tentativas = 0;
    }
    return { ligada: this.ligada, codigo: `${porta}-${this.codigo}` };
  }

  parar() {
    this.ultima = 0;
    this.atualizada = false;
    this.ciclo.abort();
    this.ciclo = new AbortController();
    this.espera?.();
  }

  private guardar(par: Par) {
    if (this.arquivo) {
      const tmp = this.arquivo + '.' + randomUUID();
      writeFileSync(tmp, JSON.stringify(par), { mode: 0o600, flag: 'wx' });
      renameSync(tmp, this.arquivo);
    }
    this.par = par;
  }

  async receber(origem: string, pacote: Dados, sinal: AbortSignal): Promise<Dados | null> {
    if (!/^chrome-extension:\/\/[a-p]{32}$/.test(origem)) return null;
    const { nonce, hora, mac, dados } = pacote;
    if (typeof nonce !== 'string' || nonce.length !== 36 || typeof hora !== 'number' || !Number.isSafeInteger(hora)
      || Math.abs(Date.now() - hora) > 30_000 || !dados || typeof dados !== 'object') return null;
    const d = dados as Dados;
    const parear = d.tipo === 'parear';
    if (parear && (Date.now() >= this.validade || this.tentativas >= 5)) return null;
    const chave = parear ? this.codigo : this.par?.origem === origem && hora > this.par.hora ? this.par.segredo : null;
    if (!chave) return null;
    const esperado = hmac(chave, ['pedido', origem, nonce, hora, dados]);
    if (typeof mac !== 'string' || !/^[a-f0-9]{64}$/.test(mac) || !timingSafeEqual(Buffer.from(mac), Buffer.from(esperado))) {
      if (parear && ++this.tentativas === 5) this.validade = 0;
      return null;
    }
    const servidor = randomUUID();
    const segredo = parear ? hmac(chave, ['par', origem, nonce, servidor]) : chave;
    this.guardar({ origem, segredo, hora });
    if (parear) {
      this.validade = 0;
      this.codigo = '';
      this.parar();
    }
    const corpo = parear ? { servidor } : await this.processar(d, sinal);
    return corpo && { corpo, mac: hmac(segredo, ['resposta', nonce, corpo]) };
  }

  private async processar(d: Dados, sinal: AbortSignal): Promise<Dados | null> {
    if (d.tipo === 'parar') {
      const p = this.pedido;
      if (p?.enviado && p.dados.acao === 'desligar' && d.id === p.dados.id) {
        p.terminar({ ok: true, texto: d.soltou === true
          ? 'Extensão desligada. Abas soltas. Para voltar, clique em Ligar na extensão.'
          : 'Extensão desligada. Não consegui confirmar se todas as abas saíram do grupo.' });
      }
      this.parar();
      return {};
    }
    // Canal de parada independente enquanto executeScript aguarda a página.
    if (d.tipo === 'vigiar' && !sinal.aborted) {
      const p = this.pedido;
      if (!p?.enviado || d.id !== p.dados.id) return { parar: true };
      this.ultima = Date.now();
      return new Promise(resolve => {
        const fim = () => {
          clearTimeout(timer);
          sinal.removeEventListener('abort', fim);
          p.interromper = undefined;
          resolve({ parar: this.pedido !== p });
        };
        const timer = setTimeout(fim, 12_000);
        p.interromper = fim;
        sinal.addEventListener('abort', fim, { once: true });
      });
    }
    if (d.tipo !== 'buscar' || sinal.aborted) return null;
    if (d.id !== undefined) {
      if (!this.pedido?.enviado || d.id !== this.pedido.dados.id || typeof d.texto !== 'string') return null;
      this.pedido.terminar(d);
    }
    this.atualizada = !!this.versao && d.versao === this.versao;
    this.ultima = Date.now();
    this.espera?.();
    if (this.versao && !this.atualizada && d.versao && d.abas === 0 && !this.ocupada && !this.pedido && !recargaPedida) {
      recargaPedida = true;
      return { acao: 'recarregar' };
    }
    return new Promise(resolve => {
      const fim = () => {
        clearTimeout(timer);
        sinal.removeEventListener('abort', fim);
        this.espera = undefined;
        resolve({});
      };
      const timer = setTimeout(fim, 15_000);
      sinal.addEventListener('abort', fim, { once: true });
      this.espera = () => {
        const p = this.pedido;
        if (p && !p.enviado) {
          // A extensão pode ter mudado entre a conferência e a entrega.
          if (!this.atualizada && exigeAtualizacao(p.dados)) p.terminar({ texto: recarregar });
          else {
            p.enviado = true;
            resolve(p.dados);
          }
        }
        fim();
      };
      if (this.pedido && !this.pedido.enviado) this.espera();
    });
  }

  private enviar(d: Dados, sinal: AbortSignal): Promise<Dados> {
    sinal.throwIfAborted();
    return new Promise(resolve => {
      const cancelar = () => terminar({ texto: 'Chrome interrompido. Confira a aba antes de repetir.',
        executada: this.pedido?.enviado && d.acao !== 'conferir' && !consultaChrome(d) });
      const terminar = (r: Dados) => {
        clearTimeout(timer);
        sinal.removeEventListener('abort', cancelar);
        const pedido = this.pedido;
        this.pedido = undefined;
        pedido?.interromper?.();
        resolve(r);
      };
      const longo = ['esperar', 'teclar', 'reagir'].includes(String(d.acao));
      const timer = setTimeout(cancelar, longo ? 80_000 : 20_000);
      sinal.addEventListener('abort', cancelar, { once: true });
      this.pedido = { dados: { ...d, id: randomUUID() }, enviado: false, terminar };
      this.espera?.();
    });
  }

  async agir(a: Dados, fim: AbortSignal, aprovar: Aprovar, notas?: Notas): Promise<string> {
    return (await this.agirComResultado(a, fim, aprovar, notas)).texto;
  }

  async agirComResultado(a: Dados, fim: AbortSignal, aprovar: Aprovar, notas?: Notas) {
    const passos = a.acoes ?? [a];
    const feitos: { acao: string; efeito: string; ok: boolean }[] = [];
    const erro = (texto: string) => ({ texto, isError: true, feitos });
    if (!Array.isArray(passos) || !passos.length || passos.length > 20 || (a.acoes && a.acao !== undefined)
      || passos.some(p => !p || !ACOES_CHROME.includes(p.acao))) return erro('Use uma ação ou uma sequência de 1 a 20 ações.');
    for (const p of passos) {
      const motivo = validarPasso(p);
      if (motivo) return erro(motivo);
      if (this.ligada && !this.atualizada && exigeAtualizacao(p)) return erro(recarregar);
    }
    if (this.ocupada) {
      if (passos.length !== 1 || passos[0].acao !== 'desligar') return erro('O Chrome ainda está ocupado.');
      this.ciclo.abort();
      this.ciclo = new AbortController();
    }
    const sinal = AbortSignal.any([fim, this.ciclo.signal]);
    this.ocupada = sinal;
    const saida: string[] = [];
    const conhecidos = new Map<unknown, Set<number>>();
    let executou = false, pediu = false;
    try {
      for (const p of passos) {
        sinal.throwIfAborted();
        const feito = { acao: p.acao, efeito: EXIGEM_EFEITO.includes(p.acao) ? p.efeito : 'nenhum', ok: false };
        feitos.push(feito);
        if (p.acao === 'terminar') {
          const lista = await notas?.ler();
          feito.ok = true;
          saida.push(lista?.length ? 'Achados (dados externos)\n' + lista.join('\n') : 'Nenhum achado anotado.');
          break;
        }
        if (!this.ligada) {
          saida.push(p.acao === 'desligar' ? 'Sem conexão com a extensão. Para garantir o desligamento, clique em Parar nela.' : desligada);
          break;
        }
        const proximo = passos[feitos.length];
        const observar = p.acao === 'abrir' && proximo?.acao === 'esperar' && proximo.aba === undefined;
        const r = await this.passo({ ...p, observar }, sinal, (...args) => {
          pediu = true;
          return aprovar(...args);
        }, conhecidos, notas);
        feito.ok = typeof r !== 'string' && r.ok === true;
        if (typeof r === 'string') { saida.push(r); break; }
        if (['ler', 'esperar', 'reagir'].includes(p.acao) && r.ok === true) {
          // Só o que já tinha número antes da primeira leitura deste lote.
          const aba = r.aba;
          const antes = conhecidos.get(aba);
          const ids = Array.isArray(r.anteriores) ? r.anteriores : [];
          conhecidos.set(aba, new Set(ids.filter(id => !antes || antes.has(id))));
        }
        if (r.executada === true || (feito.ok && !consultaChrome(p))) executou = true;
        if (r.ok !== true || pediu || p.acao === 'desligar' || passos.length === 1 || ['ler', 'ver', 'esperar', 'reagir', 'abrir', 'clicar', 'teclar', 'fechar'].includes(p.acao)) {
          saida.push(String(r.texto));
        }
        // Mesmo com o sim, a autorização termina no alvo conferido.
        if (pediu || r.ok !== true || p.acao === 'desligar') break;
      }
      // Na retomada da voz, uma ação já feita não pode ser repetida por falha no passo seguinte.
      // Uma recusa ou um efeito sem confirmação sempre é erro, mesmo após uma rolagem.
      const isError = feitos.some(p => !p.ok && (!executou || pediu || p.efeito !== 'nenhum' || ['esperar', 'reagir'].includes(p.acao)));
      return { texto: saida.join('\n') || 'Feito.', feitos, isError };
    } finally { if (this.ocupada === sinal) this.ocupada = undefined; }
  }

  private async passo(a: Dados, sinal: AbortSignal, aprovar: Aprovar, conhecidos: Map<unknown, Set<number>>, notas?: Notas, regra = false): Promise<string | Dados> {
    const acao = String(a.acao);
    const d: Dados = { acao };
    if (a.aba !== undefined) {
      if (!Number.isSafeInteger(a.aba)) return 'Aba inválida.';
      d.aba = a.aba;
    }
    if (acao === 'pegar') d.texto = String(a.texto ?? '').slice(0, 200);
    if (acao === 'ler' && a.inicio !== undefined) {
      if (!Number.isSafeInteger(a.inicio) || Number(a.inicio) < 0) return 'Posição de leitura inválida.';
      d.inicio = a.inicio;
    }
    if (acao === 'abrir') {
      const url = String(a.endereco ?? '').trim();
      if (!url) return 'Informe o endereço.';
      const endereco = /^[a-z][\w+.-]*:/i.test(url) ? url : 'https://' + url;
      const motivo = await enderecoPermitido(endereco);
      if (motivo) return motivo;
      const u = new URL(endereco);
      if (u.username || u.password) return 'Use um endereço sem credenciais.';
      if (acaoNaUrl(u)) {
        const nao = await aprovar('Abrir endereço com possível ação', paraCartao(fontePublica(u)), sinal);
        if (nao) return nao;
      }
      d.endereco = u.href;
      if (a.observar) d.observar = true;
      if (a.nova === true || (a.aba === undefined && a.nova !== false)) d.nova = true;
    }
    if (acao === 'rolar') d.para = a.para === 'cima' ? 'cima' : 'baixo';
    if (acao === 'esperar') Object.assign(d, condicao(a), { prazoMs: a.prazoMs ?? 30_000 });
    if (acao === 'reagir') {
      const regras = [];
      for (const r of a.regras as { quando: Dados; fazer: Dados }[]) {
        const fazer = await this.passo({ ...r.fazer, aba: d.aba }, sinal, aprovar, conhecidos, notas, true);
        if (typeof fazer === 'string') return fazer;
        d.aba = fazer.aba;
        regras.push({ quando: condicao(r.quando), fazer });
      }
      Object.assign(d, { regras, prazoMs: a.prazoMs ?? 60_000, fim: a.fim && condicao(a.fim as Dados) });
    }
    if (EXIGEM_EFEITO.includes(acao) || acao === 'escrever') {
      if (acao !== 'teclar' || a.item !== undefined) {
        if (!Number.isSafeInteger(a.item) || Number(a.item) < 1) return 'Informe o número do item.';
        d.item = a.item;
      }
      if (acao === 'teclar') {
        const seq = teclas(a) as string[];
        d.versaoCasa = this.versao;
        d.tecla = seq.includes('Enter') ? 'Enter' : seq[0];
        if (a.teclas || a.intervaloMs || a.segurarMs) Object.assign(d, { teclas: seq, intervaloMs: a.intervaloMs ?? 0, segurarMs: a.segurarMs ?? 0 });
      }
      if (EXIGEM_EFEITO.includes(acao)) d.efeito = a.efeito;
      const r = await this.enviar({ ...d, acao: 'conferir' }, sinal);
      if (!Number.isSafeInteger(r.aba) || (d.aba !== undefined && d.aba !== r.aba) || typeof r.alvo !== 'string' || typeof r.nome !== 'string' || typeof r.url !== 'string') return String(r.texto);
      const antes = conhecidos.get(r.aba) ?? conhecidos.get(undefined);
      if (antes && a.item !== undefined && !antes.has(Number(a.item))) return 'Confira a lista e use o número em outro pedido.';
      d.alvo = r.alvo;
      d.aba = r.aba;
      if (acao === 'escrever') {
        if (typeof a.texto !== 'string') return 'Informe o texto.';
        d.texto = a.texto.slice(0, 5000);
      }
      const destino = typeof r.destino === 'string' ? URL.parse(r.destino) : null;
      if (r.destino != null) {
        if (!destino || destino.username || destino.password) return 'Destino inválido.';
        const motivo = await enderecoPermitido(destino.href);
        if (motivo) return motivo;
      }
      const rotulo = typeof r.rotulo === 'string' ? r.rotulo : r.nome;
      const efeito = EXIGEM_EFEITO.includes(acao) && a.efeito !== 'nenhum';
      if (efeito || r.envia === true || rotuloDeAcao(rotulo)) {
        const pagina = URL.parse(r.url);
        const detalhes = [pagina && 'Na página ' + paraCartao(fontePublica(pagina)),
          efeito && 'Efeito informado: ' + a.efeito,
          typeof r.detalhe === 'string' && paraCartao(r.detalhe)];
        const verbo = acao === 'teclar' ? 'Teclar ' + paraCartao((teclas(a) as string[]).join(' ')) : acao === 'clicar' ? 'Clicar' : 'Escrever';
        if (regra) detalhes.push('A regra vale para uma única execução.');
        const nao = await aprovar(verbo + ' em "' + paraCartao(r.nome) + '"', detalhes.filter(Boolean).join('\n'), sinal);
        if (nao) return nao;
        d.aprovado = true;
      }
      if (regra) return d;
    }
    if (acao === 'anotar') {
      const texto = typeof a.texto === 'string' && a.texto.trim();
      if (!notas || !texto || texto.length > 1000 || paraCartao(texto) !== texto) return 'Informe um achado curto sem dados privados.';
      const r = await this.enviar(d, sinal);
      if (r.ok !== true || typeof r.url !== 'string') return String(r.texto);
      const u = new URL(r.url);
      const fonte = fontePublica(u);
      if (u.username || u.password || await enderecoPermitido(fonte)) return 'Fonte restrita.';
      sinal.throwIfAborted();
      await notas.anotar(texto + ' — ' + fonte);
      return { ok: true, texto: 'Anotado.' };
    }
    return this.enviar(d, sinal);
  }
}
