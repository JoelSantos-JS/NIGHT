import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { Guarda } from '../casa/guarda.ts';
import { aguardar, aprender, type Estudo, type Fonte } from './ficha.ts';
import { esperarLeitores, SemLeitores } from './leitores.ts';

export const hash = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
type Trabalho = { controle: AbortController; interessados: number; resultado: Promise<unknown> };
const emCurso = new Map<string, Trabalho>();

// O objetivo e o recorte também fazem parte da consulta. O mesmo vídeo pode ensinar duas tarefas.
export async function registrar(pasta: string, id: string, versao: string, objetivo: string, fonte: Fonte, sinal: AbortSignal): Promise<Estudo> {
  const arquivo = join(pasta, 'estudos', hash(JSON.stringify([5, id, versao, objetivo.trim()])), 'leituras.json');
  const g = new Guarda<{ id: string; versao: string; data: string; estudo: Estudo } | null>(arquivo, () => null);
  const anterior = g.ler();
  const e = anterior?.estudo;
  if (anterior && e?.revisor && e.revisor !== e.autor && !e.pendentes?.length) return { ...e, avisos: [...e.avisos, 'Ficha reaproveitada de ' + anterior.data] };
  const salvar = (estudo: Estudo) => {
    Object.assign(estudo, { arquivo, fonte: id });
    g.gravar({ id, versao, data: new Date().toISOString(), estudo });
  };
  const estudo = await aprender(fonte, objetivo, sinal, salvar, e);
  salvar(estudo);
  return estudo;
}

// Compartilhar desde a coleta mantém a pasta e os leitores sob um único sinal.
export async function comMaterial<T>(raiz: string, chave: unknown[], sinal: AbortSignal,
  usar: (pasta: string, sinal: AbortSignal) => Promise<T>): Promise<T> {
  sinal.throwIfAborted();
  const id = join(raiz, 'pendente-' + hash(JSON.stringify(chave)));
  let trabalho = emCurso.get(id);
  if (!trabalho) {
    const controle = new AbortController();
    const resultado = Promise.resolve().then(() => coletar(raiz, id, controle.signal, usar));
    trabalho = { controle, resultado, interessados: 0 };
    emCurso.set(id, trabalho);
  }
  trabalho.interessados++;
  try {
    return await aguardar(trabalho.resultado as Promise<T>, sinal);
  } finally {
    if (!--trabalho.interessados) {
      emCurso.delete(id);
      if (sinal.aborted) {
        trabalho.controle.abort(sinal.reason);
        await aguardar(trabalho.resultado, AbortSignal.timeout(5500)).catch(() => {});
      }
    }
  }
}

export function remover(pasta: string, tentativa = 0) {
  try { rmSync(pasta, { recursive: true, force: true }); }
  catch (e) {
    if (tentativa >= 5) { console.warn('Pasta temporária ainda ocupada', pasta, e); return; }
    setTimeout(() => remover(pasta, tentativa + 1), 500 * 2 ** tentativa).unref();
  }
}

// Só conserva a coleta quando faltam leitores. Ao retomar, a pasta volta a ser exclusiva do pedido.
async function coletar<T>(raiz: string, espera: string, sinal: AbortSignal, usar: (pasta: string, sinal: AbortSignal) => Promise<T>) {
  sinal.throwIfAborted();
  mkdirSync(raiz, { recursive: true });
  const temporaria = mkdtempSync(join(raiz, 'coleta-'));
  const retomando = existsSync(espera);
  const dados = join(temporaria, 'material');
  try {
    if (retomando) renameSync(espera, dados);
    else mkdirSync(dados);
    return await usar(dados, sinal);
  } catch (e) {
    await esperarLeitores(sinal);
    if ((retomando || e instanceof SemLeitores) && !existsSync(espera)) renameSync(dados, espera);
    if (e instanceof SemLeitores) throw new Error(e.message + ' Material guardado. Repita o mesmo pedido para retomar.');
    throw e;
  } finally { remover(temporaria); }
}

export async function coleta<T>(pasta: string, obter: () => Promise<T>, nome = 'coleta.json'): Promise<T> {
  const g = new Guarda<T | null>(join(pasta, nome), () => null);
  const anterior = g.ler();
  if (anterior) return anterior;
  const dados = await obter();
  g.gravar(dados);
  return dados;
}
