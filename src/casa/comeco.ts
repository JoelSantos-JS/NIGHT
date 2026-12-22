// O primeiro uso: quem nunca mexeu com isso escolhe o que quer fazer, responde poucas perguntas e o DarkLune monta o
// grupo com os bots certos e um passo de cada vez. Cada passo é um pedido pronto; nada roda sem a pessoa apertar.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { definirDono, definirIdioma } from '../core/dono.ts';

export interface Pergunta { id: string; rotulo: string; exemplo: string; opcional?: boolean }
export interface Passo { titulo: string; explica: string; bot: string; pedido: string }
interface PassoDaTrilha { titulo: string; explica: string; /** O primeiro que existir na equipe. */ bots: string[]; pedido: string }
export interface Trilha { id: string; titulo: string; explica: string; grupo: string; perguntas: Pergunta[]; palavras: [string, string][]; passos: PassoDaTrilha[] }

const SEM_GASTO = 'Não publique, não gaste e não prometa resultado garantido.';
const SIMPLES = 'Escreva para quem nunca fez isso: palavras simples, e explique em uma linha todo termo novo.';

export const TRILHAS: Trilha[] = [
  {
    id: 'produto', titulo: 'Vender um produto digital barato', explica: 'Um PDF, planilha ou mini curso de R$ 10 a R$ 50. Do assunto até a página e os anúncios.', grupo: 'Meu primeiro produto',
    perguntas: [
      { id: 'assunto', rotulo: 'Sobre o que você quer vender?', exemplo: 'organizar o dinheiro, receitas, inglês... ou "não sei"' },
      { id: 'publico', rotulo: 'Para quem?', exemplo: 'mães que trabalham fora', opcional: true },
      { id: 'sabe', rotulo: 'O que você sabe fazer que pode ajudar?', exemplo: 'sou manicure há 8 anos', opcional: true },
    ],
    palavras: [['Low ticket', 'produto barato, que a pessoa compra sem pensar muito.'], ['Oferta', 'o que a pessoa leva, por quanto e com qual garantia.'], ['Criativo', 'a imagem ou o vídeo do anúncio.'], ['Copy', 'o texto que explica e vende.']],
    passos: [
      { titulo: 'Ver o que já vende', explica: 'O radar olha produtos parecidos à venda hoje e aponta onde tem espaço.', bots: ['radar'], pedido: `Pesquise na internet 5 produtos digitais baratos que já vendem hoje no Brasil nesse assunto, com preço, promessa e link. Depois sugira 3 ideias de produto para mim, da melhor para a mais fraca, com o motivo de cada uma. Se eu não disse o assunto, sugira 3 assuntos antes. ${SIMPLES}` },
      { titulo: 'Definir o produto', explica: 'O bot de produto transforma a ideia escolhida em um plano: o que entra, o nome e o preço.', bots: ['produto'], pedido: `Use a ideia que escolhi nesta conversa (se não escolhi, use a primeira e diga isso). Monte o produto: nome, promessa honesta, o que entra, bônus, preço e o que eu preciso fazer com as minhas mãos. ${SIMPLES}` },
      { titulo: 'Escrever a página de vendas', explica: 'O texto inteiro da página, na ordem certa, com aviso onde falta uma prova sua.', bots: ['copy', 'marketing'], pedido: `Escreva o texto da página de vendas desse produto. Leia antes o que o bot de produto entregou. Ponha escassez de verdade (vagas, prazo, preço de lançamento ou bônus que acaba) e me peça para confirmar o número. Não invente depoimento nem resultado: marque o que só eu sei. ${SEM_GASTO}` },
      { titulo: 'Montar a página', explica: 'O design transforma o texto numa página pronta para o celular.', bots: ['design'], pedido: 'Monte a página com o texto que já foi escrito nesta conversa. Leia o arquivo do texto. Tem que ficar boa no celular.' },
      { titulo: 'Criar os anúncios', explica: 'Três ideias de anúncio, com texto e imagem descrita, para você escolher.', bots: ['marketing'], pedido: `Crie 3 anúncios para levar gente a essa página, cada um com uma ideia diferente, com texto e a descrição da imagem. Leia a página antes, para anúncio e página falarem a mesma coisa. ${SEM_GASTO}` },
      { titulo: 'Conferir antes de vender', explica: 'O revisor lê tudo como se fosse o comprador e aponta o que consertar.', bots: ['revisor'], pedido: 'Leia a página e os anúncios deste grupo como um comprador desconfiado. Diga o que está errado, o que falta e o que eu tenho que fazer antes de vender: onde hospedar a página, onde receber o pagamento e como entregar o produto. Em ordem, com palavras simples.' },
    ],
  },
  {
    id: 'canal', titulo: 'Criar um canal sem aparecer', explica: 'Vídeos para YouTube, TikTok ou Reels em que você não mostra o rosto. Do tema até os primeiros roteiros.', grupo: 'Meu canal',
    perguntas: [
      { id: 'assunto', rotulo: 'Qual assunto você aguenta falar toda semana?', exemplo: 'curiosidades de história, finanças... ou "não sei"' },
      { id: 'onde', rotulo: 'Onde você quer postar?', exemplo: 'YouTube, TikTok ou os dois', opcional: true },
      { id: 'tempo', rotulo: 'Quantas horas por semana você tem?', exemplo: '4 horas', opcional: true },
    ],
    palavras: [['Dark channel', 'canal em que o dono não aparece: só voz, imagens e texto.'], ['Nicho', 'o assunto e o público do canal.'], ['Gancho', 'os 3 primeiros segundos, que seguram a pessoa.'], ['Retenção', 'quanto do vídeo as pessoas assistem.']],
    passos: [
      { titulo: 'Escolher o tema', explica: 'O radar olha canais parecidos e mostra o que cresce e o que está cheio.', bots: ['radar'], pedido: `Pesquise na internet canais em que o dono não aparece, nesse assunto ou perto dele. Traga 5, com link, tipo de vídeo e o que dá para ver de resultado. Depois sugira 3 temas para o meu canal, com o motivo, o risco e quanto trabalho cada um dá. ${SIMPLES}` },
      { titulo: 'Dar cara ao canal', explica: 'Nome, frase do canal e as regras para todo vídeo parecer do mesmo canal.', bots: ['marketing'], pedido: `Use o tema que escolhi nesta conversa (se não escolhi, use o primeiro e diga isso). Sugira 5 nomes de canal, a frase da descrição, para quem ele é e 10 ideias de vídeo com título. ${SIMPLES}` },
      { titulo: 'Escrever 3 roteiros', explica: 'Narração, cenas e o que mostrar na tela, prontos para gravar.', bots: ['video', 'marketing'], pedido: 'Escreva os roteiros dos 3 melhores vídeos da lista: gancho dos 3 primeiros segundos, narração inteira, cenas com o tempo e o que mostrar na tela. Não invente fato: diga onde conferir o que for número ou história.' },
      { titulo: 'Conferir e planejar o mês', explica: 'O revisor aponta o que cansa e monta uma ordem de postagem que cabe no seu tempo.', bots: ['revisor'], pedido: 'Leia os 3 roteiros como quem está rolando a tela com pressa. Diga onde a pessoa sairia do vídeo e o que mudar. Depois monte um plano de 4 semanas que cabe nas horas que eu disse, com o que fazer em cada dia.' },
    ],
  },
  {
    id: 'anuncios', titulo: 'Vender mais do que eu já tenho', explica: 'Você já tem produto, loja ou serviço. Os bots veem o que melhorar na página e nos anúncios.', grupo: 'Vender mais',
    perguntas: [
      { id: 'produto', rotulo: 'O que você vende e por quanto?', exemplo: 'bolo no pote, R$ 15' },
      { id: 'link', rotulo: 'Tem página, perfil ou loja? Cole o endereço', exemplo: 'https://...', opcional: true },
      { id: 'problema', rotulo: 'O que não está dando certo?', exemplo: 'muita gente olha e pouca compra', opcional: true },
    ],
    palavras: [['Conversão', 'de cada 100 pessoas que olham, quantas compram.'], ['Tráfego', 'as pessoas que chegam na sua página.'], ['CPA', 'quanto você gasta para fazer uma venda.'], ['Ângulo', 'o motivo de compra que o anúncio usa.']],
    passos: [
      { titulo: 'Olhar como está hoje', explica: 'O radar lê a sua página, se tiver, e compara com quem vende o mesmo.', bots: ['radar'], pedido: `Leia a minha página, se eu passei o endereço, e compare com 3 concorrentes que vendem algo parecido, com link e preço. Diga os 3 pontos que mais me fazem perder venda, do mais grave ao mais leve. ${SIMPLES}` },
      { titulo: 'Melhorar o texto', explica: 'O texto novo da página ou do perfil, com o que mudou e por quê.', bots: ['copy', 'marketing'], pedido: `Reescreva o texto da minha página ou do meu perfil consertando os pontos que apareceram nesta conversa. Mostre o antes e o depois das partes principais. Não invente depoimento nem número. ${SEM_GASTO}` },
      { titulo: 'Criar os anúncios', explica: 'Três ideias de anúncio para testar com pouco dinheiro.', bots: ['marketing'], pedido: `Crie 3 anúncios, cada um com um motivo de compra diferente, com texto e a descrição da imagem. Explique como testar os 3 com pouco dinheiro e que número olhar primeiro. ${SEM_GASTO}` },
      { titulo: 'Conferir tudo', explica: 'O revisor lê como comprador e diz o que falta para pôr no ar.', bots: ['revisor'], pedido: 'Leia o texto novo e os anúncios como um comprador desconfiado. Diga o que consertar antes de pôr no ar, em ordem, com palavras simples.' },
    ],
  },
  {
    id: 'bot', titulo: 'Ter um bot para o meu trabalho', explica: 'Conte o que você repete toda semana. O chefe vê se vale um bot novo e cria.', grupo: '',
    perguntas: [
      { id: 'trabalho', rotulo: 'O que você faz toda semana e queria passar para alguém?', exemplo: 'responder dúvida de cliente e montar a proposta' },
      { id: 'pronto', rotulo: 'Como você sabe que ficou bom?', exemplo: 'a proposta sai em 1 página, com preço e prazo', opcional: true },
    ],
    palavras: [['Bot', 'um ajudante com um papel só. Ele lê, escreve e pesquisa, e pede o seu sim antes do que é sério.'], ['Habilidade', 'um passo a passo que ensina o bot a fazer um tipo de trabalho.']],
    passos: [{ titulo: 'Criar o bot', explica: 'O chefe olha a equipe, decide se precisa de um bot novo e mostra a ficha para você aprovar.', bots: ['chefe'], pedido: 'Veja se vale a pena ter um bot para esse trabalho. Se um dos que existem já faz, diga qual e como pedir. Se não, crie o bot e me diga o primeiro pedido para testar.' }],
  },
];

