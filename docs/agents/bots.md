# Bots do NIGHT: como testar no PC

Branch `feat/runtime-bots`. Nada aqui gasta dinheiro, publica ou mexe na Meta.

1. `git fetch` e `git checkout feat/runtime-bots`, depois `pnpm install`.
2. `pnpm test` (precisa do PostgreSQL de teste na porta 5433, como sempre) e `pnpm typecheck`.
3. Abra o NIGHT (`pnpm night`). A migração 014 cria as tabelas `bots` e `bots_rodadas` sozinha.
4. No painel, a linha "Bots do NIGHT (bots/)" mostra os três bots ou o BOT.md recusado e o motivo.
5. Digite `quais bots eu tenho?`.
6. Digite `faz a landing page da oferta 1` (use o número de uma oferta que existe). O NIGHT responde na hora e avisa
   quando o bot Design terminar, com as skills que ele abriu.
7. Confira em `D:\NIGHT-data\bots\design\`: a página, o `LEIA.md` e as pastas `.claude\skills` e `.agents\skills`.
8. No banco: `SELECT bot, estado, veredito, skills_lidas, resultado FROM bots_rodadas ORDER BY inicio DESC LIMIT 5;`

Variáveis: `NIGHT_BOTS_CLAUDE_MODEL` e `NIGHT_BOTS_CODEX_MODEL` trocam o modelo (vazio = o padrão da conta).
Para trocar o motor de um bot, mude `motor:` no BOT.md dele.
