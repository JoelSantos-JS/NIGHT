// O primeiro uso: quem nunca mexeu com isso escolhe o que quer fazer, responde poucas perguntas e o DarkLune monta o
// grupo com os bots certos e um passo de cada vez. Cada passo é um pedido pronto; nada roda sem a pessoa apertar.

import { Guarda } from './guarda.ts';
import path from 'node:path';
import { definirDono, definirIdioma } from '../core/dono.ts';

export interface Pergunta { id: string; rotulo: string; exemplo: string; opcional?: boolean }
export interface Passo { titulo: string; explica: string; bot: string; pedido: string }
interface PassoDaTrilha { titulo: string; explica: string; /** O primeiro que existir na equipe. */ bots: string[]; pedido: string }
export interface Trilha { id: string; titulo: string; explica: string; grupo: string; perguntas: Pergunta[]; palavras: [string, string][]; passos: PassoDaTrilha[] }

const SEM_GASTO = 'Não publique, não gaste e não prometa resultado garantido.';
const SIMPLES = 'Escreva para quem nunca fez isso: palavras simples, e explique em uma linha todo termo novo. Não cite nomes de habilidades nem de ferramentas, e não use etiquetas entre colchetes como [Fato].';
const rascunho = (exemplo: string) => `Antes de usar qualquer ferramenta, mande já uma mensagem curta nesta conversa, com até 3 frases. Use o que eu contei para dar ${exemplo}. Se eu estiver sem ideia, escolha um exemplo fácil de testar. A tela já avisa que falta conferir na internet. Sem esperar resposta, faça a pesquisa a seguir. No final, comece pela recomendação e diferencie o que encontrou do que é sugestão. Se precisar de uma escolha minha, use a ferramenta perguntar. ${SIMPLES}`;

