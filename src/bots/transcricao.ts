// Gravação da rodada (fase 1 do guia): o Claude roda com --output-format stream-json e o Codex com --json, e as
// duas saídas viram o mesmo resumo: mensagens, ferramentas usadas, arquivos lidos e escritos, skills lidas e
// tokens. É isso que vai para bots_rodadas e que o Dr. Lune lê depois.

import { textoDoResultado } from './circulo.ts';
import { ACOES_CHROME, consultaChrome, EFEITOS_CHROME, EXIGEM_EFEITO } from '../casa/chrome.ts';

export interface UsoDeFerramenta {
  nome: string;
  /** Arquivo, comando ou skill que a ferramenta usou (cortado em 300 letras). */
  alvo: string;
  /** Só quando a ferramenta devolveu erro. */
  erro?: true;
  /** Ferramenta de uso misto chamada apenas para consulta. */
  leitura?: true;
  /** Uma chamada do Claude ainda sem tool_result não confirma alteração. */
  pendente?: true;
  /** Ação do botão numerado na lista do navegador, sem guardar o conteúdo da página. */
  botao?: string;
  /** Operações identificadas antes de cortar argumentos longos. */
  operacoes?: string[];
  /** Recibo da extensão, sem texto digitado, endereços ou conteúdo lido. */
  feitos?: { acao: string; efeito: string; ok: boolean }[];
  /** O lote parou antes de confirmar uma alteração pedida. */
  alteracaoNaoConfirmada?: true;
  /** Só a classe do diagnóstico, sem gravar o conteúdo lido pela ferramenta. */
  diagnostico?: 'ausente' | 'testes' | 'tecnico';
  /** Código de saída do comando que falhou, quando a CLI diz. */
  codigo?: number;
}

export interface Tokens {
  entrada: number;
  saida: number;
  /** Lidos do cache (mais baratos). */
  cache: number;
}

export interface Transcricao {
  mensagens: string[];
  ferramentas: UsoDeFerramenta[];
  arquivosLidos: string[];
  arquivosEscritos: string[];
  skillsLidas: string[];
  /** A resposta final do bot. */
  resultado: string;
  tokens: Tokens | null;
  /** Linhas que não eram JSON (aviso da CLI, erro): só as últimas. */
  outros: string[];
  erro: boolean;
}

const LIMITE_MENSAGEM = 2000;
const LIMITE_FERRAMENTAS = 300;
const SKILL_NO_CAMINHO = /(?:\.claude|\.agents)[\\/]skills[\\/]([a-z0-9-]+)[\\/]SKILL\.md/gi;

