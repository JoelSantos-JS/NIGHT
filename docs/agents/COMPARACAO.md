# DarkLune × Grok Bot, OpenBot, agentes.chat e DougBot

OpenBot, agentes.chat e DougBot: lidos nos repositórios. Grok Bot: só a documentação e o perfil oficial, não visto funcionando; vazio = não apareceu lá.
Só ideias: nenhum código deles entra aqui. Para refazer: `node scripts/comparar.mjs`.

| Parte | Nota |
| --- | --- |
| Comportamento | 83% |
| Recursos | 86% |
| **Geral** | **84%** |

| Só os recursos que cada um tem | Nota do DarkLune |
| --- | --- |
| Grok Bot | 87% |
| OpenBot | 85% |
| agentes.chat | 90% |
| DougBot | 88% |

A prova só vale 1 quando quem respondeu não podia saber a resposta esperada nem fez dois papéis.
Nota geral = média das duas partes. 1 = visto funcionando, 0,5 = pela metade ou só simulado, 0 = não tem.

## Caminho até 97%

| O que falta | Itens | Pontos na nota geral |
| --- | --- | --- |
| Comportamento visto, mas com prova fraca: refazer com o Claude limpo | 3 | 3,5 |
| Comportamento pronto, falta provar com o Claude | 1 | 0,8 |
| Comportamento a construir | 0 | 0,0 |
| Comportamento que só prova com o login do Codex no PC | 5 | 4,2 |
| Voz: falar com o bot | 1 | 0,4 |
| Avisos numa caixa só e notificação no aparelho | 1 | 0,6 |
| Link para o cliente aprovar sem conta | 1 | 0,2 |
| Claude Code e Codex pela assinatura | 1 | 0,6 |
| Conectar apps com um clique (Notion, GitHub, Gmail...) | 1 | 0,4 |
| Outras IAs (Gemini, Grok, OpenRouter, endereço próprio) | 1 | 0,4 |
| IA de reserva quando uma chega no limite | 1 | 0,4 |
| Bot pesquisa na internet | 1 | 0,4 |
| Falar por Telegram, WhatsApp, Slack ou Discord | 1 | 0,8 |
| Caixa de e-mail do bot | 1 | 0,2 |
| Perguntar sobre a tela e usar o computador | 1 | 0,2 |
| App de Mac e Linux | 1 | 0,2 |
| Usar pelo celular | 1 | 0,6 |
| Rodar no próprio servidor com um comando | 1 | 0,4 |
| Atualizar sozinho | 1 | 0,4 |
| Ensinar uma tarefa mostrando na tela | 1 | 0,2 |
| Entrar numa reunião (Meet) e anotar | 1 | 0,2 |
| Ligar para um telefone | 1 | 0,4 |
| Criar e publicar um app com endereço próprio | 1 | 0,2 |
| Aprovar uma vez e valer para o pedido inteiro | 1 | 0,4 |

## Comportamento

