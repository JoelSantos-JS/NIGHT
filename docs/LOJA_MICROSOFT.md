# DarkLune na loja da Microsoft

Textos prontos para colar no Partner Center e a política de privacidade. Limites conferidos em 30/12/2026 nas [páginas de envio](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/add-and-edit-store-listing-info) e nas [regras da loja, versão 7.20](https://learn.microsoft.com/en-us/windows/apps/publish/store-policies).

## O que só o dono da conta pode fazer

1. Criar a conta de desenvolvedor (grátis) em storedeveloper.microsoft.com e reservar o nome.
2. Copiar os três dados que a loja dá para `desktop/package.json`: `identityName`, `publisher` e `publisherDisplayName`.
3. Escolher um e-mail de suporte e pôr em `SUPORTE`, em `src/app/tela/contato.js`. Com isso aparece "Denunciar resposta" no menu de cada mensagem.
4. Publicar a política de privacidade abaixo num endereço na internet, com nome e contato preenchidos.
5. Separar uma conta do ChatGPT ou do Claude, com plano pago, para quem revisa entrar no programa.

Depois disso: `cd desktop && npm run loja` gera o pacote.

## Descrição curta (até 270 letras aparecem)

Sua equipe de IA no computador. Você pede por texto ou por voz, os bots pesquisam, escrevem e montam, e mostram o resultado. Nada é publicado, pago ou enviado sem o seu sim.

## Descrição

Precisa de uma conta do ChatGPT (Plus ou maior) ou do Claude (Pro ou maior) e do programa oficial Codex ou Claude Code, que o DarkLune ajuda a instalar. As respostas são criadas por inteligência artificial na hora e podem ter erros: confira o que for importante.

O DarkLune é uma equipe de bots que trabalha no seu computador. Você fala com um bot principal, o Dr. Lune. Ele resolve ou divide o trabalho com os outros e traz o resultado para a mesma conversa.

O que você pode pedir:
- Uma pesquisa de produtos parecidos com o seu, com preço e link.
- O texto da página de vendas, a página pronta para o celular e ideias de anúncio.
- Roteiros de vídeo para um canal em que você não aparece.
- Uma tarefa que você repete toda semana, entregue pronta no dia e na hora que você escolher.

Como ele trabalha:
- Antes de gastar, publicar, mandar mensagem para alguém ou apagar algo, ele pede o seu sim.
- Conversas, arquivos e memória ficam numa pasta do seu computador.
- Ele aprende com as suas correções e usa isso nos próximos pedidos.
- Se o computador estiver desligado na hora de uma rotina, ela roda quando ele voltar.

## Recursos (lista da loja, até 200 letras cada)

- Vários bots trabalhando ao mesmo tempo, cada um com um papel
- Conversa por texto ou por voz
- Rotinas que entregam o trabalho pronto no horário que você escolher
- Pedido de aprovação antes de gastar, publicar, enviar ou apagar
- Um primeiro resultado guiado, para quem nunca usou IA
- Interface em português e em inglês
- Conversas e arquivos guardados no seu computador
- WhatsApp opcional, para falar com os bots pelo celular

## Palavras de busca (até 7, sem preço e sem nome de outros programas)

assistente de IA · equipe de bots · automação · vendas online · página de vendas · roteiro de vídeo · tarefas automáticas

## Marcar no envio

- Uso de IA generativa ao vivo: sim. A denúncia fica no menu de cada mensagem.
- Coleta de dados pessoais: ver a política abaixo.
- Explicação do `runFullTrust`: "O programa lê e grava os arquivos de trabalho que a pessoa pede, na pasta dela. Também abre o Codex ou o Claude Code que ela instalou e em que entrou com a própria conta."
- Nota para quem revisa: os dados da conta de demonstração e este caminho: escrever o nome, entrar na conta, escolher "Ter ajuda com uma tarefa repetitiva", tocar em Começar.

## Conferir no pacote da loja antes de enviar

- "Abrir junto com o computador", no menu do ícone perto do relógio, usa um jeito do Windows que pacotes da loja podem não aceitar. Testar no pacote instalado e, se não funcionar, esconder a opção nele.
- A atualização vem da loja. O programa não procura versões por conta própria nesse pacote.

## Política de privacidade (rascunho)

Este texto descreve o que o programa faz hoje. Preencha os colchetes e peça a leitura de alguém da área antes de publicar.

**Quem somos.** O DarkLune é feito por [nome]. Contato: [e-mail].

**O que fica no seu computador.** Conversas, arquivos, memória, rotinas e ajustes ficam numa pasta do seu computador. Não temos servidor que receba uma cópia deles, nem medimos o seu uso.

**O que sai do seu computador, e para onde.**
- O que você pede, e os arquivos e trechos necessários para responder, vão para o serviço de IA da conta que você conectou: OpenAI (ChatGPT) ou Anthropic (Claude). Vale a política de cada um.
- Na conversa por voz, o áudio vai para o serviço de voz da conta conectada.
- Se você ligar o WhatsApp, o e-mail, a agenda ou outro aplicativo, o DarkLune troca dados com esse serviço para fazer o que você pediu. Mensagens de contatos que você permitir também são lidas pela IA.
- Quando um bot pesquisa, ele visita páginas da internet como um navegador faria.

**O que não fazemos.** Não vendemos dados e não mostramos anúncios.

**Denunciar uma resposta.** O botão abre um rascunho no seu e-mail. Você vê e edita o texto antes de mandar. Usamos a mensagem só para corrigir o problema.

**Apagar.** Em Ajustes você baixa seus dados num zip. Para apagar tudo, desinstale o programa e apague a pasta do DarkLune. O que já foi para a OpenAI, a Anthropic ou outro serviço se apaga na conta de cada um.

**Crianças.** O DarkLune não é feito para menores de 13 anos.

**Mudanças.** Se esta política mudar, a data abaixo muda. Última versão: [data].
