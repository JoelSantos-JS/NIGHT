// O servidor do DarkLune como processo filho do app: o próprio Electron faz o papel do Node, então ninguém instala nada.
import { pathToFileURL } from 'node:url';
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

// No instalador, src fica nos recursos, ao lado de app.asar.
export const { Servidor } = await import(process.resourcesPath && !process.defaultApp
  ? pathToFileURL(path.join(process.resourcesPath, 'night/src/app/sempre-aberto.mjs')).href
  : '../../src/app/sempre-aberto.mjs');
