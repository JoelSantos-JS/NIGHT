// pnpm regras:provar [bot]
//
// Prova das regras duras contra casos reais (fase 6): passa o esquema de entrega de cada bot nos arquivos que ele já
// entregou (NIGHT_DATA/bots/<pasta>) e procura comando de publicação nas rodadas gravadas no banco. Uma regra que não
// pega nenhum caso real em que o erro aconteceu não prova nada: confira que o caso aparece aqui antes de confiar nela.
// Só lê; não muda arquivo nem banco.

import { existsSync } from 'node:fs';
import path from 'node:path';
import { nightDataRoot } from '../src/app/coordinator.ts';
import { carregarBots } from '../src/bots/registry.ts';
import { comandosDePublicacao, lerSaida, validarEntrega } from '../src/bots/regras.ts';
import { PgBotStore } from '../src/bots/store.ts';

const raiz = path.join(import.meta.dirname, '..');
const so = process.argv[2];
const registro = carregarBots(path.join(raiz, 'bots'), [path.join(raiz, 'skills'), path.join(raiz, 'openbot', 'skills')]);
for (const e of registro.erros) console.log(`Recusado: ${e}`);
const trabalho = path.join(nightDataRoot(), 'bots');
let achados = 0;

for (const bot of registro.bots.values()) {
  if (so && bot.nome !== so) continue;
  const saida = lerSaida(path.dirname(bot.arquivo));
  const pasta = path.join(trabalho, bot.pastaSaida);
  if (!saida) { console.log(`${bot.nome}: sem esquema de entrega (só as regras do runner).`); continue; }
  if (!existsSync(pasta)) { console.log(`${bot.nome}: ainda não entregou nada em ${pasta}.`); continue; }
  const problemas = validarEntrega(pasta, saida, 0);
  achados += problemas.length;
  console.log(`${bot.nome}: ${problemas.length ? `${problemas.length} caso(s) que as regras pegam` : 'nenhum caso nos arquivos entregues'}`);
  for (const p of problemas.slice(0, 30)) console.log(`  - ${p}`);
}

try {
  const store = await PgBotStore.open();
  try {
    const rodadas = await store.rodadas({ bot: so, limite: 2000 });
    const publicaram = rodadas.flatMap((r) => {
      const c = comandosDePublicacao({ ferramentas: r.transcricao.ferramentas ?? [] });
      return c.length ? [`${r.bot} ${r.inicio.slice(0, 16)} (rodada ${r.id.slice(0, 8)}): ${c.join('; ')}`] : [];
    });
    achados += publicaram.length;
    console.log(`\nRodadas gravadas: ${rodadas.length}. Com comando de publicação: ${publicaram.length}.`);
    for (const p of publicaram.slice(0, 30)) console.log(`  - ${p}`);
  } finally {
    await store.close();
  }
} catch (err) {
  console.log(`\nNão li as rodadas do banco: ${(err as Error).message}`);
}
console.log(`\nTotal de casos reais pegos pelas regras: ${achados}.`);
