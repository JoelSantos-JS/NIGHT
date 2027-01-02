# Conversa 2D

Duas ou três pessoas da casa discutem uma situação comum. A graça vem do diálogo: cada fala piora a situação e a última vira o jogo.

**Elenco de partida:** `nilo` (calmo e sem noção), `bia` (direta, perde a paciência), `tonho` (fala pouco e vence a discussão). A ficha, com roupa e voz, sai de `src/video/conversa.ts`; o roteiro só usa os nomes. Não imite personagem, áudio ou bordão de outra pessoa.

| Campo da cena | Valores |
|---|---|
| `cenario` | `sala`, `cozinha`, `rua`, `escritorio`, `loja` |
| `falas[].de` | um personagem do elenco; no máximo 2 por cena |
| `falas[].texto` | uma frase curta, até 220 caracteres |
| `falas[].emocao` e `gesto` | as listas fechadas de `src/video/conversa.ts` |
| `falas[].pausa` | silêncio antes da fala, para a piada respirar |
| `falas[].camera` | `perto` na virada; no resto deixe o estúdio cortar |

- A primeira fala já mostra o problema. Nada de "olá, pessoal".
- De 15 a 45 segundos costuma bastar. Uma ideia por vídeo.
- A voz de cada linha é gravada separada e a boca segue o volume do áudio. Mudar uma linha refaz só aquela linha.
- Peça o estilo `conversa-2d` ou ponha a ideia na Fábrica do painel. O vídeo para na conferência do dono; nada é publicado.
- O dono cria outros personagens em Fábrica, Personagens. Quando o pedido trouxer um elenco, use só quem está nele e siga o jeito de cada um.
- Exemplo completo, com roteiro: `scripts/demo-conversa.ts`.
