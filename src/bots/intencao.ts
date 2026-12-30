// O que o programa reconhece sem modelo: o que o bot diz que fez, e a ordem de parar, que tem que valer na hora, mesmo com o
// modelo ocupado ou errado. O que o dono quer, quem entende é o bot (decisão do Joel, 26/12): nada aqui adivinha pedido.

import { separarGraficos } from '../app/tela/grafico-dados.js';

const liso = (t: string) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** Ele diz que a entrega está pronta (fora das linhas Status/Resultado/Prova, que ele escreve sempre). */
export const dizQueEntregou = (resposta: string): boolean => {
  // Um rótulo como "Enviei" pode ser uma categoria da planilha.
  const t = liso(separarGraficos(resposta).corpo).replace(/^\s*\**(status|resultado|prova|desbloqueia)\**\s*:.*$/gm, ' ');
  return dizQueFez(resposta) || /\b(ja )?(esta|ta|ficou|ficaram|estao|deixei) (tudo )?(pront|feit|no ar)[oa]?s?\b/m.test(t)
    // "Pronta." sozinho afirma a entrega; "Pronto: título A, título B..." já é a entrega.
    || (t.trim().length < 160 && /^\s*(pront|feit)[oa]s?\b/.test(t));
};

/** Ele afirma que fez algo que só se faz com ferramenta. Sem nenhuma ferramenta usada, isso precisa voltar. */
export const dizQueFez = (resposta: string): boolean =>
  /(?<!\bnao\s)\b(criei|escrevi|montei|gravei|salvei|rodei|testei|publiquei|enviei|mandei|cancelei|parei|apaguei|consertei|corrigi|atualizei|instalei|guardei|anotei|pedi (ao|a|para|pro|pra))\b/.test(liso(separarGraficos(resposta).corpo));

// ---------- Parar ----------
// Em 26/12 "Não, manda ele parar", "Pausa tudo. Pausa tudo, pausa tudo" e "parem os trabalhos" viraram pedidos novos, e o
// Dr. Lune repassou "pare" como tarefa. Parar é o freio de emergência: reconhecido aqui, sem modelo, mas só quando é isso que ele
// está dizendo (a mensagem começa pela ordem). No meio de outra conversa ("só pensando alto, não faz nada" parou dois bots que
// trabalhavam), quem entende é o bot, que tem a ferramenta parar.

export interface OrdemDeParar {
  /** tudo = o time inteiro; aqui = quem está nesta conversa; bot = só um. */
  alcance: 'tudo' | 'aqui' | { bot: string };
  /** "Para", "chega": é parada e pronto. "Cancela isso", "esquece" pode ser sobre outra coisa: sem nada andando aqui, o bot entende. */
  firme: boolean;
  /** O que ele pediu além de parar ("e chama todo mundo"). */
  resto: string;
}
const ANTES = '(?:(?:e|ei|ow|oh|o|ai|entao|cara|mano|gente|pessoal|galera|time|por favor|ok|agora|so|ja|pode|podem|quero que|eu quero que|dr lune|dr\\. lune|doutor|doutor lune|lune|darklune|night|@[a-z][a-z0-9-]*) )*';
const VERBO_PARAR = '(?:para|pare|parem|parar|pausa|pause|pausem|pausar|cancela|cancele|cancelem|cancelar|interrompe|interrompa|interrompam|suspende|suspenda|encerra|encerre|stop)';
const MANDA = '(?:(?:manda|mande|mandar|fala|fale|diz|diga|pede|peca)(?: (?:para|pra|pro|pros|ao|aos))?(?: (?:ele|ela|eles|elas|todo mundo|todos|o time|a equipe|os bots|geral|tudo))? )';
const TUDO = '(?:tudo|tudo isso|todo mundo|todos|todos eles|todos os bots|todas as tarefas|geral|o time|o time todo|o time inteiro|a equipe|a equipe toda|os bots|eles|eles todos|(?:o|os|esse|esses|todo o|todos os) (?:trabalho|trabalhos|trtabalhos|servico|servicos|bots)|(?:a|as|essa|essas|todas as) (?:tarefa|tarefas|revisao|revisoes|oferta|ofertas|peca|pecas|reuniao|reunioes)|all|everything|everyone)';
const FIM = '(?: (?:ai|agora|ja|logo|por favor|mesmo|de vez|isso|tudo|todo mundo|todos|de uma vez|por enquanto|nao|now|please))*';
const PARA_TUDO = new RegExp(`^${ANTES}(?:${MANDA})?${VERBO_PARAR}(?: (?:ai|agora|ja|logo|com|de))* ${TUDO}${FIM}$|^${ANTES}(?:parem|pausem|cancelem|interrompam)(?: (?!de |para |pra )\\S+){0,4}$|^${ANTES}(?:manda|mande|fala pra|fala para|diz pra|pede pra) (?:eles|elas|todo mundo|todos|o time|a equipe|os bots|geral|tudo) (?:parar|parem|pararem|para)${FIM}$`);
const PARA_AQUI = new RegExp(`^${ANTES}(?:${MANDA})?(?:${VERBO_PARAR}|chega|deixa pra la|esquece)(?: (?:ai|agora|ja|logo|isso|isso ai|com isso|com isso ai|de trabalhar|de fazer isso|por favor|o que (?:voce|vc|ele) (?:ta|esta) fazendo|now|it))*$`);
/** Pedir silêncio na ligação não cancela trabalhos do time. */
export function soCortaSom(texto: string): boolean {
  return !texto.includes('?') && /^(?:parou|silencio|xiu|ps+t*|psi+u|sh+)(?: (?:parou|silencio|xiu|ps+t*|psi+u|sh+))*(?: todo mundo)?$/.test(liso(texto).replace(/[^\p{L}\p{N}]+/gu, ' ').trim());
}
const SO_PONTE = new RegExp(`^${ANTES}(?:(?:nao|sim|obrigado|valeu) )*$`);