| Situação | Peso | Grok Bot | DarkLune | Estado | Como está |
| --- | --- | --- | --- | --- | --- |
| Pega qualquer pedido, mesmo fora das habilidades, e decide sozinho | 3 | sim | 0,5 | refazer | fez dois jogos, oferta e narração com um pedido só, mas o ajudante que respondeu via as notas do projeto; refazer com o Claude limpo |
| Divide um trabalho grande entre os bots, em paralelo, e junta | 3 | sim | 1 | provado | jogo Ouvi Dizer: 4 bots, 20 minutos |
| Mostra algo cedo e dá notícia no meio | 3 | sim | 0,5 | refazer | jogável em 5 minutos e 3 avisos, mas o ajudante via a nota de que o dono quer avisos; refazer com o Claude limpo |
| Ouve no meio do trabalho, muda o rumo e para na hora | 3 | sim | 1 | provado | testado na conversa |
| Segue a mesma conversa e lembra do que foi dito | 3 | sim | 1 | provado | testado com o programa do Claude |
| Não para quando já sabe o próximo passo | 3 | sim | 1 | provado | com o Claude: seguiu até o fim; e o trabalho cortado pelo fechamento continuou sozinho ao abrir |
| Pede o sim só para gastar, publicar, mandar para fora, apagar e instalar | 3 | sim | 1 | provado | testado |
| Aprende com a correção e não repete o erro | 3 | sim | 1 | provado | refeito com outro ajudante, que não viu a correção acontecer: o limite de 8 palavras valeu no trabalho novo |
| O principal melhora os bots e as habilidades sozinho | 3 | sim | 0,5 | refazer | estudou um pacote do GitHub sozinho, ouviu o time, mudou 4 habilidades e testou; mas um ajudante só fez os quatro bots e via as notas do projeto; refazer com o Claude limpo |
| Procura trabalho sem ninguém pedir e oferece pronto (ronda) | 3 | sim | 1 | provado | com o Claude: a ronda achou um pedido que falhou e terminou sozinha |
| Conversa por voz com um bot | 3 | sim | 0,5 | login | só com voz simulada |
| Ligação com vários bots; ele sai, eles resolvem e vão trabalhar | 2 |  | 0,5 | login | trabalho depois da ligação provado; as vozes, só simuladas |
| Cada bot com uma voz diferente, e o gênero segue a voz | 2 | sim | 0,5 | login | vozes diferentes e gênero provados por escrito; falta ouvir com o login do ChatGPT |
| Escolhe sozinho a IA de cada trabalho | 2 |  | 0,5 | login | escolhe certo; o Codex só foi testado simulado |
| Entrevista um bot e troca o cargo de quem não passa | 2 | sim | 1 | provado | Design reprovado, vaga para o Marketing |
| Cria o bot certo sozinho, de um material ou de uma necessidade | 2 | sim | 1 | provado | bot de copy pelas 5 imagens; Fases e Testador no jogo |
| Reunião só quando há o que decidir | 2 |  | 1 | provado | sem assunto, ninguém gastou nada |
| Destrava quem travou e decide quando dois discordam | 2 | sim | 1 | provado | com um ajudante para cada bot: Produto e Marketing discordaram em três pontos da oferta de férias e ele decidiu cada um, com o motivo; o pedido travado ele terminou |
| Em grupo, responde só quem tem a ver | 2 | sim | 1 | provado | com o Claude: num grupo de 4, sem chamar ninguém, só o Design respondeu sobre o botão |
| Consulta arquivos, conversas e trabalhos antigos e diz de onde tirou | 2 | sim | 1 | provado | com o Claude: achou trabalho antigo com a fonte |
| A memória se arruma sozinha e não perde a preferência dele | 2 | sim | 1 | provado | junta repetidas e guarda o que tirou, com volta; testado no programa |
| Só acorda quando algo mudou, sem gastar à toa | 2 | sim | 1 | provado | olhou uma API de verdade sem gastar e só acordou com a mudança |
| Percebe um hábito e sugere a rotina | 2 | sim | 0,5 | simulado | sugere pelo que ele repete; falta ver com dias de uso de verdade |
| Confere se a ação aconteceu de verdade no destino | 2 | sim | 1 | provado | com o Claude: a agenda respondeu ok, ele olhou, viu a hora errada e corrigiu |
| Melhora o próprio código, com teste e volta | 2 |  | 1 | provado | com o Claude: achou dois erros nele mesmo, consertou numa cópia, testou, e entrou com o sim |
| Busca ideias no X sozinho | 2 | sim | 0,5 | login | criou o Olheiro e trouxe ideias com link pela busca; ler o feed depende do login do X |
| Fala como colega, sem jargão | 2 | sim | 1 | provado | visto nas conversas com o Claude |

## Recursos

