// Conta em que ponto o Night está perto do OpenBot, do agentes.chat e do DougBot (docs/agents/comparacao.tsv).
// Nota: 1 = funciona e foi testado; 0,5 = pela metade, ou escrito e ainda não provado no uso real; 0 = não tem.
// Peso: 3 = usa todo dia; 2 = importante; 1 = extra. Para cada concorrente só entram os recursos que ele tem.
import { readFileSync, writeFileSync } from 'node:fs';
const url = new URL('../docs/agents/comparacao.tsv', import.meta.url);
const [cab, ...linhas] = readFileSync(url, 'utf8').trim().split('\n').map((l) => l.split('\t'));
const itens = linhas.map((l) => Object.fromEntries(cab.map((c, i) => [c, l[i] ?? ''])));
const conta = (quem, col) => {
  const meus = itens.filter((i) => !quem || Number(i[quem]));
  const total = meus.reduce((s, i) => s + Number(i.peso), 0);
  return Math.round((100 * meus.reduce((s, i) => s + Number(i.peso) * Number(i[col]), 0)) / total);
};
const quem = [['OpenBot', 'openbot'], ['agentes.chat', 'agentes'], ['DougBot', 'dougbot'], ['Os três juntos', '']];
const placar = quem.map(([n, c]) => `| ${n} | ${conta(c, 'antes')}% | ${conta(c, 'hoje')}% |`).join('\n');
const sim = (v) => (Number(v) ? 'sim' : '');
const md = `# Night × OpenBot, agentes.chat e DougBot

Lido nos repositórios deles em 22/12/2026. Só ideias: nenhum código deles entra aqui.

| Comparado com | 22/12 cedo | Hoje |
| --- | --- | --- |
${placar}

Como a conta é feita: cada recurso tem um peso (3 = usa todo dia, 2 = importante, 1 = extra) e uma nota do Night
(1 = funciona e foi testado; 0,5 = pela metade, ou escrito e ainda não provado no uso real; 0 = não tem). Para cada
concorrente entram só os recursos que ele tem. Para refazer: \`node scripts/comparar.mjs\`.

| Área | Recurso | Peso | OpenBot | agentes.chat | DougBot | Night | Como está |
| --- | --- | --- | --- | --- | --- | --- | --- |
${itens.map((i) => `| ${i.area} | ${i.recurso} | ${i.peso} | ${sim(i.openbot)} | ${sim(i.agentes)} | ${sim(i.dougbot)} | ${String(i.hoje).replace('.', ',')} | ${i.prova} |`).join('\n')}
`;
writeFileSync(new URL('../docs/agents/COMPARACAO.md', import.meta.url), md);
console.log(placar);