/** Ordem de parar dita do jeito que se fala, com repetição e palavra a mais. null = não é ordem de parar. */
export function ordemDeParar(texto: string, bots: readonly string[] = []): OrdemDeParar | null {
  if (texto.length > 500 || /^\s*(⚡|\()/.test(texto)) return null;
  const partes = texto.split(/(?<=[.!?;\n])\s*|,\s*|\s+e\s+(?=(?:chama|depois|manda|faz|abre|me)\b)/i).map((p) => p.trim()).filter(Boolean);
  let alcance: OrdemDeParar['alcance'] | null = null; let firme = true; const resto: string[] = [];
  for (const p of partes) {
    if (p.endsWith('?')) { if (!alcance) return null; resto.push(p); continue; }
    const t = liso(p).replace(/[^\p{L}\p{N}@ -]/gu, ' ').replace(/\s+/g, ' ').trim();
    if (!t || SO_PONTE.test(`${t} `)) continue;
    if (PARA_TUDO.test(t)) { alcance = 'tudo'; continue; }
    if (alcance === 'tudo' && /^parou todo mundo\s+/i.test(p)) {
      resto.push(p.replace(/^parou todo mundo\s+/i, ''));
      continue;
    }
    if (alcance && soCortaSom(t)) continue;
    const um = bots.find((b) => new RegExp(`^${ANTES}(?:${partes.length === 1 ? 'para|' : ''}pare|pausa|pause|cancela|cancele|interrompe|manda parar|para) (?:o |a )?(?:bot )?${b.replace(/-/g, '[ -]')}${FIM}$|^${ANTES}(?:manda|mande|fala pra|fala para|pede pra) (?:o |a )?(?:bot )?${b.replace(/-/g, '[ -]')} parar${FIM}$`).test(t));
    if (um && (partes.length === 1 || !/^para (o |a )/.test(t))) { alcance ??= { bot: um }; continue; }
    if (PARA_AQUI.test(t)) { if (!alcance) { alcance = 'aqui'; firme = !/\b(isso|cancel\S*|esquece|deixa|it)\b/.test(t); } continue; }
    if (!alcance) return null;
    resto.push(p);
  }
  if (!alcance) return null;
  const junto = resto.join(' ').trim(); const sobra = junto.split(/\s+/).length > 1 ? junto : '';
  // "Chega, me fala do outro": só "para tudo" (ou o nome de um bot) segue valendo com mais assunto junto.
  return alcance === 'aqui' && sobra ? null : { alcance, firme, resto: sobra };
}
