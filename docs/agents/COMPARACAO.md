# Night × OpenBot, agentes.chat e DougBot

Lido nos repositórios deles em 22/12/2026. Só ideias: nenhum código deles entra aqui.

| Comparado com | 22/12 cedo | Hoje |
| --- | --- | --- |
| OpenBot | 38% | 84% |
| agentes.chat | 40% | 89% |
| DougBot | 42% | 89% |
| Os três juntos | 41% | 87% |

Como a conta é feita: cada recurso tem um peso (3 = usa todo dia, 2 = importante, 1 = extra) e uma nota do Night
(1 = funciona e foi testado; 0,5 = pela metade, ou escrito e ainda não provado no uso real; 0 = não tem). Para cada
concorrente entram só os recursos que ele tem. Para refazer: `node scripts/comparar.mjs`.

| Área | Recurso | Peso | OpenBot | agentes.chat | DougBot | Night | Como está |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Conversa | Conversa própria com cada bot, com histórico que não some | 3 | sim | sim | sim | 1 | testado: histórico no banco, volta depois de fechar |
| Conversa | Grupos com vários bots juntos | 3 | sim | sim | sim | 1 | testado |
| Conversa | Ver o bot trabalhando na hora (o que faz, texto saindo) | 3 | sim | sim | sim | 1 | testado: passo, tempo e texto na hora |
| Conversa | Mandar arquivo e imagem na conversa | 3 | sim | sim | sim | 1 | testado |
| Conversa | Fios e responder a uma mensagem | 2 | sim | sim | sim | 1 | testado |
| Conversa | Fila enquanto o bot trabalha, mudar e parar no meio | 2 | sim | sim | sim | 1 | testado |
| Conversa | Escolher sozinho quem responde, e chamar com @ | 2 |  | sim | sim | 1 | testado: @, fio e papel do bot; a escolha por modelo só com resposta simulada |
| Conversa | Procurar em tudo | 2 | sim | sim | sim | 1 | testado |
| Conversa | Voz: falar com o bot | 2 | sim |  | sim | 0,5 | as vozes foram conferidas no programa Codex; falta falar com o login de verdade |
| Conversa | Texto formatado, código com copiar, reações | 1 | sim | sim | sim | 1 | testado |
| Bots | Página do bot: ver e mudar nome, instruções, motor e modelo | 3 | sim | sim | sim | 1 | testado, com versões |
| Bots | Criar bot descrevendo o que ele faz | 3 | sim | sim | sim | 1 | testado: o chefe criou skill e bot a partir de 5 imagens, com um Claude ligado por ponte |
| Bots | Um bot pede trabalho a outro | 3 | sim | sim | sim | 1 | testado |
| Bots | Memória por bot que aprende e dá para editar | 3 | sim | sim | sim | 1 | testado; os programas Claude Code e Codex usaram a ferramenta, com respostas simuladas |
| Bots | Instalar habilidade por zip, link do GitHub ou editor | 3 | sim | sim | sim | 1 | testado |
| Bots | Limite de gasto por bot | 2 |  | sim | sim | 1 | testado |
| Bots | Aprender com o erro e propor conserto | 2 |  | sim | sim | 0,5 | Dr. Night testado com respostas simuladas; falta ver um conserto com o login de verdade |
| Bots | Provar o que fez e ser conferido antes de dizer pronto | 2 |  |  | sim | 1 | testado |
| Bots | Parar sozinho quando anda em círculo | 2 |  |  | sim | 1 | testado |
| Bots | Time pronto ao instalar | 1 | sim |  | sim | 1 | 11 bots |
| Bots | Trazer bots de outros programas | 1 | sim | sim | sim | 1 | testado: BOT.md, agente em Markdown e zip |
| Trabalho | Início: o que espera por você e quem trabalha agora | 3 |  | sim | sim | 1 | testado |
| Trabalho | Aprovações em cartão, com botão | 3 |  | sim | sim | 1 | testado |
| Trabalho | Quadro de tarefas para criar, mover e dar a um bot | 3 |  | sim | sim | 1 | testado |
| Trabalho | Rotinas por horário: criar, ligar, rodar já e ver histórico | 3 | sim | sim | sim | 1 | testado |
| Trabalho | Rotina que começa por evento ou webhook | 2 | sim | sim | sim | 1 | testado: endereço com segredo e depois de outro bot |
| Trabalho | Avisos numa caixa só e notificação no aparelho | 3 | sim | sim | sim | 1 | testado; cifra conferida com o exemplo do padrão; falta ver num celular de verdade |
| Trabalho | Arquivos dos bots: ver, abrir, baixar, versões | 3 | sim | sim | sim | 1 | testado |
| Trabalho | Documentos próprios (wiki) que os bots leem | 2 |  | sim | sim | 1 | testado |
| Trabalho | Exportar documento em Word e PDF | 1 |  | sim | sim | 1 | testado |
| Trabalho | Revisar peça com nota no ponto da imagem ou no segundo do vídeo | 2 |  |  | sim | 1 | testado |
| Trabalho | Link para o cliente aprovar sem conta | 1 |  |  | sim | 1 | testado; o cliente só abre com o Night num servidor |
| Trabalho | Painel de gasto por bot e por dia | 2 | sim | sim | sim | 1 | testado |
| Trabalho | Tarefa de código em pasta separada, com revisão | 2 | sim | sim | sim | 1 | testado |
| Ferramentas | Claude Code e Codex pela assinatura | 3 | sim | sim | sim | 0,5 | os dois programas rodam pelo Night; falta entrar com a conta de verdade |
| Ferramentas | Conectar ferramentas (MCP), cada bot com o seu acesso | 3 | sim | sim | sim | 1 | testado; os programas Claude Code e Codex usaram a porta, com respostas simuladas |
| Ferramentas | Conectar apps com um clique (Notion, GitHub, Gmail...) | 2 | sim | sim | sim | 0,5 | o login passou com um serviço de teste; falta uma conta de verdade |
| Ferramentas | Navegador do bot, ver ao vivo e assumir | 3 | sim | sim | sim | 1 | testado num Chromium de verdade |
| Ferramentas | Rodar comandos e código num computador | 3 | sim | sim | sim | 1 | testado: qualquer comando, com o seu sim, vendo o texto exato |
| Ferramentas | Outras IAs (Gemini, Grok, OpenRouter, endereço próprio) | 2 | sim | sim | sim | 1 | o programa Claude Code falou com outro endereço, com respostas simuladas |
| Ferramentas | IA de reserva quando uma chega no limite | 2 |  |  | sim | 1 | testado |
| Ferramentas | Bot pesquisa na internet | 2 | sim | sim | sim | 0,5 | testado com um Claude ligado por ponte, 5 preços conferidos; falta com o login de verdade |
| Ferramentas | MCP do próprio programa, para outros usarem | 1 | sim | sim | sim | 1 | testado |
| Ferramentas | Falar por Telegram, WhatsApp, Slack ou Discord | 2 | sim |  | sim | 0 |  |
| Ferramentas | Caixa de e-mail do bot | 1 | sim | sim |  | 0 |  |
| Ferramentas | Perguntar sobre a tela e usar o computador | 1 | sim |  |  | 0 |  |
| App | App de Windows com instalador e preparo | 3 | sim | sim | sim | 1 | instalado e aberto num Windows |
| App | App de Mac e Linux | 1 | sim | sim | sim | 0,5 | Linux abre; Mac nunca testado |
| App | Usar pelo celular | 3 | sim | sim | sim | 0,5 | pelo Tailscale, com senha e código para a câmera: testado aqui, falta num celular de verdade |
| App | Rodar no próprio servidor com um comando | 2 | sim | sim | sim | 0,5 | Docker escrito e não testado |
| App | Atualizar sozinho | 2 | sim | sim | sim | 0,5 | pronto, sem lugar para publicar |
| App | Entrar com senha; time com mais pessoas | 2 | sim | sim | sim | 0,5 | senha do dono testada; time com mais pessoas não tem |
| App | Guardar cópia e exportar os dados | 1 | sim | sim | sim | 1 | testado |
| App | Senhas guardadas para os bots | 1 |  |  | sim | 1 | testado: o bot não vê o valor |
| App | Tema claro e escuro | 1 | sim | sim | sim | 1 | testado |
| App | Atalhos e busca rápida pelo teclado | 1 | sim | sim | sim | 1 | testado |
| App | Vários idiomas | 1 | sim | sim | sim | 0 |  |