export interface Projeto { canal: string; trilha: string; respostas: string; passos: Passo[]; /** Quantos já foram pedidos. */ feitos: number; fechado?: boolean }
interface Guardado { nome?: string; idioma?: string; pulou?: boolean; projetos: Projeto[] }

const limpo = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, n) : '');

export class Comeco {
  private readonly arquivo: string;
  constructor(pasta: string, private readonly o: { bots: () => string[]; criarGrupo: (nome: string, bots: string[], topico: string) => Promise<{ id: string }>; enviar: (canal: string, bot: string, texto: string) => Promise<unknown> }) { this.arquivo = path.join(pasta, 'comeco.json'); definirDono(this.nome()); definirIdioma(this.idioma()); }

  private ler(): Guardado { try { return { projetos: [], ...(JSON.parse(readFileSync(this.arquivo, 'utf8')) as object) }; } catch (e) { if (existsSync(this.arquivo)) throw e; return { projetos: [] }; } }
  private gravar(g: Guardado): void { mkdirSync(path.dirname(this.arquivo), { recursive: true }); writeFileSync(this.arquivo, `${JSON.stringify(g, null, 2)}\n`); }

  idioma(): string { return this.ler().idioma ?? 'pt'; }
  salvarIdioma(v: unknown): void { if (v !== 'pt' && v !== 'en') throw new Error('idioma que o DarkLune ainda não tem'); this.gravar({ ...this.ler(), idioma: v }); definirIdioma(v); }
  nome(): string { return this.ler().nome ?? ''; }
  salvarNome(v: unknown): string {
    const nome = limpo(v, 40).replace(/[^\p{L}\p{M}\p{N} .'-]/gu, '').replace(/\s+/g, ' ').trim();
    if (!nome) throw new Error('escreva como quer ser chamado');
    this.gravar({ ...this.ler(), nome });
    definirDono(nome);
    return nome;
  }
  pular(): void { this.gravar({ ...this.ler(), pulou: true }); }

  estado(usado: boolean) {
    const g = this.ler();
    return { nome: g.nome ?? '', mostrar: !usado && !g.pulou && !g.projetos.length, trilhas: TRILHAS.map((t) => ({ id: t.id, titulo: t.titulo, explica: t.explica, perguntas: t.perguntas, palavras: t.palavras, passos: this.passos(t).map((p) => ({ titulo: p.titulo, explica: p.explica, bot: p.bot })) })).filter((t) => t.passos.length) };
  }
  /** Passo sem bot na equipe sai do caminho, em vez de falhar no meio. */
  private passos(t: Trilha): Passo[] {
    const tem = new Set(this.o.bots());
    return t.passos.flatMap(({ bots, ...p }) => { const bot = bots.find((b) => tem.has(b)); return bot ? [{ ...p, bot }] : []; });
  }

  /** Cria o grupo e manda o primeiro passo. Devolve a conversa para abrir. */
  async comecar(id: string, dadas: Record<string, unknown>): Promise<{ canal: string }> {
    const t = TRILHAS.find((x) => x.id === id);
    if (!t) throw new Error('esse caminho não existe');
    const passos = this.passos(t);
    if (!passos.length) throw new Error('nenhum bot da equipe faz esse caminho');
    const falta = t.perguntas.find((p) => !p.opcional && !limpo(dadas[p.id], 1000));
    if (falta) throw new Error(`responda: ${falta.rotulo}`);
    const respostas = t.perguntas.flatMap((p) => { const r = limpo(dadas[p.id], 1000); return r ? [`${p.rotulo} ${r}`] : []; }).join('\n');
    const canal = t.grupo ? (await this.o.criarGrupo(t.grupo, passos.map((p) => p.bot), respostas.slice(0, 500))).id : `bot:${passos[0]!.bot}`;
    const p: Projeto = { canal, trilha: t.id, respostas, passos, feitos: 0 };
    await this.mandar(p);
    // Um bot só não tem próximo passo: a conversa direta segue sozinha.
    const g = this.ler();
    this.gravar({ ...g, projetos: [...g.projetos.filter((x) => x.canal !== canal), { ...p, feitos: 1, ...(passos.length === 1 ? { fechado: true } : {}) }].slice(-50) });
    return { canal };
  }

  projeto(canal: string) {
    const p = this.ler().projetos.find((x) => x.canal === canal);
    if (!p || p.fechado) return null;
    const proximo = p.passos[p.feitos];
    return { feitos: p.feitos, total: p.passos.length, passos: p.passos.map((x) => x.titulo), proximo: proximo ? { titulo: proximo.titulo, explica: proximo.explica, bot: proximo.bot } : null };
  }
  async proximo(canal: string, pular = false): Promise<void> {
    const g = this.ler(); const p = g.projetos.find((x) => x.canal === canal);
    if (!p || p.feitos >= p.passos.length) throw new Error('esse projeto já passou por todos os passos');
    // Conta antes de mandar: dois cliques seguidos não mandam o mesmo passo duas vezes.
    const feitos = p.feitos;
    p.feitos++;
    this.gravar(g);
    if (pular) return;
    try { await this.mandar({ ...p, feitos }); } catch (e) { const d = this.ler(); const q = d.projetos.find((x) => x.canal === canal); if (q) { q.feitos = feitos; this.gravar(d); } throw e; }
  }
  fechar(canal: string): void { const g = this.ler(); const p = g.projetos.find((x) => x.canal === canal); if (p) { p.fechado = true; this.gravar(g); } }

  private async mandar(p: Projeto): Promise<void> {
    const x = p.passos[p.feitos]!;
    const varios = p.passos.length > 1;
    await this.o.enviar(p.canal, x.bot, `${varios ? `@${x.bot} ` : ''}${varios ? `Passo ${p.feitos + 1} de ${p.passos.length}: ${x.titulo}.\n\n` : ''}${x.pedido}\n\nO que eu já disse:\n${p.respostas}`);
  }
}
