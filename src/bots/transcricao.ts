// Gravação da rodada (fase 1 do guia): o Claude roda com --output-format stream-json e o Codex com --json, e as
// duas saídas viram o mesmo resumo: mensagens, ferramentas usadas, arquivos lidos e escritos, skills lidas e
// tokens. É isso que vai para bots_rodadas e que o Dr. Lune lê depois.

import { textoDoResultado } from './circulo.ts';

export interface UsoDeFerramenta {
  nome: string;
  /** Arquivo, comando ou skill que a ferramenta usou (cortado em 300 letras). */
  alvo: string;
  /** Só quando a ferramenta devolveu erro. */
  erro?: true;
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

function ferramenta(t: Transcricao, nome: string, alvo: string): UsoDeFerramenta {
  const uso: UsoDeFerramenta = { nome, alvo: corta(alvo, 300) };
  if (t.ferramentas.length < LIMITE_FERRAMENTAS) t.ferramentas.push(uso);
  return uso;
}

function falhou(uso: UsoDeFerramenta | undefined, codigo: number | null) {
  if (!uso) return;
  uso.erro = true;
  if (codigo !== null) uso.codigo = codigo;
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
            porId.set(String(parte.id), ferramenta(t, nome, skill));
            continue;
          }
          if (nome === 'Read' || nome === 'NotebookRead') addUnico(t.arquivosLidos, caminho);
          if (nome === 'Write' || nome === 'Edit' || nome === 'MultiEdit' || nome === 'NotebookEdit') addUnico(t.arquivosEscritos, caminho);
          const alvo = caminho || (typeof input.command === 'string' ? input.command : typeof input.pattern === 'string' ? input.pattern : JSON.stringify(input));
          skillsEm(alvo, t);
          porId.set(String(parte.id), ferramenta(t, nome, alvo));
        }
      }
    } else if (ev.type === 'user' && Array.isArray(ev.message?.content)) {
      for (const parte of ev.message.content) {
        if (parte?.type !== 'tool_result' || parte.is_error !== true) continue;
        const codigo = /exit code (\d+)/i.exec(textoDoResultado(parte.content))?.[1];
        falhou(porId.get(String(parte.tool_use_id)), codigo ? Number(codigo) : null);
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
export function lerJsonCodex(saida: string): Transcricao {
  const t = nova();
  const tokens: Tokens = { entrada: 0, saida: 0, cache: 0 };
  let temTokens = false;
  for (const ev of linhasJson(saida, t)) {
    if (ev.type === 'item.completed' && ev.item && typeof ev.item === 'object') {
      const item = ev.item as Record<string, any>;
      const tipo = String(item.type ?? item.item_type ?? '');
      if (tipo === 'agent_message' || tipo === 'assistant_message') {
        if (typeof item.text === 'string' && item.text.trim()) t.mensagens.push(corta(item.text.trim(), LIMITE_MENSAGEM));
      } else if (tipo === 'web_search') {
        ferramenta(t, 'web_search', String(item.query ?? ''));
      } else if (tipo === 'command_execution') {
        const cmd = String(item.command ?? '');
        skillsEm(cmd, t);
        for (const m of cmd.matchAll(/(?:^|\s)(?:cat|type|Get-Content|sed -n \S+|head(?: -n? ?\d+)?|less)\s+["']?([^\s"';|&]+)/g)) addUnico(t.arquivosLidos, m[1]!);
        const uso = ferramenta(t, 'comando', cmd);
        if (typeof item.exit_code === 'number' && item.exit_code !== 0) falhou(uso, item.exit_code);
      } else if (tipo === 'file_change') {
        for (const c of Array.isArray(item.changes) ? item.changes : []) {
          if (typeof c?.path === 'string') addUnico(t.arquivosEscritos, c.path);
        }
        ferramenta(t, 'arquivo', (Array.isArray(item.changes) ? item.changes : []).map((c: any) => c?.path).filter(Boolean).join(', '));
      } else if (tipo === 'mcp_tool_call') {
        ferramenta(t, `mcp:${item.server ?? '?'}/${item.tool ?? '?'}`, JSON.stringify(item.arguments ?? {}));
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
    .map((f) => `${f.erro ? `falhou${f.codigo !== undefined ? ` (código ${f.codigo})` : ''}` : 'rodou'}: ${corta(f.alvo.replace(/\s+/g, ' '), 100)}`);
  // Metade para cada um, para muitos arquivos não esconderem a verificação.
  const meio = Math.ceil(limite / 2);
  const nArquivos = Math.min(arquivos.length, Math.max(meio, limite - comandos.length));
  const lista = [...arquivos.slice(-nArquivos), ...comandos.slice(0, limite - nArquivos)];
  const resto = arquivos.length + comandos.length - lista.length;
  return resto > 0 ? [...lista, `e mais ${resto}`] : lista;
}
