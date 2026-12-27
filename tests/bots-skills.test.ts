import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { descricaoDaSkill, resumoDasSkills, sincronizarSkills } from '../src/bots/skills.ts';

function origem(): string {
  const o = mkdtempSync(join(tmpdir(), 'skills-'));
  for (const s of ['copywriting', 'cro']) {
    mkdirSync(join(o, s, 'references'), { recursive: true });
    writeFileSync(join(o, s, 'SKILL.md'), `---\nname: ${s}\ndescription: "When the user wants ${s}: pages"\n---\n# ${s}\n`);
    writeFileSync(join(o, s, 'references', 'a.md'), `ref de ${s}`);
  }
  mkdirSync(join(o, 'cro', '__pycache__'));
  writeFileSync(join(o, 'cro', '__pycache__', 'x.pyc'), 'lixo');
  return o;
}

describe('skills nas pastas das CLIs', () => {
  test('não regrava a mesma skill nem o manifesto em cada mensagem', () => {
    const o = origem(), bot = mkdtempSync(join(tmpdir(), 'bot-'));
    sincronizarSkills(o, ['cro'], bot);
    const arquivos = ['cro/SKILL.md', '.night-skills.json'].map(a => join(bot, '.agents/skills', a));
    for (const a of arquivos) utimesSync(a, 1000, 1000);
    sincronizarSkills(o, ['cro'], bot);
    for (const a of arquivos) assert.equal(statSync(a).mtimeMs, 1000000);
  });

  test('copia para .claude/skills e .agents/skills, sem cache do Python', () => {
    const o = origem();
    const bot = mkdtempSync(join(tmpdir(), 'bot-'));
    const r = sincronizarSkills(o, ['copywriting', 'cro'], bot);
    assert.deepEqual(r.copiadas, ['copywriting', 'cro']);
    for (const p of ['.claude/skills', '.agents/skills']) {
      assert.ok(existsSync(join(bot, p, 'copywriting', 'SKILL.md')));
      assert.equal(readFileSync(join(bot, p, 'cro', 'references', 'a.md'), 'utf8'), 'ref de cro');
      assert.ok(!existsSync(join(bot, p, 'cro', '__pycache__')));
    }
  });

  test('não sobrescreve cópia editada à mão; atualiza a que não foi editada', () => {
    const o = origem();
    const bot = mkdtempSync(join(tmpdir(), 'bot-'));
    sincronizarSkills(o, ['copywriting'], bot);
    const editado = join(bot, '.claude/skills/copywriting/SKILL.md');
    writeFileSync(editado, 'minha versão');
    writeFileSync(join(o, 'copywriting', 'SKILL.md'), '---\nname: copywriting\n---\nnova');
    writeFileSync(join(o, 'copywriting', 'references', 'a.md'), 'ref nova');
    const r = sincronizarSkills(o, ['copywriting'], bot);
    assert.deepEqual(r.preservados, ['.claude/skills/copywriting/SKILL.md']);
    assert.equal(readFileSync(editado, 'utf8'), 'minha versão');
    assert.match(readFileSync(join(bot, '.agents/skills/copywriting/SKILL.md'), 'utf8'), /nova/, 'a outra cópia não foi editada');
    assert.equal(readFileSync(join(bot, '.claude/skills/copywriting/references/a.md'), 'utf8'), 'ref nova');
    // De novo: continua preservado (não vira "do DarkLune" só por ter sido visto uma vez).
    assert.deepEqual(sincronizarSkills(o, ['copywriting'], bot).preservados, ['.claude/skills/copywriting/SKILL.md']);
  });

  test('skill que saiu da lista é removida, a não ser que tenha edição', () => {
    const o = origem();
    const bot = mkdtempSync(join(tmpdir(), 'bot-'));
    sincronizarSkills(o, ['copywriting', 'cro'], bot);
    writeFileSync(join(bot, '.agents/skills/cro/SKILL.md'), 'mexi');
    const r = sincronizarSkills(o, ['copywriting'], bot);
    assert.deepEqual(r.removidas, ['cro']);
    assert.ok(!existsSync(join(bot, '.claude/skills/cro')));
    assert.ok(existsSync(join(bot, '.agents/skills/cro/SKILL.md')), 'a editada fica');
  });

  test('nova edição da skill retirada e preservada muda a versão', () => {
    const o = origem(), bot = mkdtempSync(join(tmpdir(), 'bot-'));
    sincronizarSkills(o, ['cro'], bot);
    const pasta = join(bot, '.agents/skills/cro');
    writeFileSync(join(pasta, 'SKILL.md'), 'manual');
    const versoes: string[] = [];
    for (const texto of ['a', 'a', 'b']) {
      writeFileSync(join(pasta, 'references/a.md'), texto);
      sincronizarSkills(o, [], bot, v => versoes.push(v));
    }
    assert.equal(versoes[0], versoes[1]);
    assert.notEqual(versoes[1], versoes[2]);
  });

  test('skill sem SKILL.md é erro', () => {
    assert.throws(() => sincronizarSkills(origem(), ['nao-tem'], mkdtempSync(join(tmpdir(), 'bot-'))), /não tem SKILL\.md/);
  });

  test('descrição: entre aspas, sem aspas e em bloco', () => {
    assert.equal(descricaoDaSkill('---\nname: a\ndescription: "Faz X: e Y"\n---'), 'Faz X: e Y');
    assert.equal(descricaoDaSkill('---\ndescription: Faz X\nlicense: MIT\n---'), 'Faz X');
    assert.equal(descricaoDaSkill('---\ndescription: >\n  linha um\n  linha dois\nname: a\n---'), 'linha um linha dois');
    assert.equal(descricaoDaSkill('sem cabeçalho'), '');
    assert.deepEqual(resumoDasSkills(origem(), ['cro']), [{ nome: 'cro', descricao: 'When the user wants cro: pages' }]);
  });
});
