// Entrar num DarkLune que roda em outro computador, pelo endereço.

/** Rede do Tailscale (já cifrada) e o próprio computador podem ser http; o resto, só https. */
const privado = (h) => h === 'localhost' || h === '127.0.0.1' || h.endsWith('.ts.net') || (/^100\.(\d+)\.\d+\.\d+$/.test(h) && Number(h.split('.')[1]) >= 64 && Number(h.split('.')[1]) <= 127);

/** Aceita "night.exemplo.com", completa com https. Devolve { origem } ou { erro }. */
export function lerEndereco(texto) {
  const t = String(texto ?? '').trim();
  if (!t) return { erro: 'Escreva o endereço do servidor.' };
  let u;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`); } catch { return { erro: 'Esse endereço não parece certo.' }; }
  if (u.username || u.password) return { erro: 'O endereço não pode ter usuário nem senha.' };
  if (u.protocol === 'https:' || (u.protocol === 'http:' && privado(u.hostname))) return { origem: u.origin };
  return { erro: 'O endereço precisa começar com https://. Sem isso, a sua senha passaria aberta pela rede.' };
}

/** Confere se tem um DarkLune do outro lado antes de abrir a página. */
export async function conferirServidor(origem, buscar = fetch) {
  try {
    const r = await buscar(`${origem}/api/ola`, { redirect: 'error', signal: AbortSignal.timeout(10_000) });
    const d = r.ok ? await r.json() : null;
    if (d?.app === 'night') return { ok: true, entrar: d.entrar === true };
    return { ok: false, motivo: 'Esse endereço respondeu, mas não é um DarkLune.' };
  } catch {
    return { ok: false, motivo: 'Não consegui falar com esse servidor. Confira o endereço e se ele está ligado.' };
  }
}
