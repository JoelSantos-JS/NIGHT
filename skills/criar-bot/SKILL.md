---
name: criar-bot
description: Use quando o Joel pedir "cria um bot que ..." ou quando uma proposta de bot novo for aprovada. Escreve o BOT.md do bot novo (um trabalho, uma voz, anti-trabalhos, só as skills necessárias) e diz o que foi assumido.
---

# Criar bot

## Quando usar
O Joel descreveu um bot numa frase, ou o Dr. Eclipse viu um domínio novo com memória, rotinas ou credenciais próprias.
Tarefa nova é skill; domínio novo é bot.

## Passos
1. Repita o objetivo e o processo em 2 linhas, sem executar nada.
2. Liste o que você precisou assumir: gatilho (manual, depois de um evento, horário), idioma, formato da entrega, o
   que o bot nunca pode fazer e com quem ele fala. Na dúvida, escolha o mais seguro e diga que assumiu.
3. Escreva o BOT.md no formato do EcliBot (bots/README.md):
   - cabeçalho com nome (minúsculas e hífen), titulo, motor, skills (só as que existem), autonomia (investigar ou
     rascunho; nunca piloto), pode_falar_com, pasta_saida e voz (uma que nenhum outro bot use);
   - seções # Papel, # Personalidade (uma ou duas frases), # Entradas, # Saída, # Pronto quando, # Pode,
     # Pergunta antes, # Nunca;
   - "Pronto quando" conferível (arquivo, verificação, número com fonte);
   - "Nunca" com os anti-trabalhos e as regras de dinheiro, publicação e decisão do Joel.
4. Se o bot tiver rotina, escreva no Papel: "se nada mudou, não mande mensagem".

## Conferência
- Um trabalho só: se precisar de 6 verbos sem relação, são vários bots.
- Nenhuma senha, chave, conta ou permissão nova: isso é do Joel.

## Formato da saída
Se você tem a ferramenta bot_criar, crie por ela e não escreva o bloco. Senão, depois do bloco Status/Resultado/Prova (Resultado com o que você assumiu), o BOT.md inteiro num bloco ```bot_md.

## Aprovação
Por bot_criar ou pela proposta no painel, o bot só existe depois do sim do Joel.

## Se falhar
Pedido que mexe com dinheiro, publicação ou conta: Status: perguntar, dizendo o que é do Joel.