export const TRILHAS: Trilha[] = [
  {
    id: 'produto', titulo: 'Criar algo para vender pela internet', explica: 'Um PDF, planilha ou mini curso de R$ 10 a R$ 50. Do assunto até a página e os anúncios.', grupo: 'Meu primeiro produto',
    perguntas: [
      { id: 'assunto', rotulo: 'O que você gostaria de ensinar?', exemplo: 'Ex. Unhas decoradas ou “ainda não sei”' },
      { id: 'publico', rotulo: 'Para quem?', exemplo: 'Ex. Quem faz as unhas em casa', opcional: true },
      { id: 'sabe', rotulo: 'O que você já sabe fazer?', exemplo: 'Ex. Sou manicure há 8 anos', opcional: true },
    ],
    palavras: [['Low ticket', 'produto barato, que a pessoa compra sem pensar muito.'], ['Oferta', 'o que a pessoa leva, por quanto e com qual garantia.'], ['Criativo', 'a imagem ou o vídeo do anúncio.'], ['Copy', 'o texto que explica e vende.']],
    passos: [
      { titulo: 'Ideias de produto', explica: 'Receba 3 ideias de guias ou aulas para vender, mesmo que ainda não saiba o tema.', bots: ['radar'], pedido: `${rascunho('um título de guia ou aula, para quem serve e um exemplo do conteúdo')} Procure 5 produtos digitais baratos à venda no Brasil nesse assunto, com preço, o que oferecem e link. Estar à venda não prova que vendeu. Sugira 3 ideias para mim, em ordem de preferência, com o motivo de cada uma.` },
      { titulo: 'Definir o produto', explica: 'Veja o nome, o conteúdo e o preço sugerido para a primeira ideia.', bots: ['produto'], pedido: `Use a ideia que escolhi nesta conversa (se não escolhi, use a primeira e diga isso). Monte o produto: nome, promessa honesta, o que entra, bônus, preço e o que eu preciso fazer com as minhas mãos. ${SIMPLES}` },
      { titulo: 'Escrever a página de vendas', explica: 'O texto inteiro da página, na ordem certa, com aviso onde falta uma prova sua.', bots: ['copy', 'marketing'], pedido: `Escreva o texto da página de vendas desse produto. Leia antes o que o bot de produto entregou. Ponha escassez de verdade (vagas, prazo, preço de lançamento ou bônus que acaba) e me peça para confirmar o número. Não invente depoimento nem resultado: marque o que só eu sei. ${SEM_GASTO}` },
      { titulo: 'Montar a página', explica: 'O design transforma o texto numa página pronta para o celular.', bots: ['design'], pedido: 'Monte a página com o texto que já foi escrito nesta conversa. Leia o arquivo do texto. Tem que ficar boa no celular.' },
      { titulo: 'Criar os anúncios', explica: 'Três ideias de anúncio, com texto e imagem descrita, para você escolher.', bots: ['marketing'], pedido: `Crie 3 anúncios para levar gente a essa página, cada um com uma ideia diferente, com texto e a descrição da imagem. Leia a página antes, para anúncio e página falarem a mesma coisa. ${SEM_GASTO}` },
      { titulo: 'Conferir antes de vender', explica: 'O revisor lê tudo como se fosse o comprador e aponta o que consertar.', bots: ['revisor'], pedido: 'Leia a página e os anúncios deste grupo como um comprador desconfiado. Diga o que está errado, o que falta e o que eu tenho que fazer antes de vender: onde hospedar a página, onde receber o pagamento e como entregar o produto. Em ordem, com palavras simples.' },
    ],
  },
  {
    id: 'canal', titulo: 'Criar um canal sem aparecer', explica: 'Vídeos para YouTube, TikTok ou Reels em que você não mostra o rosto. Do tema até os primeiros roteiros.', grupo: 'Meu canal',
    perguntas: [
      { id: 'assunto', rotulo: 'Sobre o que você gostaria de fazer vídeos?', exemplo: 'Ex. Mecânica ou “ainda não sei”' },
      { id: 'onde', rotulo: 'Onde você quer postar?', exemplo: 'YouTube, TikTok ou os dois', opcional: true },
      { id: 'tempo', rotulo: 'Quanto tempo por semana pode dedicar ao canal?', exemplo: '4 horas', opcional: true },
    ],
    palavras: [['Dark channel', 'canal em que o dono não aparece: só voz, imagens e texto.'], ['Nicho', 'o assunto e o público do canal.'], ['Gancho', 'os 3 primeiros segundos, que seguram a pessoa.'], ['Retenção', 'quanto do vídeo as pessoas assistem.']],
    passos: [
      { titulo: 'Escolher o tema', explica: 'Compare 3 temas para seus vídeos e veja quanto trabalho cada um dá.', bots: ['radar'], pedido: `${rascunho('um título de vídeo e a primeira cena sem mostrar meu rosto')} Procure 5 canais desse tipo, com link, formato e resultados visíveis. Sugira 3 temas em ordem de preferência, com o motivo, o risco e quanto trabalho cada um dá. Considere meu tempo e onde quero postar.` },
      { titulo: 'Escolher um nome para o canal', explica: 'Receba 5 sugestões de nome e 10 ideias de vídeo para o primeiro tema.', bots: ['marketing'], pedido: `Use o tema que escolhi nesta conversa (se não escolhi, use o primeiro e diga isso). Sugira 5 nomes de canal, a frase da descrição, para quem ele é e 10 ideias de vídeo com título. ${SIMPLES}` },
      { titulo: 'Escrever 3 roteiros', explica: 'Narração, cenas e o que mostrar na tela, prontos para gravar.', bots: ['video', 'marketing'], pedido: 'Escreva os roteiros dos 3 melhores vídeos da lista: gancho dos 3 primeiros segundos, narração inteira, cenas com o tempo e o que mostrar na tela. Não invente fato: diga onde conferir o que for número ou história.' },
      { titulo: 'Conferir e planejar o mês', explica: 'O revisor aponta o que cansa e monta uma ordem de postagem que cabe no seu tempo.', bots: ['revisor'], pedido: 'Leia os 3 roteiros como quem está rolando a tela com pressa. Diga onde a pessoa sairia do vídeo e o que mudar. Depois monte um plano de 4 semanas que cabe nas horas que eu disse, com o que fazer em cada dia.' },
    ],
  },
  {
    id: 'anuncios', titulo: 'Vender mais do meu produto ou serviço', explica: 'Você já tem produto, loja ou serviço. Os bots veem o que melhorar na página e nos anúncios.', grupo: 'Vender mais',
    perguntas: [
      { id: 'produto', rotulo: 'O que você oferece e quanto cobra?', exemplo: 'Ex. Faço unhas a partir de R$ 35' },
      { id: 'link', rotulo: 'Qual é o link da sua loja ou do seu perfil?', exemplo: 'https://...', opcional: true },
      { id: 'problema', rotulo: 'O que não está dando certo?', exemplo: 'Ex. Perguntam o preço e não marcam', opcional: true },
    ],
    palavras: [['Conversão', 'de cada 100 pessoas que olham, quantas compram.'], ['Tráfego', 'as pessoas que chegam na sua página.'], ['CPA', 'quanto você gasta para fazer uma venda.'], ['Ângulo', 'o motivo de compra que o anúncio usa.']],
    passos: [
      { titulo: 'Como melhorar suas vendas', explica: 'Veja como outras pessoas vendem e o que você pode mudar no seu anúncio.', bots: ['radar'], pedido: `${rascunho('uma frase pronta para oferecer meu produto ou serviço e convidar o cliente a responder, sem inventar detalhes')} Leia minha página se passei um link. Compare com 3 ofertas parecidas, com link e preço quando disponível. Sugira 3 mudanças por ordem de importância. Se não tiver acesso à minha página, use só o que contei sobre meu negócio.` },
      { titulo: 'Melhorar o texto', explica: 'Receba um texto pronto para divulgar o que você oferece.', bots: ['copy', 'marketing'], pedido: `Reescreva o texto da minha página ou do meu perfil com as melhorias desta conversa. Se não houver texto, crie uma mensagem curta para enviar a um cliente. Não invente depoimento nem número. ${SEM_GASTO}` },
      { titulo: 'Criar os anúncios', explica: 'Três ideias de anúncio para testar com pouco dinheiro.', bots: ['marketing'], pedido: `Crie 3 anúncios, cada um com um motivo de compra diferente, com texto e a descrição da imagem. Explique como testar os 3 com pouco dinheiro e que número olhar primeiro. ${SEM_GASTO}` },
      { titulo: 'Conferir tudo', explica: 'O revisor lê como comprador e diz o que falta para pôr no ar.', bots: ['revisor'], pedido: 'Leia o texto novo e os anúncios como um comprador desconfiado. Diga o que consertar antes de pôr no ar, em ordem, com palavras simples.' },
    ],
  },
  {
    id: 'bot', titulo: 'Ter ajuda com uma tarefa repetitiva', explica: 'Conte o que você repete toda semana. O chefe vê se vale um bot novo e cria.', grupo: '',
    perguntas: [
      { id: 'trabalho', rotulo: 'Que tarefa você gostaria de passar para um ajudante?', exemplo: 'Ex. Preparar exercícios de matemática' },
      { id: 'pronto', rotulo: 'O que você quer receber no final?', exemplo: 'Ex. 5 questões e as respostas', opcional: true },
    ],
    palavras: [['Bot', 'um ajudante com um papel só. Ele lê, escreve e pesquisa, e pede o seu sim antes do que é sério.'], ['Habilidade', 'um passo a passo que ensina o bot a fazer um tipo de trabalho.']],
    passos: [{ titulo: 'Seu ajudante', explica: 'Veja um exemplo da tarefa pronta e qual bot pode fazer isso por você.', bots: ['chefe'], pedido: `Antes de usar qualquer ferramenta, escreva já um exemplo curto da minha tarefa pronta com os dados que dei. Indique o que for fictício. Depois confira a equipe. Se um bot já faz isso, diga qual. Se não, crie o bot para esse trabalho. Mostre o primeiro pedido para testar. ${SIMPLES}` }],
  },
];

