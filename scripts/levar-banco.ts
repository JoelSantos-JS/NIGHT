// pnpm night:levar-banco <pasta do app>   (ex.: C:\Users\joel\Night)
// Copia o banco PostgreSQL deste PC para o banco embutido do app. Feche o Night e o app antes. A origem só é lida.
import path from 'node:path';
import { abrirPool } from '../src/memory/banco.ts';
import { levarBanco } from '../src/memory/levar-banco.ts';
import { DEFAULT_DATABASE_URL } from '../src/memory/pg-memory.ts';

const pasta = process.argv[2];
if (!pasta) { console.error('Diga a pasta do app. Ex.: pnpm night:levar-banco C:\\Users\\joel\\Night'); process.exit(1); }
const de = abrirPool(process.env.NIGHT_DATABASE_URL ?? DEFAULT_DATABASE_URL, 2);
const para = abrirPool(`pglite:${path.join(path.resolve(pasta), 'banco')}`, 2);
try {
  const r = await levarBanco(de, para, (t) => console.log(t));
  console.log(`Pronto: ${Object.values(r).reduce((a, b) => a + b, 0)} linhas em ${Object.keys(r).length} tabelas.`);
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
} finally {
  await de.end();
  await para.end();
}
