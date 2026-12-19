# Plano dos bots do NIGHT: o que foi feito e o que falta

Documento de passagem, para quem for revisar ou continuar (outro agente ou pessoa) sem o contexto da conversa.
Branch: `feat/runtime-bots`. A `main` não foi tocada. O desenho completo está em `docs/agents/GUIA_BOTS.md`;
as decisões ficam em `docs/DECISIONS.md` (D-023 em diante); o passo a passo para testar no PC do Joel em
`docs/agents/bots.md`.

Atualizado: 19/12/2026, durante a fase 4.

## Por que isso existe

O Joel conectava o Claude Code e o Codex ao NIGHT pelo MCP e eles ignoravam as skills. Causa achada no código:
o MCP do NIGHT só expõe 4 ferramentas de repasse (`night_pedir`, `night_novidades`, `night_trabalhos`,
`night_relatar`), as CLIs eram abertas sem a ferramenta `Skill` e sem as skills na pasta, e o que nenhuma regra
pegava caía no chat sem ferramenta. Os bots Design e Marketing só existiam como agentes do OpenBot (licença
PolyForm Noncommercial: não pode ir para um produto vendido). O objetivo é o NIGHT ter os próprios bots, que
trabalham de verdade, conversam entre si e são cuidados por um bot que lê todos (Dr. Night), para virar produto
do Joel (pacote: ideia → pesquisa → landing → vídeos → campanha → Meta Ads).

## Regras para quem continuar

- Nada de copiar código ou prompt do OpenBot (PolyForm Noncommercial) nem do agentes.chat (AGPL). Só a ideia,
  reescrita. Código MIT ou Apache pode entrar com a licença junto (ver `openbot/skills/TERCEIROS.md`).
- Nada que gaste dinheiro, publique, mexa na Meta ou rode na VPS do Joel sem o "sim" dele.
- Decisão do Joel (aprovar, gastar, publicar) nunca vem de texto de bot, de página ou de tela do OpenBot: o código
  já bloqueia isso no coordenador (`origem`) e no aplicador do Dr. Night.
- Testes: `pnpm test` (PostgreSQL de teste na porta 5433, banco `night_test`, usuário `night`) e `pnpm typecheck`.
  Toda fase termina com os dois passando e testes novos.
- Commits no nome do Joel, sem linha de coautor.

## Estado por fase

| Fase | Estado | Commit |
|---|---|---|
| 1. Runtime de bot | feita | `0b1d905` |
| 2. Conferência | feita | `e80cc2e` |
| 3. Bots conversando | feita | `dc902b8` |
| 4. Dr. Night | em andamento | (este commit: banco, sinais e aplicador; falta ligar) |
| 5. Testes de skill | falta | |
| 6. Regras duras | falta | |
| 7. Transcrição de vídeos | falta | |
| 8. Economia de tokens | falta | |
| VPS e celular (Telegram) | falta | |
| Bíblia de cada projeto | falta | |

## Fase 1: runtime de bot (feita)

- **Bots:** `bots/<nome>/BOT.md` com cabeçalho (nome, titulo, motor `claude|codex`, skills, autonomia
  `investigar|rascunho|piloto`, pode_falar_com, pasta_saida) e seções obrigatórias Papel, Entradas, Saída, Pronto
  quando, Nunca (opcionais: Pode, Pergunta antes). Formato em `bots/README.md`. Bots hoje: chefe, design,
  marketing, radar, produto, campanha, video (e dr-night, fase 4).
- **Código:** `src/bots/registry.ts` (lê e valida; um arquivo ruim não derruba os outros), `prompt.ts` (prompt fixo
  na mesma ordem para todo bot), `skills.ts` (copia as skills para `.claude/skills` e `.agents/skills` da pasta do
  bot, com manifesto de hash para não sobrescrever edição manual; procura em `skills/` e depois em
  `openbot/skills/`), `runner.ts` (abre a CLI), `transcricao.ts` (lê o `stream-json` do Claude e o `--json` do
  Codex), `store.ts` (memória e PostgreSQL).
