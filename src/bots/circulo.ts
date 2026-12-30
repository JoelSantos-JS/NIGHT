// Bot andando em círculo (lista do DougBot, item 8). Lê a saída da CLI linha a linha, enquanto ela roda, e diz quando
// o bot parou de avançar: a mesma chamada 4 vezes sem nada escrito no meio, o mesmo erro 3 vezes, ou 10 erros
// seguidos. O runner para a rodada na hora, em vez de esperar o tempo máximo gastando cota.
//
// Compara a chamada INTEIRA (não o alvo cortado da transcrição): editar o mesmo arquivo 4 vezes com textos
// diferentes é trabalho, não círculo.

import type { Motor } from './registry.ts';

const REPETIDAS = 4;
const JANELA = 8;
/** Ferramenta do DarkLune mostra o time e as conversas, que mudam sozinhos: olhar de novo não é círculo tão cedo. */
const repetidas = (chave: string) => (/^mcp__night__/.test(chave) ? JANELA : REPETIDAS);
const MESMO_ERRO = 3;
const ERROS_SEGUIDOS = 10;
const ESCREVE = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);

/** Código 1 pertence à busca somente se ela for o comando executado, sem encadeamento. */
export function comandoDeBusca(alvo: string): boolean {
  const comando = semShell(alvo);
  if (!/^(?:[^\s"']*[\\/])?(?:rg|grep)(?:\.exe)?(?:\s|$)/i.test(comando)) return false;
  return !/[|;&\r\n]/.test(comando.replace(/"[^"]*"|'[^']*'/g, ''));
}

export function semDiagnostico(saida: string, stderr?: string) {
  return !(typeof stderr === 'string' ? stderr : saida.replace(/^exit code 1\s*$/im, '')).trim();
}

// Pare de normalizar assim que o prefixo estiver completo. Uma falha pode trazer MB de saída.
function prefixo(s: string, n: number, numeros = false) {
  let t = '', espaco = false, digito = false;
  for (const c of s) {
    if (/\s/.test(c)) { espaco = !!t; digito = false; continue; }
    if (espaco) { t += ' '; espaco = false; }
    if (numeros && /\d/.test(c)) {
      if (!digito) t += '#';
      digito = true;
    } else { t += c; digito = false; }
    if (t.length >= n) break;
  }
  return t.slice(0, n);
}
const curto = (s: string, n = 120) => { const t = prefixo(s, n + 1); return t.length > n ? `${t.slice(0, n - 3)}...` : t; };

export class DetectorDeCirculo {
  private readonly chamadas: string[] = [];
  private readonly erros = new Map<string, number>();
  private readonly buscas = new Set<string>();
  private seguidos = 0;

  constructor(private readonly motor: Motor, private readonly parteAtiva = () => false) {}

  /** Uma linha da saída da CLI. Devolve o motivo quando o bot está em círculo; senão null. */
  linha(l: string): string | null {
    let ev: Record<string, any>;
    try { ev = JSON.parse(l) as Record<string, any>; } catch { return null; }
    return this.evento(ev);
  }

  evento(ev: Record<string, any>): string | null {
    if (!ev || typeof ev !== 'object') return null;
    return this.motor === 'claude' ? this.claude(ev) : this.codex(ev);
  }

  private claude(ev: Record<string, any>): string | null {
    if (!Array.isArray(ev.message?.content)) return null;
    let motivo: string | null = null;
    for (const p of ev.message.content) {
      if (ev.type === 'assistant' && p?.type === 'tool_use') {
        const nome = String(p.name ?? '?');
        const input = p.input ?? {};
        const alvo = String(input.command ?? input.file_path ?? input.path ?? input.pattern ?? input.skill ?? '');
        if (nome === 'Bash' && p.id && comandoDeBusca(alvo)) this.buscas.add(p.id);
        if (this.parteAtiva() && (['Read', 'Glob', 'Grep', 'mcp__night__arquivo_ler', 'mcp__night__arquivos_da_equipe'].includes(nome) ||
          (nome === 'Bash' && olhaPasta(alvo)))) continue;
        motivo ??= this.chamada(`${nome} ${JSON.stringify(input)}`, `${nome} ${alvo}`, ESCREVE.has(nome));
      } else if (ev.type === 'user' && p?.type === 'tool_result') {
        const erro = p.is_error === true ? textoDoResultado(p.content) : null;
        const vazia = this.buscas.delete(p.tool_use_id) && erro && /^exit code 1\s*$/im.test(erro) && semDiagnostico(erro, ev.tool_use_result?.stderr);
        motivo ??= this.fim(vazia ? null : erro);
      }
    }
    return motivo;
  }

  private codex(ev: Record<string, any>): string | null {
    const item = ev.type === 'item.completed' ? ev.item : null;
    if (!item || typeof item !== 'object') return null;
    if (item.type === 'file_change') { this.chamadas.length = 0; return this.fim(null); }
    if (item.type !== 'command_execution') return null;
    const cmd = String(item.command ?? '');
    const codigo = typeof item.exit_code === 'number' ? item.exit_code : 0;
    const saida = String(item.aggregated_output ?? '');
    const vazia = codigo === 1 && comandoDeBusca(cmd) && semDiagnostico(saida, item.stderr);
    const leitura = this.parteAtiva() && olhaPasta(cmd);
    return (leitura ? null : this.chamada(cmd, cmd, false)) ?? this.fim(codigo && !vazia ? `${codigo} ${saida}` : null);
  }

  private chamada(chave: string, nome: string, escreveu: boolean): string | null {
    this.chamadas.push(chave);
    if (this.chamadas.length > JANELA) this.chamadas.shift();
    const vezes = this.chamadas.filter((c) => c === chave).length;
    if (vezes >= repetidas(chave)) return `fez a mesma coisa ${vezes} vezes sem mudar nada no meio (${curto(nome)})`;
    // Escreveu algo: repetir a mesma verificação depois disso é o jeito certo de trabalhar.
    if (escreveu) this.chamadas.splice(0, this.chamadas.length, ...this.chamadas.filter((c) => c === chave));
    return null;
  }

  private fim(erro: string | null): string | null {
    if (erro === null) { this.seguidos = 0; return null; }
    this.seguidos++;
    // Hora, linha e duração mudam de uma vez para a outra; o erro é o mesmo.
    const chave = prefixo(erro, 600, true);
    const vezes = (this.erros.get(chave) ?? 0) + 1;
    this.erros.set(chave, vezes);
    if (vezes >= MESMO_ERRO) return `bateu no mesmo erro ${vezes} vezes (${curto(erro)})`;
    if (this.seguidos >= ERROS_SEGUIDOS) return `teve ${this.seguidos} erros seguidos (o último: ${curto(erro)})`;
    return null;
  }
}

function semShell(alvo: string) {
  return alvo.trim().replace(/^"?(?:[^\s"]*[\\/])?(?:powershell|pwsh|bash|sh)(?:\.exe)?"?\s+-(?:command|l?c)\s+["']?/i, '');
}

function olhaPasta(cmd: string) {
  const passos = semShell(cmd).split(/&&|\|\||[;\r\n]/).map(p => p.trim()).filter(Boolean);
  return !cmd.includes('>') && passos.every(p => /^(?:ls|dir|cat|find|stat|tree|rg|grep|gci|Get-ChildItem|Get-Item|Get-Content|Test-Path)(?:\s|["']|$)/i.test(p));
}

/** Texto de um tool_result do Claude (texto puro ou lista de partes). */
export function textoDoResultado(c: unknown): string {
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map((p) => (typeof p?.text === 'string' ? p.text : '')).join(' ');
  return '';
}
