// Teste de vazamento (lista do DougBot, item 16): os bots e as skills prontas vão junto quando o DarkLune for vendido.
// Nenhum BOT.md, SKILL.md ou arquivo de skill pode levar e-mail, telefone, CPF, CNPJ, cartão ou chave de API de
// verdade. Endereço de exemplo (exemplo.com, example.com) passa.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, test } from 'node:test';

const RAIZ = join(import.meta.dirname, '..');
const PASTAS = ['bots', 'skills'];
const TEXTO = /\.(md|json|txt|mjs|js|ts|py|ya?ml)$/i;

function arquivos(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) arquivos(p, out);
    else if (TEXTO.test(e.name) && statSync(p).size < 2_000_000) out.push(p);
  }
  return out;
}

export const PADROES: { nome: string; re: RegExp }[] = [
  { nome: 'e-mail', re: /\b[\w.+-]+@(?!(?:exemplo|example)\.(?:com|org)\b)[\w-]+(?:\.[\w-]+)+\b/gi },
  { nome: 'telefone', re: /(?:\+55\s?)?\(?\b\d{2}\)?\s?9\d{4}[-\s]?\d{4}\b/g },
  { nome: 'CPF', re: /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g },
  { nome: 'CNPJ', re: /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g },
  { nome: 'cartão', re: /\b(?:\d{4}[ -]){3}\d{4}\b/g },
  { nome: 'chave de API', re: /\b(?:sk-[A-Za-z0-9_-]{20,}|sk-ant-[A-Za-z0-9_-]{10,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{30,}|EAA[A-Za-z0-9]{40,})\b/g },
];

export function achados(texto: string): string[] {
  return PADROES.flatMap((p) => [...texto.matchAll(p.re)].map((m) => `${p.nome}: ${m[0]}`));
}

describe('teste de vazamento nos bots e skills prontos', () => {
  test('os padrões pegam dado real e deixam passar o exemplo', () => {
    assert.deepEqual(achados('fale com joao.silva@gmail.com ou (71) 98765-4321'), ['e-mail: joao.silva@gmail.com', 'telefone: (71) 98765-4321']);
    assert.deepEqual(achados('CPF 123.456.789-09, CNPJ 12.345.678/0001-90, cartão 4111 1111 1111 1111'), ['CPF: 123.456.789-09', 'CNPJ: 12.345.678/0001-90', 'cartão: 4111 1111 1111 1111']);
    assert.deepEqual(achados('contato@exemplo.com e sk-ant-api03-abcdefghijk'), ['chave de API: sk-ant-api03-abcdefghijk']);
    assert.deepEqual(achados('veja a página em https://exemplo.com e o arquivo dados.md'), []);
  });

  test('nenhum BOT.md, SKILL.md ou arquivo de skill do repositório tem dado pessoal ou chave', () => {
    const problemas: string[] = [];
    for (const pasta of PASTAS) {
      for (const arq of arquivos(join(RAIZ, pasta))) {
        for (const a of achados(readFileSync(arq, 'utf8'))) problemas.push(`${relative(RAIZ, arq)}: ${a}`);
      }
    }
    assert.deepEqual(problemas, [], `tire estes dados antes de vender o DarkLune com os bots:\n${problemas.join('\n')}`);
  });
});
