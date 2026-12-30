// Na via manual, o Dr. Lune melhora o código com as travas abaixo. Obras têm revisão própria em obras.ts.
// - ele trabalha numa cópia, dentro da pasta dele; o programa de verdade não muda;
// - a cópia passa no verificador de tipos e nos testes que tocam o que ele mudou, e os testes que já existiam têm que
//   ser os mesmos: ele soma teste, não troca;
// - o que guarda o sim do dono, as permissões dos bots, os instaladores e as dependências não pode mudar por aqui;
// - o dono pediu na conversa: entra depois de conferido (decisão do Joel, 26/12). Ideia do próprio bot, ou mudança que toca
//   senha, internet, outros programas ou o que apaga: ele vê linha por linha e decide;
// - os arquivos de antes ficam guardados: ele desfaz com um toque, e se o programa não abrir, volta sozinho
//   (src/app/melhoria-guarda.mjs).
import { emFundo } from '../core/em-fundo.ts';
import { medirOperacao } from '../app/operacao.ts';
import { spawn } from 'node:child_process';
import { setTimeout as esperar } from 'node:timers/promises';
import { createHash, randomBytes } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { copyFile, rm } from 'node:fs/promises';
import { availableParallelism, freemem, tmpdir } from 'node:os';
import path from 'node:path';
import { agentEnv } from '../agents/env.ts';

/** O que vai na cópia. Dependências entram por atalho; dados, git e senhas ficam de fora. */
const LEVA = ['src', 'tests', 'bots', 'skills', 'openbot', 'docs', 'scripts', 'assets', 'services', 'extensao', 'desktop/lib', 'desktop/tsconfig.json', 'package.json', 'tsconfig.json', 'README.md'];
/** Onde ele pode mudar. */
const levar = (p: string) => !/(^|[\\/])(node_modules|\.env[^\\/]*|\.melhorias)$/.test(p);
const PODE = /^(src|tests|docs)\//;
/** O sim do dono, as permissões, a volta e o que roda antes de tudo: só gente muda. */
const TRAVADO = [
  'src/casa/obras.ts', 'src/casa/aprovacoes.ts', 'src/casa/melhorias.ts', 'src/app/melhoria-guarda.mjs', 'src/casa/porta-de-ferramentas.ts', 'src/casa/cofre.ts', 'src/casa/conectores.ts',
  'src/bots/runner.ts', 'src/bots/dr/aplicar.ts', 'src/agents/env.ts', 'src/app/server-main.ts', 'src/app/porta.ts',
  'src/casa/painel-do-lider.ts', 'src/agents/contas.ts', 'src/app/reabrir.ts', 'src/app/sempre-aberto.mjs',
];
// As travas da via manual são mais abrangentes que o núcleo de uma obra revisada.
const NUCLEO = new Set(['src/casa/aprovacoes.ts', 'src/casa/melhorias.ts', 'src/casa/obras.ts', 'src/casa/cofre.ts',
  'src/agents/env.ts', 'src/app/melhoria-guarda.mjs', 'src/app/sempre-aberto.mjs', 'src/app/reabrir.ts']);
