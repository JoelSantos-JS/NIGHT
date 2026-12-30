// Só mede trechos síncronos. O tempo aguardando disco, rede ou IA não é atraso do processo.
type Operacao = 'voz.rpc' | 'voz.envio' | 'bot.saida' | 'bot.fim' | 'bot.conferencia' | 'eventos.emitir'
  | 'acervo.busca' | 'arquivos.listar' | 'arquivos.versoes' | 'obra.instalar' | 'obra.salvar' | 'zip.abrir' | 'zip.criar';
let maior: { nome: Operacao; ms: number } | undefined;

export function medirOperacao<T>(nome: Operacao, executar: () => T): T {
  const inicio = performance.now();
  try { return executar(); }
  finally {
    const ms = performance.now() - inicio;
    if (ms > 20 && (!maior || ms > maior.ms)) maior = { nome, ms };
  }
}

export function colherOperacao() {
  const r = maior;
  maior = undefined;
  return r;
}
