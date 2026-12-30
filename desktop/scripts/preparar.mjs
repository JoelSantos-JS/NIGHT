// Monta desktop/build/night: o servidor em JavaScript, as migrações, a equipe e só as dependências de produção.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { neutralizar } from './neutro.mjs';

const desktop = path.resolve(import.meta.dirname, '..');
const raiz = path.resolve(desktop, '..');
const saida = path.join(desktop, 'build', 'night');
const node = process.execPath;

if (!existsSync(path.join(raiz, 'node_modules', 'typescript'))) throw new Error('Rode antes, na raiz do DarkLune: pnpm install');
rmSync(saida, { recursive: true, force: true });
mkdirSync(saida, { recursive: true });

execFileSync(node, [path.join(raiz, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', path.join(desktop, 'tsconfig.json')], { stdio: 'inherit' });

// Tudo de src/ que não é TypeScript (migrações .sql e afins) vai no mesmo lugar.
const copiarResto = (rel) => {
  for (const e of readdirSync(path.join(raiz, rel), { withFileTypes: true })) {
    const r = path.join(rel, e.name);
    if (e.isDirectory()) copiarResto(r);
    else if (!/\.tsx?$/.test(e.name)) cpSync(path.join(raiz, r), path.join(saida, r));
  }
};
copiarResto('src');
for (const p of ['bots', 'skills', 'openbot/skills', 'assets']) cpSync(path.join(raiz, p), path.join(saida, p), { recursive: true });

neutralizar(saida);

// As versões exatas que os testes usaram, não o intervalo do package.json.
const pkg = JSON.parse(readFileSync(path.join(raiz, 'package.json'), 'utf8'));
const dependencies = Object.fromEntries(Object.keys(pkg.dependencies).map((d) => [d, JSON.parse(readFileSync(path.join(raiz, 'node_modules', d, 'package.json'), 'utf8')).version]));
const versao = JSON.parse(readFileSync(path.join(desktop, 'package.json'), 'utf8')).version;
writeFileSync(path.join(saida, 'package.json'), JSON.stringify({ name: 'night', version: versao, private: true, type: 'module', dependencies }, null, 2));
execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: saida, stdio: 'inherit', shell: process.platform === 'win32' });
// Tipos, mapas e testes das dependências são só para quem programa.
rmSync(path.join(saida, 'node_modules', '@types'), { recursive: true, force: true });
const podar = (pasta) => {
  for (const e of readdirSync(pasta, { withFileTypes: true })) {
    const c = path.join(pasta, e.name);
    if (e.isDirectory()) podar(c);
    else if (/\.(map|d\.[cm]?ts)$/.test(e.name)) rmSync(c);
  }
};
podar(path.join(saida, 'node_modules'));
console.log(`Pronto: ${saida}`);
