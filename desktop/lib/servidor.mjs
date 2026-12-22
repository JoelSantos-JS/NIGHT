// O servidor do DarkLune como processo filho do app: o próprio Electron faz o papel do Node, então ninguém instala nada.
import { fork } from 'node:child_process';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * As skills de verificação rodam `node script.mjs`. Quem não tem Node instalado usa este atalho, que chama o Electron
 * como Node. Vai no FIM do PATH: o Node de verdade, se houver, ganha.
 */
export function criarAtalhoDoNode(bin, executavel) {
  mkdirSync(bin, { recursive: true });
  writeFileSync(path.join(bin, 'node.cmd'), `@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${executavel}" %*\r\n`);
  // O Claude Code no Windows usa o Git Bash: precisa de um "node" sem extensão, em sh.
  const sh = `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec "${executavel.replace(/\\/g, '/')}" "$@"\n`;
  writeFileSync(path.join(bin, 'node'), sh);
  chmodSync(path.join(bin, 'node'), 0o755);
}

export function ambienteDoServidor(c, base = process.env, porta) {
  const chavePath = Object.keys(base).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
  return {
    ...base,
    [chavePath]: [base[chavePath], c.bin].filter(Boolean).join(path.delimiter),
    ELECTRON_RUN_AS_NODE: '1',
    NIGHT_DATA: c.raiz,
    NIGHT_DATABASE_URL: `pglite:${c.banco}`,
    NIGHT_EQUIPE: c.equipe,
    ...(porta ? { NIGHT_PORT: String(porta) } : {}),
  };
}

export class Servidor {
  #filho = null; #parando = false; #espera = 1000; #timer = null;
  constructor({ programa, ambiente, execPath, aoMudar = () => {}, tempoMs = 90_000 }) {
    Object.assign(this, { programa, ambiente, execPath, aoMudar, tempoMs });
    this.rabo = '';
    this.painelUrl = null;
  }

  /** Sobe e espera o "pronto". Falhou na primeira vez = erro com o motivo; depois de pronto, se cair, religa. */
  iniciar() {
    this.#parando = false;
    return new Promise((ok, erro) => {
      let resolvido = false;
      const fim = (f, v) => { if (!resolvido) { resolvido = true; clearTimeout(limite); f(v); } };
      const limite = setTimeout(() => { filho.kill(); fim(erro, new Error('O DarkLune demorou demais para ligar.')); }, this.tempoMs);
      const filho = fork(path.join(this.programa, 'src', 'app', 'server-main.js'), [], {
        cwd: this.programa, env: this.ambiente, execPath: this.execPath, execArgv: ['--disable-warning=ExperimentalWarning'],
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true,
      });
      this.#filho = filho;
      const juntar = (d) => { this.rabo = (this.rabo + d).slice(-20_000); };
      filho.stdout.setEncoding('utf8').on('data', juntar);
      filho.stderr.setEncoding('utf8').on('data', juntar);
      let motivo = null; let pronto = false;
      filho.on('message', (m) => {
        if (m?.tipo === 'pronto') { pronto = true; this.painelUrl = m.painelUrl; this.#espera = 1000; fim(ok, m.painelUrl); this.aoMudar({ ligado: true, painelUrl: m.painelUrl }); }
        if (m?.tipo === 'erro') motivo = m.motivo;
      });
      filho.on('error', (e) => { motivo ??= e.message; });
      filho.on('exit', (codigo) => {
        if (this.#filho === filho) this.#filho = null;
        fim(erro, new Error(motivo ?? (this.rabo.trim().split('\n').slice(-3).join(' ') || `O DarkLune fechou ao ligar (código ${codigo}).`)));
        if (!pronto || this.#parando) return;
        this.aoMudar({ ligado: false });
        this.#religar();
      });
    });
  }

  #religar() {
    this.#timer = setTimeout(() => {
      this.iniciar().catch(() => { if (!this.#parando) this.#religar(); });
    }, this.#espera);
    this.#espera = Math.min(60_000, this.#espera * 2);
  }

  /** Pede para fechar e espera; só mata se passar do tempo (o banco precisa fechar direito). */
  async parar(tempoMs = 15_000) {
    this.#parando = true;
    clearTimeout(this.#timer);
    const filho = this.#filho;
    if (!filho) return;
    await new Promise((ok) => {
      const t = setTimeout(() => filho.kill(), tempoMs);
      filho.once('exit', () => { clearTimeout(t); ok(); });
      try { filho.send('fechar'); } catch { filho.kill(); }
    });
  }

  get ligado() { return this.#filho !== null && this.painelUrl !== null; }
}
