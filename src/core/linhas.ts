// Uma linha de ferramenta pode atravessar centenas de blocos. Junte os pedaços uma única vez.
export function separarLinhas() {
  const partes: string[] = [];
  return (bloco: string) => {
    const linhas = bloco.split('\n');
    if (linhas.length === 1) { partes.push(bloco); return []; }
    linhas[0] = partes.join('') + linhas[0];
    partes.length = 0;
    partes.push(linhas.pop()!);
    return linhas;
  };
}
