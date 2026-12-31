type Versao<T> = { i: number; r: T };

const abordagens = [
  'Resolva pelo caminho mais direto que atende ao pedido.',
  'Parta de quem vai usar a entrega e organize a solução pelas dúvidas dessa pessoa.',
  'Busque a menor solução completa. Elimine etapas e peças dispensáveis sem perder a prova.',
  'Comece pela prova de que ficou pronto e construa a solução de trás para frente.',
];

/** A numeração começa em 1 e independe da ordem em que as tentativas terminam. */
export async function melhorDe<T>(o: {
  n: number;
  tentar(i: number, instrucao: string): Promise<T | null>;
  julgar(feitas: Versao<T>[]): Promise<number | null>;
}): Promise<(Versao<T> & { outras: Versao<T>[] }) | null> {
  const tentativas = await Promise.all(Array.from({ length: o.n }, async (_, indice) => {
    const i = indice + 1;
    try {
      const r = await o.tentar(i, abordagens[indice] ?? `Construa a solução a partir de ${i - 3} casos de uso diferentes.`);
      return r === null ? null : { i, r };
    } catch { return null; }
  }));
  const feitas = tentativas.filter(v => v !== null);
  let melhor = feitas[0];
  if (!melhor) return null;
  if (feitas.length > 1) {
    try {
      const escolha = await o.julgar([...feitas]);
      melhor = feitas.find(v => v.i === escolha) ?? melhor;
    } catch { /* Fica a primeira válida. */ }
  }
  return { ...melhor, outras: feitas.filter(v => v !== melhor) };
}
