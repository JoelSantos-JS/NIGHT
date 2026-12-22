# Regras dos bots e o que garante cada uma

Regra que só está no texto do BOT.md o bot pode esquecer. Esta tabela mostra cada regra e o que a garante. O Dr. Eclipse
propõe mover regras da coluna "só texto" para as outras (proposta do tipo `regra_dura`, que vira tarefa de código com
revisão). Toda checagem nova é testada contra um caso real em que o erro aconteceu: `pnpm regras:provar <bot>` passa
o esquema nos arquivos que o bot já entregou e nas rodadas gravadas.

| Regra | Bot | O que garante | Onde |
|---|---|---|---|
| Não publicar, não subir, não mexer em conta (git push, deploy, npm publish, scp, curl que envia, Meta) | todos | runner: a gravação com esse comando bloqueia a entrega; Claude: ferramentas proibidas na linha de comando | `src/bots/regras.ts` (`PUBLICACAO`), `src/bots/runner.ts` (`ferramentasClaude`) |
| Escrever só na própria pasta | todos | CLI: pasta de trabalho e permissões por autonomia; Codex em sandbox | `src/bots/runner.ts` |
| Bot investigar só lê | chefe, radar, campanha, dr-night | ferramentas só de leitura (Claude) e sandbox read-only (Codex) | `src/bots/runner.ts` |
| Pronto com prova (a resposta não diz que fez o que nenhuma ferramenta fez) | todos | conferência por regras | `src/bots/checagem.ts` |
| Abrir a skill que bate com o pedido | todos | conferência pela gravação | `src/bots/checagem.ts` |
| Anúncio cabe no formato (título 40, texto 125, descrição 30) | marketing | esquema de entrega e a skill verificar-marketing | `bots/marketing/saida.schema.json`, `skills/verificar-marketing` |
| Toda promessa com fonte | marketing | esquema (`fonte` obrigatório) | `bots/marketing/saida.schema.json` |
| Sem cura, resultado garantido, dinheiro fácil ou quilos | marketing, design, produto, video | esquema (`x-proibido` e `proibido`) | `bots/marketing/saida.schema.json`, `bots/design/saida.schema.json`, `bots/produto/saida.schema.json`, `bots/video/saida.schema.json` |
| Sem depoimento com nome que o Joel não mandou | marketing, design | esquema (aspas seguidas de nome) | `bots/marketing/saida.schema.json`, `bots/design/saida.schema.json` |
| Página sem texto de modelo (lorem ipsum, R$ XX, [inserir, TODO) | design | esquema e a skill verificar-design | `bots/design/saida.schema.json`, `skills/verificar-design` |
| Página não envia formulário para fora nem carrega script de site desconhecido | design | esquema | `bots/design/saida.schema.json` |
| Página conferida no celular e no PC | design | conferência: "Pronto quando" pede a skill verificar-design | `bots/design/BOT.md`, `skills/verificar-design` |
| Vídeo 1080x1920 com áudio (`check_media.py`) | video | ainda não se aplica: o bot só escreve roteiro; entra no esquema quando ele renderizar | `bots/video/saida.schema.json` |
| Campanha sempre pausada | campanha (e o EcliBot) | código: a campanha nasce pausada | `src/ads/campaign.ts` |
| Decisão de dinheiro e aprovação só pelo painel | todos | coordenador: origem `voz` e bots não aprovam | `src/app/coordinator.ts` |
| Dr. Eclipse não muda motor, autonomia, skills nem com quem o bot fala | dr-night | aplicador com travas | `src/bots/dr/aplicar.ts` |
| Proposta do Dr. Eclipse só vale se melhorar no teste | dr-night | teste da fase 5 (`NIGHT_DR_TESTAR=on`) | `src/bots/avaliar.ts` |
| Orçamento é só sugestão | campanha | só texto | `bots/campanha/BOT.md` |
| Plano de produto separa pronto de falta | produto | só texto (conferência por modelo) | `bots/produto/BOT.md` |

## Como escrever uma regra dura

1. O arquivo que o bot entrega: ponha no `bots/<bot>/saida.schema.json` (veja o do marketing). Cada `proibido` e cada
   `x-proibido` tem o `conserto`, que é o que o bot lê na volta.
2. O que o bot roda: ponha em `PUBLICACAO` (`src/bots/regras.ts`).
3. Escreva o teste com o caso real (em `tests/bots-regras.test.ts`) e confira que ele falha sem a regra.
4. Atualize esta tabela.