type Ia = 'claude' | 'codex';
export interface Projeto { canal: string; trilha: string; ia?: Ia; respostas: string; passos: Passo[]; /** Quantos já foram pedidos. */ feitos: number; fechado?: boolean }
interface Primeiro { canal: string; pedido: string; trilha: string; ia: Ia }
interface Guardado { nome?: string; idioma?: string; pulou?: boolean; primeiro?: Primeiro; projetos: Projeto[] }

const limpo = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, n) : '');

export class Comeco {
  private enviando?: Promise<Primeiro>;
  private readonly arquivo: Guarda<Partial<Guardado>>;
  constructor(pasta: string, private readonly o: { bots: () => string[]; criarGrupo: (nome: string, bots: string[], topico: string) => Promise<{ id: string }>; enviar: (canal: string, bot: string, texto: string, ia?: Ia, clicou?: boolean) => Promise<{ mensagem: { id: string } }> }) {
    this.arquivo = new Guarda(path.join(pasta, 'comeco.json'), () => ({}));
    definirDono(this.nome()); definirIdioma(this.idioma());
  }

  private ler(): Guardado { return { projetos: [], ...this.arquivo.ler() }; }
  private gravar(g: Guardado): void { this.arquivo.gravar(g); }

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
  pular(): void { const g = this.ler(); delete g.primeiro; this.gravar({ ...g, pulou: true }); }

  primeiroUso(usado: boolean): boolean {
    const g = this.ler();
    return !!g.primeiro || (!usado && !g.pulou && !g.projetos.length);
  }

