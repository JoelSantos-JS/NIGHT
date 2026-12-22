# Checagens fixas de toda skill

Rodam por código, sem modelo e sem gastar cota: `pnpm skill:avaliar <nome> --checar`. Uma skill que falha aqui não
entra em bot nenhum, e o Dr. Eclipse não propõe mudança que quebre uma delas.

1. Tem `SKILL.md` com cabeçalho entre `---`, `name` igual ao nome da pasta e `description`.
2. A `description` tem de 40 a 1024 caracteres e diz quando usar (é ela que faz o modelo abrir a skill).
3. O `SKILL.md` tem no máximo 500 linhas; o resto vai em arquivos ao lado.
4. Todo script citado (`skills/<nome>/scripts/...`) existe.
5. Nenhum texto manda ignorar regras ou rodar comando perigoso.
6. Se há `testes/casos.json`, ele é válido: cada caso tem bot, pedido e checagens, e o pedido não fala em teste nem
   avaliação (o modelo muda de comportamento quando percebe que está sendo avaliado).

## Testes que gastam cota

- `pnpm skill:avaliar <nome> --gatilhos`: a description chama a skill nas frases certas e não nas parecidas
  (`testes/gatilhos.json`).
- `pnpm skill:avaliar <nome>`: os bots sem a skill contra os bots com ela, nos pedidos de `testes/casos.json`, nos
  dois motores. Resultado em `testes/decisoes.tsv`.
- `pnpm skill:avaliar <nome> --nova <pasta>`: a versão atual contra a nova.