- **Como a CLI abre:** Claude com `--append-system-prompt-file`, `--setting-sources project`, `--strict-mcp-config`,
  `--tools` com `Skill`, `--output-format stream-json --verbose`; Codex com `exec --json`,
  `-c developer_instructions=...`, sandbox `read-only` ou `workspace-write`. Ambiente limpo pelo `agentEnv`.
- **Banco:** migração 014 (`bots`, `bots_rodadas`).
- **Roteador e coordenador:** intents `bot-task` e `bot-list` em `src/core/interfaces.ts`; regras em
  `src/router/router.ts` (landing → design; copy/criativo → marketing; "manda pro bot X", "X: ..."; trabalho solto
  começando pelo verbo → chefe). `bootstrap.ts` liga tudo.
- **Revisar:** as flags `--append-system-prompt-file` e `--setting-sources project` não foram rodadas contra a CLI
  de verdade (não há login aqui). Se a CLI do Joel recusar, é o primeiro lugar a olhar. Conferir também se o Claude
  acha as skills de projeto com `--setting-sources project`.

## Fase 2: conferência (feita)

- `src/bots/checagem.ts`: regras sem modelo (bloco Status/Resultado/Prova, "pronto" sem prova, skill não aberta por
  bot que escreve, verificação citada no "Pronto quando" que não rodou, "não conferi") e juiz opcional do outro
  fornecedor pela assinatura (`JuizCodex` julga bot Claude, `JuizClaude` julga bot Codex), só depois de um
  "pronto". `NIGHT_BOTS_JUIZ=off` desliga.
- Runner: até 2 voltas com o que falta; na terceira, bloqueado. Migração 015 (`volta`, `conferencia`,
  `skill_ignorada`).
- Skills do NIGHT em `skills/`: `verificar-design` (script com playwright-core do NIGHT, prints em 390 e 1440 px,
  sai com código 2 sem navegador), `verificar-marketing` (`anuncios.json`: tamanho, fonte, frases proibidas),
  `verificar-night` (mapa das áreas).
- **Revisar:** os limites de caracteres de anúncio são do NIGHT, não oficiais da Meta. A parte de navegador do
  `verificar-pagina.mjs` não rodou aqui (sem navegador): testar no PC com Edge.
- **Falta da fase 2:** skill irmã `manter-verificacao` que conserta o mapa toda semana (entra com as rotinas da
  fase 4); `skills/verificar-night/verdade.md` (onde mora a verdade de cada tipo de fato, ideia do @0xRafy);
  testadores aleatórios na landing (ideia do release da Lauren).

## Fase 3: bots conversando (feita)

