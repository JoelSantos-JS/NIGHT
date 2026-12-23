// Em que ponto o DarkLune está: comportamento (docs/agents/comportamento.tsv) e recursos (docs/agents/comparacao.tsv).
// Nota: 1 = visto funcionando; 0,5 = pela metade, ou só simulado; 0 = não tem. Peso: 3 = usa todo dia; 2 = importante; 1 = extra.
// Nota geral = média das duas partes. Os pesos não mudam para a nota subir: só a prova muda a nota.
import { readFileSync, writeFileSync } from 'node:fs';
const ler = (nome) => {
  const [cab, ...linhas] = readFileSync(new URL(`../docs/agents/${nome}.tsv`, import.meta.url), 'utf8').trim().split('\n').map((l) => l.split('\t'));
  return linhas.map((l) => Object.fromEntries(cab.map((c, i) => [c, l[i] ?? ''])));
};
const recursos = ler('comparacao'); const jeitos = ler('comportamento');
const pct = (itens, col) => { const total = itens.reduce((s, i) => s + Number(i.peso), 0); return (100 * itens.reduce((s, i) => s + Number(i.peso) * Number(i[col]), 0)) / total; };
const n = (v) => `${Math.round(v)}%`;
const comp = pct(jeitos, 'nota'); const rec = pct(recursos, 'hoje'); const geral = (comp + rec) / 2;
/** Quanto a nota geral sobe se estes itens chegarem a 1. */
const vale = (itens, col, todos) => (50 * itens.reduce((s, i) => s + Number(i.peso) * (1 - Number(i[col])), 0)) / todos.reduce((s, i) => s + Number(i.peso), 0);
const quem = [['Grok Bot', 'grok'], ['OpenBot', 'openbot'], ['agentes.chat', 'agentes'], ['DougBot', 'dougbot']];
const placar = `| Parte | Nota |\n| --- | --- |\n| Comportamento | ${n(comp)} |\n| Recursos | ${n(rec)} |\n| **Geral** | **${n(geral)}** |\n\n| Só os recursos que cada um tem | Nota do DarkLune |\n| --- | --- |\n${quem.map(([q, c]) => `| ${q} | ${n(pct(recursos.filter((i) => Number(i[c])), 'hoje'))} |`).join('\n')}`;
const caminho = ['refazer', 'simulado', 'falta', 'login'].map((e) => { const l = jeitos.filter((j) => j.estado === e); return `| ${{ refazer: 'Comportamento visto, mas com prova fraca: refazer com o Claude limpo', simulado: 'Comportamento pronto, falta provar com o Claude', falta: 'Comportamento a construir', login: 'Comportamento que só prova com o login do Codex no PC' }[e]} | ${l.length} | ${vale(l, 'nota', jeitos).toFixed(1).replace('.', ',')} |`; });
const fora = recursos.filter((r) => Number(r.hoje) < 1).map((r) => ({ r, v: vale([r], 'hoje', recursos) }));
const v = (x) => String(x).replace('.', ','); const sim = (x) => (Number(x) ? 'sim' : '');
const md = `# DarkLune × Grok Bot, OpenBot, agentes.chat e DougBot

OpenBot, agentes.chat e DougBot: lidos nos repositórios. Grok Bot: só a documentação e o perfil oficial, não visto funcionando; vazio = não apareceu lá.
Só ideias: nenhum código deles entra aqui. Para refazer: \`node scripts/comparar.mjs\`.

${placar}

A prova só vale 1 quando quem respondeu não podia saber a resposta esperada nem fez dois papéis.
Nota geral = média das duas partes. 1 = visto funcionando, 0,5 = pela metade ou só simulado, 0 = não tem.

## Caminho até 97%

| O que falta | Itens | Pontos na nota geral |
| --- | --- | --- |
${caminho.join('\n')}
${fora.map(({ r, v: x }) => `| ${r.recurso} | 1 | ${x.toFixed(1).replace('.', ',')} |`).join('\n')}

## Comportamento

| Situação | Peso | Grok Bot | DarkLune | Estado | Como está |
| --- | --- | --- | --- | --- | --- |
${jeitos.map((j) => `| ${j.comportamento} | ${j.peso} | ${sim(j.grok)} | ${v(j.nota)} | ${j.estado} | ${j.prova} |`).join('\n')}

## Recursos

| Área | Recurso | Peso | Grok Bot | OpenBot | agentes.chat | DougBot | DarkLune | Como está |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
${recursos.map((i) => `| ${i.area} | ${i.recurso} | ${i.peso} | ${sim(i.grok)} | ${sim(i.openbot)} | ${sim(i.agentes)} | ${sim(i.dougbot)} | ${v(i.hoje)} | ${i.prova} |`).join('\n')}
`;
writeFileSync(new URL('../docs/agents/COMPARACAO.md', import.meta.url), md);
console.log(placar); console.log(caminho.join('\n')); console.log(fora.map(({ r, v: x }) => `${x.toFixed(1)} ${r.recurso}`).join('\n'));
