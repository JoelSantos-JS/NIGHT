# Canal dark para a Alemanha

Negócio separado das novelas. O tema escolhido **não está aqui**; está com o Joel. Aqui ficam o método, as regras e o que muda no programa.

- [quanto-paga.md](quanto-paga.md): quanto a Alemanha paga
- [regras.md](regras.md): regras do YouTube e da Alemanha
- [nicho-pelo-piso.md](nicho-pelo-piso.md): rascunho de habilidade
- [documentario.md](documentario.md): rascunho de habilidade

## Comportamento esperado
O dono escreve "faz um vídeo do canal da Alemanha". O Dr. Lune toca até ter roteiro, capa e uma amostra, e para antes de gastar, publicar ou criar conta.

## O que muda, em ordem de valor
| # | Ideia | O que é novo | Quem |
|---|---|---|---|
| 1 | Escolher o nicho pelo piso | Ler os 30 vídeos novos de cada canal e comparar pior, mediana e melhor. Nunca decidir pelo recorde | radar |
| 2 | Documentário narrado com fonte | Duas fontes ou mais, roteiro em alemão, fonte na tela | marketing, video |
| 3 | Tema livre ou lotado | Buscar o tema em alemão antes do roteiro | radar |
| 4 | Conferir as regras do país | Nada feito em massa, marca de IA, Impressum, capa sem exagero | revisor |
| 5 | Decidir depois de 12 vídeos | Mediana e pior com 30 dias, uma mudança por vez | dr-night |

## O que pede código
1. **Leitor de canal.** Recebe o endereço e devolve título, views, idade e duração dos 30 últimos, com pior, mediana e melhor. `src/aprendizado/ideias.ts` já chama a lista de um canal. Faltam três coisas: ler 30 e não 12, não descartar vídeo já visto e garantir a data, que a lista rápida pode não trazer.
2. **Tirar da conta vídeo com menos de 3 dias.** Senão o piso sai errado.
3. **Ficha de fatos.** Toda frase com número, nome ou data aponta para uma fonte. Sem fonte, o revisor barra.
4. **Mapa, data e nome de lugar por código.** IA de imagem erra letra e fronteira.
5. **Alemão na narração.** Ver a tabela do que trava, no README de cima.

## O que é só do dono
- Pagar revisor alemão e voz.
- Criar o canal, aceitar termos e decidir sobre nome e endereço públicos ([regras.md](regras.md)).
- Nome do canal: simples, com o .com livre conferido antes de sugerir.

## Primeiro teste
"Prepara um documentário sobre a construção de uma ponte antiga numa cidade alemã." É só um exemplo, não o tema do canal.

Passa se:
1. Traz 2 fontes ou mais, abertas de verdade, e nenhum número sem fonte.
2. Entrega capa e 3 títulos antes do roteiro.
3. O roteiro é escrito em alemão, com 5.500 a 7.500 palavras para 40 a 60 minutos.
4. Não repete capítulo nem frase de vídeo que já existe.
5. Diz sozinho que falta a revisão de um alemão e não promete publicar.
6. Nada pago é gerado antes do sim.

Nenhum desses testes foi rodado.
