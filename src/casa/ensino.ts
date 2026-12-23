// Ensinar mostrando: a pessoa faz a tarefa uma vez no navegador do bot, o programa anota cada passo com o nome do que ela
// tocou (nunca a posição, nunca uma senha), e o bot escreve a habilidade a partir disso. Não é uma gravação que repete os
// mesmos cliques: o bot entende o que muda de uma vez para outra.

export interface Passo { onde: string; faz: string; campo?: string; valor?: string }

/** Na página: o que está debaixo do clique, ou o campo em que se escreve, pelo nome que a pessoa lê. */
const NOMEAR = `(e) => {
  if (!e || e === document.body || e === document.documentElement) return null;
  const alvo = e.closest('a[href],button,input,select,textarea,summary,label,[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[role=checkbox],[role=radio],[role=switch],[contenteditable=true],[onclick]') || (getComputedStyle(e).cursor === 'pointer' ? e : null); if (!alvo) return null;
  const c = alvo.tagName === 'LABEL' && alvo.control ? alvo.control : alvo; const tag = c.tagName.toLowerCase(); const campo = (tag === 'input' && !/^(submit|button|checkbox|radio|image|reset)$/.test(c.type)) || tag === 'textarea' || c.isContentEditable;
  const rot = (c.labels && c.labels[0] && c.labels[0].innerText) || c.getAttribute('aria-label') || c.placeholder || (/^(submit|button)$/.test(c.type || '') ? c.value : '') || (campo ? c.name : c.innerText) || c.title || c.alt || c.name || '';
  return { tipo: campo ? 'campo' : tag === 'a' ? 'link' : tag === 'select' ? 'lista' : /^(checkbox|radio)$/.test(c.type || '') ? 'opção' : 'botão', nome: String(rot).replace(/\\s+/g, ' ').trim().slice(0, 90), segredo: c.type === 'password' || /one-time-code|cc-|current-password|new-password/.test(c.autocomplete || ''), valor: campo && c.type !== 'password' ? String(c.isContentEditable ? c.innerText : c.value).slice(0, 300) : '' };
}`;
export const NO_PONTO = (x: number, y: number) => `(${NOMEAR})(document.elementFromPoint(${Math.round(x)}, ${Math.round(y)}))`;
export const NO_FOCO = `(${NOMEAR})(document.activeElement)`;
export interface Achado { tipo: string; nome: string; segredo: boolean; valor: string }

/** Endereço sem o que vem depois de "?": costuma ter código de sessão. */
export const limpo = (u: string): string => { try { const x = new URL(u); return `${x.origin}${x.pathname}`; } catch { return u.split('?')[0]!; } };
const MAX = 120;

export class Gravacao {
  readonly passos: Passo[] = [];
  private por(p: Passo): void { if (this.passos.length < MAX) this.passos.push(p); }
  abriu(url: string): void { const u = limpo(url); if (this.passos.at(-1)?.faz !== `Abre ${u}`) this.por({ onde: u, faz: `Abre ${u}` }); }
  clicou(url: string, a: Achado | null): void { if (!a) return; if (a.tipo === 'campo') return; this.por({ onde: limpo(url), faz: `Clica no ${a.tipo === 'botão' || a.tipo === 'link' ? a.tipo : `item (${a.tipo})`} "${a.nome || 'sem nome'}"`.replace('no item (opção)', 'na opção').replace('no item (lista)', 'na lista') }); }
  /** O valor do campo depois de cada letra: fica um passo só, com o que sobrou nele. */
  escreveu(url: string, a: Achado | null): void {
    if (!a) return; const onde = limpo(url); const ult = this.passos.at(-1);
    const faz = a.segredo ? `Preenche "${a.nome || 'senha'}" (é senha: não foi gravada)` : `Escreve "${a.valor}" em "${a.nome || 'campo sem nome'}"`;
    if (ult?.campo === a.nome && ult.onde === onde) { ult.faz = faz; if (!a.segredo) ult.valor = a.valor; } else this.por({ onde, faz, campo: a.nome, ...(a.segredo ? {} : { valor: a.valor }) });
  }
  apertou(url: string, tecla: string): void { if (tecla === 'Enter') this.por({ onde: limpo(url), faz: 'Aperta Enter' }); }
  texto(): string { let antes = ''; return this.passos.map((p, i) => { const onde = p.onde !== antes && !p.faz.startsWith('Abre ') ? ` (em ${p.onde})` : ''; antes = p.onde; return `${i + 1}. ${p.faz}${onde}`; }).join('\n'); }
}

export const PEDIDO_DO_ENSINO = `Ele acabou de mostrar uma tarefa no seu navegador, para você fazer sozinho daqui para frente.
1. Entenda para que serve cada passo e o que muda de uma vez para outra (o nome, a data, o texto). O que muda vira pedido, não valor fixo.
2. Guarde com ensinado_guardar: quando usar, o que perguntar se faltar, os passos com o nome do botão ou do campo, e como saber que deu certo. Passo de senha: use navegador_senha, ou peça a ele para assumir.
3. Não faça a tarefa agora: ele acabou de fazer. Responda em duas linhas o que você aprendeu e com que frase ele pede.
Só pergunte se dois passos se contradizem.`;
