// Abre o app de verdade (sem empacotar), passa pela montagem e fecha. Precisa de tela (no Linux: xvfb-run -a).
// Uso: node scripts/provar.mjs [pasta para as imagens]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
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
  // A janela do recorte pode nascer antes da principal.
  let w; while (!(w = app.windows().find((x) => /montar\.html|\/painel/.test(x.url())))) await new Promise((ok) => setTimeout(ok, 50));
  w.on('pageerror', (e) => console.log('erro na página:', e.message));
  return { app, w };
};
const foto = (w, nome) => (fotos ? w.screenshot({ path: path.join(fotos, `${nome}.png`) }) : null);
const t0 = Date.now();
const passou = (m) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s  ${m}`);

// No app empacotado, confere primeiro o que só falha fora do código-fonte: módulos, WhatsApp, banco e trabalhos de fundo.
if (process.env.NIGHT_EXE) passou(execFileSync(executablePath, [path.join(desktop, 'scripts', 'conferir-pacote.mjs'), path.join(path.dirname(executablePath), 'resources', 'night'), path.join(path.dirname(pasta), 'conferencia')],
  { encoding: 'utf8', timeout: 60_000, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }).trim());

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
await Promise.race([w.getByRole('button', { name: 'Tentar de novo' }).waitFor({ timeout: 90_000 }).then(async () => { throw new Error(await w.locator('#motivo').textContent()); }), w.waitForURL(/\/painel/, { timeout: 90_000 })]);
passou('servidor ligado');
// DarkLune novo abre no primeiro uso: nome, caminhos e a saída para quem já conhece.
await w.getByRole('heading', { name: 'Como você quer ser chamado?' }).waitFor();
await w.getByLabel('Seu nome').fill('Ana');
await w.getByRole('button', { name: 'Continuar' }).click();
// Sem IA conectada neste computador, a prova para na conexão: entrar é da pessoa.
const escolha = w.getByRole('heading', { name: 'Ana, o que você quer fazer?' });
await escolha.or(w.getByRole('heading', { name: 'Conecte uma conta de IA' })).waitFor();
if (await escolha.isVisible()) assert.equal(await w.locator('.trilha').count(), 4, 'os 4 caminhos aparecem com a equipe que vem no pacote');
await foto(w, '3b-primeiro-uso');
await w.getByRole('button', { name: 'Já conheço, ir para o Início' }).click();
passou('primeiro uso');
const telas = ['inicio', 'conversas', 'equipe', 'equipe/escritorio', 'novo-bot', 'bot/dr-night', 'bot/dr-night/memoria', 'tarefas', 'principios', 'habilidades', 'ferramentas', 'garimpo', 'docs',
  'arquivos', 'avisos', 'navegador', 'comeco', 'ajustes/contas', 'ajustes/modelos', 'ajustes/rotinas', 'ajustes/whatsapp', 'ajustes/avisos', 'ajustes/geral', 'ajustes/dados', 'gasto'];
const outroNome = [];
for (const t of telas) {
  await w.evaluate((x) => { location.hash = `#/${x}`; }, t);
  await w.waitForTimeout(700);
  const lido = await w.evaluate(() => document.body.innerText);
  assert.ok(!lido.includes('Não abriu.') && lido.length > 60, `a tela ${t} não abriu`);
  // Os textos nasceram com o nome de quem criou o programa. Quem comprou nunca pode ver outro nome.
  for (const l of lido.split('\n')) if (/\bJoel\b/.test(l)) outroNome.push(`${t}: ${l.slice(0, 160)}`);
}
assert.deepEqual(outroNome, []);
await w.evaluate(() => { location.hash = '#/inicio'; });
await w.locator('.palco.t-inicio h1').waitFor();
passou('painel aberto');
await foto(w, '4-painel');
assert.equal(await w.evaluate(() => typeof window.night), 'undefined', 'o painel não fala com o computador');
assert.ok(!existsSync(path.join(pasta, '.pela-metade')));
assert.ok(existsSync(path.join(pasta, 'equipe', 'bots', 'chefe', 'BOT.md')));
assert.ok(existsSync(path.join(pasta, 'banco.trava')));
await app.evaluate(({ app: a }) => { a.quit(); });
await app.waitForEvent('close', { timeout: 20_000 }).catch(() => {});
assert.ok(!existsSync(path.join(pasta, 'banco.trava')), 'o banco fechou direito');
await assert.rejects(fetch(`http://127.0.0.1:${porta}/painel`), 'o servidor continuou rodando depois de fechar');
passou('fechou com calma');

({ app, w } = await abrir());
await w.waitForURL(/\/painel/, { timeout: 60_000 });
passou('segunda vez: vai sozinho para o mesmo lugar');
await w.getByText(/Ana/).first().waitFor({ timeout: 15_000 });
passou('lembra da pessoa');
assert.equal(readdirSync(path.join(pasta, 'copias')).length, 1, 'guardou a cópia do dia');
assert.equal(JSON.parse(readFileSync(path.join(pasta, 'app.json'), 'utf8')).modo, 'aqui');
await app.evaluate(({ app: a }) => { a.quit(); });
await app.waitForEvent('close', { timeout: 20_000 }).catch(() => {});
console.log('Tudo certo.');
process.exit(0);