export const noNucleo = (arquivo: string) => NUCLEO.has(arquivo.toLowerCase());
/** O que merece um olhar a mais do dono: aparece dito no cartão. */
const ATENCAO: [RegExp, string][] = [
  [/child_process|\bspawn\(|\bexec(File)?(Sync)?\(/, 'abre outros programas'], [/https?:\/\/(?!127\.0\.0\.1|localhost)|\bfetch\(/, 'fala com a internet'],
  [/\brm(Sync)?\(|\bunlink|DROP TABLE|DELETE FROM/i, 'apaga coisas'], [/process\.env|cofre|token|senha/i, 'mexe com configuração ou senha'], [/aprovac|precisaDoSim|pedirSim/i, 'mexe perto do seu sim'],
];

/** Daqui sai quem mandou o quê, e o que o navegador abre: mudança nestes sempre passa pelo dono. */
const DE_ORIGEM = new Set(['src/casa/conversas.ts', 'src/casa/casa.ts', 'src/casa/http.ts', 'src/casa/navegador.ts', 'src/casa/convidado.ts', 'src/casa/arquivos.ts', 'src/app/server.ts', 'src/app/bootstrap.ts', 'src/app/call.ts', 'src/bots/orquestra.ts', 'src/bots/intencao.ts']);

export interface ArquivoMudado { caminho: string; novo: boolean; hash: string }
export interface Melhoria {
  id: string; bot: string; pedido: string; resumo: string; estado: 'aberta' | 'pronta' | 'aplicando' | 'no-ar' | 'desfeita'; criadaEm: string;
  obra?: boolean; arquivos: ArquivoMudado[]; entrouEm?: string; desfeitaEm?: string; motivo?: string; provas?: string;
}
export interface Conferida { conflito?: boolean; ok: boolean; problemas: string[]; arquivos: ArquivoMudado[]; diferenca: string; atencao: string[]; testes: string; chave: string }

const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
const barra = (p: string) => p.replace(/\\/g, '/');

/** Todos os arquivos embaixo de `raiz` que vão na cópia, com a impressão digital. */
export function retrato(raiz: string, pastas = LEVA): Map<string, string> {
  const m = new Map<string, string>();
  const andar = (rel: string) => {
    const p = path.join(raiz, rel); if (!existsSync(p)) return;
    if (statSync(p).isFile()) { m.set(barra(rel), sha(readFileSync(p))); return; }
    for (const e of readdirSync(p, { withFileTypes: true })) if (e.name !== 'node_modules' && !e.name.startsWith('.env') && (e.isFile() || e.isDirectory())) andar(path.join(rel, e.name));
  };
  for (const x of pastas) andar(x);
  return m;
}

/** Diferença de um arquivo, em linhas com - e +, com 2 linhas de contexto. */
export function diferencaDeTexto(a: string, b: string): string {
  const x = a.split('\n'); const y = b.split('\n');
  let i = 0; while (i < x.length && i < y.length && x[i] === y[i]) i++;
  let fx = x.length; let fy = y.length; while (fx > i && fy > i && x[fx - 1] === y[fy - 1]) { fx--; fy--; }
  const mx = x.slice(i, fx); const my = y.slice(i, fy); const linhas: string[] = [];
  if (mx.length * my.length > 4_000_000) linhas.push(...mx.map((l) => `-${l}`), ...my.map((l) => `+${l}`));
  else {
    const t = Array.from({ length: mx.length + 1 }, () => new Uint32Array(my.length + 1));
    for (let p = mx.length - 1; p >= 0; p--) for (let q = my.length - 1; q >= 0; q--) t[p]![q] = mx[p] === my[q] ? t[p + 1]![q + 1]! + 1 : Math.max(t[p + 1]![q]!, t[p]![q + 1]!);
    let p = 0; let q = 0;
    while (p < mx.length || q < my.length) {
      if (p < mx.length && q < my.length && mx[p] === my[q]) { linhas.push(` ${mx[p]}`); p++; q++; }
      else if (q >= my.length || (p < mx.length && t[p + 1]![q]! >= t[p]![q + 1]!)) linhas.push(`-${mx[p++]}`);
      else linhas.push(`+${my[q++]}`);
    }
  }
  const todas = [...x.slice(Math.max(0, i - 2), i).map((l) => ` ${l}`), ...linhas, ...x.slice(fx, fx + 2).map((l) => ` ${l}`)];
  const perto = todas.map((_, k) => todas.slice(Math.max(0, k - 2), k + 3).some((l) => l[0] !== ' '));
  return todas.flatMap((l, k) => (perto[k] ? [l] : perto[k - 1] ? ['   ...'] : [])).join('\n');
}

/** Os testes que tocam, direto ou por outros arquivos, o que mudou. */
export function testesQueTocam(raiz: string, mudados: string[]): string[] {
  return planoDeTestes(raiz, new Map(mudados.map(x => [x, '']))).map(t => t.arquivo);
}

export function paralelismo(livre = freemem(), nucleos = availableParallelism()) {
  // Pico medido de 663 MiB para abrir o banco. Reserve 512 MiB e orce 896 MiB por processo.
  return Math.max(2, Math.min(4, nucleos - 1, Math.floor((livre / 2 ** 20 - 512) / 896)));
}

function planoDeTestes(raiz: string, mudados: Map<string, string>) {
  const completa = [...mudados.keys()].some(noNucleo) ? sha(JSON.stringify([...mudados])) : null;
  const usa = new Map<string, string[]>();
  const importa = (rel: string): string[] => {
    const ja = usa.get(rel); if (ja) return ja;
    const p = path.join(raiz, rel); const l: string[] = []; usa.set(rel, l);
    if (!rel.startsWith('../') && /\.(ts|mjs|js)$/.test(rel) && existsSync(p)) {
      // Tipos já são conferidos pelo tsc. Não arraste toda a Casa para um teste só por uma interface.
      const t = readFileSync(p, 'utf8').replace(/\b(?:import|export)\s+type\s+[^;'"\x60]*?\bfrom\s*['"][^'"]+['"]/g, '');
      for (const m of t.matchAll(/(?:from|import|require)\s*\(?\s*['"`](\.[^'"`]+)['"`]/g)) l.push(barra(path.join(path.dirname(rel), m[1]!)));
      // Teste que lê um arquivo pelo nome (a tela, um BOT.md) também conta.
      if (rel.startsWith('tests/')) for (const x of mudados.keys()) {
        const varreTela = x.startsWith('src/app/tela/') && t.includes('app/tela/') && t.includes('readdirSync');
        if (t.includes(path.basename(x)) || varreTela) l.push(x);
      }
    }
    return l;
  };
  const candidatos = new Set(readdirSync(path.join(raiz, 'tests')).filter(f => f.endsWith('.test.ts')).map(f => `tests/${f}`));
  for (const x of mudados.keys()) if (/^tests\/.+\.test\.ts$/.test(x)) candidatos.add(x);
  const plano = [];
  // Arquivo de dados chega ao teste por leitura, fora da cadeia de imports. Mudou um deles, nada se reaproveita.
  const lidos = [...mudados.keys()].filter(x => !/\.(ts|mjs|js)$/.test(x));
  for (const arquivo of candidatos) {
    if (completa) {
      plano.push({ arquivo, distancia: mudados.has(arquivo) ? 0 : 1, chave: completa });
      continue;
    }
    // Em largura, inclusive depois do primeiro acerto. A base da obra é fixa:
    // só os desvios dela na cadeia (inclusive o teste) precisam entrar na chave.
    const vistos = new Map([[arquivo, 0]]);
    const afetados: string[] = [];
    for (const [rel, distancia] of vistos) {
      if (mudados.has(rel)) afetados.push(rel);
      for (const x of importa(rel)) if (!vistos.has(x)) vistos.set(x, distancia + 1);
    }
    if (afetados.length) {
      const distancia = vistos.get(afetados[0]!)!;
      const chave = sha(JSON.stringify([...afetados, ...lidos].sort().map(x => [x, mudados.get(x)])));
      plano.push({ arquivo, distancia, chave });
    }
  }
  return plano;
}

export type Rodar = (args: string[], o: { cwd: string; env: NodeJS.ProcessEnv; sinal?: AbortSignal; prazoMs: number }) => Promise<{ code: number | null; saida: string }>;
const rodarNode: Rodar = (args, o) => new Promise((ok) => {
  const p = spawn(process.execPath, args, { cwd: o.cwd, env: o.env, signal: o.sinal, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); let s = '';
  const junta = (d: Buffer) => { s = (s + d.toString('utf8')).slice(-200_000); };
  p.stdout.on('data', junta); p.stderr.on('data', junta);
  const t = setTimeout(() => p.kill('SIGKILL'), o.prazoMs);
  p.on('error', (e) => { clearTimeout(t); ok({ code: null, saida: e.message }); }); p.on('close', (code, signal) => { clearTimeout(t); ok({ code: signal || p.killed ? null : code, saida: s }); });
});

// Retire do caminho antes da próxima operação. A árvore pode levar segundos para sumir no Windows.
function retirar(pasta: string) {
  if (!existsSync(pasta)) return;
  const antiga = pasta + '-removendo-' + randomBytes(4).toString('hex');
  renameSync(pasta, antiga);
  void rm(antiga, { recursive: true, force: true, maxRetries: 3 }).catch(e => console.error('[melhoria]', e));
}

export class Melhorias {
  readonly pasta: string;
  private readonly emProva = new Map<string, string>();
  private readonly prontas = new Map<string, Conferida>();
  private readonly duracoes = new Map<string, number>();
  private readonly aprovados = new Map<string, Map<string, { chave: string; passaram: number }>>();
  constructor(private readonly o: { raiz: string; oficina: () => string; rodar?: Rodar; agora?: () => Date; emLigacao?: () => boolean }) { this.pasta = path.join(o.raiz, '.melhorias'); }

  async esperarLigacao(signal?: AbortSignal): Promise<void> {
    while (this.o.emLigacao?.()) await esperar(1000, undefined, { signal });
    signal?.throwIfAborted();
  }

  /** Motivo para não dar, ou null. No app instalado o código já vem montado e sem os testes. */
  impede(): string | null {
    const falta = ['tests', 'src/app/server-main.ts', 'node_modules/typescript/bin/tsc', 'node_modules/tsx'].find((x) => !existsSync(path.join(this.o.raiz, x)));
    return falta ? 'aqui o DarkLune roda pelo instalador, sem os testes: dá para mudar o código dele só na pasta do projeto' : null;
  }

  private ficha(id: string): string { if (!/^m[0-9a-f]{8}$/.test(id)) throw new Error('não conheço essa melhoria'); return path.join(this.pasta, id, 'melhoria.json'); }
  achar(id: string): Melhoria { const f = this.ficha(id); if (!existsSync(f)) throw new Error('não conheço essa melhoria'); return JSON.parse(readFileSync(f, 'utf8')) as Melhoria; }
  private gravar(m: Melhoria): Melhoria { const f = this.ficha(m.id); mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(`${f}.novo`, JSON.stringify(m, null, 1)); renameSync(`${f}.novo`, f); return m; }
  listar(): Melhoria[] {
    if (!existsSync(this.pasta)) return [];
    return readdirSync(this.pasta).filter((x) => /^m[0-9a-f]{8}$/.test(x) && existsSync(path.join(this.pasta, x, 'melhoria.json'))).map((x) => this.achar(x)).sort((a, b) => b.criadaEm.localeCompare(a.criadaEm));
  }
  copia(id: string): string { this.ficha(id); return path.join(this.o.oficina(), id); }

  copiar(bot: string, pedido: string) {
    return fundo('abrir', this.o.raiz, this.o.oficina(), bot, pedido);
  }

  /** A via manual só descarta a cópia manual anterior. */
  abrir(bot: string, pedido: string): Melhoria {
    const nao = this.impede(); if (nao) throw new Error(nao);
    for (const m of this.listar()) if (!m.obra && (m.estado === 'aberta' || m.estado === 'pronta')) this.largar(m.id);
    const id = `m${randomBytes(4).toString('hex')}`; const alvo = this.copia(id); mkdirSync(alvo, { recursive: true });
    for (const x of LEVA) if (existsSync(path.join(this.o.raiz, x))) cpSync(path.join(this.o.raiz, x), path.join(alvo, x), { recursive: true, filter: levar });
    return this.registrar(id, bot, pedido, false);
  }

  /** Copiar o projeto inteiro de uma vez travaria a voz. A base permite recuperar a diferença mesmo após conflito. */
  async abrirObra(bot: string, pedido: string, sinal: AbortSignal): Promise<Melhoria> {
    const id = `m${randomBytes(4).toString('hex')}`; const alvo = this.copia(id);
    const original = path.join(this.pasta, id, 'original');
    const copiar = async (x: string) => {
      sinal.throwIfAborted();
      const p = path.join(this.o.raiz, x);
      if (statSync(p).isDirectory()) {
        mkdirSync(path.join(alvo, x), { recursive: true });
        for (const e of readdirSync(p, { withFileTypes: true })) if (levar(e.name) && (e.isDirectory() || e.isFile())) await copiar(x + '/' + e.name);
        return;
      }
      if (LEVA.includes(x)) mkdirSync(path.dirname(path.join(alvo, x)), { recursive: true });
      await copyFile(p, path.join(alvo, x));
      if (PODE.test(x)) {
        mkdirSync(path.dirname(path.join(original, x)), { recursive: true });
        await copyFile(path.join(alvo, x), path.join(original, x));
      }
    };
    try {
      // Uma fila por árvore. Aguarde todas antes de remover uma cópia interrompida.
      const lotes = await Promise.allSettled(LEVA.filter(x => existsSync(path.join(this.o.raiz, x))).map(copiar));
      for (const lote of lotes) if (lote.status === 'rejected') throw lote.reason;
      sinal.throwIfAborted();
      writeFileSync(path.join(alvo, '.andamento-da-obra.md'), 'Feito:\nO que falhou e motivo:\nPróximo passo:\n');
      const base = await fundo('retrato', alvo);
      sinal.throwIfAborted();
      return this.registrar(id, bot, pedido, true, base);
    } catch (e) { this.tirarCopia(id); retirar(path.join(this.pasta, id)); throw e; }
  }

  private registrar(id: string, bot: string, pedido: string, obra: boolean, base = retrato(this.copia(id))) {
    const alvo = this.copia(id);
    symlinkSync(path.join(this.o.raiz, 'node_modules'), path.join(alvo, 'node_modules'), 'junction');
    const m = this.gravar({ id, bot, ...(obra ? { obra } : {}), pedido: pedido.slice(0, 600), resumo: '', estado: 'aberta', criadaEm: (this.o.agora?.() ?? new Date()).toISOString(), arquivos: [] });
    writeFileSync(path.join(this.pasta, id, 'base.json'), JSON.stringify([...base]));
    return m;
  }
  largar(id: string): void {
    const m = this.achar(id); if (m.estado === 'no-ar' || m.estado === 'aplicando') throw new Error('essa já está no ar: desfaça antes');
    this.tirarCopia(id); this.prontas.delete(id); if (m.estado !== 'desfeita') retirar(path.join(this.pasta, id));
  }
  private tirarCopia(id: string): void {
    this.aprovados.delete(id);
    const c = this.copia(id); if (existsSync(c)) { rmSync(path.join(c, 'node_modules'), { force: true }); retirar(c); }
  }

  mudancas(id: string, obra = false) {
    let conflito = false;
    const copia = this.copia(id); if (!existsSync(copia)) throw new Error('a cópia não existe mais: abra outra');
    const base = new Map(JSON.parse(readFileSync(path.join(this.pasta, id, 'base.json'), 'utf8')) as [string, string][]); const agora = retrato(copia);
    const arquivos: ArquivoMudado[] = []; const problemas: string[] = []; const partes: string[] = []; const atencao = new Set<string>();
    for (const c of base.keys()) if (!agora.has(c)) problemas.push(`apagou ${c}: aqui não se apaga arquivo`);
    for (const [caminho, hash] of agora) {
      if (base.get(caminho) === hash) continue;
      const novo = !base.has(caminho); arquivos.push({ caminho, novo, hash });
      if (!PODE.test(caminho)) problemas.push(`${caminho} não muda por aqui: só src/, tests/ e docs/`);
      if (!obra && TRAVADO.includes(caminho)) problemas.push(`${caminho} guarda o sim do Joel ou a permissão dos bots: só ele muda. Resolva em outro arquivo, ou conte a ele o que mudaria ali`);
      if (!obra && caminho.startsWith('tests/') && !novo) problemas.push(`${caminho} já existia: não mude teste antigo, some um arquivo novo. Se o antigo está errado, conte ao Joel`);
      const real = path.join(this.o.raiz, caminho);
      if ((existsSync(real) ? sha(readFileSync(real)) : undefined) !== base.get(caminho)) { conflito = true; problemas.push(`${caminho} mudou no DarkLune depois da cópia: abra outra e refaça em cima do novo`); }
      const anterior = obra && PODE.test(caminho) ? path.join(this.pasta, id, 'original', caminho) : real;
      const d = diferencaDeTexto(novo || !existsSync(anterior) ? '' : readFileSync(anterior, 'utf8'), readFileSync(path.join(copia, caminho), 'utf8'));
      partes.push(`### ${caminho}${novo ? ' (novo)' : ''}\n${d}`);
      if (DE_ORIGEM.has(caminho)) atencao.add(`${caminho} decide quem manda no quê`);
      if (!caminho.startsWith('tests/') && !caminho.startsWith('docs/')) for (const l of d.split('\n')) if (l[0] === '+') for (const [re, o] of ATENCAO) if (re.test(l)) atencao.add(`${caminho} ${o}`);
    }
    if (!arquivos.length) problemas.push('nada mudou na cópia');
    if (arquivos.some((a) => a.caminho.startsWith('src/')) && !arquivos.some((a) => a.novo && /^tests\/.+\.test\.ts$/.test(a.caminho))) problemas.push('falta um teste novo que falha sem a sua mudança e passa com ela');
    return { conflito, arquivos, problemas, diferenca: partes.join('\n\n'), atencao: [...atencao] };
  }

  comparar(id: string, obra: boolean) {
    // Queda no meio da contraprova deixa o código antigo na cópia. Durante uma contraprova viva, quem restaura é ela.
    if (!this.emProva.has(id)) this.restaurarProva(id);
    return fundo('mudancas', this.o.raiz, this.o.oficina(), id, obra);
  }

  diferencaDaObra(id: string) {
    // A contraprova troca temporariamente o código pelo original.
    const ativa = this.emProva.get(id);
    if (ativa !== undefined) return ativa;
    this.restaurarProva(id);
    return this.mudancas(id, true).diferenca;
  }

  /** Tipos, testes e travas na cópia. */
  async conferir(id: string, obra = false, sinal?: AbortSignal, revisar?: (r: Conferida) => Promise<void>, medir?: (ms: number) => void): Promise<Conferida> {
    const inicio = performance.now();
    let espera = 0;
    sinal?.throwIfAborted();
    const m = this.achar(id); if (m.estado !== 'aberta' && m.estado !== 'pronta') throw new Error('essa já foi fechada: abra outra');
    if (!!m.obra !== obra) throw new Error('essa cópia pertence a outro trabalho');
    this.restaurarProva(id);
    const v = await this.comparar(id, obra); sinal?.throwIfAborted();
    const chave = sha(JSON.stringify(v.arquivos)); const ja = this.prontas.get(id);
    if (ja?.ok && ja.chave === chave && !v.problemas.length) { await revisar?.(ja); return ja; }
    const r: Conferida = { ok: false, ...v, testes: '', chave }; if (v.problemas.length) return r;
    const leitura = revisar?.(r);
    // Aguarde os dois mesmo em caso de falha, antes de limpar ou reescrever a cópia.
    leitura?.catch(() => {});
    try {
      return await this.provar(m, r, sinal, async () => {
        const antes = performance.now();
        try { await leitura; } finally { espera += performance.now() - antes; }
      });
    } finally {
      medir?.(Math.round(performance.now() - inicio - espera));
      await leitura;
    }
  }

  private async provar(m: Melhoria, r: Conferida, sinal: AbortSignal | undefined, aguardarLeitura: () => Promise<void>): Promise<Conferida> {
    const { id, obra } = m;
    const copia = this.copia(id); const rodar = this.o.rodar ?? rodarNode;
    const tipos = await rodar(['node_modules/typescript/bin/tsc', '--noEmit'], { cwd: copia, sinal, env: agentEnv(), prazoMs: 300_000 });
    sinal?.throwIfAborted();
    if (tipos.code !== 0) { r.problemas.push(`o verificador de tipos reclamou:\n${tipos.saida.slice(0, 3000)}`); return r; }
    const mudados = new Map(r.arquivos.map(a => [a.caminho, a.hash]));
    const quais = await fundo('planoDeTestes', copia, mudados);
    sinal?.throwIfAborted();
    const cache = obra ? this.aprovados.get(id) ?? new Map<string, { chave: string; passaram: number }>() : undefined;
    if (cache) this.aprovados.set(id, cache);
    let passaram = 0;
    const fila = quais.filter(t => {
      const anterior = cache?.get(t.arquivo);
      if (anterior?.chave !== t.chave) return true;
      passaram += anterior.passaram;
      return false;
    });
    const reaproveitados = quais.length - fila.length;
    fila.sort((a, b) => a.distancia - b.distancia || (this.duracoes.get(b.arquivo) ?? 0) - (this.duracoes.get(a.arquivo) ?? 0));
    const temp = mkdtempSync(path.join(tmpdir(), 'night-melhoria-'));
    try {
      const novos = r.arquivos.filter((a) => a.novo && /^tests\/.+\.test\.ts$/.test(a.caminho)).map((a) => a.caminho);
      const correr = async (cwd: string, arquivo: string, n: string) => {
        sinal?.throwIfAborted();
        const pasta = path.join(temp, n); const banco = path.join(pasta, `${n}_test`);
        mkdirSync(pasta, { recursive: true });
        try { return await rodar(['--import', 'tsx', '--test', '--test-reporter=tap', arquivo], { cwd, sinal, env: { ...agentEnv(), NIGHT_TEST_DATABASE_URL: `pglite:${banco}`, NIGHT_MELHORIAS: 'off', TEMP: pasta, TMP: pasta, TMPDIR: pasta }, prazoMs: 300_000 }); }
        // Um banco tem centenas de arquivos. Apagar todos de uma vez, sem await, congelava a voz e a tela por minutos.
        // A pasta temporária do teste vai junto: sem isso cada obra deixava centenas de pastas no disco C.
        finally { await rm(pasta, { recursive: true, force: true }).catch(() => {}); }
      };
      const falhas: string[] = []; const antigas: string[] = []; const suspeitos: string[] = [];
      const passou = (saida: string) => Number(/^# pass (\d+)/m.exec(saida)?.[1] ?? 0);
      const limite = paralelismo();
      let indice = 0;
      const trabalhador = async () => {
        while (!sinal?.aborted && falhas.length + suspeitos.length < 3 && indice < fila.length) {
          const k = indice++;
          const { arquivo, chave } = fila[k]!;
          cache?.delete(arquivo);
          const inicio = performance.now();
          const s = await correr(copia, arquivo, `b${k}`);
          if (sinal?.aborted) return;
          this.duracoes.set(arquivo, performance.now() - inicio);
          if (s.code !== 0) { suspeitos.push(arquivo); continue; }
          const total = passou(s.saida);
          passaram += total;
          cache?.set(arquivo, { chave, passaram: total });
        }
      };
      // Com o computador cheio um teste estoura o tempo. Só vale a falha que se repete sozinha e que não existia antes da mudança.
      // Quando o módulo não carrega, o Node escreve a causa antes do "not ok" do arquivo inteiro.
      const causa = (saida: string) => /^(?:# )?((?:\w*Error|Exception)(?: \[.*?\])?: .+)$/m.exec(saida)?.[1];
      const detalhar = (saida: string) => {
        const linhas = saida.split('\n').filter((l, n, todas) => /^\s*not ok/.test(l) || /^\s*(error|expected|actual):/.test(l) || /^\s*error:/.test(todas[n - 1] ?? ''));
        const primeira = causa(saida);
        return primeira ? [primeira, ...linhas] : linhas;
      };
      // O mesmo teste pode falhar agora por outro motivo. Pasta, hora e id mudam a cada rodada e não contam.
      const motivo = (saida: string, raiz: string) => detalhar(saida).filter((l) => !/^\s*not ok/.test(l)).join('\n')
        .replaceAll(raiz.replaceAll('\\', '\\\\'), '.').replaceAll(raiz, '.').replace(/[\da-f]{8}-[\da-f-]{27}|\d{4}-\d\d-\d\dT[\d:.]+Z|\d{5,}|\d+\.\d{3,}/gi, '#').replace(/-\w{6}(?=[\\/'"])/g, '-#');
      const confirmar = async (t: string, k: number) => {
        const s = await correr(copia, t, `r${k}`);
        if (s.code === 0) { passaram += passou(s.saida); return; }
        if (!novos.includes(t) && s.code === 1) {
          const antes = await correr(this.o.raiz, t, `o${k}`);
          const nomes = (saida: string) => [...saida.matchAll(/^\s*not ok \d+ - (.+)$/gm)].map((m) => m[1]!);
          const jaFalhava = new Set(nomes(antes.saida));
          const agora = nomes(s.saida);
          if (antes.code === 1 && agora.length && agora.every((n) => jaFalhava.has(n))
            && motivo(s.saida, copia) === motivo(antes.saida, this.o.raiz)) { antigas.push(t); return; }
        }
        falhas.push(`${t}:\n${detalhar(s.saida).slice(0, 12).join('\n') || s.saida.slice(-800)}`);
      };
      // Esvazie os processos em curso antes das repetições solitárias ou da limpeza.
      let repeticao = 0;
      while (indice < fila.length && falhas.length < 3) {
        const lote = await Promise.allSettled(Array.from({ length: limite }, trabalhador));
        sinal?.throwIfAborted();
        for (const resultado of lote) if (resultado.status === 'rejected') throw resultado.reason;
        while (suspeitos.length && falhas.length < 3) await confirmar(suspeitos.shift()!, repeticao++);
      }
      sinal?.throwIfAborted();
      if (falhas.length) {
        const faltam = fila.length - indice;
        const parada = faltam ? ` (interrompi antes de rodar mais ${faltam})` : '';
        r.problemas.push(`${falhas.length} de ${quais.length} arquivos de teste falharam${parada}:\n${falhas.join('\n\n').slice(0, 5000)}`);
        return r;
      }
      // O teste novo prova alguma coisa? Sem a mudança, com o resto igual, ele tem que falhar.
      // A contraprova troca o conteúdo da cópia. Nunca mostre o código antigo ao revisor.
      await aguardarLeitura();
      sinal?.throwIfAborted();
      if (obra) this.emProva.set(id, r.diferenca);
      const prova = await this.falhamSemAMudanca(id, r.arquivos, novos, correr);
      sinal?.throwIfAborted();
      if (prova) { r.problemas.push(prova); return r; }
      r.ok = true; r.testes = `${passaram} testes em ${quais.length} arquivos passaram na cópia, e o teste novo falha sem a mudança.${antigas.length ? ` Já falhava antes da mudança: ${antigas.join(', ')}.` : ''}`;
      if (reaproveitados) r.testes += ` Resultados reaproveitados de ${reaproveitados} arquivos desta obra.`;
    } finally { this.emProva.delete(id); await rm(temp, { recursive: true, force: true }).catch(() => {}); }
    this.prontas.set(id, r); this.gravar({ ...m, estado: 'pronta', arquivos: r.arquivos, provas: r.testes });
    return r;
  }

  // Se o processo cair durante a contraprova, a próxima conferência recupera o conserto antes de ler a diferença.
  private restaurarProva(id: string) {
    const guarda = path.join(this.pasta, id, 'prova');
    if (!existsSync(guarda)) return;
    for (const c of retrato(guarda, ['src']).keys()) copyFileSync(path.join(guarda, c), path.join(this.copia(id), c));
    rmSync(guarda, { recursive: true, force: true });
  }

  private async falhamSemAMudanca(id: string, arquivos: ArquivoMudado[], novos: string[], correr: (cwd: string, a: string, n: string) => ReturnType<Rodar>): Promise<string | null> {
    const codigo = arquivos.filter((a) => a.caminho.startsWith('src/')); if (!codigo.length) return null;
    const copia = this.copia(id); const guarda = path.join(this.pasta, id, 'prova');
    const nova = mkdtempSync(guarda + '-');
    for (const a of codigo) {
      const g = path.join(nova, a.caminho); mkdirSync(path.dirname(g), { recursive: true });
      copyFileSync(path.join(copia, a.caminho), g);
    }
    renameSync(nova, guarda);
    try {
      for (const a of codigo) { if (a.novo) rmSync(path.join(copia, a.caminho)); else copyFileSync(path.join(this.o.raiz, a.caminho), path.join(copia, a.caminho)); }
      let falhou = false; let duvida: string | null = null;
      const criados = codigo.filter((a) => a.novo).map((a) => a.caminho);
      for (const [k, t] of novos.entries()) {
        const { code, saida } = await correr(copia, t, `n${k}`);
        if (code === 0) continue;
        // Sem a mudança o arquivo novo não existe: o teste que o importa nem carrega, e isso já prova que depende dela.
        const faltou = saida.replaceAll('\\\\', '/').replaceAll('\\', '/');
        if (/ERR_MODULE_NOT_FOUND|Cannot find module/.test(faltou) && criados.some((c) => faltou.includes(c))) { falhou = true; continue; }
        // O Node também emite "not ok" para o arquivo inteiro se nem conseguiu carregá-lo.
        if (code !== 1 || !/^\s*not ok \d+ - /m.test(saida) || !/^\s*failureType: 'testCodeFailure'/m.test(saida)
          || !/^# fail [1-9]/m.test(saida) || /^\s*(exitCode|signal):/m.test(saida)) { duvida ??= `a contraprova de ${t} não terminou com uma falha de teste identificada: sem a mudança, ele precisa falhar num assert, não por erro de carga ou prazo`; continue; }
        falhou = true;
      }
      if (falhou) return null;
      if (duvida) return duvida;
      return 'o teste novo passa também sem a sua mudança: ele não prova nada. Escreva um que falhe no código de antes';
    } finally { this.restaurarProva(id); }
  }

  /** Depois do sim: põe no lugar exatamente o que foi conferido e mostrado. */
  porNoLugar(id: string, chave: string, resumo: string, obra = false): Melhoria {
    return this.aplicar(id, chave, resumo, obra, this.mudancas(id, obra));
  }

  // Comparação pesada fora do processo. A troca e a última validação dos alvos são indivisíveis.
  async instalar(id: string, chave: string, resumo: string, obra: boolean, sinal: AbortSignal) {
    let v;
    do {
      await this.esperarLigacao(sinal);
      v = await this.comparar(id, obra);
    } while (this.o.emLigacao?.());
    sinal.throwIfAborted();
    if (obra && existsSync(path.join(this.pasta, 'pendente.json'))) return 'pendente';
    if (obra && v.conflito) return false;
    medirOperacao('obra.instalar', () => this.aplicar(id, chave, resumo, obra, v));
    return true;
  }

  private aplicar(id: string, chave: string, resumo: string, obra: boolean, v: ReturnType<Melhorias['mudancas']>) {
    const m = this.achar(id); if (!!m.obra !== obra) throw new Error('essa cópia pertence a outro trabalho');
    if (v.problemas.length) throw new Error(v.problemas[0]);
    if (sha(JSON.stringify(v.arquivos)) !== chave || this.prontas.get(id)?.chave !== chave) throw new Error('a cópia mudou depois do sim: confira e peça de novo');
    if (existsSync(path.join(this.pasta, 'pendente.json'))) throw new Error('a melhoria anterior ainda não foi aberta: feche e abra o DarkLune antes de pôr outra');
    const base = new Map(JSON.parse(readFileSync(path.join(this.pasta, id, 'base.json'), 'utf8')) as [string, string][]);
    for (const a of v.arquivos) {
      const real = path.join(this.o.raiz, a.caminho);
      if ((existsSync(real) ? sha(readFileSync(real)) : undefined) !== base.get(a.caminho)
        || sha(readFileSync(path.join(this.copia(id), a.caminho))) !== a.hash) throw new Error('o programa ou a cópia mudou depois do sim: confira de novo');
    }
    const antes = path.join(this.pasta, id, 'antes');
    for (const a of v.arquivos) if (!a.novo) { const g = path.join(antes, a.caminho); mkdirSync(path.dirname(g), { recursive: true }); copyFileSync(path.join(this.o.raiz, a.caminho), g); }
    // A ficha e o aviso vêm antes do primeiro arquivo: se cair no meio, a próxima abertura sabe voltar.
    const aplicando = this.gravar({ ...m, resumo, arquivos: v.arquivos, estado: 'aplicando' });
    const pendente = path.join(this.pasta, 'pendente.json');
    const trocados: ArquivoMudado[] = [];
    let feita: Melhoria;
    try {
      writeFileSync(pendente, JSON.stringify({ id }));
      // A oficina pode ficar em outro disco. Só a troca final precisa ser atômica.
      const temp = path.join(this.pasta, id, 'instalando');
      for (const a of v.arquivos) {
        const alvo = path.join(this.o.raiz, a.caminho);
        mkdirSync(path.dirname(alvo), { recursive: true });
        copyFileSync(path.join(this.copia(id), a.caminho), temp);
        renameSync(temp, alvo);
        trocados.push(a);
      }
      for (const a of trocados) if (sha(readFileSync(path.join(this.o.raiz, a.caminho))) !== a.hash) throw new Error(`falha ao instalar ${a.caminho}`);
      feita = this.gravar({ ...aplicando, estado: 'no-ar', entrouEm: (this.o.agora?.() ?? new Date()).toISOString() });
    } catch (e) {
      for (const a of trocados.reverse()) {
        const alvo = path.join(this.o.raiz, a.caminho);
        if (existsSync(alvo) && sha(readFileSync(alvo)) !== a.hash) {
          const salvo = path.join(this.pasta, id, 'posteriores', a.caminho);
          mkdirSync(path.dirname(salvo), { recursive: true });
          copyFileSync(alvo, salvo);
        }
        if (a.novo) rmSync(alvo, { force: true });
        else copyFileSync(path.join(antes, a.caminho), alvo);
      }
      this.gravar({ ...aplicando, estado: 'desfeita', desfeitaEm: new Date().toISOString() });
      rmSync(pendente, { force: true });
      throw e;
    }
    this.tirarCopia(id); this.prontas.delete(id);
    if (obra) retirar(path.join(this.pasta, id, 'original'));
    return feita;
  }

  /** O programa abriu e ficou de pé com ela. */
  abriuBem(): void {
    const p = path.join(this.pasta, 'pendente.json'); if (!existsSync(p)) return;
    if ((JSON.parse(readFileSync(p, 'utf8')) as { aberturas?: number }).aberturas) rmSync(p, { force: true });
  }

  /** Volta ao que era. Só se ninguém mexeu nos arquivos depois. */
  async desfazer(id: string): Promise<Melhoria> {
    await this.esperarLigacao();
    const m = this.achar(id); if (m.estado !== 'no-ar') throw new Error('essa melhoria não está no ar');
    for (const a of m.arquivos) { const p = path.join(this.o.raiz, a.caminho); if (!existsSync(p) || sha(readFileSync(p)) !== a.hash) throw new Error(`${a.caminho} mudou depois desta melhoria: desfaça a mais nova antes`); }
    // @ts-expect-error JavaScript puro de propósito
    const { voltar } = await import('../app/melhoria-guarda.mjs') as { voltar: (raiz: string, id: string) => void };
    voltar(this.o.raiz, id); const p = path.join(this.pasta, 'pendente.json'); if (existsSync(p) && (JSON.parse(readFileSync(p, 'utf8')) as { id: string }).id === id) rmSync(p, { force: true });
    return this.gravar({ ...m, estado: 'desfeita', desfeitaEm: (this.o.agora?.() ?? new Date()).toISOString() });
  }
}

const fundo = emFundo(import.meta.url, {
  retrato, planoDeTestes,
  abrir(raiz: string, oficina: string, bot: string, pedido: string): Melhoria {
    return new Melhorias({ raiz, oficina: () => oficina }).abrir(bot, pedido);
  },
  mudancas(raiz: string, oficina: string, id: string, obra: boolean): ReturnType<Melhorias['mudancas']> {
    return new Melhorias({ raiz, oficina: () => oficina }).mudancas(id, obra);
  },
});
