// Adaptado de Garimpo de Ofertas (c) 2026 thallisribeiro, licença MIT: ver LICENCA-garimpo-de-ofertas.txt.
// Lê o anúncio sem IA: de onde veio, tipo de produto, ângulo, primeira frase, preço e funil. São pistas, não certezas.
import { lerCards, totalDeResultados } from '../radar/browser-source.ts';

export type Tipo = 'arquivo' | 'app' | 'curso' | 'fisico' | 'servico' | 'outro';
export interface Anuncio {
  id: string; paginaId: string; pagina: string; curtidas: number | null;
  /** Dia em que entrou no ar, em milissegundos; null = não visível. */
  inicio: number | null; variacoes: number; titulo: string; texto: string; link: string; dominio: string; img: string; video: boolean; termos: string[];
  /** Em que países foi visto; sem isto, Brasil. */
  paises?: string[];
  rodada?: boolean;
}
const conta = (t: string, r: RegExp) => (t.match(new RegExp(r.source, 'gi')) ?? []).length;

const TIPOS: Record<string, RegExp> = {
  arquivo: /\b(kit|pack|pacote|combo)\b.{0,60}(digital|edit|pront|arquiv|model|planilh|molde|arte|projeto|document|pdf)|edit[aá]ve(l|is)|\bmoldes?\b|arquivos? (digita|stl|cdr|dxf|pdf)|e-?book|apostila|planilhas?\b|\bpdf\b|modelos prontos|projetos prontos|receitas prontas|para imprimir|biblioteca de|acesso vital[ií]cio/i,
  app: /\baplicativo\b|\bapp\b|\bsistema\b|\bsoftware\b|\bplataforma\b|\bgerador\b|calculadora|\brob[ôo]\b|assistente (de|com|virtual)|intelig[êe]ncia artificial|\bcom ia\b|\bia que\b|automatiz|teste gr[áa]tis|testar gr[áa]tis|assinatura mensal/i,
  curso: /\bcursos?\b|\baulas?\b|mentoria|forma[çc][ãa]o|treinamento|imers[ãa]o|workshop|masterclass|m[ée]todo\b|desafio de \d|matr[ií]culas|p[óo]s-gradua/i,
  fisico: /frete gr[áa]tis|entrega (r[áa]pida|em todo|para todo)|pronta entrega|envio imediato|\bloja f[ií]sica|parcelamos|em at[ée] \d+x sem juros|estoque|c[áa]psulas|suplemento|tecido|colch[ãa]o|cole[çc][ãa]o/i,
  servico: /agende|agendamento|consultoria|advog|escrit[óo]rio|\bcl[ií]nica\b|atendimento (presencial|humanizado)|or[çc]amento sem compromisso|visite|venha (conhecer|para)|nossa equipe|im[óo]ve(l|is)|financiamento|cons[óo]rcio|empr[ée]stimo|vagas? (aberta|de emprego)/i,
};
export function tipo(t: string, dom = ''): Tipo {
  const p: Record<string, number> = { arquivo: conta(t, TIPOS.arquivo!) * 1.3, app: conta(t, TIPOS.app!) + (/play\.google|apps\.apple|^app\./.test(dom) ? 3 : 0), curso: conta(t, TIPOS.curso!), fisico: conta(t, TIPOS.fisico!) * 1.2, servico: conta(t, TIPOS.servico!) };
  const [k, v] = Object.entries(p).sort((a, b) => b[1] - a[1])[0]!;
  return v ? k as Tipo : 'outro';
}

