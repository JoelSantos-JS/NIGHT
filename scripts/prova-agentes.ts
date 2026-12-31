// node --import tsx scripts/prova-agentes.ts --casos presenca,conta --repetir 3 --paralelo 2 --saida antes.json
// node --import tsx scripts/prova-agentes.ts --comparar antes.json depois.json
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep, win32 } from 'node:path';
import { parseArgs } from 'node:util';
import { agentEnv } from '../src/agents/env.ts';
import { casos, type Caso } from './prova-agentes/casos.ts';
import { comparar, type Relatorio } from './prova-agentes/comparar.ts';
import { medir, type Resultado } from './prova-agentes/avaliar.ts';

function inteiro(valor: string) {
  const n = Number(valor);
  if (!Number.isSafeInteger(n) || n < 1) throw Error('Esperava inteiro positivo, recebi ' + valor);
  return n;
}

export function opcoes(args: string[]) {
  const { values: v } = parseArgs({ args, options: {
    casos: { type: 'string' }, repetir: { type: 'string', default: '1' },
    paralelo: { type: 'string', default: '2' }, saida: { type: 'string', default: 'prova-agentes.json' },
  } });
  const ids = v.casos?.split(',').map(s => s.trim()) ?? casos.map(c => c.id);
  if (new Set(ids).size !== ids.length) throw Error('Caso repetido.');
  const lista = ids.map(id => {
    const c = casos.find(x => x.id === id);
    if (!c) throw Error('Caso desconhecido: ' + id);
    return c;
  });
  return { lista, repetir: inteiro(v.repetir), paralelo: inteiro(v.paralelo), saida: v.saida };
}

function recusarDadosReais(pasta: string) {
  const p = win32.resolve(pasta).toLowerCase().replaceAll('\\\\?\\', '');
  if (p === 'd:\\night-data' || p.startsWith('d:\\night-data\\')) throw Error('Pasta de dados real recusada.');
}

export function portaDaCopia(env: NodeJS.ProcessEnv, indice: number) {
  if (env.NIGHT_DATA) recusarDadosReais(env.NIGHT_DATA);
  const p = Number(env.NIGHT_PORT ?? 0);
  if (!Number.isInteger(p) || p < 0 || p + indice > 65535 || (p && p <= 4517 && p + indice >= 4517))
    throw Error('Porta inválida ou reservada (4517).');
  return p ? p + indice : 0;
}

// O relatório fica no projeto. Não seguir atalhos para fora nem sobrescrever uma medição anterior.
function arquivo(nome: string, ler = false) {
  const raiz = realpathSync(process.cwd());
  const alvo = resolve(nome);
  recusarDadosReais(alvo);
  const dentro = (p: string) => {
    const rel = relative(raiz, p);
    if (!rel || rel === '..' || rel.startsWith('..' + sep) || resolve(raiz, rel) !== p || rel.includes(':') ||
        !p.endsWith('.json') || basename(p).toLowerCase() === 'auth.json') throw Error('Use um relatório .json dentro do projeto.');
  };
  dentro(alvo);
  dentro(ler ? realpathSync(alvo) : join(realpathSync(dirname(alvo)), basename(alvo)));
  return alvo;
}

