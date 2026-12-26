// O Dr. Lune melhora o próprio código, sem risco para o DarkLune que está rodando:
// - ele trabalha numa cópia, dentro da pasta dele; o programa de verdade não muda;
// - a cópia passa no verificador de tipos e nos testes que tocam o que ele mudou, e os testes que já existiam têm que
//   ser os mesmos: ele soma teste, não troca;
// - o que guarda o sim do dono, as permissões dos bots, os instaladores e as dependências não pode mudar por aqui;
// - o dono pediu na conversa: entra depois de conferido (decisão do Joel, 26/12). Ideia do próprio bot, ou mudança que toca
//   senha, internet, outros programas ou o que apaga: ele vê linha por linha e decide;
// - os arquivos de antes ficam guardados: ele desfaz com um toque, e se o programa não abrir, volta sozinho
//   (src/app/melhoria-guarda.mjs).
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { agentEnv } from '../agents/env.ts';

/** O que vai na cópia. Dependências entram por atalho; dados, git e senhas ficam de fora. */
const LEVA = ['src', 'tests', 'bots', 'skills', 'openbot', 'docs', 'scripts', 'assets', 'services', 'desktop/lib', 'desktop/tsconfig.json', 'package.json', 'tsconfig.json', 'README.md'];
/** Onde ele pode mudar. */
const PODE = /^(src|tests|docs)\//;
/** O sim do dono, as permissões, a volta e o que roda antes de tudo: só gente muda. */
const TRAVADO = [
  'src/casa/aprovacoes.ts', 'src/casa/melhorias.ts', 'src/app/melhoria-guarda.mjs', 'src/casa/porta-de-ferramentas.ts', 'src/casa/cofre.ts', 'src/casa/conectores.ts',
  'src/bots/runner.ts', 'src/bots/dr/aplicar.ts', 'src/agents/env.ts', 'src/app/server-main.ts', 'src/app/porta.ts',
  'src/casa/painel-do-lider.ts', 'src/agents/contas.ts', 'src/app/reabrir.ts', 'src/app/sempre-aberto.mjs',
];
/** O que merece um olhar a mais do dono: aparece dito no cartão. */
const ATENCAO: [RegExp, string][] = [
  [/child_process|\bspawn\(|\bexec(File)?(Sync)?\(/, 'abre outros programas'], [/https?:\/\/(?!127\.0\.0\.1|localhost)|\bfetch\(/, 'fala com a internet'],
  [/\brm(Sync)?\(|\bunlink|DROP TABLE|DELETE FROM/i, 'apaga coisas'], [/process\.env|cofre|token|senha/i, 'mexe com configuração ou senha'], [/aprovac|precisaDoSim|pedirSim/i, 'mexe perto do seu sim'],
];

/** Daqui sai quem mandou o quê, e o que o navegador abre: mudança nestes sempre passa pelo dono. */
const DE_ORIGEM = new Set(['src/casa/conversas.ts', 'src/casa/casa.ts', 'src/casa/http.ts', 'src/casa/navegador.ts', 'src/casa/convidado.ts', 'src/casa/arquivos.ts', 'src/app/server.ts', 'src/app/bootstrap.ts', 'src/app/call.ts', 'src/bots/orquestra.ts', 'src/bots/intencao.ts']);

export interface ArquivoMudado { caminho: string; novo: boolean; hash: string }
export interface Melhoria {
  id: string; bot: string; pedido: string; resumo: string; estado: 'aberta' | 'pronta' | 'no-ar' | 'desfeita'; criadaEm: string;
  arquivos: ArquivoMudado[]; entrouEm?: string; desfeitaEm?: string; motivo?: string; provas?: string;
}
export interface Conferida { ok: boolean; problemas: string[]; arquivos: ArquivoMudado[]; diferenca: string; atencao: string[]; testes: string; chave: string }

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
  const usa = new Map<string, string[]>();
  const importa = (rel: string): string[] => {
    const ja = usa.get(rel); if (ja) return ja;
    const p = path.join(raiz, rel); const l: string[] = []; usa.set(rel, l);
    if (existsSync(p) && /\.(ts|mjs|js)$/.test(rel)) {
      const t = readFileSync(p, 'utf8');
      for (const m of t.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) l.push(barra(path.join(path.dirname(rel), m[1]!)));
      // Teste que lê um arquivo pelo nome (a tela, um BOT.md) também conta.
      if (rel.startsWith('tests/')) for (const x of mudados) if (t.includes(path.basename(x)) || (x.startsWith('src/app/tela/') && t.includes('tela'))) l.push(x);
    }
    return l;
  };
  const alvo = new Set(mudados);
  const chega = (rel: string, vistos: Set<string>): boolean => alvo.has(rel) || importa(rel).some((x) => !vistos.has(x) && (vistos.add(x), chega(x, vistos)));
  return readdirSync(path.join(raiz, 'tests')).filter((f) => f.endsWith('.test.ts')).map((f) => `tests/${f}`).filter((f) => chega(f, new Set([f])));
}

export type Rodar = (args: string[], o: { cwd: string; env: NodeJS.ProcessEnv; prazoMs: number }) => Promise<{ code: number | null; saida: string }>;
const rodarNode: Rodar = (args, o) => new Promise((ok) => {
  const p = spawn(process.execPath, args, { cwd: o.cwd, env: o.env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); let s = '';
  const junta = (d: Buffer) => { s = (s + d.toString('utf8')).slice(-200_000); };
  p.stdout.on('data', junta); p.stderr.on('data', junta);
  const t = setTimeout(() => p.kill('SIGKILL'), o.prazoMs);
  p.on('error', (e) => { clearTimeout(t); ok({ code: 1, saida: e.message }); }); p.on('close', (code) => { clearTimeout(t); ok({ code, saida: s }); });
});

export class Melhorias {
  private readonly pasta: string;
  private readonly prontas = new Map<string, Conferida>();
  constructor(private readonly o: { raiz: string; oficina: () => string; rodar?: Rodar; agora?: () => Date }) { this.pasta = path.join(o.raiz, '.melhorias'); }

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

  /** Faz a cópia em que ele trabalha. Uma por vez: a que ficou pela metade sai. */
  abrir(bot: string, pedido: string): Melhoria {
    const nao = this.impede(); if (nao) throw new Error(nao);
    for (const m of this.listar()) if (m.estado === 'aberta' || m.estado === 'pronta') this.largar(m.id);
    const id = `m${randomBytes(4).toString('hex')}`; const alvo = this.copia(id); mkdirSync(alvo, { recursive: true });
    for (const x of LEVA) if (existsSync(path.join(this.o.raiz, x))) cpSync(path.join(this.o.raiz, x), path.join(alvo, x), { recursive: true, filter: (p) => !/(^|[\\/])(node_modules|\.env[^\\/]*|\.melhorias)$/.test(p) });
    symlinkSync(path.join(this.o.raiz, 'node_modules'), path.join(alvo, 'node_modules'), 'junction');
    const m = this.gravar({ id, bot, pedido: pedido.slice(0, 600), resumo: '', estado: 'aberta', criadaEm: (this.o.agora?.() ?? new Date()).toISOString(), arquivos: [] });
    writeFileSync(path.join(this.pasta, id, 'base.json'), JSON.stringify([...retrato(alvo)]));
    return m;
  }
  largar(id: string): void {
    const m = this.achar(id); if (m.estado === 'no-ar') throw new Error('essa já está no ar: desfaça antes');
    this.tirarCopia(id); this.prontas.delete(id); if (m.estado !== 'desfeita') rmSync(path.join(this.pasta, id), { recursive: true, force: true });
  }
  private tirarCopia(id: string): void { const c = this.copia(id); if (existsSync(c)) { rmSync(path.join(c, 'node_modules'), { force: true }); rmSync(c, { recursive: true, force: true }); } }

  private mudancas(id: string): { arquivos: ArquivoMudado[]; problemas: string[]; diferenca: string; atencao: string[] } {
    const copia = this.copia(id); if (!existsSync(copia)) throw new Error('a cópia não existe mais: abra outra');
    const base = new Map(JSON.parse(readFileSync(path.join(this.pasta, id, 'base.json'), 'utf8')) as [string, string][]); const agora = retrato(copia);
    const arquivos: ArquivoMudado[] = []; const problemas: string[] = []; const partes: string[] = []; const atencao = new Set<string>();
    for (const c of base.keys()) if (!agora.has(c)) problemas.push(`apagou ${c}: aqui não se apaga arquivo`);
    for (const [caminho, hash] of agora) {
      if (base.get(caminho) === hash) continue;
      const novo = !base.has(caminho); arquivos.push({ caminho, novo, hash });
      if (!PODE.test(caminho)) problemas.push(`${caminho} não muda por aqui: só src/, tests/ e docs/`);
      if (TRAVADO.includes(caminho)) problemas.push(`${caminho} guarda o sim do Joel ou a permissão dos bots: só ele muda. Resolva em outro arquivo, ou conte a ele o que mudaria ali`);
      if (caminho.startsWith('tests/') && !novo) problemas.push(`${caminho} já existia: não mude teste antigo, some um arquivo novo. Se o antigo está errado, conte ao Joel`);
      if (base.has(caminho) && existsSync(path.join(this.o.raiz, caminho)) && sha(readFileSync(path.join(this.o.raiz, caminho))) !== base.get(caminho)) problemas.push(`${caminho} mudou no DarkLune depois da cópia: abra outra e refaça em cima do novo`);
      if (novo && existsSync(path.join(this.o.raiz, caminho))) problemas.push(`${caminho} já existe no DarkLune`);
      const d = diferencaDeTexto(novo ? '' : readFileSync(path.join(this.o.raiz, caminho), 'utf8'), readFileSync(path.join(copia, caminho), 'utf8'));
      partes.push(`### ${caminho}${novo ? ' (novo)' : ''}\n${d}`);
      if (DE_ORIGEM.has(caminho)) atencao.add(`${caminho} decide quem manda no quê`);
      if (!caminho.startsWith('tests/') && !caminho.startsWith('docs/')) for (const l of d.split('\n')) if (l[0] === '+') for (const [re, o] of ATENCAO) if (re.test(l)) atencao.add(`${caminho} ${o}`);
    }
    if (!arquivos.length) problemas.push('nada mudou na cópia');
    if (arquivos.some((a) => a.caminho.startsWith('src/')) && !arquivos.some((a) => a.novo && /^tests\/.+\.test\.ts$/.test(a.caminho))) problemas.push('falta um teste novo que falha sem a sua mudança e passa com ela');
    return { arquivos, problemas, diferenca: partes.join('\n\n'), atencao: [...atencao] };
  }

  /** Tipos, testes e travas, na cópia. `rapido` = só o que não roda nada. */
  async conferir(id: string): Promise<Conferida> {
    const m = this.achar(id); if (m.estado === 'no-ar' || m.estado === 'desfeita') throw new Error('essa já foi fechada: abra outra');
    const v = this.mudancas(id); const chave = sha(JSON.stringify(v.arquivos)); const ja = this.prontas.get(id);
    if (ja?.ok && ja.chave === chave && !v.problemas.length) return ja;
    const r: Conferida = { ok: false, ...v, testes: '', chave }; if (v.problemas.length) return r;
    const copia = this.copia(id); const rodar = this.o.rodar ?? rodarNode;
    const tipos = await rodar(['node_modules/typescript/bin/tsc', '--noEmit'], { cwd: copia, env: agentEnv(), prazoMs: 300_000 });
    if (tipos.code !== 0) { r.problemas.push(`o verificador de tipos reclamou:\n${tipos.saida.slice(0, 3000)}`); return r; }
    const quais = [...new Set([...testesQueTocam(copia, v.arquivos.map((a) => a.caminho)), ...v.arquivos.filter((a) => /^tests\/.+\.test\.ts$/.test(a.caminho)).map((a) => a.caminho)])];
    const temp = mkdtempSync(path.join(tmpdir(), 'night-melhoria-'));
    try {
      const novos = v.arquivos.filter((a) => a.novo && /^tests\/.+\.test\.ts$/.test(a.caminho)).map((a) => a.caminho);
      const correr = async (cwd: string, arquivo: string, n: string) => rodar(['--import', 'tsx', '--test', '--test-reporter=tap', arquivo], { cwd, env: { ...agentEnv(), NIGHT_TEST_DATABASE_URL: `pglite:${path.join(temp, `${n}_test`)}`, NIGHT_MELHORIAS: 'off' }, prazoMs: 300_000 });
      const falhas: string[] = []; let passaram = 0; const fila = [...quais.entries()];
      await Promise.all(Array.from({ length: 4 }, async () => { for (let x = fila.shift(); x; x = fila.shift()) {
        const s = await correr(copia, x[1], `b${x[0]}`); passaram += Number(/^# pass (\d+)/m.exec(s.saida)?.[1] ?? 0);
        if (s.code !== 0) falhas.push(`${x[1]}:\n${s.saida.split('\n').filter((l, k, t) => /^\s*not ok/.test(l) || /^\s*(error|expected|actual):/.test(l) || /^\s*error:/.test(t[k - 1] ?? '')).slice(0, 12).join('\n') || s.saida.slice(-800)}`);
      } }));
      if (falhas.length) { r.problemas.push(`${falhas.length} de ${quais.length} arquivos de teste falharam:\n${falhas.join('\n\n').slice(0, 5000)}`); return r; }
      // O teste novo prova alguma coisa? Sem a mudança, com o resto igual, ele tem que falhar.
      const prova = await this.falhamSemAMudanca(id, v.arquivos, novos, correr);
      if (prova) { r.problemas.push(prova); return r; }
      r.ok = true; r.testes = `${passaram} testes em ${quais.length} arquivos passaram na cópia, e o teste novo falha sem a mudança.`;
    } finally { rmSync(temp, { recursive: true, force: true }); }
    this.prontas.set(id, r); this.gravar({ ...m, estado: 'pronta', arquivos: r.arquivos, provas: r.testes });
    return r;
  }

  private async falhamSemAMudanca(id: string, arquivos: ArquivoMudado[], novos: string[], correr: (cwd: string, a: string, n: string) => Promise<{ code: number | null }>): Promise<string | null> {
    const codigo = arquivos.filter((a) => a.caminho.startsWith('src/')); if (!codigo.length) return null;
    const copia = this.copia(id); const guarda = mkdtempSync(path.join(tmpdir(), 'night-antes-'));
    try {
      for (const a of codigo) { const g = path.join(guarda, a.caminho); mkdirSync(path.dirname(g), { recursive: true }); copyFileSync(path.join(copia, a.caminho), g); if (a.novo) rmSync(path.join(copia, a.caminho)); else copyFileSync(path.join(this.o.raiz, a.caminho), path.join(copia, a.caminho)); }
      for (const [k, t] of novos.entries()) if ((await correr(copia, t, `n${k}`)).code !== 0) return null;
      return 'o teste novo passa também sem a sua mudança: ele não prova nada. Escreva um que falhe no código de antes';
    } finally { for (const a of codigo) copyFileSync(path.join(guarda, a.caminho), path.join(copia, a.caminho)); rmSync(guarda, { recursive: true, force: true }); }
  }

  /** Depois do sim: põe no lugar exatamente o que foi conferido e mostrado. */
  porNoLugar(id: string, chave: string, resumo: string): Melhoria {
    const m = this.achar(id); const v = this.mudancas(id);
    if (v.problemas.length) throw new Error(v.problemas[0]);
    if (sha(JSON.stringify(v.arquivos)) !== chave || !this.prontas.get(id)?.ok) throw new Error('a cópia mudou depois do sim: confira e peça de novo');
    if (existsSync(path.join(this.pasta, 'pendente.json'))) throw new Error('a melhoria anterior ainda não foi aberta: feche e abra o DarkLune antes de pôr outra');
    const antes = path.join(this.pasta, id, 'antes');
    for (const a of v.arquivos) if (!a.novo) { const g = path.join(antes, a.caminho); mkdirSync(path.dirname(g), { recursive: true }); copyFileSync(path.join(this.o.raiz, a.caminho), g); }
    // A ficha e o aviso vêm antes do primeiro arquivo: se cair no meio, a próxima abertura sabe voltar.
    const feita = this.gravar({ ...m, resumo, arquivos: v.arquivos, estado: 'no-ar', entrouEm: (this.o.agora?.() ?? new Date()).toISOString() });
    writeFileSync(path.join(this.pasta, 'pendente.json'), JSON.stringify({ id }));
    for (const a of v.arquivos) { const alvo = path.join(this.o.raiz, a.caminho); mkdirSync(path.dirname(alvo), { recursive: true }); copyFileSync(path.join(this.copia(id), a.caminho), alvo); }
    this.tirarCopia(id); this.prontas.delete(id);
    return feita;
  }

  /** O programa abriu e ficou de pé com ela. */
  abriuBem(): void {
    const p = path.join(this.pasta, 'pendente.json'); if (!existsSync(p)) return;
    if ((JSON.parse(readFileSync(p, 'utf8')) as { aberturas?: number }).aberturas) rmSync(p, { force: true });
  }

  /** Volta ao que era. Só se ninguém mexeu nos arquivos depois. */
  async desfazer(id: string): Promise<Melhoria> {
    const m = this.achar(id); if (m.estado !== 'no-ar') throw new Error('essa melhoria não está no ar');
    for (const a of m.arquivos) { const p = path.join(this.o.raiz, a.caminho); if (!existsSync(p) || sha(readFileSync(p)) !== a.hash) throw new Error(`${a.caminho} mudou depois desta melhoria: desfaça a mais nova antes`); }
    // @ts-expect-error JavaScript puro de propósito
    const { voltar } = await import('../app/melhoria-guarda.mjs') as { voltar: (raiz: string, id: string) => void };
    voltar(this.o.raiz, id); const p = path.join(this.pasta, 'pendente.json'); if (existsSync(p) && (JSON.parse(readFileSync(p, 'utf8')) as { id: string }).id === id) rmSync(p, { force: true });
    return this.gravar({ ...m, estado: 'desfeita', desfeitaEm: (this.o.agora?.() ?? new Date()).toISOString() });
  }
}