// O ângulo é o assunto do anúncio. Um anúncio pode usar mais de um.
export const ANGULOS: Record<string, [string, RegExp]> = {
  medo: ['Medo de multa ou prejuízo', /\bmultas?\b|fiscaliza|fiscal\b|interdi[çt]|processad|processo judicial|preju[ií]zo|\brisco de\b|autuad|embarg/i],
  prazo: ['Prazo chegando', /at[ée] (o )?dia \d|[úu]ltimos? dias?|prazo|obrigat[óo]ri[oa] (a partir|em)|a partir de (janeiro|fevereiro|mar[çc]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)|encerra/i],
  tempo: ['Ganhar tempo', /em (poucos |\d+ )?minutos|horas? (perdid|por)|perder (tempo|horas)|economi[zs]\w+ (tempo|horas)|na hora\b|em segundos/i],
  simples: ['É simples', /passo a passo|\bsimples\b|\bf[áa]cil\b|sem complica|do zero|mesmo (que|sem|quem)/i],
  sem: ['Sem o sacrifício', /sem (precisar|sair|gastar|saber|depender|contratar|pagar)/i],
  dinheiro: ['Ganhar mais dinheiro', /lucr|fatur(ar|amento|ando)|renda extra|vender mais|cobrar (mais|certo|o pre[çc]o)|ganhar mais|mais clientes/i],
  erro: ['Você está fazendo errado', /\berros?\b|errad[oa]|pare de|chega de|n[ãa]o fa[çc]a|cansad[oa] de/i],
  novidade: ['Novidade', /\bnov[oa] (lei|regra|norma|m[ée]todo|jeito|vers)|lan[çc]amento|acab(ou|a) de (chegar|sair)|\bmudou\b|atualizad[oa]/i],
  prova: ['Outros já usam', /mais de \d[\d.]* (mil |clientes|alun|profission|empresas|pessoas)|\+ ?\d[\d.]* (mil |clientes|alun|profission|empresas|pessoas)|j[áa] (usam|compraram|ajud)|depoimento/i],
  autoridade: ['Quem ensina entende', /anos de experi[êe]ncia|especialista|\bsou (m[ée]dic|advogad|engenheir|professor|dentista|contador|nutricion)|\bdr[a.]?\b|criado por/i],
  imagem: ['Parecer mais profissional', /mais profissional|credibilidade|impression|passar confian[çc]a|imagem profissional|valorizar? (seu|o) trabalho/i],
  preco: ['Preço baixo', /apenas r\$|s[óo] r\$|por menos de|\d+% (off|de desconto)|promo[çc][ãa]o|pre[çc]o de um/i],
  risco: ['Garantia e teste grátis', /garantia|dinheiro de volta|sem risco|teste gr[áa]tis|experimente/i],
  bonus: ['Bônus', /b[ôo]nus|leve tamb[ée]m|de brinde/i],
};
export const angulos = (t: string): string[] => Object.entries(ANGULOS).filter(([, [, r]]) => r.test(t)).map(([k]) => k);

export const FUNIS: Record<string, string> = {
  whatsapp: 'Conversa no WhatsApp', direto: 'Direto no pagamento', loja: 'Loja de aplicativos', quiz: 'Quiz', aula: 'Aula ou evento', video: 'Vídeo de vendas',
  aplicacao: 'Formulário ou reunião', longa: 'Página longa', curta: 'Página curta', '': 'Ainda não abri',
};
export function funil(link = '', dominio = '', pagina: { texto: string; final: string } | null = null): string {
  if (/(^|\.)(wa\.me|whatsapp\.com|m\.me)$/.test(dominio)) return 'whatsapp';
  if (/play\.google\.com|apps\.apple\.com/.test(dominio)) return 'loja';
  if (/^(pay|checkout|chk|compra|seguro)\.|(^|\.)(pay\.|checkout)/.test(dominio) || /\/(checkout|pay)\b/i.test(link)) return 'direto';
  const t = pagina?.texto || ''; const u = `${link} ${pagina?.final || ''}`;
  if (!t) return '';
  if (/quiz/i.test(u) || (t.length < 2500 && /pergunta \d+ (de|\/)|passo \d+ (de|\/) \d|responda (a|algumas|\d)|qual (a )?sua idade/i.test(t))) return 'quiz';
  if (/aula (gratuita|ao vivo|online)|evento (gratuito|online)|inscri[çc][ãa]o gratuita|garanta (a )?sua vaga/i.test(t) && !/R\$\s?\d/.test(t.slice(0, 6000))) return 'aula';
  if (/agende (uma|sua) (reuni[ãa]o|demonstra)|sess[ãa]o estrat[ée]gica|fale com (um|nosso) (consultor|especialista)|aplica[çc][ãa]o para/i.test(t)) return 'aplicacao';
  if (t.length < 1800 && /assista|d[êe] o play|v[ií]deo/i.test(t)) return 'video';
  return t.length > 4500 ? 'longa' : 'curta';
}

