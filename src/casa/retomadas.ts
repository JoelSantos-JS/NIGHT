import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Obras } from './obras.ts';

// Obras.paradas() devolve cópias sem os campos internos. O histórico original
// é salvo junto com a fila, na mesma troca de obras.json.
type Parada = ReturnType<Obras['paradas']>[number] & { retomada?: boolean };
const historico = (obras: Obras): Parada[] => obras['historico'];

// O arquivo separado só é lido para respeitar retomadas da versão anterior.
export function paradasDaObra(obras: Obras, pasta: string) {
  const paradas = obras.paradas();
  const arquivo = join(pasta, 'obras-retomadas.json');
  let ids: string[] = [];
  if (paradas.length && existsSync(arquivo)) {
    try {
      ids = JSON.parse(readFileSync(arquivo, 'utf8'));
      if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string')) return [];
    } catch { return []; } // Sem histórico confiável, não ofereça retomada.
  }
  return paradas.map((p, i) => ({ ...p, retomada: historico(obras)[i]?.retomada || ids.includes(p.id) }));
}

export function retomarObra(obras: Obras, pasta: string, id: string, origem: Parameters<Obras['comecar']>[0],
  autorizar: (pedido: string) => Promise<boolean>) {
  const indice = paradasDaObra(obras, pasta).findIndex(p => p.id === id && !p.retomada);
  const anterior = historico(obras)[indice];
  if (!anterior) return null;
  const juiz = autorizar(anterior.pedido);
  const fila = obras['fila'];
  const posicao = fila.length;
  anterior.retomada = true;
  try {
    return obras.comecar(origem, '', '', juiz, id);
  } catch (erro) {
    // comecar registra o juiz só depois de salvar e antes de iniciar.
    const nova = fila[posicao];
    if (!nova || !obras['juizes'].has(nova)) {
      if (nova) fila.splice(posicao, 1);
      delete anterior.retomada;
    }
    throw erro;
  }
}
