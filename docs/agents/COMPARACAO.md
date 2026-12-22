# Night × OpenBot, agentes.chat e DougBot

Lido nos repositórios deles em 22/12/2026. Só ideias: nenhum código deles entra aqui.

| Comparado com | 22/12 cedo | Hoje |
| --- | --- | --- |
| OpenBot | 38% | 38% |
| agentes.chat | 40% | 40% |
| DougBot | 42% | 42% |
| Os três juntos | 41% | 41% |

Como a conta é feita: cada recurso tem um peso (3 = usa todo dia, 2 = importante, 1 = extra) e uma nota do Night
(1 = funciona e foi testado; 0,5 = pela metade, ou escrito e ainda não provado no uso real; 0 = não tem). Para cada
concorrente entram só os recursos que ele tem. Para refazer: `node scripts/comparar.mjs`.

| Área | Recurso | Peso | OpenBot | agentes.chat | DougBot | Night | Como está |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Conversa | Conversa própria com cada bot, com histórico que não some | 3 | sim | sim | sim | 0,5 | pelo chat do NIGHT; o histórico por bot se perdia ao fechar |
| Conversa | Grupos com vários bots juntos | 3 | sim | sim | sim | 0 |  |
| Conversa | Ver o bot trabalhando na hora (o que faz, texto saindo) | 3 | sim | sim | sim | 0,5 | estado só por comando |
| Conversa | Mandar arquivo e imagem na conversa | 3 | sim | sim | sim | 0 |  |
| Conversa | Fios e responder a uma mensagem | 2 | sim | sim | sim | 0 |  |
| Conversa | Fila enquanto o bot trabalha, mudar e parar no meio | 2 | sim | sim | sim | 0,5 | muda e para; fila não tem |
| Conversa | Escolher sozinho quem responde, e chamar com @ | 2 |  | sim | sim | 0,5 | só pelo texto |
| Conversa | Procurar em tudo | 2 | sim | sim | sim | 0 |  |
| Conversa | Voz: falar com o bot | 2 | sim |  | sim | 1 | testado com o Codex real |
| Conversa | Texto formatado, código com copiar, reações | 1 | sim | sim | sim | 0 |  |
| Bots | Página do bot: ver e mudar nome, instruções, motor e modelo | 3 | sim | sim | sim | 0 |  |
| Bots | Criar bot descrevendo o que ele faz | 3 | sim | sim | sim | 1 | testado |
| Bots | Um bot pede trabalho a outro | 3 | sim | sim | sim | 1 | testado |
| Bots | Memória por bot que aprende e dá para editar | 3 | sim | sim | sim | 0,5 | só as regras do dono |
| Bots | Instalar habilidade por zip, link do GitHub ou editor | 3 | sim | sim | sim | 0,5 | só copiando a pasta |
| Bots | Limite de gasto por bot | 2 |  | sim | sim | 0,5 | só o teto do dia das rotinas |
| Bots | Aprender com o erro e propor conserto | 2 |  | sim | sim | 1 | Dr. Night, testado |
| Bots | Provar o que fez e ser conferido antes de dizer pronto | 2 |  |  | sim | 1 | testado |
| Bots | Parar sozinho quando anda em círculo | 2 |  |  | sim | 1 | testado |
| Bots | Time pronto ao instalar | 1 | sim |  | sim | 1 | 11 bots |
| Bots | Trazer bots de outros programas | 1 | sim | sim | sim | 0 |  |
| Trabalho | Início: o que espera por você e quem trabalha agora | 3 |  | sim | sim | 0,5 | tela de decisões |
| Trabalho | Aprovações em cartão, com botão | 3 |  | sim | sim | 1 | testado |
| Trabalho | Quadro de tarefas para criar, mover e dar a um bot | 3 |  | sim | sim | 0,5 | só leitura |
| Trabalho | Rotinas por horário: criar, ligar, rodar já e ver histórico | 3 | sim | sim | sim | 0,5 | só liga e pausa |
| Trabalho | Rotina que começa por evento ou webhook | 2 | sim | sim | sim | 0 |  |
| Trabalho | Avisos numa caixa só e notificação no aparelho | 3 | sim | sim | sim | 0 |  |
| Trabalho | Arquivos dos bots: ver, abrir, baixar, versões | 3 | sim | sim | sim | 0 |  |
| Trabalho | Documentos próprios (wiki) que os bots leem | 2 |  | sim | sim | 0 |  |
| Trabalho | Exportar documento em Word e PDF | 1 |  | sim | sim | 0 |  |
| Trabalho | Revisar peça com nota no ponto da imagem ou no segundo do vídeo | 2 |  |  | sim | 0 |  |
| Trabalho | Link para o cliente aprovar sem conta | 1 |  |  | sim | 0 |  |
| Trabalho | Painel de gasto por bot e por dia | 2 | sim | sim | sim | 0,5 | só por pergunta |
| Trabalho | Tarefa de código em pasta separada, com revisão | 2 | sim | sim | sim | 1 | testado |
| Ferramentas | Claude Code e Codex pela assinatura | 3 | sim | sim | sim | 1 | testado |
| Ferramentas | Conectar ferramentas (MCP), cada bot com o seu acesso | 3 | sim | sim | sim | 0 |  |
| Ferramentas | Conectar apps com um clique (Notion, GitHub, Gmail...) | 2 | sim | sim | sim | 0 |  |
| Ferramentas | Navegador do bot, ver ao vivo e assumir | 3 | sim | sim | sim | 0 |  |
| Ferramentas | Rodar comandos e código num computador | 3 | sim | sim | sim | 0,5 | só python e node na pasta dele |
| Ferramentas | Outras IAs (Gemini, Grok, OpenRouter, endereço próprio) | 2 | sim | sim | sim | 0 |  |
| Ferramentas | IA de reserva quando uma chega no limite | 2 |  |  | sim | 0 |  |
| Ferramentas | Bot pesquisa na internet | 2 | sim | sim | sim | 0,5 | só o NIGHT pesquisa |
| Ferramentas | MCP do próprio programa, para outros usarem | 1 | sim | sim | sim | 1 | testado |
| Ferramentas | Falar por Telegram, WhatsApp, Slack ou Discord | 2 | sim |  | sim | 0 |  |
| Ferramentas | Caixa de e-mail do bot | 1 | sim | sim |  | 0 |  |
| Ferramentas | Perguntar sobre a tela e usar o computador | 1 | sim |  |  | 0 |  |
| App | App de Windows com instalador e preparo | 3 | sim | sim | sim | 1 | instalado e aberto num Windows |
| App | App de Mac e Linux | 1 | sim | sim | sim | 0,5 | Linux abre; Mac nunca testado |
| App | Usar pelo celular | 3 | sim | sim | sim | 0,5 | a página abre; sem app nem aviso |
| App | Rodar no próprio servidor com um comando | 2 | sim | sim | sim | 0,5 | Docker escrito e não testado |
| App | Atualizar sozinho | 2 | sim | sim | sim | 0,5 | pronto, sem lugar para publicar |
| App | Entrar com senha; time com mais pessoas | 2 | sim | sim | sim | 0,5 | só o dono |
| App | Guardar cópia e exportar os dados | 1 | sim | sim | sim | 0 |  |
| App | Senhas guardadas para os bots | 1 |  |  | sim | 0 |  |
| App | Tema claro e escuro | 1 | sim | sim | sim | 0,5 | só escuro |
| App | Atalhos e busca rápida pelo teclado | 1 | sim | sim | sim | 0 |  |
| App | Vários idiomas | 1 | sim | sim | sim | 0 |  |