// A primeira frase que a pessoa lê.
export const gancho = (t: string): string => (t.split(/\n+/).map((l) => l.trim()).find((l) => l.length > 12) ?? '').replace(/^([^.!?]{25,}?[.!?])\s.*$/s, '$1').slice(0, 170);

export function precos(t: string) {
  // o contexto é olhado por fora do casamento, senão um preço engole o vizinho ("R$ 194,00 R$ 67,00")
  const L = [...t.matchAll(/R\$\s*(\d{1,3}(?:\.\d{3})+|\d{1,5})(?:,\s*(\d{2}))?/g)].map((m) => {
    const v = Number(m[1]!.replace(/\./g, '') + '.' + (m[2] || '00'));
    const a = t.slice(Math.max(0, m.index - 28), m.index).toLowerCase().replace(/\s+/g, ' ');
    const d = t.slice(m.index + m[0].length, m.index + m[0].length + 22).toLowerCase();
    return {
      v, brinde: /\b(ganhe|economize|economia de|desconto de)\s*(mais de|até)?\s*:?\s*$/.test(a) || /^\s*(em|de)\s+(b[ôo]nus|desconto|presentes?|economia)\b/.test(d), de: /\b(de|valor|era|antes|valia|total)\s*:?\s*$/.test(a) && !/\d+\s*x\s*de\s*$/.test(a), parcela: /\d+\s*x\s*(de\s*)?$/.test(a),
      por: /(por|apenas|hoje|só|somente|vista)[^r]{0,14}$/.test(a), mes: /^\s*(\/|por|ao|a cada)?\s*m[êe]s|^\s*\/\s*m\b|mensa/.test(d),
    };
  // "Compre hoje e ganhe R$ 153 em bônus" é o presente, não o preço.
  }).filter((x) => x.v >= 1 && x.v < 20000 && !x.brinde);
  const bons = L.filter((x) => !x.de && !x.parcela);
  const p = bons.find((x) => x.mes) || bons.filter((x) => x.por).sort((a, b) => a.v - b.v)[0] || [...bons].sort((a, b) => a.v - b.v)[0] || L[0];
  return { planos: [...new Set(bons.map(x => x.v))].slice(0, 4), principal: p?.v ?? null, recorrente: L.some((x) => x.mes) || /cancele quando quiser|assinatura mensal|plano mensal/i.test(t) };
}

