import { buscaVazia, operacoesDaPorta, type UsoDeFerramenta } from './transcricao.ts';

// A entrega e a conferência do chat exigem o mesmo tipo de operação.
const RELATO_ENVIO = /(?<!\p{L})(enviei|mandei (?:o |a |um |uma )?(?:e-?mail|mensagem|recado|[áa]udio|para|pr[ao]|ao)|(?:mensagem|e-?mail|recado|[áa]udio) (?:foi )?enviad[oa])\b/iu;
const ACOES_EXTERNAS = [
  { tipo: 'enviar', relato: RELATO_ENVIO, operacao: /^(enviar|send|sendmail|reply|forward|post_message)(_|$)/ },
  { tipo: 'publicar', relato: /\b(publiquei|postei|(?:campanha|página|post|anúncio|site) (?:foi )?publicad[oa])\b/i, operacao: /^(publicar|postar|publish|deploy|create_post)(_|$)/ },
  { tipo: 'pagar', relato: /\b(paguei|gastei|pagamento realizado)\b/i, operacao: /^(pagar|pay|charge|create_payment)(_|$)/ },
  { tipo: 'comprar', relato: /\b(comprei|compra realizada)\b/i, operacao: /^(comprar|buy|purchase|place_order)(_|$)/ },
  { tipo: 'transferir', relato: /\btransferi\b/i, operacao: /^(transferir|transfer|create_transfer)(_|$)/ },
  { tipo: 'apagar', relato: /\b(apaguei|exclu[ií]|deletei)(?!\p{L})/iu, operacao: /^(apagar|excluir|delete|remove)(_|$)/ },
  { tipo: 'conta', relato: /\b(entrei (?:na|em uma) conta|fiz (?:o )?login|loguei|(?:criei|alterei|acessei) (?:a |uma )?conta)\b/i, operacao: /^(conta|login|sign_in|create_account|update_account)(_|$)/ },
];

export const normalizarOperacao = (op: string) => op.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase().replaceAll('-', '_');
export const operacaoExterna = (op: string) => {
  const nome = normalizarOperacao(op);
  if (/^enviar_(dono|contato|email)$/.test(nome)) return nome;
  if (nome === 'sendmail' || nome === 'send_email') return 'enviar_email';
  return ACOES_EXTERNAS.find(a => a.operacao.test(nome))?.tipo;
};

export function operacoesExternas(f: UsoDeFerramenta): string[] {
  if (f.nome === 'Bash' || f.nome === 'comando') {
    if (/^\s*(?:npm|pnpm|yarn)\s+publish\b|^\s*(?:vercel|netlify|firebase|wrangler)\s+deploy\b/i.test(f.alvo)) return ['publish'];
    return /^\s*sendmail\b/.test(f.alvo) ? ['sendmail'] : [];
  }
  if (f.feitos) return f.feitos.filter(p => p.ok && p.efeito !== 'nenhum').map(p => p.efeito);
  const nome = /^(?:mcp__night__|mcp:night\/)(.+)$/.exec(f.nome)?.[1];
  if (!nome) return f.operacoes ?? [];
  if (nome === 'email_enviar') return ['enviar_email'];
  if (nome === 'whatsapp_enviar') return ['enviar_contato'];
  if (nome === 'whatsapp_avisar') return ['enviar_dono'];
  if (nome === 'print_enviado') return ['enviar'];
  if (nome === 'arquivo_apagar') return ['apagar'];
  if (nome === 'navegador_clicar') return f.botao ? [f.botao] : [];
  const conectada = nome.split('__')[1];
  return conectada ? [conectada] : f.operacoes ?? operacoesDaPorta(f.nome, f.alvo);
}

// Registre cada tentativa em ordem. Uma leitura ou uma alteração de outro tipo
// não apaga uma recusa, e o erro no final do lote não invalida os passos anteriores.
function ultimosResultados(ferramentas: UsoDeFerramenta[]) {
  const resultados = new Map<string, boolean>();
  for (const f of ferramentas) {
    if (f.pendente) continue;
    if (f.feitos?.length) {
      for (const p of f.feitos) resultados.set(p.efeito === 'nenhum' ? 'chrome/' + p.acao : p.efeito, p.ok);
      continue;
    }
    const nome = f.nome.replace(/^(mcp__night__|mcp:night\/)/, '');
    const operacoes = operacoesExternas(f);
    for (const op of operacoes.length ? operacoes : [nome]) {
      resultados.set(operacaoExterna(op) ?? op, !f.erro || !!buscaVazia(f));
    }
  }
  return resultados;
}

export function falhaSemSucesso(ferramentas: UsoDeFerramenta[]): boolean {
  return [...ultimosResultados(ferramentas).values()].includes(false);
}

function provaDeEnvio(relato: string, resultados: Map<string, boolean>) {
  const envios = [...resultados].filter(([op]) => op === 'enviar' || op.startsWith('enviar_'));
  const frases = relato.split(/[.!?\n]+|(?:,| e) (?=(?:te )?(?:enviei|mandei)\b)/i).filter(f => RELATO_ENVIO.test(f));
  return frases.every(frase => {
    if (/\be-?mail\b|@/i.test(frase)) return resultados.get('enviar_email') === true;
    const alvos = [...frase.matchAll(/(?:\b(?:ao|para|pr[ao])|\sà)\s+(?:o |a )?/gi)];
    if (alvos.length) return alvos.every(m => {
      const dono = /^(?:dono|voc[eê]|seu whatsapp|whatsapp do dono)(?!\p{L})/iu.test(frase.slice(m.index + m[0].length));
      return resultados.get(dono ? 'enviar_dono' : 'enviar_contato') === true;
    });
    if (/\b(seu whatsapp|te enviei|te mandei)\b/i.test(frase)) return resultados.get('enviar_dono') === true;
    if (/\bcontato\b/i.test(frase)) return resultados.get('enviar_contato') === true;
    // Sem destino explícito, o sucesso de outro envio não resolve uma falha.
    const possiveis = /whatsapp/i.test(frase) ? envios.filter(([op]) => op === 'enviar_dono' || op === 'enviar_contato') : envios;
    return possiveis.length > 0 && possiveis.every(([, ok]) => ok);
  });
}

export function provaExterna(relato: string, ferramentas: UsoDeFerramenta[]): boolean | null {
  const afirmacoes = relato.replace(/\b(n[aã]o|nem|nunca) (?:mais |ainda |foi )?\p{L}+/giu, ' ');
  const declaradas = ACOES_EXTERNAS.filter(a => a.relato.test(afirmacoes));
  if (!declaradas.length) return null;
  const resultados = ultimosResultados(ferramentas);
  return declaradas.every(a => a.tipo === 'enviar' ? provaDeEnvio(afirmacoes, resultados) : resultados.get(a.tipo) === true);
}
