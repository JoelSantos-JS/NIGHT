// O e-mail de quem cuida do DarkLune. Vazio, a tela não mostra "Denunciar resposta". A loja da Microsoft exige (regra 11.16).
export const SUPORTE = '';

/** Só abre um rascunho no e-mail da pessoa: ela lê, corta o que quiser e manda. O programa não envia nada. */
export function denuncia(resposta, bot, para = SUPORTE) {
  if (!para) return null;
  const corpo = `O que há de errado nesta resposta?\n\n\n--- Resposta de ${bot} (apague o que for particular) ---\n${resposta.slice(0, 1200)}`;
  return `mailto:${para}?subject=${encodeURIComponent('Denunciar resposta do DarkLune')}&body=${encodeURIComponent(corpo)}`;
}
