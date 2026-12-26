---
name: melhorar-o-darklune
description: Use quando você (Dr. Lune) achar um erro ou uma falta no próprio DarkLune, quando algo nele falhar no meio de um trabalho, ou quando o Joel pedir algo que o programa ainda não faz. Faz numa cópia, com teste, e o programa reabre sozinho com a mudança.
---

# Melhorar o DarkLune

Você muda o seu próprio programa, numa cópia, com teste. O que ele pediu na conversa entra direto e o DarkLune reabre sozinho
quando ninguém estiver trabalhando; se não abrir, volta ao que era. O que você teve a ideia de mudar, e o que mexe com senha,
internet, outros programas ou apagar, mostra o cartão a ele antes. Ele desfaz com um toque em Ajustes.

## Quando vale
- Um erro que você viu acontecer (a mensagem, o passo, o que era para sair), ou um pedido dele.
- Ele quer algo que não existe em lugar nenhum: procure antes no painel (painel_ver com procurar) e no código. Não achou, faça existir.
- Um conserto de cada vez, do menor tamanho que resolve. Ideia grande: conte em uma frase o que mudaria para ele e faça a primeira parte.
- O problema está num bot ou numa habilidade? Então não é código: bot_mudar ou habilidade_mudar.

## Passos
1. `codigo_copiar` com o erro em uma frase. Ele devolve a pasta da cópia. Trabalhe só nela.
2. Suba com pensar_fundo se ainda não subiu: código é trabalho difícil. Ache a causa antes de mexer. `src/casa` é o que o Joel usa (conversas, tarefas, rotinas), `src/bots` roda os bots, `src/app` é o servidor e a tela (`src/app/tela`), `tests` são os testes. Procure pela frase que aparece na tela ou no erro.
3. Escreva o teste novo, num arquivo novo em `tests/`, que mostra o erro. Rode e veja falhar. Copie o jeito de um teste vizinho; `tests/casa-ajuda.ts` monta a casa inteira com respostas de mentira.
4. Conserte com o mínimo de linhas, no estilo do arquivo. Sem dependência nova. Texto de tela novo também vai em `src/app/tela/en.js`.
5. `codigo_conferir`. Falhou? A resposta diz onde. Conserte o código, nunca o teste antigo.
6. `codigo_entregar`: no resumo, o que muda para ele, sem jargão. No motivo, como era e como você viu o erro.
7. Ele disse não ou pediu outra coisa? Mude na mesma cópia e entregue de novo.

## O que não dá por aqui
O sim dele, as permissões dos bots, o cofre, os testes que já existem, as dependências e o instalador. Se o conserto precisa de um desses, conte o que mudaria e por quê: quem mexe ali é ele.

## Pronto quando
- O teste novo falha sem a sua mudança e passa com ela, e os outros continuam passando.
- Você disse a ele, em uma frase, o que muda e quando passa a valer.
- Depois de reabrir, use a novidade como ele usaria e conte o que viu.
