# Bots do DarkLune

Cada pasta aqui é um bot: um `BOT.md` com o cabeçalho (nome, motor, skills, autonomia, com quem fala) e o texto com
papel, entradas, saída, "pronto quando" e "nunca". O DarkLune lê esta pasta ao iniciar (`src/bots/registry.ts`) e roda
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
| `web` | não | `sim` = pesquisa na internet |
| `navegador` | não | `sim` = navegador próprio, que você vê e pode assumir |
| `cria_bots` | não | `sim` = monta bots e habilidades novos, cada um com o seu sim |
| `modelo`, `provedor`, `reserva` | não | modelo do motor; outra IA cadastrada em Ajustes; motor que assume no limite |
| `conectores`, `limite_mes`, `cor`, `icone` | não | ferramentas conectadas; teto de tokens por mês; aparência |
| `voz` | não | voz no chat de voz e na reunião: juniper, maple, spruce, ember, vale, breeze, arbor, sol, cove, marin e as outras de `VOZES` em `src/bots/registry.ts` (`NIGHT_VOZES_EXTRA` aceita novas; nome antigo, como coral, vira a voz nova); sem ela, a voz padrão do DarkLune |

## Corpo

Seções `# Papel`, `# Entradas`, `# Saída`, `# Pronto quando` e `# Nunca`. As cinco são obrigatórias: sem elas o
registro recusa o bot, porque é com elas que a conferência (fase 2) decide se a entrega está pronta.

Opcionais: `# Pode`, `# Pergunta antes` e `# Personalidade` (até 800 caracteres: o jeito de falar, que vale no texto
e na voz; não muda o formato da resposta nem as regras).

## Rotinas

`# Rotinas` (opcional) lista o que o bot faz sozinho, uma linha por rotina:

```
- manha: seg-sex 07:30 | Leia os resultados de ontem e dos últimos 7 dias.
- fechamento: dia-1 09:00 | Feche o mês.
```

Dias: `seg-sex`, `seg,qua`, `todo-dia`, `sab` ou `dia-1` (dia do mês, até 28). No máximo 8 rotinas por bot e 600
caracteres por pedido. Toda rotina nasce **pausada**: só roda depois que você liga no painel (Decisões, "Ligar").
Frase, voz, tela do OpenBot ou outro bot não ligam rotina. Mudou a linha no BOT.md (dia, hora ou pedido), ela volta a
ficar pausada até um novo sim. Roda só na janela com a trava, uma de cada vez, nunca por cima de um pedido do mesmo bot,
e o bot recebe o aviso de que está sem você olhando: não gasta, não publica, não manda nada para fora. O fim de cada
rotina aparece no `night_novidades` da tela DarkLune. `NIGHT_ROTINAS=off` desliga todas.
