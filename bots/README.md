# Bots do NIGHT

Cada pasta aqui é um bot: um `BOT.md` com o cabeçalho (nome, motor, skills, autonomia, com quem fala) e o texto com
papel, entradas, saída, "pronto quando" e "nunca". O NIGHT lê esta pasta ao iniciar (`src/bots/registry.ts`) e roda
o Claude ou o Codex sempre do mesmo jeito (`src/bots/runner.ts`): com o BOT.md como instrução de sistema, sem as
regras próprias da CLI e com as skills do bot nas pastas que cada CLI lê.

## Cabeçalho

| Campo | Obrigatório | O que é |
|---|---|---|
| `nome` | sim | igual ao nome da pasta, minúsculas e hífen |
| `titulo` | sim | uma linha para o painel |
| `motor` | sim | `claude` ou `codex` |
| `skills` | não | nomes das pastas em `openbot/skills/` |
| `autonomia` | não | `investigar` (só lê), `rascunho` (escreve na pasta dele) ou `piloto`; padrão `rascunho` |
| `pode_falar_com` | não | outros bots que ele pode chamar (usado a partir da fase 3) |
| `pasta_saida` | não | subpasta em `NIGHT_DATA/bots/` onde ele escreve; padrão o próprio nome |
| `voz` | não | voz no chat de voz e na reunião: alloy, ash, ballad, coral, echo, sage, shimmer, verse, marin ou cedar (`NIGHT_VOZES_EXTRA` aceita outras); sem ela, a voz padrão do NIGHT |

## Corpo

Seções `# Papel`, `# Entradas`, `# Saída`, `# Pronto quando` e `# Nunca`. As cinco são obrigatórias: sem elas o
registro recusa o bot, porque é com elas que a conferência (fase 2) decide se a entrega está pronta.

Opcionais: `# Pode`, `# Pergunta antes` e `# Personalidade` (até 800 caracteres: o jeito de falar, que vale no texto
e na voz; não muda o formato da resposta nem as regras).
