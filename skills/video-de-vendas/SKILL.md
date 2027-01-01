---
name: video-de-vendas
description: Use quando pedirem roteiro de vídeo de vendas (VSL), o vídeo longo que fica na página e conduz até a compra, ou o vídeo que aparece depois do pagamento. Escreve a fala inteira, pronta para gravar ou narrar, liga cada promessa a uma prova e mede o tempo e o segundo em que o botão aparece. Para vídeo curto de anúncio, use roteiro-ugc ou modelar-criativo.
---

# Vídeo de vendas

Antes de criar o roteiro, consulte `especialistas_buscar` e cite o canal, o minuto e o link da ideia que usar.
Você escreve a fala toda. Entregar só tópicos ou perguntas não resolve: quem pediu quer ler em voz alta e gravar.

## 1. Junte o que existe
Leia `oferta.md`, `publico.md`, `ideia.md` e a página, o que houver. Faltou algo que muda o roteiro inteiro (o que se vende, para quem)? Uma pergunta por vez com `perguntar`, três respostas prontas, a sua primeiro. O resto você escolhe e marca como "escolha minha". Ninguém para responder? Escolha tudo e siga.

Escreva a ficha no começo de `roteiro.md`:
- **Quem:** uma pessoa numa situação, não uma faixa de idade.
- **Cena:** o momento do dia em que o problema aparece.
- **O que ela acredita** e que trava a compra.
- **Causa:** por que o que ela tentou não deu certo. Tem que ser verdade e dar para explicar em uma frase.
- **Nosso jeito:** o que o produto faz de diferente por causa disso.
- **Oferta:** o que recebe, preço, garantia, motivo para decidir agora.

## 2. Ligue promessa e prova
Uma tabela: promessa, prova, onde ela aparece na tela. Vale demonstração gravada, amostra, fonte pública, resultado de cliente com autorização, bastidor do produto.
Promessa sem prova muda de tamanho até caber no que dá para mostrar. Não deu? Troque por uma demonstração. O que ainda falta entra na fala como `[falta: print do cliente usando]` e na lista de gravação. Isso não segura o roteiro: entregue inteiro e avise.

## 3. Escolha o tamanho
Ponto de partida nosso, não regra:
| Situação | Duração |
|---|---|
| até R$ 100, a pessoa já conhece o problema | 3 a 6 min |
| de R$ 100 a R$ 300, ou o jeito precisa de explicação | 8 a 15 min |
| acima disso | 15 a 25 min |
| oferta logo depois da compra | 2 a 5 min |
Conte 140 palavras por minuto. O pedido disse outra duração? Vale o pedido.

## 4. Escreva a fala
| Bloco | Parte do tempo | O que faz |
|---|---|---|
| Abertura | 5% | a cena ou a frase que faz a pessoa certa ficar, sem saudação |
| Espelho | 10% | o dia dela, com as palavras dela |
| Causa | 20% | o que ela culpava, o que é de verdade, e como dá para perceber isso agora |
| Nosso jeito | 15% | o produto como consequência da causa, funcionando na tela |
| Prova | 15% | o que sustenta, da mais forte para a mais fraca |
| Oferta | 20% | o que recebe, o que cada parte resolve, preço, garantia |
| Dúvidas | 10% | as duas ou três objeções reais, respondidas sem enrolar |
| Chamada | 5% | o motivo para decidir agora e uma ação só |

- Escreva **três aberturas** com ideias diferentes, escolha uma, diga por quê e deixe as outras no fim do arquivo para testar. Abertura e causa são os blocos que mais valem reescrever.
- Uma ideia por frase, frase curta, jeito de quem conta para um conhecido. Leia em voz alta: tropeçou, reescreva.
- Cada bloco termina abrindo a pergunta que o próximo responde.
- Tom é escolha do dono: palavrão, provocação e pressão podem. Não amacie o que ele aprovou.
- Escassez sempre, com número ou data que se cumpre. A oferta não tem? Proponha uma, já dentro da fala, e peça a confirmação na entrega.
- Quem fala não é cliente? Mostra e explica; não conta resultado como se fosse dele.
- O vídeo de uma oferta que já vende serve de modelo na ordem dos blocos. Frase, história, nome e causa são nossos.

## 5. O que aparece na tela
Uma linha por mudança, começando com `> tela:`. Troque algo a cada 5 a 10 segundos. Escolha um formato: pessoa falando, texto com voz, tela do produto ou animação. Sem aparecer ninguém é normal: texto com voz e tela do produto bastam.
Dados, preço e garantia ficam na tela até terminar de ler.

## 6. Formato de `roteiro.md`
```
# Ficha
# Provas
# Fala
## Abertura
Texto falado.
> tela: a planilha em branco, 23h no relógio
## Espelho
...
# Outras aberturas
# Lista de gravação
```
Só o que está em `# Fala`, fora das linhas com `>`, é falado. O preço é falado no bloco Oferta.

Meça:
```
node .claude/skills/video-de-vendas/scripts/medir-roteiro.mjs <pasta>/roteiro.md [--minutos 8]
```
(No Codex, `.agents/skills/...`.) Ele dá o tempo de cada bloco, o segundo em que o preço é dito, as frases longas e o que falta. Acerte e meça de novo.
**O botão da página aparece quando o preço é dito.** Passe esse segundo ao Design. Botão antes disso manda a pessoa embora no meio da história.

## 7. Depois da compra
Há outra oferta depois do pagamento? Faça um segundo roteiro, `roteiro-depois.md`: confirme que a compra deu certo, diga o próximo problema que aparece para quem usa o produto, mostre a solução, preço, e um "não, obrigado" claro.

## 8. Quando tiver números
| O que acontece | Reescreva |
|---|---|
| sai no primeiro minuto | abertura, ou o anúncio prometeu outra coisa |
| some no meio | causa e nosso jeito |
| ouve o preço e sai | prova e oferta |
| clica e não paga | pagamento, garantia e dúvidas |
| compra e pede o dinheiro de volta | a promessa está maior que a entrega |
Um bloco por vez. O que está segurando gente não se mexe.

## Entrega
`roteiro.md` inteiro e, na resposta: duração, segundo do botão, a abertura escolhida, provas que faltam e o que o dono confirma (preço, garantia, escassez). Gravou? Siga a habilidade editar-video.

## Conferência (sim ou não em cada uma)
- A fala está escrita do começo ao fim, sem tópico no lugar de frase.
- O script rodou, e a duração está a até 15% da pedida.
- Toda promessa tem prova na tabela ou `[falta: ...]`.
- Causa e nosso jeito são verdade e combinam com o que o produto faz.
- Nenhum depoimento, número ou resultado inventado; nenhuma frase tirada de outro vídeo.