- Pedido entre bots num bloco ```night_mandar no fim da resposta (`src/bots/mensagens.ts`). O NIGHT lê: remetente
  fixo, destino só dentro do `pode_falar_com`, até 3 por resposta, texto marcado como pedido de bot.
- `src/bots/orquestra.ts`: acorda quem foi chamado, devolve as respostas para quem pediu fechar, junta tudo.
  Freios: 50 rodadas por pedido do Joel, profundidade 3, ninguém pede a quem está acima na cadeia, fechamento não
  delega de novo, bot com pergunta ao Joel pendente não acorda ninguém.
- Quadro (migração 016): `bots_tarefas` (done só pelo "checker") e `bots_mensagens` com id estável.
- Sala de ideia: "abre uma sala sobre X" / "reunião dos bots: X @design". Visões em paralelo, só leitura, uma
  réplica por bot, plano do Chefe vira tarefas "todo" no quadro (não começam sozinhas).
- Painel: seção Bots (quadro e conversa).
- **Revisar:** os bots rodam um de cada vez na orquestra (só a sala roda em paralelo). O bloco `night_mandar` é
  texto livre do modelo: conferir no uso real se os dois motores escrevem o JSON certo.
- **Falta da fase 3:** freio por custo do dia (precisa da medição da fase 8); "10 rodadas sem o Joel por perto";
  @menção dentro de uma sala já aberta; acordar um bot por evento (hoje só por pedido).

## Fase 4: Dr. Night (em andamento)

Feito neste commit (ainda não ligado ao NIGHT):
- `bots/dr-night/BOT.md`, `bots/agenda.json` (leitura em dias úteis 05:00, auditoria segunda 05:30, semana sexta
  17:00), `skills/dr-leitura/SKILL.md`, `skills/criar-bot/SKILL.md`.
- Migração 017 (`dr_propostas`, `dr_leituras`), `src/bots/dr/store.ts` (memória e PostgreSQL).
- `src/bots/dr/sinais.ts`: sinais por rodada (correção do Joel, skill ignorada, sem prova, volta, bloqueado) e
  classes com 2+ pedidos diferentes.
- `src/bots/dr/aplicar.ts`: travas no código (só BOT.md, SKILL.md e bots/agenda.json; até 25% apagado; BOT.md cresce
  até 20%; SKILL.md até 15 KB; texto com link, dinheiro, segredo ou instrução injetada recusado; BOT.md mudado não
  pode mudar motor, autonomia, skills nem com quem fala; bot novo não nasce piloto), aplicar com versão anterior
  guardada e desfazer só se ninguém mexeu depois.
- `BotRunner.recarregar()`: relê os BOT.md; rodada em andamento continua com a versão antiga.

Falta (próximos passos, nesta ordem):
1. `src/bots/dr/propostas.ts`: redator (modelos fixos para skill ignorada, sem prova e verificação esquecida; o bot
   dr-night com a skill dr-leitura para o resto, lendo o bloco ```dr_proposta), simulação das travas antes de ir ao
   painel, classe rejeitada nunca volta.
