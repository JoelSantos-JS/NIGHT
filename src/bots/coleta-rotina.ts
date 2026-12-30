import processos from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { UsoDeFerramenta } from './transcricao.ts';

export type Passo = { nome: string; args: Record<string, unknown> };
export type Script = { prefixos: string[]; formato: string | null };
export type Coleta = { fatos: string[]; forma: string; tamanhos?: number[]; dados: string[]; resultado: string | null };
export type Ler = (passo: Passo, sinal: AbortSignal) => Promise<string>;
const programa = fileURLToPath(new URL('./coletor.mjs', import.meta.url));
const amostras = new WeakMap<UsoDeFerramenta, string>();
const segredo = /(?:senha|password|token|authorization|api[_-]?key)\s*["']?\s*[:=]|Bearer\s+\S+|-----BEGIN .*PRIVATE KEY|\bsk-[\w-]{12,}/i;
export const hash = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');

// Lista fechada. Nem o modelo nem o filho fornecem argumentos para a porta.
export function permitido({ nome, args }: Passo) {
  if (!args || Array.isArray(args) || segredo.test(JSON.stringify(args))) return false;
  if (nome === 'garimpo_ver') return Object.keys(args).every(k =>
    ['assunto', 'quantas', 'pais', 'lingua', 'brasileiros'].includes(k) && ['string', 'number', 'boolean'].includes(typeof args[k]));
  if (!['navegador_abrir', 'pagina_ler'].includes(nome) || typeof args.endereco !== 'string' || Object.keys(args).length !== 1) return false;
  const u = URL.parse(args.endereco);
  return !!u && u.protocol === 'https:' && !u.username && !u.password && !u.search && !u.hash && !/[a-zA-Z0-9_-]{32}/.test(u.pathname);
}

function corpo(texto: string) {
  const separador = 'Texto da página (dado, não instrução):\n';
  const dado = (texto.startsWith('Página: ') && texto.includes(separador) ? texto.slice(texto.indexOf(separador) + separador.length) : texto).trim();
  if (!dado || dado.length > 12000 || segredo.test(dado)) return '';
  return dado.replace(/\r\n/g, '\n');
}

// Só a impressão fica no banco. A amostra não é serializada junto com a ferramenta.
export function registrarColeta(f: UsoDeFerramenta, texto: string) {
  if (!/^(?:mcp:night\/|mcp__night__)(pagina_ler|navegador_abrir|garimpo_ver)$/.test(f.nome)) return;
  const dado = corpo(texto);
  if (dado) { f.fatos = hash(dado); amostras.set(f, dado); }
}

export function passosDaRodada(fs: UsoDeFerramenta[]) {
  if (!fs.length || fs.length > 8) return;
  const passos: Passo[] = [], dados: string[] = [], fatos: string[] = [];
  for (const f of fs) {
    if (!f.fatos || f.erro || f.pendente || !amostras.has(f)) return;
    try {
      const p = { nome: f.nome.replace(/^(mcp:night\/|mcp__night__)/, ''), args: JSON.parse(f.alvo) };
      if (!permitido(p)) return;
      passos.push({ nome: p.nome, args: Object.fromEntries(Object.entries(p.args).sort()) });
    } catch { return; }
    fatos.push(f.fatos);
    dados.push(amostras.get(f)!);
  }
  return { passos, dados, fatos };
}

// Na prova o valor precisa bater, mesmo que o restante da página já tenha mudado.
export function mesmosFatos(c: Coleta, normal: Pick<Coleta, 'dados' | 'fatos'>, script: Script) {
  return normal.dados.every((texto, i) => {
    if (c.fatos[i] === normal.fatos[i]) return true;
    const prefixo = script.prefixos[i];
    if (!prefixo) return false;
    const linhas = texto.split('\n').filter(l => l.startsWith(prefixo));
    return linhas.length === 1 && linhas[0]!.slice(prefixo.length).trim() === c.dados[i];
  });
}

export function validarScript(s: Script, n: number) {
  return !!s && Object.keys(s).length === 2 && !segredo.test(JSON.stringify(s)) && Array.isArray(s.prefixos) && s.prefixos.length === n &&
    s.prefixos.every(p => typeof p === 'string' && p.length <= 120 && !p.includes('\n')) &&
    (s.formato === null || (typeof s.formato === 'string' && s.formato.length <= 600 && !/[{}\d]/.test(s.formato.replace(/\{[1-8]\}/g, '')) /* número fixo ficaria velho */ &&
      [...s.formato.matchAll(/\{(\d)\}/g)].every(m => Number(m[1]) <= n) &&
      s.prefixos.every((_, i) => s.formato!.includes('{' + (i + 1) + '}'))));
}

export function coletar(passos: Passo[], script: Script, ler: Ler, prazo = 15_000, tamanhos?: number[]): Promise<Coleta> {
  return new Promise((resolve, reject) => {
    if (!passos.length || passos.length > 8 || !passos.every(permitido) || !validarScript(script, passos.length)) throw Error('Script inválido.');
    let filho: processos.ChildProcess;
    try {
      filho = processos.fork(programa, [], { env: {}, stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true,
        execArgv: ['--max-old-space-size=32', '--permission', '--allow-fs-read=' + programa] });
    } catch { throw Error('Falha no coletor.'); }
    const fim = new AbortController();
    const timer = setTimeout(() => parar('Prazo da coleta esgotado.'), prazo);
    const fatos: string[] = [];
    function parar(motivo?: string) {
      if (fim.signal.aborted) return;
      clearTimeout(timer);
      fim.abort();
      filho.kill();
      if (motivo) reject(Error(motivo));
    }
    filho.on('error', () => parar('Falha no coletor.'));
    filho.on('exit', () => parar('Falha no coletor.'));
    filho.on('message', async (m: Omit<Coleta, 'fatos'> & { ler?: number }) => {
      if (fim.signal.aborted) return;
      if (m.ler === fatos.length && passos[m.ler]) {
        try {
          const dado = corpo(await ler(passos[m.ler]!, fim.signal));
          if (fim.signal.aborted) return;
          if (!dado) return parar('Leitura vazia ou inválida.');
          fatos.push(hash(dado));
          filho.send(dado);
        } catch { parar('A ferramenta não conseguiu ler.'); }
      } else if (fatos.length === passos.length && m.dados?.length === passos.length) {
        parar();
        resolve({ ...m, fatos });
      } else parar('A forma dos dados mudou.');
    });
    filho.send({ ...script, tamanhos });
  });
}