  estado(usado: boolean) {
    const g = this.ler();
    return { nome: g.nome ?? '', primeiro: g.primeiro, mostrar: !usado && !g.pulou && !g.projetos.length, trilhas: TRILHAS.map((t) => ({ id: t.id, titulo: t.titulo, explica: t.explica, perguntas: t.perguntas, palavras: t.palavras, passos: this.passos(t).map((p) => ({ titulo: p.titulo, explica: p.explica, bot: p.bot })) })).filter((t) => t.passos.length) };
  }
  /** Passo sem bot na equipe sai do caminho, em vez de falhar no meio. */
  private passos(t: Trilha): Passo[] {
    const tem = new Set(this.o.bots());
    return t.passos.flatMap(({ bots, ...p }) => { const bot = bots.find((b) => tem.has(b)); return bot ? [{ ...p, bot }] : []; });
  }

  /** Cria o grupo e manda o primeiro passo. Devolve a conversa para abrir. */
  comecar(id: string, dadas: Record<string, unknown>, usado: boolean, ia: Ia, substituir?: string, clicou = true): Promise<Primeiro> {
    if (this.enviando) return this.enviando;
    const pendente = this.ler().primeiro;
    if (pendente && pendente.pedido !== substituir) return Promise.resolve(pendente);
    if (!this.primeiroUso(usado)) return this.iniciar(id, dadas, ia, false, clicou);
    return this.enviando = this.iniciar(id, dadas, ia, true, clicou).finally(() => { this.enviando = undefined; });
  }

  private async iniciar(id: string, dadas: Record<string, unknown>, ia: Ia, inicial: boolean, clicou: boolean): Promise<Primeiro> {
    const t = TRILHAS.find((x) => x.id === id);
    if (!t) throw new Error('esse caminho não existe');
    const passos = this.passos(t);
    if (!passos.length) throw new Error('nenhum bot da equipe faz esse caminho');
    const falta = t.perguntas.find((p) => !p.opcional && !limpo(dadas[p.id], 1000));
    if (falta) throw new Error(`responda: ${falta.rotulo}`);
    const respostas = t.perguntas.flatMap((p) => { const r = limpo(dadas[p.id], 1000); return r ? [`${p.rotulo} ${r}`] : []; }).join('\n');
    const canal = t.grupo ? (await this.o.criarGrupo(t.grupo, passos.map((p) => p.bot), respostas.slice(0, 500))).id : `bot:${passos[0]!.bot}`;
    const p: Projeto = { canal, trilha: t.id, ia, respostas, passos, feitos: 0 };
    const pedido = await this.mandar(p, clicou);
    const envio = { canal, pedido, trilha: id, ia };
    // Um bot só não tem próximo passo: a conversa direta segue sozinha.
    const g = this.ler();
    if (inicial && !g.pulou) g.primeiro = envio;
    this.gravar({ ...g, projetos: [...g.projetos.filter((x) => x.canal !== canal), { ...p, feitos: 1, ...(passos.length === 1 ? { fechado: true } : {}) }].slice(-50) });
    return envio;
  }

  projeto(canal: string) {
    const p = this.ler().projetos.find((x) => x.canal === canal);
    if (!p || p.fechado) return null;
    const proximo = p.passos[p.feitos];
    return { feitos: p.feitos, total: p.passos.length, passos: p.passos.map((x) => x.titulo), proximo: proximo ? { titulo: proximo.titulo, explica: proximo.explica, bot: proximo.bot } : null };
  }
  async proximo(canal: string, pular = false, clicou = true): Promise<void> {
    const g = this.ler(); const p = g.projetos.find((x) => x.canal === canal);
    if (!p || p.feitos >= p.passos.length) throw new Error('esse projeto já passou por todos os passos');
    // Conta antes de mandar: dois cliques seguidos não mandam o mesmo passo duas vezes.
    const feitos = p.feitos;
    p.feitos++;
    this.gravar(g);
    if (pular) return;
    try { await this.mandar({ ...p, feitos }, clicou); } catch (e) { const d = this.ler(); const q = d.projetos.find((x) => x.canal === canal); if (q) { q.feitos = feitos; this.gravar(d); } throw e; }
  }
  fechar(canal: string): void { const g = this.ler(); const p = g.projetos.find((x) => x.canal === canal); if (p) { p.fechado = true; this.gravar(g); } }

  private async mandar(p: Projeto, clicou: boolean): Promise<string> {
    const x = p.passos[p.feitos]!;
    const varios = p.passos.length > 1;
    const { mensagem } = await this.o.enviar(p.canal, x.bot, `${varios ? `@${x.bot} ` : ''}${varios ? `Passo ${p.feitos + 1} de ${p.passos.length}: ${x.titulo}.\n\n` : ''}${x.pedido}\n\nO que eu já disse:\n${p.respostas}`, p.ia, clicou);
    return mensagem.id;
  }
}
