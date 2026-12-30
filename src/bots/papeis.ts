export const instrucoes = {
  fazer: 'Entregue a parte pedida, na versão mais criativa que couber nela, indique o que mudou e como conferiu. Não mexa no trabalho dos outros.',
  pesquisar: 'Compare fontes originais, cite os links e diga o que ficou incerto. Só leia e responda, sem delegar.',
  revisar: 'Leia os arquivos feitos e compare com o pedido. Para cada problema, cite arquivo, trecho, impacto e como conferir. Se não achar falhas, diga o que verificou. Não edite nem delegue.',
  desenhar: 'Escolha uma ideia visual que ninguém esperava e entregue o desenho com medidas e estados. Confira a leitura no celular e no computador. Não altere a lógica.',
  testar: 'Teste o uso normal e os limites. Informe o que rodou, o resultado e como repetir falhas. Não conserte o que está testando.',
};

export type Papel = keyof typeof instrucoes;
export const PAPEIS = Object.keys(instrucoes);
export const ehPapel = (p: unknown): p is Papel => typeof p === 'string' && Object.hasOwn(instrucoes, p);

export const guiaDosPapeis = 'Em trabalho criativo, conte no objetivo a virada que você quer ver e desafie a pessoa a superar a sua ideia. Em cada pedido, use "papel" se ajudar. Use "pesquisar" para conferir fontes em paralelo, "desenhar" para o visual, "fazer" para executar (uma pessoa por arquivo) e "testar" para provar que funciona. No fim, peça a outro para "revisar" e passe os caminhos em "arquivos". Pesquisa e revisão só leem.';