| Área | Recurso | Peso | Grok Bot | OpenBot | agentes.chat | DougBot | DarkLune | Como está |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Conversa | Conversa própria com cada bot, com histórico que não some | 3 | sim | sim | sim | sim | 1 | testado: histórico no banco, volta depois de fechar |
| Conversa | Grupos com vários bots juntos | 3 | sim | sim | sim | sim | 1 | testado |
| Conversa | Ver o bot trabalhando na hora (o que faz, texto saindo) | 3 | sim | sim | sim | sim | 1 | testado: passo, tempo e texto na hora |
| Conversa | Mandar arquivo e imagem na conversa | 3 | sim | sim | sim | sim | 1 | testado |
| Conversa | Fios e responder a uma mensagem | 2 |  | sim | sim | sim | 1 | testado |
| Conversa | Fila enquanto o bot trabalha, mudar e parar no meio | 2 | sim | sim | sim | sim | 1 | testado |
| Conversa | Escolher sozinho quem responde, e chamar com @ | 2 | sim |  | sim | sim | 1 | @, fio e papel testados; com o Claude, num grupo de 4 só o Design respondeu |
| Conversa | Procurar em tudo | 2 |  | sim | sim | sim | 1 | testado |
| Conversa | Voz: falar com o bot | 2 | sim | sim |  | sim | 0,5 | as vozes foram conferidas no programa Codex; falta falar com o login de verdade |
| Conversa | Texto formatado, código com copiar, reações | 1 |  | sim | sim | sim | 1 | testado |
| Bots | Página do bot: ver e mudar nome, instruções, motor e modelo | 3 | sim | sim | sim | sim | 1 | testado, com versões |
| Bots | Criar bot descrevendo o que ele faz | 3 | sim | sim | sim | sim | 1 | testado: o chefe criou skill e bot a partir de 5 imagens, com um Claude ligado por ponte |
| Bots | Um bot pede trabalho a outro | 3 | sim | sim | sim | sim | 1 | testado |
| Bots | Memória por bot que aprende e dá para editar | 3 | sim | sim | sim | sim | 1 | testado; com o Claude, o que foi guardado valeu no trabalho seguinte |
| Bots | Instalar habilidade por zip, link do GitHub ou editor | 3 | sim | sim | sim | sim | 1 | testado |
| Bots | Limite de gasto por bot | 2 |  |  | sim | sim | 1 | testado |
| Bots | Aprender com o erro e propor conserto | 2 | sim |  | sim | sim | 1 | com o Claude: a correção vale nos trabalhos seguintes, e ele achou e consertou dois erros no próprio programa |
| Bots | Provar o que fez e ser conferido antes de dizer pronto | 2 |  |  |  | sim | 1 | testado |
| Bots | Parar sozinho quando anda em círculo | 2 |  |  |  | sim | 1 | testado |
| Bots | Time pronto ao instalar | 1 | sim | sim |  | sim | 1 | 11 bots |
| Bots | Trazer bots de outros programas | 1 | sim | sim | sim | sim | 1 | testado: BOT.md, agente em Markdown e zip |
| Trabalho | Início: o que espera por você e quem trabalha agora | 3 | sim |  | sim | sim | 1 | testado |
| Trabalho | Aprovações em cartão, com botão | 3 | sim |  | sim | sim | 1 | testado |
| Trabalho | Quadro de tarefas para criar, mover e dar a um bot | 3 |  |  | sim | sim | 1 | testado |
| Trabalho | Rotinas por horário: criar, ligar, rodar já e ver histórico | 3 | sim | sim | sim | sim | 1 | testado |
| Trabalho | Rotina que começa por evento ou webhook | 2 | sim | sim | sim | sim | 1 | testado: endereço com segredo e depois de outro bot |
| Trabalho | Avisos numa caixa só e notificação no aparelho | 3 | sim | sim | sim | sim | 0,5 | a caixa de avisos funciona; a notificação nunca foi vista num celular de verdade |
| Trabalho | Arquivos dos bots: ver, abrir, baixar, versões | 3 | sim | sim | sim | sim | 1 | testado |
| Trabalho | Documentos próprios (wiki) que os bots leem | 2 |  |  | sim | sim | 1 | testado |
| Trabalho | Exportar documento em Word e PDF | 1 |  |  | sim | sim | 1 | testado |
| Trabalho | Revisar peça com nota no ponto da imagem ou no segundo do vídeo | 2 |  |  |  | sim | 1 | testado |
| Trabalho | Link para o cliente aprovar sem conta | 1 |  |  |  | sim | 0,5 | abre e aprova nesta máquina; de fora só com o DarkLune num servidor |
| Trabalho | Painel de gasto por bot e por dia | 2 | sim | sim | sim | sim | 1 | testado |
| Trabalho | Tarefa de código em pasta separada, com revisão | 2 |  | sim | sim | sim | 1 | testado |
| Ferramentas | Claude Code e Codex pela assinatura | 3 |  | sim | sim | sim | 0,5 | os dois programas rodam pelo Night; falta entrar com a conta de verdade |
| Ferramentas | Conectar ferramentas (MCP), cada bot com o seu acesso | 3 | sim | sim | sim | sim | 1 | testado com um app de agenda de verdade, com o Claude |
| Ferramentas | Conectar apps com um clique (Notion, GitHub, Gmail...) | 2 | sim | sim | sim | sim | 0,5 | o login passou com um serviço de teste; falta uma conta de verdade |
| Ferramentas | Navegador do bot, ver ao vivo e assumir | 3 | sim | sim | sim | sim | 1 | testado num Chromium de verdade |
| Ferramentas | Rodar comandos e código num computador | 3 | sim | sim | sim | sim | 1 | testado: qualquer comando, com o seu sim, vendo o texto exato |
| Ferramentas | Outras IAs (Gemini, Grok, OpenRouter, endereço próprio) | 2 |  | sim | sim | sim | 0,5 | o programa Claude Code falou com outro endereço, só com respostas simuladas; falta uma chave de verdade |
| Ferramentas | IA de reserva quando uma chega no limite | 2 |  |  |  | sim | 0,5 | a troca funciona com um limite simulado; falta ver com um limite de verdade |
| Ferramentas | Bot pesquisa na internet | 2 | sim | sim | sim | sim | 0,5 | testado com um Claude ligado por ponte, 5 preços conferidos; falta com o login de verdade |
| Ferramentas | MCP do próprio programa, para outros usarem | 1 |  | sim | sim | sim | 1 | testado |
| Ferramentas | Falar por Telegram, WhatsApp, Slack ou Discord | 2 | sim | sim |  | sim | 0 |  |
| Ferramentas | Caixa de e-mail do bot | 1 | sim | sim | sim |  | 0,5 | lê, responde e envia com o seu sim, testado com um servidor de e-mail de mentira; falta uma caixa de verdade |
| Ferramentas | Perguntar sobre a tela e usar o computador | 1 | sim | sim | sim | sim | 0,5 | com o Claude: viu a tela, escreveu e salvou num bloco de notas de verdade, no Linux, só depois do sim; no Windows o código compila, mas nunca rodou num PC |
| App | App de Windows com instalador e preparo | 3 |  | sim | sim | sim | 1 | instalado e aberto num Windows |
| App | App de Mac e Linux | 1 |  | sim | sim | sim | 0,5 | Linux abre; Mac nunca testado |
| App | Usar pelo celular | 3 | sim | sim | sim | sim | 0,5 | pelo Tailscale, com senha e código para a câmera: testado aqui, falta num celular de verdade |
| App | Rodar no próprio servidor com um comando | 2 |  | sim | sim | sim | 0,5 | Docker escrito e não testado |
| App | Atualizar sozinho | 2 |  | sim | sim | sim | 0,5 | pronto, sem lugar para publicar |
| App | Entrar com senha; time com mais pessoas | 2 | sim | sim | sim | sim | 1 | testado na tela com duas pessoas, cada uma com a sua senha: a convidada só vê os grupos dela |
| App | Guardar cópia e exportar os dados | 1 |  | sim | sim | sim | 1 | testado |
| App | Senhas guardadas para os bots | 1 | sim |  |  | sim | 1 | testado: o bot não vê o valor |
| App | Tema claro e escuro | 1 |  | sim | sim | sim | 1 | testado |
| App | Atalhos e busca rápida pelo teclado | 1 |  | sim | sim | sim | 1 | testado |
| App | Vários idiomas | 1 |  | sim | sim | sim | 1 | testado: português e inglês |
| Trabalho | Vigiar uma página ou app e só acordar o bot quando mudou | 2 | sim | sim |  |  | 1 | olhou uma API de verdade, sem gastar, e só acordou o bot com a mudança |
| Trabalho | Relatório ou painel que o bot mantém no mesmo endereço | 2 | sim |  |  |  | 1 | com o Claude: painel de versões do npm com dado de verdade; busca de novo no horário, no mesmo endereço, sem gastar |
| Trabalho | Ensinar uma tarefa mostrando na tela | 1 | sim |  |  |  | 0,5 | com o Claude, num site de verdade: aprendeu olhando e fez sozinho com outro dado; só em site, ainda não em programa do computador |
| Ferramentas | Entrar numa reunião (Meet) e anotar | 1 | sim | sim |  |  | 0,5 | entra, liga a legenda, anota e entrega a ata numa reunião de mentira; o Meet de verdade ainda não |
| Ferramentas | Ligar para um telefone | 1 | sim |  |  |  | 0 | não tem |
| Ferramentas | Criar e publicar um app com endereço próprio | 1 | sim |  |  |  | 0,5 | abre no computador num endereço próprio, visto; na internet, pela conta da pessoa na Netlify, só testado com um serviço de mentira |
| Trabalho | Aprovar uma vez e valer para o pedido inteiro | 2 |  | sim |  |  | 0,5 | vale por ferramenta até o fim da resposta, não para tudo de uma vez |
| Ferramentas | O navegador do bot relê só o que mudou na página | 1 |  | sim |  |  | 1 | medido num site de verdade |
| Trabalho | Lembrar sozinho antes de um prazo citado na conversa | 1 |  | sim |  |  | 1 | com o Claude: ouviu a data na conversa, marcou sozinho para conferir dois dias antes e viu o que faltava |
