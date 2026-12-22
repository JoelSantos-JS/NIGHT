#!/usr/bin/env node
// Uma página HTML vira vídeo, quadro a quadro: a página desenha o instante pedido em window.quadro(segundos).
// Uso: animar.mjs <cena.html> <saida.mp4|.mov> [--segundos 4] [--fps 30] [--tamanho 1920x1080]   (.mov guarda o fundo transparente)
import { spawn, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [html, saida, ...resto] = process.argv.slice(2);
if (!html || !saida) { console.error('uso: animar.mjs <cena.html> <saida.mp4> [--segundos 4] [--fps 30] [--tamanho 1920x1080]'); process.exit(3); }
const op = (n, d) => { const i = resto.indexOf(`--${n}`); return i < 0 ? d : resto[i + 1]; };
const seg = Number(op('segundos', 4)); const fps = Number(op('fps', 30)); const [w, h] = op('tamanho', '1920x1080').split('x').map(Number);
const navegador = [process.env.NIGHT_BROWSER, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((x) => x && existsSync(x)) ?? (() => { try { return execFileSync('which', ['chromium'], { encoding: 'utf8' }).trim(); } catch { return null; } })();
let pw = null; for (const r of [process.env.NIGHT_ROOT, process.cwd()].filter(Boolean)) { try { pw = createRequire(path.join(r, 'package.json'))('playwright-core'); break; } catch { /* próxima */ } }
if (!navegador || !pw) { console.error('FALHOU falta o Edge ou o Chrome neste computador'); process.exit(2); }
const transparente = saida.endsWith('.mov');
const b = await pw.chromium.launch({ executablePath: navegador, headless: true, args: process.getuid?.() === 0 ? ['--no-sandbox'] : [] });
try {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  await p.goto(pathToFileURL(path.resolve(html)).href, { waitUntil: 'load' });
  await p.evaluate(() => document.fonts?.ready);
  if (!(await p.evaluate(() => typeof window.quadro === 'function'))) throw new Error('a página precisa de window.quadro = (segundos) => { ... }');
  const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-i', '-', ...(transparente ? ['-c:v', 'prores_ks', '-pix_fmt', 'yuva444p10le'] : ['-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart']), saida], { stdio: ['pipe', 'inherit', 'inherit'] });
  const fim = new Promise((ok, erro) => { ff.on('error', () => erro(new Error('não achei o ffmpeg neste computador'))); ff.on('close', (c) => (c === 0 ? ok() : erro(new Error('o ffmpeg parou')))); });
  fim.catch(() => {}); ff.stdin.on('error', () => {});
  const n = Math.round(seg * fps);
  for (let i = 0; i < n; i++) {
    await p.evaluate((t) => window.quadro(t), i / fps);
    const q = await p.screenshot(transparente ? { type: 'png', omitBackground: true } : { type: 'jpeg', quality: 95 });
    if (!ff.stdin.write(q)) await new Promise((ok) => { ff.stdin.once('drain', ok); ff.once('close', ok); });
  }
  ff.stdin.end(); await fim; console.log(`${saida}: ${n} quadros, ${seg}s`);
} catch (e) { console.error(`FALHOU ${e.message}`); process.exitCode = 1; } finally { await b.close(); }
