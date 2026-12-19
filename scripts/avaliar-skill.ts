// pnpm skill:avaliar <skill> [--nova <pasta>] [--motores claude,codex] [--repeticoes 1] [--gatilhos | --checar]
//
// Sem --nova: compara os bots SEM a skill (A) com os bots COM ela (B), nos pedidos de skills/<skill>/testes/casos.json.
// Com --nova <pasta>: compara a skill atual (A) com a versão da pasta (B).
// --gatilhos: só testa a descrição (skills/<skill>/testes/gatilhos.json), sem rodar bot.
// --checar: só as checagens fixas (skills/CHECK.md), sem modelo.
// Gasta cota das assinaturas: comece com 3 casos e 1 repetição.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { avaliar, avaliarDescricao, botSemSkill, checarSkill, lerCasos, type Gatilhos, type Variante } from '../src/bots/avaliar.ts';
import { juizPara } from '../src/bots/checagem.ts';
import { MOTORES, carregarBots, type Motor } from '../src/bots/registry.ts';
import { descricaoDaSkill, pastaDaSkill } from '../src/bots/skills.ts';

const raiz = path.join(import.meta.dirname, '..');
const args = process.argv.slice(2);
const skill = args.find((a) => !a.startsWith('--'));
const valor = (nome: string) => { const i = args.indexOf(nome); return i >= 0 ? args[i + 1] : undefined; };
if (!skill) {
  console.error('uso: pnpm skill:avaliar <skill> [--nova <pasta>] [--motores claude,codex] [--repeticoes 1] [--gatilhos]');
  process.exit(2);
}
const pastaTestes = path.join(raiz, 'skills', skill, 'testes');
const pastasSkills = [path.join(raiz, 'skills'), path.join(raiz, 'openbot', 'skills')];

function arquivosDe(pasta: string, prefixo: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const nome of readdirSync(pasta)) {
    if (nome === 'testes') continue;
    const p = path.join(pasta, nome);
    if (statSync(p).isDirectory()) Object.assign(out, arquivosDe(p, path.join(prefixo, nome)));
    else out[path.join(prefixo, nome)] = readFileSync(p, 'utf8');
  }
  return out;
}

function lerDescricao(nome: string): string {
  const pasta = pastaDaSkill(pastasSkills, nome);
  return pasta && existsSync(path.join(pasta, 'SKILL.md')) ? descricaoDaSkill(readFileSync(path.join(pasta, 'SKILL.md'), 'utf8')) : '';
}

if (args.includes('--checar')) {
  const pasta = pastaDaSkill(pastasSkills, skill);
  if (!pasta) { console.error(`Não achei a skill ${skill}.`); process.exit(2); }
  const problemas = checarSkill(pasta);
  console.log(problemas.length ? `${skill}: ${problemas.length} problema(s)\n${problemas.map((p) => `- ${p}`).join('\n')}` : `${skill}: passou nas checagens fixas.`);
  process.exit(problemas.length ? 1 : 0);
}

if (args.includes('--gatilhos')) {
  const g = JSON.parse(readFileSync(path.join(pastaTestes, 'gatilhos.json'), 'utf8')) as Gatilhos;
  const registro = carregarBots(path.join(raiz, 'bots'), pastasSkills);
  const nomes = new Set<string>([skill]);
  for (const b of registro.bots.values()) if (b.skills.includes(skill)) b.skills.forEach((s) => nomes.add(s));
  const descricoes = [...nomes].map((nome) => ({ nome, descricao: lerDescricao(nome) }));
  const juiz = juizPara('codex'); // o modelo que escolhe: o Claude (quem mais usa skill aqui)
  if (!juiz) { console.error('NIGHT_BOTS_JUIZ=off: sem modelo para perguntar.'); process.exit(2); }
  const r = await avaliarDescricao(skill, descricoes, g, (p) => juiz.perguntar(p));
  console.log(`Descrição de ${skill}: ${r.acertos}/${r.total} acertos.`);
  for (const e of r.erros) console.log(`- ${e}`);
  process.exit(r.acertos === r.total ? 0 : 1);
}

const casos = lerCasos(path.join(pastaTestes, 'casos.json'));
const rubrica = existsSync(path.join(pastaTestes, 'rubrica.md')) ? readFileSync(path.join(pastaTestes, 'rubrica.md'), 'utf8') : null;
const motores = (valor('--motores') ?? 'claude,codex').split(',').map((m) => m.trim()).filter((m): m is Motor => (MOTORES as readonly string[]).includes(m));
const repeticoes = Number(valor('--repeticoes') ?? 1);
const nova = valor('--nova');

let atual: Variante;
let novaV: Variante;
if (nova) {
  atual = { nome: 'atual', arquivos: {} };
  novaV = { nome: 'nova', arquivos: arquivosDe(path.resolve(nova), path.join('skills', skill)) };
} else {
  // Sem a skill: tira o nome dela da lista de skills dos bots dos casos.
  const semSkill: Record<string, string> = {};
  for (const bot of new Set(casos.map((c) => c.bot))) {
    const arq = path.join('bots', bot, 'BOT.md');
    semSkill[arq] = botSemSkill(readFileSync(path.join(raiz, arq), 'utf8'), skill);
  }
  atual = { nome: 'sem-skill', arquivos: semSkill };
  novaV = { nome: 'com-skill', arquivos: {} };
}

console.log(`Rodando ${casos.length} caso(s) x ${motores.join('+')} x ${repeticoes} repetição(ões) x 2 versões. Isso gasta cota.`);
const placar = await avaliar({
  raiz, alvo: skill, hipotese: nova ? `nova versão de ${skill} entrega melhor` : `${skill} melhora a entrega`,
  atual, nova: novaV, casos, motores, repeticoes, rubrica, juiz: (m) => juizPara(m),
});
for (const r of placar.resultados) {
  console.log(`${r.variante} ${r.motor} ${r.caso}: ${r.passou ? 'passou' : `falhou (${r.falhas.join('; ')})`}`);
}
console.log(`\nAntes ${placar.antes}, depois ${placar.depois}${placar.juiz === null ? '' : `, juiz ${placar.juiz > 0 ? '+' : ''}${placar.juiz}`}: ${placar.veredito}.`);
console.log(`Registro: ${path.relative(raiz, placar.registro)}. Histórico: skills/${skill}/testes/decisoes.tsv`);
process.exit(placar.veredito === 'rejeitar' ? 1 : 0);
