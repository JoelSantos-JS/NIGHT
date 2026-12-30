import { setTimeout as esperar } from 'node:timers/promises';
import { copiarBanco } from './pasta.mjs';

export async function conferirSaude(painelUrl, buscar = fetch) {
  try {
    const url = new URL('/api/casa/saude', painelUrl);
    if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') return false;
    const r = await buscar(url, { redirect: 'error', signal: AbortSignal.timeout(6000) });
    const s = r.ok && await r.json();
    return s.vivo === true && s.banco === true;
  } catch { return false; }
}

export async function atualizarQuandoLivre(servidor, pasta, ocupada, continuar, instalar, intervalo = 3000) {
  let livre = 0;
  while (continuar() && servidor.ligado) {
    livre = await ocupada() ? 0 : livre + 1;
    if (!continuar()) return;
    if (livre >= 2) {
      if (await servidor.pararSeLivre()) {
        if (!continuar()) return;
        try {
          if (!copiarBanco(pasta, { forcar: true })) throw new Error('Faltou a cópia do banco.');
        } catch (e) {
          const motivo = e.code === 'ENOSPC' ? 'Faltou espaço no disco.' : e.message;
          const aviso = 'Não instalei a atualização porque não consegui guardar uma cópia conferida do banco. ' + motivo;
          try { await servidor.iniciar(); } catch (erro) { throw new Error(aviso + ' ' + erro.message); }
          throw new Error(aviso);
        }
        return instalar();
      }
      livre = 0;
    }
    await esperar(intervalo);
  }
}
