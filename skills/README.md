# Skills do DarkLune

Skills escritas para o DarkLune (as de terceiros ficam em `openbot/skills`, com a licença de cada uma). Quando um bot
lista uma skill, o DarkLune procura primeiro aqui e depois em `openbot/skills`, e copia a pasta para `.claude/skills` e
`.agents/skills` da pasta de trabalho do bot.

| Skill | Bot | O que faz |
|---|---|---|
| `aprender-com-link` | dr-night, olheiro | Compara leituras de links públicos e testa o procedimento antes de instalar |
| `desenhar-tela` | design, produto, dr-night | Compara duas aberturas e testa se dá para entender e agir só de olhar |
| `verificar-design` | design, produto, dr-night | Abre a página num navegador sem tela, tira print em 390 px e 1440 px e confere links, erros e estouro de largura |
| `verificar-marketing` | marketing | Confere o `anuncios.json`: tamanho de título e texto, fonte de cada promessa e frases proibidas |
| `verificar-night` | chefe | Mapa de onde fica cada coisa no DarkLune, para reproduzir um pedido vago |
| `pesquisa-de-oferta` | radar | Compara o que já está à venda, com rótulo de certeza em cada linha, e tenta derrubar a lacuna antes de recomendar |
| `raio-x-do-publico` | produto, marketing, dr-night | Conta dores nas falas de quem compra e aponta o que não combina entre anúncio, página, preço e público |
| `oferta-do-zero` | dr-night | Leva quem não tem produto da primeira pergunta até o plano do anúncio |
| `oferta-la-fora` | radar, dr-night | Acha oferta que já atravessou de país, quem está clonando quem e onde ainda há espaço |
| `transformar-em-webapp` | produto, dr-night | Decide se um PDF que vende vira programa, corta a primeira versão e escreve quando parar |
| `conta-da-assinatura` | campanha, trafego, produto | Máximo por cliente, renovação e onde o dinheiro some |
| `modelar-oferta` | produto | Desmonta uma oferta que já vende e monta a nossa inteira, mais forte, com texto nosso |
| `ideia-propria` | produto | Chega a uma oferta com mecanismo nosso, uma pergunta por vez, e testa antes de gastar |
| `modelar-pagina` | marketing, design | Página de vendas na ordem de blocos da que vende |
| `montar-pagina` | design | Página de vendas com imagens do produto, feita pelo ChatGPT |
| `modelar-criativo` | marketing, video | Desmonta os anúncios há mais tempo no ar e faz os nossos |
| `editar-video` | video | Edita gravação bruta neste computador: corta silêncio e erro, anima abertura e fechamento |
| `video-de-vendas` | video, marketing | Escreve a fala inteira do vídeo de vendas, liga promessa e prova e diz quando o botão aparece |
| `roteiro-ugc` | video | Roteiro de vídeo com cara de gente, pronto para gravar |

Regra: uma skill de verificação que nunca rodou de ponta a ponta é rascunho.
