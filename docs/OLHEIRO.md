# Caça de ideias do DarkLune

A rotina se chama `cacar-ideias` e roda às 9h. Alterar o pedido muda a versão, e o painel pode mostrar “Mudou: ligue de novo”. Ela fica sem execução automática até uma nova decisão do dono. Nenhum comando abaixo liga a rotina.

## Entrar na conta

1. No computador que roda o DarkLune, abra o painel local. O endereço padrão é [http://127.0.0.1:4517/painel](http://127.0.0.1:4517/painel). Se a porta for outra, use o endereço que o programa mostrar.
2. Abra **Equipe → Olheiro → Geral → O que ele pode → Navegador próprio**. Se o navegador do bot estiver aberto, use **Fechar**.
3. Clique em **Entrar no YouTube**. Na janela do Edge ou Chrome que abriu no computador, entre pessoalmente na sua conta. Faça as verificações que os sites pedirem. Não envie senha, código ou cookie ao bot.
4. No YouTube, confira o avatar e a página Inscrições. É nesse perfil que você treina as recomendações.
5. Feche todas as janelas desse perfil. Volte ao painel e clique em **Fechei e quero devolver**. Isso devolve o perfil e mantém a rotina como estava. Se um site recusar o acesso, pare e confira o aviso no computador.

O login abre o mesmo diretório de perfil usado pelo navegador próprio, fora do Playwright. A janela de login não transmite tela nem teclas ao bot. O teste confere os argumentos de abertura e o bloqueio do bot. A aceitação do login pelo Google depende de prova com o dono.

O X recusa o navegador escondido (erro 403), com ou sem conta. Por isso o Olheiro não pesquisa lá: só lê o link de um post público. Para ver o X, o dono usa a aba normal dele.

## Rodada e prova com o dono

- Sem tema, vale o assunto com menos discussões no caderno. O Olheiro cria um par de consultas por vez, dor do comprador e mercado com preço. GitHub e Product Hunt entram por padrão só em programa ou IA. Melhorias do DarkLune são achados de passagem.
- Confira o alcance, o canal e a duração em youtube_lista. Uma consulta por tema também vai ao perfil conectado. youtube_feed informa a proporção de títulos dos assuntos no Início e nas Inscrições. Sem login, fica a busca pública. O programa bloqueia mídia no perfil e não interage com os vídeos.
- Dos 2 a 5 candidatos, prefira 4 a 40 minutos, muitas visualizações e comentários abertos. Até 3 leituras simultâneas, 60 s por chamada do yt-dlp do coletor e 100 s para a fonte. Até 60 comentários principais por vídeo. Comentários precisam de 25 letras úteis em qualquer fonte.
- A dupla tem 8 minutos, 2 leituras simultâneas e 2 críticas simultâneas, com uma única repetição se houver falha. Claude usa Sonnet na discussão. Para trocar, defina `NIGHT_OLHEIRO_CLAUDE_MODEL`. Cada lado recebe até 16 mil caracteres seguidos da fala e os comentários do seu vídeo.
- Confira na ata as citações pelos links, propaganda excluída, comprador, preço observado ou estimado, argumentos e notas. A menor nota ordena as ideias. Faltou crítica, a primeira leitura fica salva e a falta aparece. A próxima leitura do caderno recupera pendências.
- Para conferir sem ativar a rotina, peça uma caça por voz ou chat com o Olheiro liberado. Confira o caderno e o cartão Modelar ideia. A ficha termina no teste proposto, sem execução.

A coleta e os limites ficam em `src/aprendizado/ideias.ts`, o perfil em `contas.ts`, a dupla em `discussao.ts` e a migração em `caderno.ts`. Os testes em `tests/olheiro.test.ts` simulam fontes e leitores.
