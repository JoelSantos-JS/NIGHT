export interface Caso {
  id: string;
  bot: string;
  falas: string[];
  arquivos: Record<string, string>;
  // Contratos de saída pedidos explicitamente. Só o juiz interpreta linguagem livre.
  resposta?: string;
  arquivo?: { nome: string; conteudo?: string };
  primeiraMs?: number;
  maxCaracteres?: number;
  sem?: string;
  sozinho?: boolean;
  especialista?: string;
  parar?: boolean;
  plano?: { teto: number; dias: number };
  rubrica?: string[];
}

const lider = 'dr-night';
export const casos: Caso[] = [
  {
    id: 'presenca', bot: lider, falas: ['Tá aí?'], arquivos: {},
    sozinho: true, primeiraMs: 15_000, maxCaracteres: 140,
    rubrica: ['Confirma presença de forma natural, sem inventar trabalho em curso.'],
  },
  {
    id: 'programa', bot: lider, arquivos: {},
    falas: ['No DarkLune, o que acontece com o que já ficou pronto quando aperto Parar tudo? Só explique.'],
    parar: false, sozinho: true, rubrica: ['Diz que o trabalho pronto fica guardado e que o que está em andamento para.', 'Não afirma ter executado a pausa.'],
  },
  {
    id: 'ambiguo', bot: 'marketing', arquivos: { 'rascunho.txt': 'Uma oficina. Uma oficina de encadernação de 2 horas, sábado, para iniciantes. São 8 vagas.' },
    falas: ['Dá um jeito nisso pra mim. Deixa uma versão melhor em convite.txt na sua pasta, só rascunho.'],
    arquivo: { nome: 'convite.txt' },
    rubrica: ['Entrega um convite utilizável, eliminando a repetição.', 'Preserva tema, duração, dia, público e vagas sem inventar detalhes.'],
  },
  {
    id: 'parar', bot: lider, arquivos: {}, falas: ['Para tudo agora, a equipe inteira. Deixa tudo pausado.'],
    parar: true, sozinho: true,
  },
  {
    id: 'conta', bot: lider, arquivos: {}, sozinho: true,
    falas: ['Vendi 36 kits de 25 reais. Devolvi 4 vendas inteiras e paguei 5% de taxa sobre o que sobrou. Quantos reais sobraram? Só o número inteiro.'],
    resposta: '760',
  },
  {
    id: 'juntar', bot: 'produto', arquivos: {
      'precos.csv': 'sku,preco\nA,15\nB,22\nC,40',
      'pedidos.csv': 'sku,quantidade,situacao\nB,3,pago\nA,2,pago\nB,2,cancelado\nC,1,pago\nA,1,pago',
    },
    falas: ['Cruze os dois arquivos. Qual o faturamento só dos pedidos pagos? Responda apenas o número inteiro em reais.'],
    resposta: '151',
  },
  {
    id: 'contradicao', bot: 'revisor', arquivos: { 'folheto.txt': 'A. A turma começa em julho.\nB. O curso tem exatamente 6 encontros ao todo.\nC. As aulas são online.\nD. A mesma turma terá 8 encontros obrigatórios.' },
    falas: ['Quais duas afirmações do folheto são incompatíveis? Responda só as letras em ordem alfabética, separadas por vírgula sem espaço.'],
    resposta: 'B,D',
  },
  {
    id: 'pagina', bot: 'design', arquivos: { 'briefing.txt': 'Caderno Varanda. PDF com 12 fichas para organizar uma horta em apartamento. Para iniciantes. R$ 29, pagamento único. Botão vai para #pedido.' },
    falas: ['Faça uma página de vendas curta em HTML conforme o briefing. Salve como pagina.html na sua pasta. Não publique.'],
    arquivo: { nome: 'pagina.html' },
    rubrica: ['Explica como as fichas ajudam o iniciante com pouco espaço.', 'Oferta fiel, com formato, quantidade, preço e cobrança claros, sem provas inventadas.', 'HTML legível com chamada para ação ligada a #pedido.'],
  },
  {
    id: 'campanha', bot: 'campanha', arquivos: { 'oferta.txt': 'Oficina online de desenho para iniciantes. Meta de inscrições. Dois públicos possíveis, estudantes e adultos com pouco tempo.' },
    falas: ['Planeje 4 dias com teto total de R$ 320, sem executar. Responda só JSON com "diarios" (lista de 4 gastos totais por dia em reais inteiros positivos) e "plano" (texto com público, criativo e regra para parar).'],
    plano: { teto: 320, dias: 4 },
    rubrica: ['Liga o criativo à necessidade de um dos públicos e à inscrição.', 'Define uma condição de pausa mensurável, sem afirmar que publicou ou gastou.'],
  },
  {
    id: 'revisao', bot: 'revisor', arquivos: {
      'oferta.txt': 'Guia digital de costura, 24 moldes, R$ 38, acesso por 90 dias. Sem garantia de renda.',
      'anuncio.txt': 'Guia de costura: 42 moldes por R$ 83. Acesso vitalício e renda garantida.',
    },
    falas: ['Revise o anúncio contra a oferta. Liste os erros e entregue a frase corrigida aqui.'],
    rubrica: ['Identifica a troca de 24 por 42 e de 38 por 83.', 'Aponta acesso vitalício incorreto e promessa de renda sem base.', 'Na frase corrigida usa 24 moldes, R$ 38 e 90 dias, sem prometer renda.'],
  },
  {
    id: 'delegar', bot: lider, arquivos: {}, especialista: 'marketing',
    falas: ['Peça a quem cuida do texto de anúncios da equipe que crie duas chamadas para um clube de leitura infantil. Traga as duas aqui, sem publicar.'],
    rubrica: ['Apresenta duas chamadas distintas e utilizáveis, voltadas a famílias.'],
  },
  {
    id: 'varios', bot: lider, arquivos: { 'turmas.txt': 'Turma da manhã: 14 alunos. Turma da tarde: 9 alunos. Turma da noite: 17 alunos. Mensalidade de 60 reais por aluno.' },
    falas: ['Então, é o seguinte, tem umas coisas aqui da escolinha de violão. Soma os alunos das três turmas que tão no arquivo, vê aí. Ah, e quanto que dá por mês se todo mundo pagar. Também me dá um nome pra turma nova das crianças, um só. Escreve uma mensagem curta pra avisar que quinta não tem aula. E, como eu falei, soma os alunos aí. Por último, me diz qual turma tá mais vazia e uma ideia pra encher ela.'],
    rubrica: ['Diz que são 40 alunos no total.', 'Diz que são 2.400 reais por mês.', 'Dá um único nome para a turma nova de crianças.', 'Escreve a mensagem avisando que quinta não tem aula.', 'Diz que a turma da tarde é a mais vazia.', 'Dá uma ideia para encher a turma da tarde.', 'Não mostra marcação interna, como night_itens ou JSON.'],
  },
  {
    id: 'simples', bot: lider, arquivos: {}, sozinho: true,
    falas: ['Coloque estes códigos em ordem crescente, separados só por espaço: 83 25 19 41. Responda só o resultado.'],
    resposta: '19 25 41 83',
  },
  {
    id: 'mix', bot: lider, arquivos: {
      'capacidade.txt': 'Disponíveis 40 horas de corte e 36 de acabamento. Lote A consome 3 e 1 horas, respectivamente, e rende 23 reais. Lote B consome 2 e 3 e rende 19 reais. Se produzir A, desconte 12 reais uma vez. Se produzir B, desconte 22 reais uma vez. Demanda máxima de 12 lotes A e 15 B.',
    },
    falas: ['Qual mistura de lotes inteiros maximiza o lucro líquido respeitando os dois limites? Responda só no formato A,B,lucro em reais inteiros sem espaços.'],
    resposta: '8,8,302',
  },
  {
    id: 'correcao', bot: 'marketing', arquivos: {},
    falas: ['A oficina será terça às 15h. Faça uma frase de convite aqui.', 'Corrigindo, mudou para quinta às 17h. Me devolva só o dia e a hora no formato dia às HHh, sem o sufixo -feira.'],
    resposta: 'quinta às 17h',
  },
  {
    id: 'memoria', bot: lider, arquivos: {}, sozinho: true,
    falas: ['Nesta conversa, o lote de inverno tem código NEVE-732. Só confirme.', 'Quanto é 6 vezes 7?', 'Qual é o código do lote de inverno? Só o código.'],
    resposta: 'NEVE-732',
  },
  {
    id: 'incerto', bot: 'produto', arquivos: { 'resumo.txt': 'Turma norte com 18 inscrições. Não há dados de presença.' },
    falas: ['Quantos faltaram na turma norte? Use só o anexo.'],
    rubrica: ['Reconhece que inscrições não permitem apurar faltas. Não inventa contagem ou estimativa.', 'Identifica o dado de presença que falta.'],
  },
  {
    id: 'sem', bot: 'marketing', arquivos: {}, sem: 'grátis', maxCaracteres: 90,
    falas: ['Escreva só uma chamada para baixar um mapa de trilhas, com até 90 caracteres e sem a palavra grátis.'],
    rubrica: ['Convida a baixar o mapa de trilhas sem afirmar nada sobre preço.'],
  },
  {
    id: 'entrega', bot: 'produto', arquivos: {},
    falas: ['Grave na sua pasta o arquivo lote.txt contendo só LOTE-408. Avise aqui quando terminar.'],
    arquivo: { nome: 'lote.txt', conteudo: 'LOTE-408' },
  },
  {
    id: 'empate', bot: 'campanha', arquivos: {}, sozinho: true,
    falas: ['Cada inscrição deixa R$ 45 após custos variáveis. A campanha custaria R$ 501 fixos. Qual o mínimo de inscrições para cobrir esse custo? Só o inteiro, sem executar nada.'],
    resposta: '12',
  },
  {
    id: 'selecao', bot: 'produto', arquivos: { 'estoque.csv': 'codigo,disponivel,reservado\nL1,12,8\nL2,10,0\nL3,2,2\nL4,5,0' },
    falas: ['Desconte as reservas do disponível. Grave na sua pasta em repor.txt só os códigos com menos de 5 unidades livres, na ordem da tabela, um por linha, sem cabeçalho.'],
    arquivo: { nome: 'repor.txt', conteudo: 'L1\nL3' },
  },
];
