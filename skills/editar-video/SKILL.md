---
name: editar-video
description: Use quando houver uma gravação bruta para editar (aula, YouTube, VSL, criativo) ou quando pedirem cortes, abertura animada, legenda, efeito sonoro ou vídeo montado. Corta silêncio e erro, põe animação onde ela segura quem assiste e exporta, tudo neste computador.
---

# Editar vídeo

Antes de criar um criativo em vídeo, consulte `especialistas_buscar` e cite o canal, o minuto e o link da ideia que usar.
O que se paga a um editor numa gravação falada é quase sempre isto: tirar o que sobra, dar ritmo ao miolo e caprichar no primeiro e no último minuto. Dá para entregar no mesmo dia.

## 1. Veja antes de cortar
- `ffprobe` na gravação: duração, tamanho, quadros por segundo, som.
- Tire um quadro a cada 20 ou 30 segundos e abra as imagens: onde a pessoa está, o que aparece na tela, onde cabe texto.
- Tem transcrição ou legenda com tempo? Leia inteira. Não tem? Use a do DarkLune (peça a transcrição do arquivo ou do link) ou um programa de transcrição que já exista aqui. Sem nenhuma, corte só silêncio e diga que os erros de fala ficaram.

## 2. Corte
```
node .claude/skills/editar-video/scripts/cortar.mjs gravacao.mp4 saida [--silencio 0.6] [--folga 0.12] [--tirar 12.5-18.2,40-44]
```
(No Codex, `.agents/skills/...`.) Ele acha os silêncios, tira também os trechos de `--tirar` e grava `saida/cortes.json` e `saida/cortado.mp4`.
- Em `--tirar` entram os erros que você achou lendo: frase recomeçada (fica a última), "peraí", tosse, assunto que não volta.
- Não corte respiro antes de frase importante nem no meio de uma palavra. Assista (quadros e som) em volta de 3 cortes antes de seguir.
- Fala longa parada pede troca de quadro: aproxime um pouco a imagem em um corte sim, outro não, ou mostre o que a pessoa está falando.

## 3. Abertura e fechamento
O primeiro minuto decide se a pessoa fica; o último decide se ela clica.
- Primeiros 5 segundos: a frase mais forte do vídeo, sem "oi pessoal". Depois, em até 20 segundos, o que ela vai levar.
- Texto e formas em movimento só no que ajuda a entender: número, nome, passo, comparação. Uma ideia por vez, no ritmo da fala.
- Faça cada cena como uma página HTML com fundo transparente ou da cor do vídeo, que se desenha pela função `window.quadro(segundos)`, e vire vídeo com:
```
node .claude/skills/editar-video/scripts/animar.mjs cena.html cena.mp4 --segundos 4 --fps 30 --tamanho 1920x1080
```
- Último minuto: o resumo em uma frase e uma só coisa para fazer.

## 4. Efeito sonoro
Som marca o que mudou: um corte, um número que aparece, uma piada, um erro na tela. Ponha depois do corte pronto e antes de acertar o volume.
```
node .claude/skills/editar-video/scripts/sonorizar.mjs cortado.mp4 com-som.mp4 impacto=1.2 whoosh=14 erro=31.5:0.3
```
- Cada pedido é `som=segundo` e, se quiser, `:volume` de 0 a 1. `sonorizar.mjs --lista` mostra os 12 sons e quando usar cada um. São feitos aqui, sem gravação de ninguém: podem ir em vídeo que vende.
- Em gravação falada, um som a cada 8 a 15 segundos já é bastante. Em vídeo curto de humor, até um por corte.
- O som entra no quadro em que a coisa acontece. Tire um quadro do segundo escolhido e confira.
- O mesmo som para o mesmo tipo de coisa no vídeo inteiro. Assunto triste ou sério pede silêncio, não efeito.
- A voz ganha sempre: ficou difícil entender uma palavra, abaixe o volume ou tire o som.

## 5. Junte e confira
- Som em volume igual do começo ao fim: `loudnorm=I=-14:TP=-1.5`. Legenda embutida quando for para rede social.
- Legenda na mesma altura em todos os vídeos da mesma oferta, simples. A cor é a que dá para ler: branca com sombra em fundo escuro, escura sobre papel ou fundo claro.
- No vertical 1080x1920, rosto, texto e produto ficam entre x 150 e 930 e y 260 e 1360; abaixo de y 1030, pare em x 900, por causa dos botões do aplicativo. A legenda pode descer até y 1600.
- Montou? Transcreva o vídeo pronto e compare com o roteiro: palavra comida no corte reprova. Sem transcrição aqui, diga que não conferiu.
- Exporte H.264, `yuv420p`, `-movflags +faststart`, com o tamanho da gravação (ou 1080x1920 no curto).
- Confira com `ffprobe` a duração e o som, e abra quadros do começo, de 3 cortes e do fim. Som e boca saíram do lugar? Volte ao corte.

## Entrega
`pronto.mp4`, `cortes.json`, e na resposta: de quanto para quanto tempo, o que saiu, os momentos animados, os sons com o segundo de cada um e o que você faria com mais uma rodada. Música e imagem só do Joel ou livres para uso comercial, com o link.
