// Troca o nome do programa e do bot principal em tudo que a pessoa lê. O nome em vigor fica em src/core/nome.ts.
//   node scripts/trocar-nome.mjs "NovoNome" "Dr. Novo"
// Não muda: pasta de dados (Night), banco, variáveis NIGHT_*, comandos pnpm night:*, repositório e o id interno do bot (dr-night).
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const raiz = path.resolve(import.meta.dirname, '..');
const nomeTs = path.join(raiz, 'src/core/nome.ts');
const [produto, principal] = process.argv.slice(2);
if (!produto || !principal) { console.error('Diga os dois nomes: node scripts/trocar-nome.mjs "NovoNome" "Dr. Novo"'); process.exit(1); }
const antes = Object.fromEntries([...readFileSync(nomeTs, 'utf8').matchAll(/export const (PRODUTO|PRINCIPAL) = '([^']+)'/g)].map((m) => [m[1].toLowerCase(), m[2]]));

const ONDE = ['src', 'bots', 'skills', 'desktop/main.mjs', 'desktop/preload.cjs', 'desktop/lib', 'desktop/telas', 'desktop/scripts', 'desktop/tests', 'desktop/package.json', 'desktop/README.md', 'deploy', 'tests', 'scripts/provar-servidor.mjs', '.github/workflows', 'README.md', 'docs/agents/GUIA_BOTS.md'];
const ESTE = /\.(ts|js|mjs|cjs|md|json|html|css|yml|sh|webmanifest)$|Dockerfile$/;
const FORA = /node_modules|migrations|[\\/](release|build)[\\/]/;
const arquivos = [];
const andar = (p) => { if (FORA.test(p)) return; const s = statSync(p, { throwIfNoEntry: false }); if (!s) return; if (s.isDirectory()) for (const f of readdirSync(p)) andar(path.join(p, f)); else if (ESTE.test(p)) arquivos.push(p); };
for (const o of ONDE) andar(path.join(raiz, o));

const fuga = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const comum = antes.produto === 'Night';
// "Night" é palavra comum e nome de pasta: só troca quando é o nome solto. Um nome próprio troca em qualquer lugar.
const RE = comum
  ? [[/\bDr\\?\. Night\b/g, principal], [/(?<![\w\-/\\.$:`])(?:NIGHT|Night)(?![\w\-]|\.exe|\.app|[\\/](?!\w* ))/g, produto]]
  : [[new RegExp(fuga(antes.principal).replace('\\.', '\\\\?\\.'), 'g'), principal], [new RegExp(fuga(antes.produto), 'g'), produto]];
const trocar = (t) => RE.reduce((x, [re, por]) => x.replace(re, por), t);

let n = 0;
for (const a of arquivos) {
  const t = readFileSync(a, 'utf8');
  const novo = trocar(t);
  if (novo !== t) { writeFileSync(a, novo); n++; }
}

console.log(`${antes.produto} virou ${produto}, e ${antes.principal} virou ${principal}, em ${n} arquivos.`);
