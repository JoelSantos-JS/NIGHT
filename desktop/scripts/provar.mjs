// Abre o app de verdade (sem empacotar), passa pela montagem e fecha. Precisa de tela (no Linux: xvfb-run -a).
// Uso: node scripts/provar.mjs [pasta para as imagens]
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

const desktop = path.resolve(import.meta.dirname, '..');
const { _electron } = createRequire(path.join(desktop, '..', 'package.json'))('playwright-core');
const executablePath = process.env.NIGHT_EXE ?? createRequire(import.meta.url)('electron');
const fotos = process.argv[2] ?? null;
if (fotos) mkdirSync(fotos, { recursive: true });
const pasta = path.join(mkdtempSync(path.join(tmpdir(), 'night-app-')), 'Night');
const porta = 4600 + Math.floor(Math.random() * 300);

const abrir = async () => {
  const app = await _electron.launch({ executablePath, args: [...(process.env.NIGHT_EXE ? [] : [desktop]), ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])], env: { ...process.env, NIGHT_PASTA: pasta, NIGHT_PORT: String(porta) } });
  const w = await app.firstWindow();
  w.on('pageerror', (e) => console.log('erro na página:', e.message));
  return { app, w };
};
const foto = (w, nome) => (fotos ? w.screenshot({ path: path.join(fotos, `${nome}.png`) }) : null);
const t0 = Date.now();
const passou = (m) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s  ${m}`);

let { app, w } = await abrir();
await w.getByRole('heading', { name: 'Onde o DarkLune vai morar?' }).waitFor();
await foto(w, '1-escolha');
await w.getByRole('button', { name: /Num servidor seu/ }).click();
await w.getByLabel('Endereço').fill('http://exemplo.com');
await w.getByRole('button', { name: 'Entrar' }).click();
await w.getByText(/precisa começar com https/).waitFor();
await foto(w, '2-endereco');
await w.getByRole('button', { name: 'Voltar' }).click();
passou('escolha e endereço');
await w.getByRole('button', { name: /Neste computador/ }).click();
const abrirNight = w.getByRole('button', { name: /^Abrir/ });
await Promise.race([abrirNight.waitFor({ timeout: 90_000 }), w.getByRole('button', { name: 'Tentar de novo' }).waitFor({ timeout: 90_000 }).then(async () => { throw new Error(await w.locator('#motivo').textContent()); }), w.waitForURL(/\/painel/, { timeout: 90_000 })]);
passou('servidor ligado, IAs conferidas');
await foto(w, '3-ias');
if (!w.url().includes('/painel')) await abrirNight.click();
await w.waitForURL(/\/painel/);
await w.locator('.lado .conv').first().waitFor();
// DarkLune novo abre no primeiro uso: nome, caminhos e a saída para quem já conhece.
await w.getByRole('heading', { name: 'Como você quer ser chamado?' }).waitFor();
await w.getByLabel('Seu nome').fill('Ana');
await w.getByRole('button', { name: 'Continuar' }).click();
await w.getByRole('heading', { name: 'Ana, o que você quer fazer?' }).waitFor();
assert.equal(await w.locator('.trilha').count(), 4, 'os 4 caminhos aparecem com a equipe que vem no pacote');
await foto(w, '3b-primeiro-uso');
await w.getByRole('button', { name: 'Já conheço, ir para o Início' }).click();
passou('primeiro uso');
for (const t of ['tarefas', 'rotinas', 'arquivos', 'docs', 'equipe', 'habilidades', 'ferramentas', 'gasto', 'ajustes', 'inicio']) {
  // O que não cabe no menu do lado fica dentro de "Mais".
  if (!(await w.locator(`.lado a[href="#/${t}"]`).count())) { await w.locator('.lado a[href="#/mais"]').click(); await w.locator('.palco.t-mais h1').waitFor(); }
  await w.locator(`a[href="#/${t}"]`).first().click();
  await w.locator(`.palco.t-${t} h1`).waitFor();
  assert.equal(await w.getByText('Não abriu.').count(), 0, `a tela ${t} não abriu`);
}
passou('painel aberto');
await foto(w, '4-painel');
assert.equal(await w.evaluate(() => typeof window.night), 'undefined', 'o painel não fala com o computador');
assert.ok(!existsSync(path.join(pasta, '.pela-metade')));
assert.ok(existsSync(path.join(pasta, 'equipe', 'bots', 'chefe', 'BOT.md')));
assert.ok(existsSync(path.join(pasta, 'banco.trava')));
await app.evaluate(({ app: a }) => { a.quit(); });
await app.waitForEvent('close', { timeout: 20_000 }).catch(() => {});
assert.ok(!existsSync(path.join(pasta, 'banco.trava')), 'o banco fechou direito');
passou('fechou com calma');

({ app, w } = await abrir());
await Promise.race([w.waitForURL(/\/painel/, { timeout: 60_000 }), w.getByRole('button', { name: /^Abrir/ }).waitFor({ timeout: 60_000 })]);
passou('segunda vez: vai sozinho para o mesmo lugar');
assert.equal(readdirSync(path.join(pasta, 'copias')).length, 1, 'guardou a cópia do dia');
assert.equal(JSON.parse(readFileSync(path.join(pasta, 'app.json'), 'utf8')).modo, 'aqui');
await app.evaluate(({ app: a }) => { a.quit(); });
await app.waitForEvent('close', { timeout: 20_000 }).catch(() => {});
console.log('Tudo certo.');
process.exit(0);