const corta = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 3)}...` : s);

function nova(): Transcricao {
  return { mensagens: [], ferramentas: [], arquivosLidos: [], arquivosEscritos: [], skillsLidas: [], resultado: '', tokens: null, outros: [], erro: false };
}

function addUnico(lista: string[], v: string) {
  if (v && !lista.includes(v)) lista.push(v);
}

function skillsEm(texto: string, t: Transcricao) {
  for (const m of texto.matchAll(SKILL_NO_CAMINHO)) addUnico(t.skillsLidas, m[1]!.toLowerCase());
}

function ferramenta(t: Transcricao, nome: string, alvo: string, args?: Record<string, unknown>): UsoDeFerramenta {
  const uso: UsoDeFerramenta = { nome, alvo: corta(alvo, 300) };
  if (args && (((nome === 'mcp:night/parte_com' || nome === 'mcp__night__parte_com') && args.tipo === 'pesquisa')
    || ((nome === 'mcp:night/chrome' || nome === 'mcp__night__chrome') && consultaChrome(args)))) uso.leitura = true;
  if (alvo.length > 300) {
    const operacoes = operacoesDaPorta(nome, alvo);
    if (operacoes.length) uso.operacoes = operacoes;
  }
  if (t.ferramentas.length < LIMITE_FERRAMENTAS) t.ferramentas.push(uso);
  return uso;
}

export function operacoesDaPorta(nome: string, alvo: string): string[] {
  const ferramenta = /^(?:mcp__night__|mcp:night\/)(app_no_ar|navegador_escrever|app_usar|chrome)$/.exec(nome)?.[1];
  if (!ferramenta) return [];
  try {
    const args = JSON.parse(alvo);
    if (ferramenta === 'chrome') {
      // Só uma chamada avulsa tem o mesmo resultado que o clique. Um lote exige recibos por passo.
      return !args.acoes && EXIGEM_EFEITO.includes(args.acao) && typeof args.efeito === 'string' ? [args.efeito] : [];
    }
    if (ferramenta === 'app_no_ar') return args.internet === true ? ['publicar'] : [];
    if (ferramenta === 'navegador_escrever') return args.enter === true ? ['enviar'] : [];
    return typeof args.ferramenta === 'string' ? [corta(args.ferramenta, 128)] : [];
  } catch { return []; }
}

type PassoChrome = { acao?: string; efeito?: string; ok?: boolean };
type ReciboChrome = { feitos?: PassoChrome[] };
type ResultadoChrome = ReciboChrome & { structuredContent?: ReciboChrome; structured_content?: ReciboChrome };

function registrarChrome(uso: UsoDeFerramenta, args: PassoChrome & { acoes?: PassoChrome[] }, resultado?: ResultadoChrome) {
  const feitos = (resultado?.structured_content ?? resultado?.structuredContent ?? resultado)?.feitos;
  // Compatibilidade com chamadas avulsas anteriores ao recibo por passo.
  if (!Array.isArray(args.acoes) && !Array.isArray(feitos)) return;
  const acoes = Array.isArray(args.acoes) ? args.acoes : [args];
  uso.operacoes = [];
  for (const [i, p] of acoes.entries()) {
    if (!p?.acao || !ACOES_CHROME.includes(p.acao)) continue;
    const efeito = EXIGEM_EFEITO.includes(p.acao) ? p.efeito : 'nenhum';
    if (!efeito || !EFEITOS_CHROME.includes(efeito)) continue;
    const feito = Array.isArray(feitos) ? feitos[i] : undefined;
    if (feito?.acao === p.acao && (feito.efeito ?? 'nenhum') === efeito && typeof feito.ok === 'boolean') {
      (uso.feitos ??= []).push({ acao: p.acao, efeito, ok: feito.ok });
      if (feito.ok && efeito !== 'nenhum') uso.operacoes.push(efeito);
      if (!feito.ok) {
        if (efeito !== 'nenhum') uso.alteracaoNaoConfirmada = true;
        break;
      }
    } else if (efeito !== 'nenhum') uso.alteracaoNaoConfirmada = true;
  }
}

/** O navegador devolve a lista completa ou só as linhas que mudaram desde a última leitura. */
function registrarNavegacao(botoes: Map<number, string>, uso: UsoDeFerramenta, saida: string): void {
  if (uso.nome.endsWith('navegador_clicar')) {
    try {
      const acao = botoes.get(JSON.parse(uso.alvo).item);
      if (acao) uso.botao = acao;
    } catch { /* sem item identificável */ }
  }
  if (!saida.startsWith('Mesma página:')) botoes.clear();
  const lista = saida.match(/(?:^|\n)(?:O que dá para usar|Para usar):\r?\n([\s\S]*?)(?:\r?\n\r?\n|$)/)?.[1];
  for (const linha of lista?.split('\n') ?? []) {
    const m = /^\[(\d+)\] [^:]+:\s*(.*)/.exec(linha);
    if (!m) continue;
    const verbo = /^(enviar|send|publicar|publish|postar|pagar|pay|comprar|buy|transferir|transfer|apagar|excluir|delete|login)\b/i.exec(m[2]!)?.[1];
    if (verbo) botoes.set(Number(m[1]), verbo.toLowerCase());
    else botoes.delete(Number(m[1]));
  }
}

/** Código 1 pertence à busca somente se ela for o comando executado, sem encadeamento. */
function comandoDeBusca(alvo: string): boolean {
  const comando = alvo.trim().replace(/^"?(?:[^\s"]*[\\/])?(?:powershell|pwsh|bash|sh)(?:\.exe)?"?\s+-(?:command|l?c)\s+["']?/i, '');
  if (!/^(?:[^\s"']*[\\/])?(?:rg|grep)(?:\.exe)?(?:\s|$)/i.test(comando)) return false;
  return !/[|;&\r\n]/.test(comando.replace(/"[^"]*"|'[^']*'/g, ''));
}

/** null se a ferramenta não for uma busca. Preserve o código bruto na gravação. */
export function buscaVazia(f: UsoDeFerramenta): boolean | null {
  if ((f.nome !== 'comando' && f.nome !== 'Bash') || !comandoDeBusca(f.alvo)) return null;
  return f.codigo === 1 && !f.diagnostico;
}

function falhou(uso: UsoDeFerramenta | undefined, codigo: number | null, saida = '', stderr?: string) {
  if (!uso) return;
  uso.erro = true;
  if (codigo !== null) uso.codigo = codigo;
  if (codigo === 1 && (uso.nome === 'comando' || uso.nome === 'Bash') && comandoDeBusca(uso.alvo)) {
    // Quando a CLI mistura as saídas, desconte apenas o código que ela mesma acrescentou.
    const erro = typeof stderr === 'string' ? stderr : saida.replace(/^exit code 1\s*$/im, '');
    if (erro.trim()) uso.diagnostico = 'tecnico';
    return;
  }
  if (/EACCES|EPERM|permission denied|access denied|acesso negado|sem permiss[aã]o|timed? ?out|tempo esgotado|command not found|comando n[aã]o encontrado|ECONN|unauthorized|forbidden|missing script/i.test(saida)) uso.diagnostico = 'tecnico';
  else if (/ENOENT|no such file|does not exist|file not found|n[aã]o existe|n[aã]o encontrad[oa]/i.test(saida)) uso.diagnostico = 'ausente';
  else if (/\b(?:[1-9]\d* failed|fail(?:ed|ures)?:?\s+[1-9]|AssertionError|not ok \d+)\b/i.test(saida)) uso.diagnostico = 'testes';
}

function linhasJson(saida: string, t: Transcricao): Record<string, any>[] {
  const out: Record<string, any>[] = [];
  for (const linha of saida.split(/\r?\n/)) {
    const l = linha.trim();
    if (!l) continue;
    try {
      const v = JSON.parse(l);
      if (v && typeof v === 'object') out.push(v as Record<string, any>);
    } catch {
      t.outros.push(corta(l, 300));
    }
  }
  t.outros = t.outros.slice(-20);
  return out;
}

/** Saída do `claude -p --output-format stream-json --verbose`. */
export function lerStreamClaude(saida: string): Transcricao {
  const t = nova();
  /** Uso de cada resposta: só serve se a rodada foi cortada antes do total do fim. */
  const parciais = new Map<string, Tokens>();
  const porId = new Map<string, UsoDeFerramenta>();
  const chamadasChrome = new Map<string, PassoChrome & { acoes?: PassoChrome[] }>();
  const botoes = new Map<number, string>();
  for (const ev of linhasJson(saida, t)) {
    if (ev.type === 'assistant' && Array.isArray(ev.message?.content)) {
      const p = ev.message.usage;
      if (p && typeof ev.message.id === 'string') parciais.set(ev.message.id, { entrada: num(p.input_tokens) + num(p.cache_creation_input_tokens), saida: num(p.output_tokens), cache: num(p.cache_read_input_tokens) });
      for (const parte of ev.message.content) {
        if (parte?.type === 'text' && typeof parte.text === 'string' && parte.text.trim()) {
          t.mensagens.push(corta(parte.text.trim(), LIMITE_MENSAGEM));
        } else if (parte?.type === 'tool_use') {
          const nome = String(parte.name ?? '?');
          const input = (parte.input ?? {}) as Record<string, unknown>;
          const caminho = typeof input.file_path === 'string' ? input.file_path : typeof input.path === 'string' ? input.path : '';
          if (nome === 'Skill') {
            const skill = String(input.skill ?? input.command ?? input.name ?? '').replace(/^\//, '').toLowerCase();
            addUnico(t.skillsLidas, skill);
            const uso = ferramenta(t, nome, skill);
            if (parte.id) uso.pendente = true;
            porId.set(String(parte.id), uso);
            continue;
          }
          if (nome === 'Read' || nome === 'NotebookRead') addUnico(t.arquivosLidos, caminho);
          if (nome === 'Write' || nome === 'Edit' || nome === 'MultiEdit' || nome === 'NotebookEdit') addUnico(t.arquivosEscritos, caminho);
          const alvo = nome === 'WebFetch' ? URL.parse(String(input.url))?.hostname ?? ''
            : nome === 'WebSearch' ? String(input.query ?? '')
            : caminho || (typeof input.command === 'string' ? input.command : typeof input.pattern === 'string' ? input.pattern : JSON.stringify(input));
          skillsEm(alvo, t);
          const uso = ferramenta(t, nome, alvo, input);
          if (parte.id || nome.startsWith('mcp__')) uso.pendente = true;
          if (nome === 'mcp__night__chrome') chamadasChrome.set(String(parte.id), input);
          porId.set(String(parte.id), uso);
        }
      }
    } else if (ev.type === 'user' && Array.isArray(ev.message?.content)) {
      for (const parte of ev.message.content) {
        if (parte?.type !== 'tool_result') continue;
        const uso = porId.get(String(parte.tool_use_id));
        if (uso) delete uso.pendente;
        const chrome = chamadasChrome.get(String(parte.tool_use_id));
        if (uso && chrome) registrarChrome(uso, chrome, ev.tool_use_result ?? parte);
        if (parte.is_error !== true) {
          if (uso?.nome.startsWith('mcp__night__navegador_')) registrarNavegacao(botoes, uso, textoDoResultado(parte.content));
          continue;
        }
        const texto = textoDoResultado(parte.content);
        const codigo = /exit code (\d+)/i.exec(texto)?.[1];
        falhou(uso, codigo ? Number(codigo) : null, texto, ev.tool_use_result?.stderr);
      }
    } else if (ev.type === 'result') {
      if (typeof ev.result === 'string') t.resultado = ev.result.trim();
      t.erro = ev.is_error === true || (typeof ev.subtype === 'string' && ev.subtype !== 'success');
      if (t.erro && Array.isArray(ev.errors)) for (const e of ev.errors.slice(0, 3)) t.outros.push(corta(String(e), 300));
      const u = ev.usage ?? {};
      t.tokens = {
        entrada: num(u.input_tokens) + num(u.cache_creation_input_tokens),
        saida: num(u.output_tokens),
        cache: num(u.cache_read_input_tokens),
      };
    }
  }
  // Parou no meio: gastou do mesmo jeito, e conta o que as respostas já tinham informado.
  if (!t.tokens && parciais.size) t.tokens = [...parciais.values()].reduce((a, p) => ({ entrada: a.entrada + p.entrada, saida: a.saida + p.saida, cache: a.cache + p.cache }));
  if (!t.resultado && t.mensagens.length) t.resultado = t.mensagens[t.mensagens.length - 1]!;
  return t;
}

/** Saída do `codex exec --json` (um evento por linha: item.completed, turn.completed...). */
export function lerJsonCodex(saida: string, limiteMensagem = LIMITE_MENSAGEM): Transcricao {
  const t = nova();
  const botoes = new Map<number, string>();
  const tokens: Tokens = { entrada: 0, saida: 0, cache: 0 };
  let temTokens = false;
  for (const ev of linhasJson(saida, t)) {
    if (ev.type === 'item.completed' && ev.item && typeof ev.item === 'object') {
      const item = ev.item as Record<string, any>;
      const tipo = String(item.type ?? item.item_type ?? '');
      const erro = item.status === 'failed' || !!item.error || item.result?.isError === true || item.result?.is_error === true;
      if (tipo === 'agent_message' || tipo === 'assistant_message') {
        if (typeof item.text === 'string' && item.text.trim()) t.mensagens.push(corta(item.text.trim(), limiteMensagem));
      } else if (tipo === 'web_search') {
        const site = URL.parse(String(item.action?.url ?? item.url))?.hostname;
        const uso = ferramenta(t, 'web_search', site || String(item.query ?? item.action?.query ?? item.action?.queries?.[0] ?? ''));
        if (erro) falhou(uso, null);
      } else if (tipo === 'command_execution') {
        const cmd = String(item.command ?? '');
        skillsEm(cmd, t);
        for (const m of cmd.matchAll(/(?:^|\s)(?:cat|type|Get-Content|sed -n \S+|head(?: -n? ?\d+)?|less)\s+["']?([^\s"';|&]+)/g)) addUnico(t.arquivosLidos, m[1]!);
        const uso = ferramenta(t, 'comando', cmd);
        if (typeof item.exit_code === 'number' && item.exit_code !== 0) falhou(uso, item.exit_code, String(item.aggregated_output ?? ''), item.stderr);
        else if (erro) falhou(uso, null);
      } else if (tipo === 'file_change') {
        const caminhos = (Array.isArray(item.changes) ? item.changes : []).map(c => c?.path).filter(p => typeof p === 'string');
        const uso = ferramenta(t, 'arquivo', caminhos.join(', '));
        if (erro) falhou(uso, null);
        else for (const caminho of caminhos) addUnico(t.arquivosEscritos, caminho);
      } else if (tipo === 'mcp_tool_call') {
        const uso = ferramenta(t, `mcp:${item.server ?? '?'}/${item.tool ?? '?'}`, JSON.stringify(item.arguments ?? {}), item.arguments);
        if (uso.nome === 'mcp:night/chrome') registrarChrome(uso, item.arguments ?? {}, item.result);
        if (erro) falhou(uso, null, textoDoResultado(item.result?.content) || String(item.error?.message ?? item.error ?? ''));
        else if (uso.nome.startsWith('mcp:night/navegador_')) registrarNavegacao(botoes, uso, textoDoResultado(item.result?.content));
      } else if (tipo === 'error') {
        t.erro = true;
        t.outros.push(corta(String(item.message ?? ''), 300));
      }
    } else if (ev.type === 'turn.completed' && ev.usage) {
      temTokens = true;
      tokens.entrada += num(ev.usage.input_tokens) - num(ev.usage.cached_input_tokens);
      tokens.cache += num(ev.usage.cached_input_tokens);
      tokens.saida += num(ev.usage.output_tokens);
    } else if (ev.type === 'turn.failed' || ev.type === 'error') {
      t.erro = true;
      const msg = ev.error?.message ?? ev.message;
      if (msg) t.outros.push(corta(String(msg), 300));
    }
  }
  if (temTokens) t.tokens = { ...tokens, entrada: Math.max(0, tokens.entrada) };
  t.resultado = t.mensagens[t.mensagens.length - 1] ?? '';
  return t;
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Lê o bloco Status / Resultado / Prova do fim da resposta. Sem ele, status null: a fase 2 trata como "continuar". */
export function lerBlocoFinal(resposta: string): { status: 'pronto' | 'continuar' | 'perguntar' | 'bloqueado' | null; resultado: string; prova: string; desbloqueia: string } {
  const pega = (rotulo: string) => {
    const m = new RegExp(`^\\s*\\**${rotulo}\\**\\s*:\\s*(.+)$`, 'im').exec(resposta);
    return m?.[1]?.trim() ?? '';
  };
  const s = pega('Status').toLowerCase().replace(/[^a-z]/g, '');
  const status = s === 'pronto' || s === 'continuar' || s === 'perguntar' || s === 'bloqueado' ? s : null;
  return { status, resultado: pega('Resultado'), prova: pega('Prova'), desbloqueia: pega('Desbloqueia') };
}

/** O que o bot disse que ia fazer, antes de começar, e a resposta dele a cada checagem no fim (item 5). */
export interface Plano {
  objetivo: string;
  checagens: { texto: string; passou: boolean | null; como: string }[];
}

/** Lê Objetivo e Checagens da primeira mensagem que os traz, e as linhas "Checagem N: sim|não" do fim. */
export function lerPlano(t: Pick<Transcricao, 'mensagens' | 'resultado'>): Plano | null {
  const abertura = t.mensagens.find((m) => /^\s*\**Objetivo\**\s*:/im.test(m)) ?? '';
  const objetivo = /^\s*\**Objetivo\**\s*:\**\s*(.+)$/im.exec(abertura)?.[1]?.trim() ?? '';
  if (!objetivo) return null;
  const depois = abertura.split(/^\s*\**Checagens\**\s*:.*$/im)[1] ?? '';
  const textos: string[] = [];
  for (const l of depois.split('\n')) {
    const m = /^\s*(?:\d+[.)]|-)\s+(.+)$/.exec(l);
    if (m) textos.push(corta(m[1]!.trim(), 200));
    else if (l.trim() && textos.length) break;
  }
  const checagens = textos.slice(0, 3).map((texto, i) => {
    const r = new RegExp(`^\\s*(?:-\\s*)?\\**Checagem ${i + 1}\\**\\s*:\\**\\s*(sim|n[aã]o)\\b[\\s,:;.-]*(.*)$`, 'im').exec(t.resultado);
    return { texto, passou: r ? r[1]!.toLowerCase() === 'sim' : null, como: r ? corta(r[2]!.trim(), 200) : '' };
  });
  return { objetivo: corta(objetivo, 300), checagens };
}

/** Prova que o DarkLune tira da gravação, sem depender do que o bot diz: arquivos escritos e comandos rodados (item 6). */
export function provaDaGravacao(t: Pick<Transcricao, 'ferramentas' | 'arquivosEscritos'>, limite = 6): string[] {
  const nome = (p: string) => p.replace(/\\/g, '/').split('/').slice(-2).join('/');
  const arquivos = t.arquivosEscritos.map((a) => `escreveu ${nome(a)}`);
  const vistos = new Map<string, UsoDeFerramenta>();
  for (const f of t.ferramentas) if (f.nome === 'Bash' || f.nome === 'comando') { vistos.delete(f.alvo); vistos.set(f.alvo, f); }
  const comandos = [...vistos.values()].filter((f) => !/SKILL\.md/.test(f.alvo)).reverse()
    .map(f => {
      const estado = buscaVazia(f) ? 'sem correspondência' : f.erro ? `falhou${f.codigo !== undefined ? ` (código ${f.codigo})` : ''}` : 'rodou';
      return `${estado}: ${corta(f.alvo.replace(/\s+/g, ' '), 100)}`;
    });
  // Metade para cada um, para muitos arquivos não esconderem a verificação.
  const meio = Math.ceil(limite / 2);
  const nArquivos = Math.min(arquivos.length, Math.max(meio, limite - comandos.length));
  const lista = [...arquivos.slice(-nArquivos), ...comandos.slice(0, limite - nArquivos)];
  const resto = arquivos.length + comandos.length - lista.length;
  return resto > 0 ? [...lista, `e mais ${resto}`] : lista;
}
