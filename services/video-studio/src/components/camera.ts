import type { StudioFala } from '../types';

export interface Plano { tipo: 'todos' | 'perto'; de: string; inicio: number; fim: number }

/** Um plano por fala. Falas seguidas da mesma pessoa no mesmo plano viram um só. */
export function planosDaCena(falas: readonly StudioFala[], sceneIndex: number, fps: number, total: number): Plano[] {
  const planos: Plano[] = [];
  let desdeTodos = 0;
  falas.forEach((f, i) => {
    let tipo: Plano['tipo'];
    if (f.camera === 'perto' || f.camera === 'todos') tipo = f.camera;
    else if (i === 0) tipo = 'todos';
    else if (desdeTodos >= 3) tipo = 'todos';
    // Gesto largo não cabe de perto.
    else tipo = f.gesto === 'comemora' || f.gesto === 'da-de-ombros' ? 'todos' : 'perto';
    desdeTodos = tipo === 'todos' ? 0 : desdeTodos + 1;
    // O corte cai um pouco antes da fala: quem assiste vê o rosto e ouve em seguida.
    const inicio = i === 0 ? 0 : Math.max(0, Math.round(f.inicioSec * fps) - 3);
    const ultimo = planos[planos.length - 1];
    if (ultimo && ultimo.tipo === tipo && (tipo === 'todos' || ultimo.de === f.de)) return;
    if (ultimo) ultimo.fim = inicio;
    planos.push({ tipo, de: f.de, inicio, fim: total });
  });
  return planos.length ? planos : [{ tipo: 'todos', de: '', inicio: 0, fim: total }];
}
