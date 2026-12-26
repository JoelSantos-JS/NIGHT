// Mantém o DarkLune aberto: quando ele pede para reabrir (código 75, depois de uma mudança no próprio código), abre de novo.
// JavaScript puro e sem importar nada do programa: precisa funcionar mesmo com o resto quebrado. Nenhuma melhoria muda este arquivo.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

export const REABRE = 75;
const raiz = path.resolve(import.meta.dirname, '..', '..');
/** Uma melhoria que não deixou abrir: abrindo outra vez, a guarda põe os arquivos de antes. */
const naoAbriu = () => existsSync(path.join(raiz, '.melhorias', 'pendente.json'));

/** Abre de novo? No máximo 4 vezes em 5 minutos, para um defeito nunca virar laço. */
export function deNovo(codigo, vezes, agora, pendente) {
  const perto = vezes.filter((t) => agora - t < 5 * 60_000);
  return (codigo === REABRE || Boolean(codigo && pendente)) && perto.length < 4;
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const vezes = []; let filho = null; let fechando = false; let espera = null;
  const abrir = () => {
    espera = null; if (fechando) return;
    filho = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--import', 'tsx', '--import', './src/app/melhoria-guarda.mjs', 'src/app/server-main.ts'], { cwd: raiz, stdio: 'inherit', env: { ...process.env, NIGHT_REABRE: '1' } });
    filho.on('exit', (codigo) => {
      if (!fechando && deNovo(codigo, vezes, Date.now(), naoAbriu())) { vezes.push(Date.now()); console.log('Abrindo o DarkLune de novo.'); espera = setTimeout(abrir, 1500); return; }
      process.exit(codigo ?? 1);
    });
  };
  // O Ctrl+C chega nos dois: quem fecha com calma é o programa, e este só espera.
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => { fechando = true; if (espera) { clearTimeout(espera); process.exit(0); } if (s !== 'SIGINT') filho?.kill(s); });
  abrir();
}
