// O painel não tem etapa de montagem e o estúdio usa React. Para os dois desenharem a mesma pessoa, este script traduz
// Pessoa2D.tsx e CenarioConversa.tsx em src/app/tela/desenhos.js, que devolve nós de SVG.
// Mudou o desenho no estúdio? Rode: node --import tsx scripts/gerar-desenhos.ts
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const raiz = new URL('../', import.meta.url);
const pedir = createRequire(createRequire(import.meta.url).resolve('tsx'));
const CABECA = `// Gerado por scripts/gerar-desenhos.ts a partir do estúdio de vídeo. Não edite aqui.
// Monta nós de SVG, nunca texto de página: nome, cor ou id com sinais estranhos continua sendo só texto.
const SVG = 'http://www.w3.org/2000/svg';
const SEM_TRACO = new Set(['viewBox', 'gradientUnits', 'gradientTransform', 'preserveAspectRatio', 'clipPathUnits']);
const Tudo = ({ children }) => children;
function desenha(tag, p, ...filhos) {
  if (typeof tag === 'function') return tag({ ...p, children: filhos });
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(p || {})) {
    if (k === 'key' || k === 'children' || v === undefined || v === null || v === false) continue;
    el.setAttribute(SEM_TRACO.has(k) ? k : k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()), String(v));
  }
  for (const f of filhos.flat(Infinity)) {
    if (f === null || f === undefined || typeof f === 'boolean') continue;
    el.append(typeof f === 'object' ? f : document.createTextNode(String(f)));
  }
  return el;
}
`;
export function gerarDesenhos(): string {
  const { transformSync } = pedir('esbuild') as { transformSync: (c: string, o: object) => { code: string } };
  const ler = (n: string) => readFileSync(new URL(`services/video-studio/src/components/${n}.tsx`, raiz), 'utf8').replace(/^import type .*$/gm, '');
  // Cada arquivo fica no seu bloco: os dois têm nomes iguais por dentro.
  const bloco = (n: string, saem: string[]) => {
    const { code } = transformSync(ler(n), { loader: 'tsx', jsx: 'transform', jsxFactory: 'desenha', jsxFragment: 'Tudo', target: 'es2022', format: 'esm' });
    return `const { ${saem.join(', ')} } = (() => {\n${code.replace(/^export (function|const)/gm, '$1').replace(/^export \{[^}]*\};?\n?/gm, '')}return { ${saem.join(', ')} };\n})();\n`;
  };
  return `${CABECA}${bloco('Pessoa2D', ['Pessoa2D'])}${bloco('CenarioConversa', ['FundoConversa', 'FrenteConversa'])}
/** Uma pessoa parada, olhando para quem assiste escolher. */
export const pessoa = (ficha, mais = {}) => desenha('svg', { viewBox: '-230 -720 460 620', 'aria-hidden': 'true' }, Pessoa2D({ lado: 1, frame: 20, entrou: 99, sai: 99, falando: false, boca: 0, energia: 0, emocao: 'feliz', gesto: 'parado', ficha, ...mais }));
export const cenario = (nome) => desenha('svg', { viewBox: '-760 -900 1520 1080', 'aria-hidden': 'true' }, desenha('g', { transform: 'translate(0 -330)' }, FundoConversa({ nome })), FrenteConversa({ nome }));
`;
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) writeFileSync(new URL('src/app/tela/desenhos.js', raiz), gerarDesenhos());
