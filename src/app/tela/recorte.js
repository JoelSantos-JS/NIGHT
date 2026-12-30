// Só o Electron chama. Entre a miniatura e o Enter a ligação pode ter mudado.
export function receberRecorte(estado, subir, fazer) {
  let sessao;
  const leituras = new Map();
  return async (dados, id) => {
    if (dados?.cancelar) return leituras.get(id)?.abort();
    const atual = estado();
    if (!dados) {
      sessao = atual.sessao;
      return { bots: atual.bots, tema: atual.tema, frases: atual.frases, ligacao: !!sessao };
    }
    const { bot, texto, png } = dados;
    if (!atual.bots.length || atual.sessao !== sessao) throw new Error('A ligação mudou. Marque de novo.');
    const fim = new AbortController();
    leituras.set(id, fim);
    try {
      const anexo = await subir(new File([png], 'recorte.png', { type: 'image/png' }), fim.signal);
      fim.signal.throwIfAborted();
      return await fazer('perguntar-recorte', { texto, bot, sessao: atual.sessao, anexos: [anexo] }, fim.signal);
    } finally { leituras.delete(id); }
  };
}