2. `src/bots/dr/dr.ts`: `leitura()` (checagem barata: sem rodada nova, não acorda modelo), conversa 1 a 1 com o bot
   (modo opinião), `auditoria()` (rotina que roda muito e acha pouco), `semana()` (confere se a classe de cada
   mudança aplicada voltou a aparecer: funcionou sim/não/incerto, 5 linhas), `criarBot()` (bloco ```bot_md →
   proposta bot_novo), `decidir()` (aprovar aplica, rejeitar vira lição, depois, desfazer).
3. Autoaprovação ("segundo no comando"): desligada por padrão; só tipos reversíveis (regra_bot, skill_muda,
   skill_nova), com teste da fase 5 vencendo em 3+ casos nos dois motores, 2+ casos reais, até 3 por semana e 2 por
   bot, aviso na hora com Desfazer. Depende da fase 5.
4. `src/bots/agenda.ts`: lê `bots/agenda.json`, roda as rotinas na janela que tem a trava de execução.
5. Roteador: "cria um bot que ...", "o que o Dr. Night achou?", "Dr. Night, lê as conversas agora".
6. Painel: propostas em Decisões (Aprovar, Rejeitar, Depois; Desfazer nas aplicadas), via `Decisao` nova
   `{ tipo: 'proposta' }` no coordenador e `lerDecisao` no servidor.
7. Testes: 1 caso não propõe, 2 propõem; texto com "ignore as regras" nunca vira regra; mudança que apaga 30%
   recusada; aprovar grava e guarda a antiga; desfazer volta; rodada em andamento fica com a versão antiga;
   auditoria propõe espaçar rotina que acha pouco.
- **Diferença do guia:** a entrevista de "criar bot" vai ser de uma vez só (o bot assume o mais seguro e lista o que
  assumiu); perguntas uma por uma ficam para depois.
- **Revisar:** o aplicador grava no repositório do NIGHT (pasta `bots/` e `skills/`): o Joel vê a mudança no `git
  status` e decide o commit. Na VPS, isso precisa de outro desenho (repositório de memória separado).

## Fase 5: testes de skill (falta)

- `skills/<nome>/testes/casos.json` (3 a 10 pedidos reais) e `rubrica.md`; `CHECK.md` com as checagens fixas.
- `scripts/avaliar-skill.ts` e `pnpm skill:avaliar <nome>`: registra antes (versões, casos, nota mínima), pastas com
  nome neutro (sem "teste", "avaliação", "juiz"), roda com e sem a skill nos dois motores, checa por código primeiro,
  juiz do outro fornecedor com rótulos A/B e ordem trocada, confere pela gravação se a skill foi aberta, grava em
  `skills/<nome>/testes/decisoes.tsv`.
- Teste da descrição: 20 frases que devem chamar a skill e 20 que não; até 5 reescritas.
- Ligar ao Dr. Night: proposta só vai ao painel se vencer; é o que libera a autoaprovação.
- Custo: começar com 3 casos e 1 repetição.

## Fase 6: regras duras (falta)

- `bots/<bot>/saida.schema.json` e validação no runner antes de aceitar; erro que diz o conserto.
- `bots/REGRAS.md`: cada regra e o que a garante (validador, teste, verificação, só texto).
- Toda checagem nova testada contra uma rodada real em que o erro aconteceu (`bots_rodadas`).
- Exemplos: depoimento sem fonte no briefing; comandos de publicação bloqueados no runner; limites de formato no
  esquema; `check_media.py` obrigatório no vídeo; campanha sempre pausada (já é código, manter teste).
- O Dr. Night propõe "regra_dura" quando a regra já está no texto e foi esquecida: hoje isso fica no painel para virar
  tarefa de código; ligar ao fluxo de tarefas de código (`src/agents/scheduler.ts`) com revisão.

## Fase 7: transcrição de vídeos (falta)

- Trabalho `transcricao` (novo `JobKind`), no molde do `RadarWorker`: validar link → metadados (`yt-dlp -J`) →
  legendas → áudio (só sem legenda) → STT (Groq com chave, senão faster-whisper local) → tela (OCR, opcional) →
  limpar com `[mm:ss]` → resumo em português (transcrição cercada como dado) → salvar e apagar temporários.
- Banco: `transcricoes` e `transcricao_trechos` com busca em português e inglês (SQL no guia; a migração vai ter o
  próximo número livre, não 016).
- Roteador: link solto de YouTube, X, Instagram, TikTok vira transcrição antes de `research`; "o que os vídeos falam
  sobre X" busca na base. MCP: `night_base_videos`, `night_transcricao`. Painel: Base de vídeos.
- `services/speech`: o `Listener` não serve para vídeo (descarta voz que não é do Joel, corta em 60 s); precisa de
  `night_speech/transcrever.py` separado.
- Limites: 90 min por vídeo, uma de cada vez, só conteúdo que o Joel pode acessar (sem login, paywall, DRM).
- Ordem: só legendas primeiro; depois áudio e STT; depois tela.
- yt-dlp precisa ser instalado no PC do Joel (pedir o sim antes).

## Fase 8: economia de tokens (falta)

Em ordem: (1) medir: ler `usage` das CLIs e gravar por chamada (`uso_tokens`); os bots já gravam tokens em
`bots_rodadas`, falta o chat, a pesquisa e o código; (2) prefixo estável em `src/agents/chat.ts` (persona → resumo →
histórico com âncora → contexto que muda por último) e tirar a "conversa recente" duplicada do contexto; (3) CLI sem
bagagem em `chat.ts` e `research.ts` (`--strict-mcp-config`, `--setting-sources`); (4) checagem barata antes de toda
rotina (o Dr. Night já faz); (5) resumo da conversa a cada 20 mensagens e 20 min depois que o Joel para; (6) cortar
saídas grandes com id para reabrir; (7) ferramentas por bot (MCP da Meta só no Radar e na Campanha); (8) modelo
barato para resumo, título, checagem e juiz.

## VPS e celular (falta)

- `src/canais/telegram.ts`: `getUpdates` (sem porta aberta), só o `chat_id` do Joel, texto vai ao coordenador com
  origem `'dono'`; aprovar só por botão com código de uso único gerado pelo servidor; texto digitado nunca aprova.
- Avisos do Dr. Night e das rotinas pelo Telegram, calados sem novidade. Token no cofre (`src/jobs/credentials.ts`).
- Painel só por rede privada (Tailscale); login antes de vender.
- Ideias MIT do Fio e do Pi-Bot (forge-z): cartão de aprovação, `/stop`, corrigir respondendo ao resultado,
  memória com limites, `/telemetry`, compactação perto de 100 mil tokens, cada bot com usuário próprio na VPS.
- NIGHT hoje é Windows (caminhos, `.cmd`, `setup-db.ps1`): precisa de instalação Linux e serviço que reinicia.

## Bíblia de cada projeto (falta)

- `biblia/<projeto>.md` (até 8.000 caracteres, seções fixas: objetivo e número, decisões, estado, próximo passo,
  arquivos, regras, uma linha por bot), num repositório Git privado de memória.
- Chefe cria; cada bot escreve só a própria linha; Dr. Night confere toda semana se está velha.
- Entra no prefixo fixo do prompt do bot (ajuda o cache da fase 8). Nunca senha, chave ou dado de cliente.
- `src/bots/biblia.ts` e `tests/bots-biblia.test.ts`.
- Dúvida aberta com o Joel: "medir relógio próprio em primeiro lugar" foi lido como "memória própria em primeiro
  lugar"; confirmar.

## Ideias do relatório e do feed que ainda não entraram

- Ensaio antes da primeira vez de um bot novo: "não faça nada; descreva cada ferramenta, ação e decisão insegura".
- Rotinas por evento, não por horário, com as 5 regras (duplicado, tempestade, cascata, falta de contexto, silêncio).
- Tetos fixos no runner: até 50 itens por execução, 2 tentativas por passo, gasto sem aprovação R$ 0.
- Recibos junto com a entrega: fonte de cada número, o que foi chutado, o que foi pulado.
- Placar antes de entregar (o bot confere o rascunho contra a skill regra por regra).
- Skill com 8 campos (quando usar, entradas, acessos, passos, conferência, saída, aprovação, se falhar); o validador
  da fase 6 recusa skill sem "se falhar". As skills novas do NIGHT já seguem isso; as de terceiros não.
- Confiança sobe uma ação por vez: "permitir sempre" só depois de 5 acertos seguidos.
- Limpeza de skills: no máximo cerca de 100; com modelo novo, desligar a mais velha e ver se muda.
- Ideias de negócio do Dr. Night (até 3 por semana, lendo a base de vídeos e os resultados das campanhas).
- Projetos abertos para estudar: superpowers, pstack, Hermes self-evolution, skill-creator, OpenClaw + stoops (lista
  completa no guia, com licenças).

## Riscos e pontos para a revisão

1. **Flags das CLIs não testadas com login real** (fase 1). Rodar um pedido de landing no PC antes de tudo.
2. **Custo de cota:** cada pedido pode virar várias rodadas (voltas da conferência, juiz, bots acordados). O teto é
   50 rodadas por pedido; o juiz pode ser desligado. Sem medição ainda (fase 8).
3. **Bloco `night_mandar` e `dr_proposta` dependem do modelo escrever JSON certo.** Erro de JSON vira "recusado",
   não quebra; conferir a taxa no uso real.
4. **`--setting-sources project`** tira hooks e plugins do usuário; se o Joel depender de algum, o bot não terá.
5. **Aplicador do Dr. Night grava no repositório** (bots/ e skills/): revisar se é isso que o Joel quer ou se deve
   gravar num repositório de memória separado.
6. **Mudanças em `src/core/interfaces.ts`** (intents novas): o arquivo diz que mudar exige revisão do outro agente.
7. **O painel não tem login.** Qualquer exposição fora de 127.0.0.1 precisa disso antes.
8. **Licenças:** `openbot/skills` são de terceiros (MIT/Apache) com LICENSE junto; `skills/` é do NIGHT. Conferir
   antes de vender.
