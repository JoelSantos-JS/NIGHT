# Efeitos sonoros

O som confirma o que o olho viu. Sem ação na tela, não há efeito.

| Som | Use quando |
|---|---|
| `whoosh` | troca de cena, algo passa rápido |
| `pop` | item ou selo aparece |
| `clique` | botão, escolha |
| `teclado` | texto ou código sendo digitado |
| `erro` | falha, resposta errada |
| `sino` | acerto, aviso que chegou |
| `impacto` | revelação, número grande |
| `subida` | tensão antes da virada (dura 1,4 s: comece antes) |
| `risco` | interrupção, "espera aí" |
| `caixa` | dinheiro, preço |
| `glitch` | tela travando, sistema caindo |
| `trombone` | fracasso cômico, uma vez por vídeo |

- Até 4 por cena; o normal é 0 ou 1. Volume 0.35, sempre abaixo da voz.
- O mesmo som para o mesmo tipo de coisa no vídeo inteiro.
- Assunto triste ou sério: silêncio.
- No DarkLune os 12 sons são gerados por código, sem gravação de terceiros. No manifesto de vídeo dele o campo é `sons`: `{ "som": "impacto", "naPalavra": "caiu" }`. Num vídeo pronto, use a habilidade `editar-video`.
- Fora do DarkLune, gere os seus ou use som livre para uso comercial, com a origem em `assets_manifest.json`.
