// O que cada janela pode abrir: dentro do app, só o DarkLune escolhido; o resto vai para o navegador, e só http(s) ou rascunho de e-mail.
export function destino(url, origem) {
  let u;
  try { u = new URL(url); } catch { return 'nada'; }
  if (u.origin === origem) return 'app';
  return u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:' ? 'navegador' : 'nada';
}