async function executar(c: Caso, repeticao: number, porta: number) {
  const raiz = realpathSync(process.cwd());
  const data = mkdtempSync(join(raiz, 'oficina-'));
  try {
    const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !['TEMP', 'TMP'].includes(k.toUpperCase())));
    const env = agentEnv(base, null);
    for (const k of ['CODEX_BIN', 'CLAUDE_BIN', 'NIGHT_BOTS_CLAUDE_MODEL', 'NIGHT_BOTS_CODEX_MODEL',
      'NIGHT_BOTS_JUIZ', 'NIGHT_BOTS_JUIZ_CODEX_MODEL', 'NIGHT_MEDIR_CHAT']) if (process.env[k]) env[k] = process.env[k];
    Object.assign(env, {
      TMP: data, TEMP: data, TMPDIR: data, NIGHT_DATA: data, NIGHT_PORT: String(porta),
      NIGHT_EQUIPE: join(data, 'equipe'), NIGHT_DATABASE_URL: 'pglite:' + join(data, 'banco'),
      NIGHT_ROTINAS: 'off', NIGHT_MELHORIAS: 'off', NIGHT_RONDA: 'off', NIGHT_DR: 'off',
      NIGHT_RADAR_PROVIDER: 'off', NIGHT_META_READ_TOOLS: 'off',
    });
    return await new Promise<Resultado>((ok, erro) => {
      const filho = fork(import.meta.filename, [c.id, String(repeticao)], { env, execArgv: ['--import', 'tsx'] });
      let resultado: Resultado | undefined;
      const prazo = setTimeout(() => filho.kill(), 15 * 60_000);
      filho.on('message', r => {
        const linha = r as Resultado;
        if (linha?.caso === c.id && linha.repeticao === repeticao) resultado = linha;
      });
      filho.once('error', e => { clearTimeout(prazo); erro(e); });
      filho.once('exit', () => {
        clearTimeout(prazo);
        if (resultado) ok(resultado);
        else erro(Error('Cópia encerrada sem resultado.'));
      });
    });
  } finally {
    if (dirname(data) === raiz && realpathSync(data) === data) rmSync(data, { recursive: true, force: true, maxRetries: 3 });
  }
}

async function filho() {
  const port = portaDaCopia(process.env, 0);
  const c = casos.find(x => x.id === process.argv[2]);
  if (!c) throw Error('Caso desconhecido.');
  const { rodarCopia } = await import('./prova-agentes/copia.ts');
  const resultado = await rodarCopia(c, inteiro(process.argv[3]!), port);
  process.send!(resultado, () => process.exit(0));
}

async function principal(args: string[]) {
  recusarDadosReais(process.cwd());
  if (args[0] === '--comparar') {
    if (args.length !== 3) throw Error('Use --comparar antes.json depois.json');
    const ler = (nome: string) => JSON.parse(readFileSync(arquivo(nome, true), 'utf8')) as Relatorio;
    const r = comparar(ler(args[1]!), ler(args[2]!));
    console.table(r.tabela);
    if (r.pioraram.length) { console.log('Casos que pioraram (acertos)'); console.table(r.pioraram); }
    else console.log('Nenhum caso piorou em acertos.');
    for (const aviso of r.avisos) console.warn(aviso);
    return;
  }
  const { lista, repetir, paralelo, saida } = opcoes(args);
  const destino = arquivo(saida);
  const fila = Array.from({ length: repetir }, (_, i) => lista.map(c => ({ c, repeticao: i + 1 }))).flat();
  const portas = Array.from({ length: Math.min(paralelo, fila.length) }, (_, i) => portaDaCopia(process.env, i));
  const relatorio: Relatorio = {
    versao: createHash('sha256').update('1:' + JSON.stringify(casos)).digest('hex'),
    casos: lista.map(c => c.id), repeticoes: repetir, paralelo, resultados: [],
  };
  writeFileSync(destino, JSON.stringify(relatorio), { flag: 'wx' });
  await Promise.all(portas.map(async porta => {
    for (let item; (item = fila.shift());) {
      const { c, repeticao } = item;
      let r: Resultado;
      try { r = await executar(c, repeticao, porta); }
      catch {
        const erro = 'Falha ao executar a cópia de ' + c.id;
        r = { caso: c.id, repeticao, acertou: false, motivos: [erro], erro, itens: [], juiz: null,
          ...medir({ respostas: [], primeiraMs: null, totalMs: 0, rodadas: [], escolhas: [] }) };
      }
      relatorio.resultados.push(r);
      writeFileSync(destino, JSON.stringify(relatorio, null, 2));
      console.log(c.id, repeticao, r.acertou ? 'OK' : r.motivos.join(' / '), r.totalMs + ' ms');
      if (r.erro) process.exitCode = 1;
    }
  }));
  console.log(relatorio.resultados.filter(x => x.acertou).length + '/' + relatorio.resultados.length, saida);
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  try {
    if (process.send) await filho();
    else await principal(process.argv.slice(2));
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
