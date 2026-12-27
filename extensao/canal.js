const bytes = s => new TextEncoder().encode(s);
async function hmac(segredo, partes) {
  const chave = await crypto.subtle.importKey('raw', bytes(segredo), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', chave, bytes(JSON.stringify(partes)));
  return Array.from(new Uint8Array(mac), b => b.toString(16).padStart(2, '0')).join('');
}

let ultimo = 0;
export async function enviar(par, dados, sinal, origem = location.origin, transporte = fetch) {
  const nonce = crypto.randomUUID();
  const hora = ultimo = Math.max(Date.now(), ultimo + 1);
  const parear = dados.tipo === 'parear';
  const mac = await hmac(par.segredo, ['pedido', origem, nonce, hora, dados]);
  const r = await transporte(`http://127.0.0.1:${par.porta}/chrome`, {
    method: 'POST', redirect: 'error', credentials: 'omit', signal: AbortSignal.any([sinal, AbortSignal.timeout(22000)]),
    body: JSON.stringify({ nonce, hora, dados, mac }),
  });
  if (!r.ok) throw new Error('Confira o código em Ajustes e tente de novo.');
  const resposta = await r.json();
  const corpo = resposta.corpo;
  const segredo = parear ? await hmac(par.segredo, ['par', origem, nonce, corpo.servidor]) : par.segredo;
  if (resposta.mac !== await hmac(segredo, ['resposta', nonce, corpo])) throw new Error('Resposta inválida.');
  return parear ? { segredo } : corpo;
}
