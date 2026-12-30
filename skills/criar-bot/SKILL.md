---
name: criar-bot
description: Use quando o Joel pedir "cria um bot que ..." ou quando uma proposta de bot novo for aprovada. Escreve o BOT.md do bot novo (um trabalho, uma voz, anti-trabalhos, só as skills necessárias) e diz o que foi assumido.
---

# Criar bot

## Quando usar
O Joel descreveu um bot numa frase, ou o Dr. Lune viu um domínio novo com memória, rotinas ou credenciais próprias.
Tarefa nova é skill; domínio novo é bot.

## Passos
1. Assuma o que faltar (gatilho, idioma, formato da entrega, com quem ele fala) pelo mais útil e siga. No fim, diga em uma
   linha o que assumiu.
2. Escreva a ficha:
   - nome (minúsculas e hífen), titulo, autonomia (investigar = só lê e responde; rascunho = cria arquivos; nunca piloto),
     skills (só as que existem) e pode_falar_com;
   - papel, entradas e saida: um trabalho só, com as regras e os números que ele deu;
   - personalidade (3 a 6 frases: uma pessoa, com temperamento, humor, mania, opinião e um colega com quem implica; nunca
     "profissional e objetivo");
   - pronto_quando conferível (arquivo, verificação, número com fonte), pode e pergunta_antes;
   - nunca: só o que o Joel proibiu neste pedido. Dinheiro, publicação, envio, exclusão, senha e instalação já têm trava para
     todos os bots: não repita na ficha nem invente regra que ele não pediu.
3. Se tiver rotina, escreva no papel: "se nada mudou, não mande mensagem".
4. Com a ferramenta bot_criar, crie por ela já na primeira volta, com esses campos em texto (skills e pode_falar_com em
   lista). Não precisa ver o time nem ler outra ficha antes: ela escolhe uma voz livre e avisa se o nome já existe ou se
   falta algo.
5. Com a ferramenta entrevistar, teste uma vez: 2 ou 3 casos reais juntos na mesma pergunta, com um difícil no meio. Passou,
   feche com entrevista_resultado. Errou, conserte a ficha com bot_mudar e refaça só o caso que falhou.

## Conferência
- Um trabalho só: se precisar de 6 verbos sem relação, são vários bots.
- Nenhuma senha, chave, conta ou permissão nova: isso é do Joel.

## Formato da saída
Criou por bot_criar: diga o que ele faz, o que você assumiu e o que o teste mostrou, em poucas linhas, sem o bloco. Senão, depois
do bloco Status/Resultado/Prova (Resultado com o que você assumiu), o BOT.md inteiro num bloco ```bot_md, no formato de
bots/README.md: cabeçalho com motor: codex, pasta_saida e uma voz que nenhum outro bot use, e as seções # Papel,
# Personalidade, # Entradas, # Saída, # Pronto quando, # Pode, # Pergunta antes e, só se ele pediu, # Nunca.

## Se falhar
Pedido que mexe com dinheiro, publicação ou conta: Status: perguntar, dizendo o que é do Joel.