// O que procurar em cada área.
const AREAS: Record<string, [string, string]> = {
  oficio: ['Ofícios e obra', 'eletricista|encanador|pedreiro|mestre de obras|pintor|gesseiro|marceneiro|serralheiro|vidraceiro|marmoraria|soldador|mecânico|oficina mecânica|funilaria|estética automotiva|instalador de ar condicionado|energia solar integrador|cftv|chaveiro|assistência técnica celular|motorista de aplicativo|caminhoneiro|transportadora|piscineiro|jardineiro|dedetização|limpeza pós obra|diarista|drywall|telhado|impermeabilização|topógrafo|costureira|gráfica rápida|comunicação visual'],
  comida: ['Comida', 'confeiteira|bolo no pote|salgados|marmita|restaurante|hamburgueria|pizzaria|açaí|padaria|lanchonete|churrasco|food truck|boas práticas manipulação de alimentos|tabela nutricional|rótulo de alimentos|cardápio digital|ficha técnica|mercadinho|açougue|sorveteria|cafeteria'],
  saude: ['Saúde', 'dentista|clínica médica|fisioterapeuta|nutricionista|psicólogo|psicopedagoga|fonoaudióloga|terapeuta ocupacional|assistente social|enfermagem|cuidador de idosos|farmácia|podóloga|massoterapeuta|terapeuta holística|veterinário|banho e tosa|personal trainer|pilates|prontuário|anamnese|laudo psicológico|vigilância sanitária'],
  beleza: ['Beleza e estética', 'clínica de estética|esteticista|harmonização facial|manicure|nail designer|cabeleireiro|salão de beleza|barbearia|lash designer|design de sobrancelhas|micropigmentação|maquiadora|tatuador|bronzeamento|depilação|termo de consentimento estética'],
  escritorio: ['Escritório e profissão', 'contador|escritório de contabilidade|advogado petição|perito judicial|corretor de imóveis|corretor de seguros|despachante|engenheiro civil|arquiteta|designer de interiores|técnico de segurança do trabalho|bombeiro civil|síndico|condomínio|recursos humanos|departamento pessoal|representante comercial|avaliador de imóveis'],
  burocracia: ['Documento e burocracia', 'mei|imposto de renda|reforma tributária|nota fiscal|abrir empresa|alvará|licença ambiental|resíduos sólidos|nr-1|pgr|empregada doméstica|escala de trabalho|controle de ponto|contrato de aluguel|inventário|pensão alimentícia|aposentadoria|bpc loas|cnh|multas de trânsito|plano de saúde reajuste|usucapião|currículo|lgpd|estatuto associação|prestação de contas'],
  campo: ['Campo', 'produtor rural|pecuária|gado de corte|gado de leite|agrônomo|car rural|itr|granja|apicultura|piscicultura|horta|hidroponia|café produtor|drone agrícola|cavalo|galinha caipira|suinocultura'],
  escola: ['Escola e estudo', 'professora|plano de aula|educação infantil|alfabetização|pei|aee|autismo atividades|tdah|relatório de alunos|coordenadora pedagógica|professor de inglês|reforço escolar|enem|redação|concurso público|oab|tcc|abnt|matemática|creche'],
  casa: ['Casa e família', 'bebê sono|introdução alimentar|desfralde|gestante|noiva|casamento planilha|convite digital|livro infantil personalizado|cardápio semanal|organização da casa|economia doméstica|reforma de casa|planta de casa|decoração|festa infantil|cachorro adestramento'],
  corpo: ['Corpo e bem-estar', 'treino em casa|pilates em casa|corrida planilha|dieta barata|emagrecer|menopausa|diabetes|pressão alta|postura|mobilidade|ansiedade|sono'],
  hobby: ['Hobby e habilidade', 'violão|teclado|inglês|desenho|pesca|crochê|artesanato|sublimação|papelaria criativa|personalizados|orquídeas|suculentas|fotografia|viagem roteiro|motorhome|impressão 3d'],
  fe: ['Fé', 'pregação|esboço de sermão|pastor|ministério infantil|devocional|estudo bíblico|catequese|igreja tesouraria|terço'],
  vendas: ['Vendas e loja', 'loja de roupas|semijoias|revendedora|brechó|loja virtual|shopee vendedor|mercado livre vendedor|tiktok shop|afiliado|instagram para negócios|social media|gestor de tráfego|google meu negócio|fotos de produto|catálogo whatsapp|cobrança pelo whatsapp|crediário'],
};
const palavras = Object.fromEntries(Object.entries(AREAS).map(([k, [, t]]) => [k, [...new Set(t.split('|'))]]));
const deTermo = new Map(Object.entries(palavras).flatMap(([k, l]) => l.map((p) => [p, k] as const)));
const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const RE = Object.entries(palavras).map(([k, l]) => [k, new RegExp(`(?<![\\p{L}\\d])(${l.map(escapar).join('|')})s?(?![\\p{L}\\d])`, 'giu')] as const);
/** A área da oferta: a busca que a achou vale 2, e cada palavra da área no texto vale 1 (até 4). */
export function areaDe(termos: string[], texto: string): string {
  const votos: Record<string, number> = {};
  for (const t of termos) { const a = deTermo.get(t); if (a) votos[a] = (votos[a] ?? 0) + 2; }
  for (const [k, r] of RE) { const n = (texto.match(r) ?? []).length; if (n) votos[k] = (votos[k] ?? 0) + Math.min(n, 4); }
  return Object.entries(votos).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

// ---------- Da Biblioteca para cá ----------
type Obj = Record<string, any>;
function acha(o: unknown, k: string, r: Obj[] = [], fundo = 0): Obj[] { if (o && typeof o === 'object' && fundo < 60) { if (k in o) r.push(o as Obj); for (const x of Object.values(o)) acha(x, k, r, fundo + 1); } return r; }
export const dominioDe = (u: string): string => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
const http = (u: unknown): string => (typeof u === 'string' && /^https?:\/\//i.test(u) ? u.slice(0, 1500) : '');
const txt = (v: unknown, n: number): string => (typeof v === 'string' && !/^\{\{.*\}\}$/.test(v.trim()) ? v.slice(0, n) : '');

/** Os anúncios dentro das respostas que a própria página recebe. O que não for reconhecido fica de fora, sem erro. */
export function doJson(corpo: string): { anuncios: Anuncio[]; temMais: boolean | null } {
  const vistos = new Map<string, Anuncio>(); let temMais: boolean | null = null;
  for (const parte of corpo.split('\n')) {
    if (!parte.includes('collation_count') && !parte.includes('has_next_page')) continue;
    let j: unknown; try { j = JSON.parse(parte.replace(/^for \(;;\);/, '')); } catch { continue; }
    for (const a of acha(j, 'collation_count')) {
      const s: Obj = a.snapshot ?? {}; if (!a.ad_archive_id || !a.snapshot) continue;
      const c: Obj = s.cards?.[0] ?? {}; const v: Obj = s.videos?.[0] ?? c; const i: Obj = s.images?.[0] ?? c; const link = http(s.link_url) || http(c.link_url);
      vistos.set(String(a.ad_archive_id), {
        id: String(a.ad_archive_id), paginaId: String(a.page_id ?? s.page_id ?? ''), pagina: txt(s.page_name ?? a.page_name, 120), curtidas: Number.isFinite(s.page_like_count) ? s.page_like_count : null,
        inicio: Number.isFinite(a.start_date) ? a.start_date * 1000 : null, variacoes: Math.max(1, Number(a.collation_count) || 1), titulo: txt(s.title, 200) || txt(c.title, 200), texto: txt(s.body?.text, 2500) || txt(c.body, 2500),
        link, dominio: dominioDe(link), img: http(v.video_preview_image_url) || http(i.resized_image_url) || http(i.original_image_url), video: Boolean(v.video_sd_url || v.video_hd_url), termos: [],
      });
    }
    const p = acha(j, 'has_next_page').pop(); if (p) temMais = p.has_next_page === true;
  }
  return { anuncios: [...vistos.values()], temMais };
}
/** Reserva: se a Meta mudar as respostas, o texto da tela ainda diz quem anuncia, desde quando e com quantas cópias. */
export const doTexto = (tela: string): Anuncio[] => lerCards(tela).map((c) => ({
  id: c.id, paginaId: '', pagina: c.pagina, curtidas: null, inicio: c.inicio ? Date.parse(`${c.inicio}T00:00:00Z`) : null, variacoes: c.copias, titulo: c.titulo.slice(0, 200), texto: c.corpo.slice(0, 2500),
  link: c.destino ?? (c.host ? `https://${c.host}/` : ''), dominio: c.host ?? '', img: '', video: false, termos: [],
}));
/** O que está escrito em volta de cada preço: quem lê sabe se é o produto, a parcela, o bônus ou o que se fatura. */
export function trechosDePreco(t: string): string[] {
  const s = t.replace(/\s+/g, ' '); const r: string[] = []; let ate = -1;
  for (const m of s.matchAll(/(?:R\$|US\$|€|£|\$)\s?\d[\d.,]*|\d[\d.,]*\s?€/g)) {
    if (m.index < ate) continue;
    ate = m.index + m[0].length + 30; r.push(s.slice(Math.max(0, m.index - 35), ate).trim());
  }
  // O preço final costuma vir no fim da página: guarda o começo e o fim.
  return [...new Set(r.length > 8 ? [...r.slice(0, 4), ...r.slice(-4)] : r)];
}
/** Só o cabeçalho da busca, sem confundir promessas do texto dos anúncios com o total. */
export function totalDaPagina(tela: string) {
  const linha = tela.split(/Identificação da biblioteca|Library ID/i, 1)[0]!.match(/^\s*~?\s*\d+(?:[.,]\d{3})*\s*(?:mil\s+)?(?:resultados?|results?)\b/im);
  return linha ? totalDeResultados(linha[0].replaceAll(',', '').replace(/results?\b/i, 'resultados')) : null;
}
/** A Meta pediu login, verificação ou pausa, e não mostrou anúncio nenhum. */
export const bloqueou = (tela: string): boolean => /temporariamente|tente novamente mais tarde|muitas solicita|(?:fazer|faça) login para continuar|entre para continuar|confirme que (é|você)|não é um robô|security check|captcha|verifica[çc][ãa]o de segurança|try again later|log ?in to continue/i.test(tela);
