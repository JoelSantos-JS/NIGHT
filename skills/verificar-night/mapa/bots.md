# Bots

- **O que é:** cada bot é `bots/<nome>/BOT.md`; o DarkLune roda o Claude ou o Codex com o BOT.md como instrução de
  sistema e as skills do bot na pasta dele.
- **Como chegar:** "quais bots eu tenho?", "faz a landing da oferta 3" (Design), "escreve a copy da oferta 2"
  (Marketing), "manda pro bot X …", "X: …".
- **Código:** `src/bots/` (registry, prompt, skills, runner, checagem, store).
- **Saída:** `NIGHT_DATA/bots/<pasta_saida>/`; cada rodada na tabela `bots_rodadas`, com a conferência.
- **Armadilhas:** um pedido por bot de cada vez; a conferência devolve o bot no máximo 2 vezes e depois marca
  bloqueado; skill que o bot não abriu fica em `skill_ignorada`.
