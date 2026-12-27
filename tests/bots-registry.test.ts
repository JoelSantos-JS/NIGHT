import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { BotInvalido, carregarBots, lerBot, lerCabecalho } from '../src/bots/registry.ts';

const CORPO = `# Papel
Faz páginas.

# Entradas
- O pedido.

# Saída
- index.html

# Pronto quando
- Abre no celular.

# Nunca
- Publicar.`;

function arquivo(pasta: string, nome: string, cabecalho: string, corpo = CORPO): string {
  mkdirSync(join(pasta, nome), { recursive: true });
  const caminho = join(pasta, nome, 'BOT.md');
  writeFileSync(caminho, `---\n${cabecalho}\n---\n\n${corpo}\n`);
  return caminho;
}

describe('registro dos bots (BOT.md)', () => {
  test('lê cabeçalho, listas, comentário e as cinco seções', () => {
    const pasta = mkdtempSync(join(tmpdir(), 'bots-'));
    const bot = lerBot(arquivo(pasta, 'design', 'nome: design\ntitulo: Páginas\nmotor: claude   # claude | codex\nskills: [frontend-design, ui-ux-pro-max]\npode_falar_com: [chefe]'));
    assert.equal(bot.nome, 'design');
    assert.equal(bot.motor, 'claude');
    assert.deepEqual(bot.skills, ['frontend-design', 'ui-ux-pro-max']);
    assert.deepEqual(bot.podeFalarCom, ['chefe']);
    assert.equal(bot.autonomia, 'rascunho', 'padrão');
    assert.equal(bot.pastaSaida, 'design', 'padrão é o nome');
    assert.equal(bot.secoes.Papel, 'Faz páginas.');
    assert.equal(bot.secoes['Pronto quando'], '- Abre no celular.');
    assert.match(bot.hash, /^[0-9a-f]{64}$/);
  });

  test('recusa frontmatter inválido com motivo que diz o conserto', () => {
    const pasta = mkdtempSync(join(tmpdir(), 'bots-'));
    const casos: [string, string, RegExp][] = [
      ['a', 'nome: a\ntitulo: x\nmotor: claude', /nome "a" inválido/],
      ['outro', 'nome: design\ntitulo: x\nmotor: claude', /igual ao nome da pasta/],
      ['semmotor', 'nome: semmotor\ntitulo: x', /falta o campo "motor"/],
      ['gemini', 'nome: gemini\ntitulo: x\nmotor: gemini', /motor "gemini" inválido/],
      ['lista', 'nome: lista\ntitulo: x\nmotor: codex\nskills: copywriting', /é uma lista/],
      ['extra', 'nome: extra\ntitulo: x\nmotor: codex\nsabor: azul', /campo desconhecido "sabor"/],
      ['auto', 'nome: auto\ntitulo: x\nmotor: codex\nautonomia: total', /autonomia "total" inválida/],
      ['eco', 'nome: eco\ntitulo: x\nmotor: codex\npode_falar_com: [eco]', /consigo mesmo/],
    ];
    for (const [pastaBot, cab, erro] of casos) {
      assert.throws(() => lerBot(arquivo(pasta, pastaBot, cab)), (e: unknown) => e instanceof BotInvalido && erro.test(e.message), pastaBot);
    }
    assert.throws(() => lerBot(arquivo(pasta, 'secao', 'nome: secao\ntitulo: x\nmotor: claude', '# Papel\nx')), /falta a seção "# Entradas"/);
    assert.throws(() => lerBot(arquivo(pasta, 'solto', 'nome: solto\ntitulo: x\nmotor: claude', `texto solto\n${CORPO}`)), /texto antes da primeira seção/);
    assert.throws(() => lerCabecalho('nome: x'), /falta o cabeçalho/);
    assert.throws(() => lerCabecalho('---\nnome: x\n'), /não fecha/);
  });

  test('carregarBots: um arquivo ruim não derruba os outros; confere skill e pode_falar_com', () => {
    const pasta = mkdtempSync(join(tmpdir(), 'bots-'));
    const skills = mkdtempSync(join(tmpdir(), 'skills-'));
    mkdirSync(join(skills, 'copywriting'));
    writeFileSync(join(skills, 'copywriting', 'SKILL.md'), '---\nname: copywriting\n---\n');
    arquivo(pasta, 'chefe', 'nome: chefe\ntitulo: Chefe\nmotor: claude\npode_falar_com: [marketing]');
    arquivo(pasta, 'marketing', 'nome: marketing\ntitulo: Copy\nmotor: codex\nskills: [copywriting]');
    arquivo(pasta, 'quebrado', 'nome: quebrado\nmotor: claude');
    arquivo(pasta, 'sonhador', 'nome: sonhador\ntitulo: x\nmotor: claude\nskills: [nao-existe]');
    arquivo(pasta, 'solitario', 'nome: solitario\ntitulo: x\nmotor: claude\npode_falar_com: [fantasma]');
    const r = carregarBots(pasta, skills);
    assert.deepEqual([...r.bots.keys()], ['chefe', 'marketing']);
    assert.equal(r.erros.length, 3);
    assert.ok(r.erros.some((e) => /quebrado.*falta o campo "titulo"/.test(e)));
    assert.ok(r.erros.some((e) => /sonhador.*nao-existe/.test(e)));
    assert.ok(r.erros.some((e) => /solitario.*fantasma/.test(e)));
  });

  test('os BOT.md do repositório são válidos e as skills existem', () => {
    const raiz = join(import.meta.dirname, '..');
    const r = carregarBots(join(raiz, 'bots'), [join(raiz, 'skills'), join(raiz, 'openbot', 'skills')]);
    assert.deepEqual(r.erros, []);
    // A pessoa cria bots dela: só cobra os que vêm com o programa.
    for (const n of ['campanha', 'chefe', 'design', 'dr-night', 'marketing', 'olheiro', 'produto', 'radar', 'revisor', 'trafego', 'video']) assert.ok(r.bots.has(n), n);
    assert.equal(r.bots.get('radar')!.secoes.Pode, '- Pedir ao Produto que transforme uma oferta boa em proposta de produto.');
    assert.equal(r.bots.get('chefe')!.autonomia, 'investigar', 'o Chefe não executa');
  });
});
