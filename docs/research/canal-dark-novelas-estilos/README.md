# Canal dark, novelas de IA e estilos de animação

**Para quem é:** o Claude que mexe no DarkLune no PC do Joel. Você não viu a pesquisa; o que precisa está aqui.

**O pedido:** em 30/12/2026 o Joel pediu para juntar isto numa branch. São **dois negócios separados**, e os estilos servem aos dois:

| Pasta | Negócio | Público |
|---|---|---|
| [canal-dark](canal-dark/README.md) | canal sem rosto, documentário narrado | Alemanha |
| [novelas](novelas/README.md) | novela feita com IA | todo mundo, várias línguas |
| [estilos](estilos/README.md) | estilos de animação e modelos de vídeo | os dois |

**Antes de fazer:**
1. **O Joel decide o que entra.** Isto é material, não ordem.
2. **Esta branch só tem documento e um script de leitura.** Nenhum código, bot ou habilidade mudou. Ela sai da `main`.
3. **O código foi lido na branch `atualizado`, commit `30767a2`, de 30/12.** Confira de novo: o projeto anda rápido.
4. **Nada foi testado no programa.** As pesquisas são de 30/12. Preço e regra mudam: leia na fonte antes de usar.
5. Número marcado como **relato** é o que alguém disse, sem prova.

**Ficou fora de propósito, porque o repositório é público:** o tema escolhido para o canal alemão, os primeiros vídeos, os canais comparados e a história da primeira novela. Estão com o Joel. Peça a ele, e não grave no repositório.

## Uma decisão do Joel para atualizar
Quatro lugares ainda dizem que o vídeo está **parado por decisão dele**. Em 30/12 ele voltou a pedir vídeo. Confirme com ele e corrija os quatro juntos:
- `openbot/telas/video.md`, linha 3
- `scripts/openbot-telas.ts`, linha 21
- `skills/verificar-night/mapa/video.md`, linha 7
- `src/app/server.ts`, linha 54

## O que trava hoje no código
Vale para os dois negócios. Sem isto, as habilidades param no roteiro.

| O que trava | Onde | O que falta |
|---|---|---|
| Vídeo de no máximo 10 minutos | `src/video/brief.ts`, `DURACAO_MAX = 600` | Fazer por **capítulo de até 5 min** e juntar no fim. É melhor que subir o limite: um erro refaz um capítulo, não 40 minutos |
| No máximo 60 imagens | `src/video/brief.ts`, `IMAGENS_MAX` | O limite passa a valer por capítulo |
| Só português e inglês | `src/video/brief.ts`, `IDIOMAS`; o tipo `Synth` em `src/video/narrate.ts` | Alemão e outras línguas. A voz local só fala os dois. `src/video/elevenlabs.ts` usa um modelo de várias línguas, mas só os testes o chamam: falta ligar no `bootstrap.ts` |
| Do Flow só entra imagem | `src/video/flow-folder.ts`, `EXTENSOES` | Aceitar clipe `cena-1.mp4`. Já existe `videoBase` por cena em `manifest.ts`; veja se serve |
| Personagem sem ficha | `src/video/manifest.ts` | Guardar personagem e lugar, com a imagem de referência, e exigir isso em cada cena |

## O que já existe e dá para aproveitar
- **Ler canal do YouTube sem a conta dele:** `src/aprendizado/ideias.ts` já aceita o endereço de um canal, mas lê só 12 vídeos e tira os repetidos.
- **Palavra de busca que aprende:** `src/garimpo/palavras.ts` já guarda se a palavra rendeu e descansa a ruim. Copie a ideia para o radar de novelas.
- **Meta com número por bot:** `src/bots/metas.ts` e a habilidade `metas`.
- **Aprender com vídeo:** `video_estudar`.
- **9 moldes de vídeo:** `src/video/templates.ts` e `services/video-studio/src/templates/registry.ts`.

## Quem faz o quê
As pesquisas falavam em bots que não existem. Com o time de hoje:

| Trabalho | Bot |
|---|---|
| Achar canal, nicho e vídeo em alta | radar (o olheiro cuida de ideias de dinheiro) |
| Tirar o molde e tocar tudo | dr-night |
| Roteiro, capa e títulos | marketing |
| Personagens, lugares e estilo | design |
| Cenas e montagem | video |
| Ouvir a fala antes de gravar | locutora |
| Conferir fato, regra e repetição | revisor |

## Ordem sugerida
1. Atualizar os quatro avisos de vídeo parado.
2. Capítulos, línguas e clipe na pasta do Flow (a tabela do que trava).
3. Habilidade de estilos, com um teste de 10 segundos.
4. Novela: do pedido ao roteiro completo, sem gastar.
5. Canal dark: do tema ao roteiro com fontes, sem gastar.
6. Só depois, geração paga e publicação.

## Vale para tudo
- O dono escreve uma frase e o Dr. Lune toca até ter algo para ver. Sem formulário e sem menu.
- Gastar, publicar, criar conta e aceitar termos esperam o sim.
- O custo aparece antes, com o preço lido na hora.
- Faltou chave ou modelo? Entrega até onde deu e diz em uma linha o que falta.
- Pesquisa no YouTube sem a conta do dono, para não mexer nas recomendações dele.
- "É feito com IA" é dedução quando só se viu o vídeo. Escreva assim.
