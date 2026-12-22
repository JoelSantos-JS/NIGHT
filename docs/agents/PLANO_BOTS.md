# Plano dos bots do NIGHT: o que foi feito e o que falta

Documento de passagem, para quem for revisar ou continuar (outro agente ou pessoa) sem o contexto da conversa.
Branch: `feat/runtime-bots`. A `main` não foi tocada. O desenho completo está em `docs/agents/GUIA_BOTS.md`;
as decisões ficam em `docs/DECISIONS.md` (D-023 em diante); o passo a passo para testar no PC do Joel em
`docs/agents/bots.md`.

Atualizado: 22/12/2026, rodada de testes.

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

## Rodada de testes (22/12/2026)

O Joel liberou testar tudo, tirar o modelo local e seguir com a lista. Testado aqui com as CLIs de verdade, sem login
(Claude Code 2.1.355, Codex 0.156 a 0.179), e com o NIGHT inteiro rodando com CLIs falsas.

| Achado | Conserto |
|---|---|
| 9 das 10 vozes dos bots (coral, ash...) são do protocolo v2, e o NIGHT abre a voz no v3: o Codex recusava e a conversa com o bot e a reunião não abriam | vozes do v3 no BOT.md; nome antigo é convertido; voz que o Codex não conhece sai do pedido (`voz-ao-vivo.ts`, `registry.ts`) |
| Do Codex 0.174 em diante a voz por sessão deixou de existir (usa a da conta): todos os bots falam igual | a sessão abre e o painel avisa; entre as versões baixadas, o NIGHT prefere a mais nova abaixo da 0.174 |
| Pedido grande ia no argumento da CLI; no Windows o limite é 32.767 caracteres, e o resumo de vídeo longo passa de 60 mil | `src/agents/processo.ts`: acima de 8 mil caracteres vai pela entrada padrão |
| Acento cortado entre dois pedaços da saída virava "�" | a saída é lida como UTF-8 inteiro |
| Ver vídeo abria o Claude com o ambiente inteiro: uma `ANTHROPIC_API_KEY` no PC cobraria por API | `agentEnv()`, como nas outras chamadas; o mesmo na ponte da voz |
| A regra "não invente dado da oferta" só ia para o modelo local; o Claude e o Codex não recebiam | vai junto com os dados da oferta para quem responder |
| Codex instalado pelo npm não era achado (só o da extensão do VS Code) | `findCodexBin` procura no npm e no PATH |

Conferido: todas as flags usadas (bots, conversa, juiz) são aceitas pelas duas CLIs. **Ainda precisa do login do Joel:** se
o modelo abre as skills e as imagens, várias sessões de voz ao mesmo tempo, e o nome da ferramenta de leitura da Meta.

**Modelo local fora (D-034).** Saiu `src/local-llm/`. A frase ambígua é classificada pelo Claude haiku (reserva: Codex);
`NIGHT_CLASSIFICADOR=off` deixa só as regras. Se o Claude e o Codex falharem na conversa, entra o DeepSeek (se houver
chave) ou um aviso claro. `NIGHT_CHAT=local`, `NIGHT_LOCAL_MODEL`, `OLLAMA_HOST_URL` e `NIGHT_LLM_*` não valem mais.

## Rodada do DougBot (20/12/2026)

O Joel leu o estudo do DougBot (`/mnt/project-files/night/dougbot.md` no projeto do Claude; o DougBot é AGPL-3.0, então
só ideias, nada de código) e pediu: "só foca nas coisas importantes, e depois vamos ver o instalador". Feito na ordem
de prioridade da lista:

| Item | O que ficou | Arquivos |
|---|---|---|
| 1. Rotinas por bot | `# Rotinas` no BOT.md (`- nome: seg-sex 07:30 \| pedido`). Nascem pausadas; só o painel liga (token). Mudou a linha, o hash muda e volta a pausar. Rodam só na janela com a trava, sem atropelar pedido do mesmo bot, com o aviso "sem o Joel olhando: não gaste, não publique". Fim de cada uma vai para o `night_novidades` (tela NIGHT). `NIGHT_ROTINAS=off` desliga. | `src/bots/rotinas.ts`, migração 021, `server.ts` (Decisões), `bootstrap.ts` |
| 2. Bot Tráfego (só lê) | O NIGHT lê a conta (ontem e 7 dias, por anúncio) com UMA ferramenta de leitura e calcula em código CPA, CTR contra a semana, fadiga e venda real (arquivo `trafego/vendas.csv` na pasta de dados). O bot recebe a tabela como dado e não tem acesso à Meta. Sem conta, sem login ou com erro: "NÃO LIDO: motivo". Vigia da Biblioteca com os termos de `trafego/vigia.txt`. 3 rotinas (manhã 07:30, fim do dia 18:30, vigia 06:30), pausadas. Regra dura: "pausei", "aumentei", "cerca de R$" voltam com o conserto. | `bots/trafego/`, `skills/ler-resultados/`, `src/ads/metricas.ts`, `src/ads/leitura-trafego.ts`, `meta-reader.ts` (`conta`) |
| 3. Revisor e teto | Bot `revisor` olha os quadros do vídeo (ou a imagem), os textos e a página e grava `revisao.json` com PASSA, AVISA ou BLOQUEIA preso ao hash (bytes da mídia + textos + destino). A montagem recusa peça sem revisão, bloqueada ou mudada depois. AVISA passa e volta na resposta. Botão "Pedir revisão" no painel. Teto do dia e do mês em centavos em `trafego/teto.json` (só o Joel edita; o teto fixo de R$ 200 continua). Só o código do NIGHT escreve na Meta; nenhum bot tem ferramenta da Meta (teste). | `src/ads/revisao.ts`, migração 022, `bots/revisor/`, `campaign.ts`, `coordinator.ts` (decisão `revisar`) |
| 4. MCP com estado e controle | `night_status` (quem trabalha, há quanto tempo, a ferramenta de agora, tarefas bloqueadas e o que espera o Joel no painel), `night_tarefas`, `night_mudar_rota` (para a rodada e recomeça com a nota, sem perder arquivos), `night_cancelar` (só bot; Radar, vídeo e campanha seguem no painel), `night_arquivos`, `night_ler_arquivo` (só dentro da pasta do bot, só texto, nada escondido, sem link para fora). Botão "Parar" no painel para bot trabalhando. | `orquestra.ts`, `runner.ts` (`aoVivo`), `server.ts` |
| 7. Desbloqueia | Bloco final ganhou a linha `Desbloqueia:`; bloqueado sem ela volta uma vez. Quem recebe bloqueado não refaz: o fechamento manda levar ao Joel, e a mensagem do fim diz "Precisa de você". | `prompt.ts`, `checagem.ts`, `orquestra.ts` |
| 9. Teto de tokens e pausa | `NIGHT_TETO_TOKENS_DIA`: com mais tokens novos (fora do cache) em 24 h, rotina não roda e avisa uma vez; o que o Joel pede continua. Botão "Pausar todas" as rotinas. | `rotinas.ts`, `uso-store.ts` |
| 12. Reunião calada | Na reunião de voz os bots ficam calados: o Dr. Night avisa "radar tem a fala pronta" e o bot fala quando o Joel chama ("fala, radar"). `NIGHT_REUNIAO_CALADOS=off` volta ao modo antigo. | `voz-bots.ts` |
| 16. Vazamento | Teste falha se BOT.md ou skill tiver e-mail, telefone, CPF, CNPJ, cartão ou chave de API. | `tests/vazamento.test.ts` |

Achado no caminho: a janela de voz (`pnpm night:voz`, a do `Night.cmd`) e a de texto subiam o painel sem os bots, o
Dr. Night e a base de vídeos; só o `night:servidor` tinha. Corrigido em `voice.ts` e `cli.ts`.

O que tinha ficado de fora entrou em 22/12 (o Joel: "todas as coisas que a gente discutiu nesse final de semana
inteira, começa a resolver"):

| Item | O que ficou | Arquivos |
|---|---|---|
| 5. Objetivo do pedido | O bot abre com `Objetivo:` e 1 a 3 `Checagens:` e responde cada uma no fim (`Checagem 1: sim, ...`). Pronto com checagem sem resposta ou com "não" volta. Sem abertura, não volta por isso. O plano fica em `conferencia.plano` (sem migração) e o juiz o lê. | `prompt.ts`, `transcricao.ts` (`lerPlano`), `checagem.ts` |
| 6. Prova da gravação | `conferencia.prova`: arquivos escritos e comandos rodados, com o que falhou, tirados da gravação. Verificação cuja última vez falhou não deixa passar (código 2 = sem navegador, deixa). Arquivo citado no Resultado que não existe na pasta volta ao bot. | `transcricao.ts` (`provaDaGravacao`), `runner.ts` (`arquivosQueFaltam`) |
| 8. Bot em círculo | Lê a saída ao vivo: a mesma chamada inteira 4 vezes sem escrever nada no meio, o mesmo erro 3 vezes ou 6 erros seguidos param a rodada. Volta uma vez mandando mudar de caminho; na segunda, vai para o Joel. | `circulo.ts`, `runner.ts` |
| 10. Problemas num lugar só | Em Decisões: bot com pergunta (campo de resposta e "Responder e continuar"), travado ou interrompido (NIGHT fechou no meio), dos últimos 7 dias, com "Tentar de novo" e "Dispensar". Repete na mesma tarefa, do pedido original. Só com o token do painel. O que o Joel parou não entra. | `orquestra.ts` (`problemas`, `tentarDeNovo`, `dispensar`), `server.ts`, `tela/ (era painel-ui.ts)` |
| 11. Aviso de rotina | O mesmo problema avisa uma vez, fica como "Rotina com problema" e some quando a rotina volta a rodar bem. | `rotinas.ts` |
| 14. Regra na conversa | "regra pro bot design: nunca use roxo", "regra para todos os bots: ...", "quais regras o bot design tem?", "tira a regra 2 do bot design". Guarda as palavras do Joel em `bots-regras.json` na pasta de dados (não na skill: o arquivo da skill é do repositório e o bot não pode mudá-lo). Vai no prompt e para o juiz. Voz ao vivo e tela não criam regra. | `regras-do-dono.ts`, `router.ts`, `coordinator.ts` |
| 15. Estimativa e mudança | "Costuma levar uns N min" (mediana dos últimos pedidos, com 3 ou mais). "muda o pedido do design: ..." e "para o bot design" na conversa. | `orquestra.ts`, `router.ts` |

O 13 (Telegram) espera o sim da VPS.

Não testado aqui (precisa do PC do Joel): o nome real da ferramenta de leitura da conta na Meta
(`NIGHT_META_CONTA_TOOL`; o padrão é a mesma de insights), o revisor abrindo as imagens pelo Read, e o download das
peças pelas URLs reais.

## Instalador (22/12/2026)

Passos do plano em `dougbot.md`: 1 banco embutido, 2 pasta, 3 app Electron, 4 conexão do Claude e do Codex, 5 login do
dono, 8 entrar pelo endereço e 9 aviso das rotinas estão feitos. 7 (atualização) está pronto no código e espera o lugar
das versões. 6 (celular) espera o Telegram ou o Tailscale, com o sim do Joel. Tudo em `desktop/README.md`, D-036 e D-037.

## Onde parou (19/12/2026, 14:47)

O Joel pediu para parar aqui. Tudo está na branch `feat/runtime-bots`, com push (último commit da Fase 7 completa:
`f9c7a77`); a `main` não mudou e nada foi mesclado. A VPS e o celular (Telegram) não começaram e esperam o sim dele.
Nada foi instalado no PC dele (yt-dlp, Deno). Antes de mesclar: revisão do Codex e do outro Claude com os riscos do fim
deste arquivo, e um teste no PC com os logins reais (CLIs, voz em várias sessões, Claude abrindo imagens).

## Estado por fase

| Fase | Estado | Commit |
|---|---|---|
| 1. Runtime de bot | feita | `0b1d905` |
| 2. Conferência | feita | `e80cc2e` |
| 3. Bots conversando | feita | `dc902b8` |
| 4. Dr. Night | feita | `956fd64` |
| 5. Testes de skill | feita | `63b23e2` |
| 6. Regras duras | feita | `9a24578` |
| 7. Transcrição de vídeos | feita: legenda, áudio e imagem | `caa8298`, `f9c7a77` |
| 8. Economia de tokens | feita a primeira parte | `a91f7a9` |
| VPS e celular (Telegram) | falta | |
| Bíblia de cada projeto | falta | |
| Voz por bot (pedido de 19/12) | feita | `da74f49` |
| Rodada do DougBot (20/12) | itens 1-4, 7, 9, 12, 16 | `b84a6a3` a este |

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

## Fase 4: Dr. Night (feita)

- Bot `bots/dr-night/BOT.md` (só lê), skills `skills/dr-leitura` e `skills/criar-bot`, `bots/agenda.json`.
- Migração 017 (`dr_propostas`, `dr_leituras`); `src/bots/dr/store.ts`.
- `src/bots/dr/sinais.ts`: sinais por rodada e classes com 2+ pedidos diferentes.
- `src/bots/dr/propostas.ts`: modelos fixos (skill ignorada, sem prova, verificação esquecida → regra dura) e o bot
  dr-night para o resto (bloco ```dr_proposta).
- `src/bots/dr/aplicar.ts`: travas no código, aplicar com a versão anterior guardada, desfazer.
- `src/bots/dr/dr.ts`: leitura (calada sem novidade), conversa 1 a 1, decisão, autoaprovação (desligada; depende da
  fase 5), auditoria das rotinas, passada da semana, criar bot.
- `src/bots/agenda.ts`: rotinas na janela com a trava. `BotRunner.recarregar()`.
- Roteador: `bot-create`, `dr-status`, `dr-run`. Coordenador: `Decisao` `{ tipo: 'proposta' }` só pelo painel.
  Servidor: propostas em Decisões, `lerDecisao` aceita `proposta`.
- **Diferenças do guia:** entrevista de criar bot de uma vez só; o "teste" da proposta ainda não existe (fase 5), então
  toda proposta vai ao painel e a autoaprovação nunca dispara; a métrica é a classe voltar ou não a aparecer, não os
  números de negócio (vendas, custo por venda) que o guia cita.
- **Revisar:** o aplicador grava no repositório do NIGHT; os avisos do Dr. Night hoje só vão para o console (o canal
  do celular é a parte VPS); a conversa 1 a 1 gasta uma rodada por proposta.
- **Falta da fase 4:** ideias de negócio do Dr. Night (até 3 por semana, lendo a base de vídeos e as campanhas);
  métricas de negócio no "norte" dele; lista de "aceitas / rejeitadas / para depois" no painel (hoje só as abertas e
  as aplicadas da semana); `manter-verificacao` (consertar o mapa toda semana); dividir bot com assunto misturado.

## Fase 5: testes de skill (feita)

- `src/bots/avaliar.ts`: `avaliar()` roda a versão atual (A) contra a nova (B) em cada caso e motor. Passos:
  registro gravado antes (`registro-<data>.json` com hipótese, hash das versões e casos), cópia de `bots/` e
  `skills/` por versão, pasta de trabalho nova e com nome neutro por rodada (nada de "teste" no caminho), checagens por
  código (`arquivo`, `contem`, `nao_contem` com `*` e `**`, `skill_aberta` pela gravação, `status`,
  `resposta_contem`), juiz de outro fornecedor só com `rubrica.md`, rótulos X/Y e as duas ordens (viés de posição se
  anula), resultado em `decisoes.tsv`. Veredito: promover (B passou em mais casos, ou empatou e o juiz preferiu B),
  aparar (empate) ou rejeitar.
- `lerCasos` recusa pedido que fala em teste ou avaliação. `checarSkill` faz as checagens fixas de `skills/CHECK.md`.
- `avaliarDescricao`: frases que devem e que não devem chamar a skill (`testes/gatilhos.json`).
- `scripts/avaliar-skill.ts`, `pnpm skill:avaliar <skill> [--nova <pasta>] [--motores claude,codex]
  [--repeticoes 1] [--gatilhos | --checar]`. Sem `--nova`: bots sem a skill contra bots com ela.
- Casos prontos: `skills/verificar-design/testes/` e `skills/verificar-marketing/testes/` (3 casos, rubrica, 6
  frases de gatilho cada).
- **Dr. Night:** `DrOptions.testar` e `testadorDeProposta`. Antes do painel, a proposta que muda arquivo roda contra a
  versão atual (casos reais que motivaram a proposta primeiro, depois `skills/<x>/testes` ou `bots/<x>/testes`, até 5).
  Perdeu ou empatou: fica "recusada" com o placar e não aparece. Venceu: vai ao painel com o placar, e só então a
  autoaprovação pode disparar. Teste que quebra: vai ao painel sem placar (nunca autoaprovada). Liga com
  `NIGHT_DR_TESTAR=on` (gasta cota); resultados em `NIGHT_DATA/dr/testes`.
- **Diferenças do guia:** 3 frases de cada lado no gatilho, não 20; não reescreve a descrição sozinho (só mostra os
  erros); os casos das mudanças do Dr. Night só exigem "pronto" nos pedidos reais.
- **Revisar:** nada disso rodou com as CLIs de verdade. Primeiro uso sugerido no PC: `pnpm skill:avaliar
  verificar-design --checar`, depois `pnpm skill:avaliar verificar-design --motores claude` (3 casos x 2 versões = 6
  rodadas). As voltas da conferência ficam desligadas no teste (`maxVoltas` 0) para medir a primeira tentativa e gastar
  menos. `placar.casos` conta casos distintos; a autoaprovação pede 3+, então proposta com só 2 casos reais e sem
  casos de exemplo nunca se aprova sozinha.
- **Falta da fase 5:** casos para as outras skills e bots (chefe, radar, produto, campanha, vídeo); 20+20 frases de
  gatilho; reescrita da descrição com até 5 tentativas; repetições com média e desvio.

## Fase 6: regras duras (feita)

- `src/bots/regras.ts`: esquema de entrega por bot (`bots/<bot>/saida.schema.json`, JSON Schema pequeno sem
  dependência: type, required, properties, additionalProperties, items, min/max, enum, pattern, mais `x-conserto` e
  `x-proibido`), `validarEntrega` (só os arquivos que a rodada mudou), e `comandosDePublicacao` (git push, deploy,
  npm publish, scp/ssh, curl que envia, Meta) lido da gravação de qualquer motor.
- Runner (`regrasDuras` em `src/bots/runner.ts`): comando de publicação bloqueia a entrega; esquema que falha devolve
  o "pronto" ao bot com até 3 consertos escritos (volta da conferência), `por: 'regras-duras'`, lista completa em
  `conferencia.regras`. Esquema quebrado recusa o bot ao carregar.
- Esquemas: marketing (limites 40/125/30, `fonte` obrigatória, sem cura, garantia, dinheiro fácil, quilos, depoimento
  com nome, também no briefing.md), design (texto de modelo, formulário para fora, script de site desconhecido,
  promessas), produto e video (promessas).
- `bots/REGRAS.md`: cada regra e o que a garante. `pnpm regras:provar [bot]`: passa os esquemas nos arquivos que os
  bots já entregaram e procura publicação nas rodadas gravadas (só lê).
- Dr. Night: regra dura aprovada pelo Joel vira tarefa de código no projeto NIGHT (`DrOptions.tarefaDeCodigo`,
  ligada no bootstrap): o Claude faz numa worktree, o Codex revisa, o merge espera o Joel. Precisa do projeto NIGHT
  cadastrado com a pasta.
- **Diferenças do guia:** `check_media.py` não entrou porque o bot de vídeo ainda não renderiza (só roteiro); "prova
  contra o caso real" é o script mais os testes com casos montados como os reais, porque aqui não há rodadas reais.
- **Revisar:** o padrão de depoimento (aspas seguidas de travessão e nome) pode pegar citação legítima; o de `vercel`
  pega qualquer comando com essa palavra (menos `vercel.json`). A regra de script externo no design só aceita jsdelivr,
  unpkg, cdnjs e Google Fonts.
- **Falta da fase 6:** esquema do radar e da campanha (hoje entregam texto, sem arquivo); `regras:provar` mostrar o
  caso real junto da proposta do Dr. Night no painel.

## Fase 7: transcrição de vídeos (primeiro passo feito: só legendas)

- `src/transcricao/`: `fonte.ts` (YouTube, X, Instagram, TikTok; link limpo, sem lista, sem usuário e senha no link),
  `ytdlp.ts` (metadados e legenda com `--ignore-config`, link depois de `--`, nunca baixa vídeo nem áudio; erro em
  português: sem yt-dlp, login, indisponível), `legendas.ts` (escolhe a manual no idioma original, depois a automática
  original; lê VTT e SRT; tira a repetição das automáticas; parágrafos de 30 s com `[mm:ss]`), `resumo.ts` (prompt com a
  transcrição cercada como dado; JSON com resumo, 5 a 10 pontos com tempo, tags e "como usar no NIGHT"), `store.ts`
  (memória e Postgres), `servico.ts` (uma de cada vez; cada etapa grava `meta.json`, `legenda.*`, `trechos.json`,
  `resumo.json` e é pulada na retomada; pasta apagada quando fica pronta).
- Migração 018: `transcricoes` (com `numero`, `estado`, `tags_texto` para a busca) e `transcricao_trechos`, busca em
  português e inglês; o resumo em português deixa vídeo chinês achável.
- Roteador (`core/interfaces.ts` ganhou 3 intents): link de vídeo solto, "resume esse vídeo <link>" e "transcreve
  <link>" viram `video-transcribe` antes da pesquisa; "o que os vídeos falam sobre X", "busca na base de vídeos X" viram
  `video-base`; "como está/cancela a transcrição N". "Cria um vídeo como esse <link>" continua criação.
- Coordenador: resposta na hora e o resumo depois (followUp), também pela voz. MCP: `night_base_videos {busca}` e
  `night_transcricao {numero, de_s, ate_s}`.
- Bootstrap: `NIGHT_DATA/transcricoes`, resumo pelo Claude haiku da assinatura (`NIGHT_TRANSCRICAO_MODEL`,
  `NIGHT_TRANSCRICAO_RESUMO=off` desliga), `NIGHT_YTDLP` aponta o yt-dlp.
- **Precisa do sim do Joel:** instalar o yt-dlp no PC (`pip install yt-dlp` ou `winget install yt-dlp`). Para YouTube o
  yt-dlp novo pede o Deno instalado. Nada disso foi instalado.
- **Diferenças do guia:** não entrou no sistema de trabalhos (`JobKind`, `jobs`, limites): é um serviço próprio com
  fila de um, para não mexer em `core/types.ts` e no runner de trabalhos agora. Revisar se deve virar `JobKind`
  `transcricao` (retomada depois de reiniciar o NIGHT hoje só acontece quando o link é pedido de novo).
- **Fase 7 completa (pedido do Joel em 19/12): ouvir e ver o vídeo.**
  - Ouvir: sem legenda, o NIGHT baixa só o áudio (ou tira do vídeo, se já baixou), converte para WAV 16 kHz mono com
    o ffmpeg e manda ao `services/speech/night_speech/transcrever.py` (novo; faster-whisper local, modelo
    `NIGHT_TRANSCRICAO_WHISPER`, padrão small, o mesmo da voz). Trecho de baixa confiança fica marcado com "(?)", não
    apagado. Groq só com `NIGHT_TRANSCRICAO_STT=groq` (pago: cerca de US$ 0,04 por hora de áudio no
    whisper-large-v3-turbo; o áudio sai do PC). `src/transcricao/stt.ts`.
  - Ver: baixa o vídeo em até 480p (`src/transcricao/ytdlp.ts`), mede formato e cortes de cena com o ffprobe e o ffmpeg
    (reaproveita `src/video/reference.ts`), escolhe até 24 quadros (os 3 primeiros segundos, logo depois de cada corte
    e espaçados no resto; `src/transcricao/midia.ts`) e manda ao Claude haiku da assinatura, só com a ferramenta Read
    (`src/transcricao/visao.ts`, `NIGHT_VISAO_MODEL`). Volta, por quadro, a cena e o texto escrito na tela.
  - Juntar: o resumo recebe a fala e o que foi visto (os dois como dado) e, quando viu, devolve a leitura do criativo:
    gancho dos 3 primeiros segundos, ritmo, texto na tela e chamada. Base: `texto_tela`, `visual` (formato, cortes por
    minuto, quadros, criativo) e `motor_stt` (migração 020); trechos `tela` entram na busca e no `night_transcricao`.
  - Quando vê: `NIGHT_TRANSCRICAO_VER=auto` (padrão) vê vídeos de até 3 min e qualquer um quando o Joel pede
    ("analisa", "vê", "olha", "assiste", "criativo", "o que aparece"); `on` sempre; `off` nunca. Pedir para ver um vídeo
    já transcrito sem imagem refaz com a imagem.
  - Testes com o ffmpeg de verdade (vídeo gerado: corte, quadros de 512 px, áudio 16 kHz) e com yt-dlp, Whisper e
    visão falsos. `services/speech/tests/test_transcrever.py` testa o Python sem o modelo.
  - **Não testado aqui:** yt-dlp, Whisper e o Claude com imagens de verdade (precisa do PC). O Claude haiku abrir as
    imagens com Read pela CLI é a aposta: se não ler, trocar `NIGHT_VISAO_MODEL` para sonnet. Tempo do Whisper small
    no CPU para vídeo longo.
  - **Custo:** tudo pela assinatura e de graça no PC, menos o Groq (desligado). Cada vídeo visto gasta uma chamada de
    visão com até 24 imagens pequenas (aparece no uso de tokens como `visao`).
- **Falta da fase 7:** arquivo local mandado pelo Joel (hoje só link); seção "Base de vídeos" no painel; os bots
  consultarem a base antes de criar; Gemini com vídeo direto (precisa de chave; não pus); separar quem fala.

## Fase 8: economia de tokens (primeira parte feita)

- **Medir:** `src/agents/uso.ts` (`contarUso`, `aoUsar`, leitura do `usage` do Claude e do `turn.completed` do Codex
  com `exec --json`) e migração 019 `uso_tokens` (`src/agents/uso-store.ts`). Contam: conversa (`chat`), pesquisa
  (`pesquisa`, `pesquisa-pc`), bots (`bot:<nome>`), juiz, transcrição e resumo da conversa. "Quanto gastei de token
  essa semana?" (intent `token-usage`; "hoje" = 1 dia, "mês" = 30) mostra por origem e quanto veio do cache.
- **Prefixo estável** (`src/agents/chat.ts`): persona → resumo da conversa → histórico → contexto do NIGHT (muda a cada
  mensagem) → mensagem nova. O histórico usa uma janela com âncora (`janelaAncorada`): o começo só pula de 8 em 8
  falas, então o começo do prompt fica igual entre mensagens. Fala antiga com mais de 1200 caracteres entra cortada.
  O contexto da conversa não traz mais a "conversa recente" (ia duas vezes).
- **CLI sem bagagem:** conversa e pesquisa do Claude com `--strict-mcp-config` e `--setting-sources project` (pasta
  temporária, sem configuração); pesquisa no PC com `--strict-mcp-config` (as configurações da pasta do Joel ficam).
- **Resumo da conversa:** a cada 20 falas e 20 min depois da última, o Claude haiku reescreve um resumo com seções
  fixas (Objetivo, Decisões, Estado, Próximo passo, Arquivos e links, Contexto importante), com a conversa cercada como
  dado. Resposta sem as seções é ignorada. `NIGHT_RESUMO_CONVERSA=off` desliga.
- Já existiam e contam como fase 8: checagem barata antes das rotinas do Dr. Night; freios de rodada entre bots; bots
  sem MCP; juiz e resumo no modelo barato.
- **Não testado aqui:** os números reais de cache (medir uma semana e comparar); se `--setting-sources project` e
  `--strict-mcp-config` funcionam na versão do Claude do PC na conversa (os bots já usam os mesmos); se o Codex com
  `--json` continua gravando a resposta no `-o`.
- **Revisar:** `core/interfaces.ts` ganhou o intent `token-usage`; o histórico guardado do coordenador passou de 12 para
  24 falas (a janela mostra de 8 a 15); o resumo vive na memória do coordenador e não volta depois de reiniciar.
- **Falta da fase 8:** persona no prompt de sistema (`--system-prompt` troca o prompt grande do Claude Code; não pus sem
  testar a flag no PC); desligar o MCP do Codex na conversa e na pesquisa; guardar o resumo no banco (`chat_resumo`);
  saída longa com id para reabrir; modo script para passo repetitivo; caderno por bot; mostrar o uso no painel.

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

## Voz por bot (feita, pedido do Joel em 19/12)

- **BOT.md:** campo `voz` (alloy, ash, ballad, coral, echo, sage, shimmer, verse, marin, cedar; `NIGHT_VOZES_EXTRA`
  aceita vozes novas) e seção opcional `# Personalidade` (até 800 caracteres). A personalidade entra no prompt do bot
  depois do Papel (muda o jeito de escrever, não o formato) e na regra da voz. Vozes desde 22/12 (nomes do
  protocolo v3): chefe arbor, design juniper, marketing breeze, radar ember, produto vale, campanha sol, video maple,
  dr-night cove, revisor spruce, trafego marin. A voz geral do NIGHT
  continua `NIGHT_VOZ_LIVE_VOICE`.
- **Chat de voz com um bot** (`src/app/voz-ao-vivo.ts`, `OpcoesDaSessao`): a sessão abre com a voz do bot e uma regra
  própria (`regraDoBot` em `src/app/voz-bots.ts`). Tudo o que é falado vai ao coordenador como `bot <nome>, ...` com
  origem `voz`: as mesmas regras do pedido de voz (aprovar e dinheiro só pelo painel).
- **Reunião de voz** (`ReuniaoDeVoz`): a sessão do Dr. Night ouve o Joel; o pedido vira a sala de ideia da orquestra
  (`Orquestra.sala` ganhou o aviso `aoFalar` para cada visão, réplica útil e o plano do Chefe). O painel recebe o evento
  `chamar` e abre uma conexão só de ouvir para cada bot chamado (`/api/voz/falante`); o servidor abre uma sessão de voz
  por bot, com a voz dele, que só fala (`ouvir: false`, recusa pedido). Cada fala vai para a sessão do dono, uma de cada
  vez (`VozAoVivo.dizer` espera o fim da transcrição e o tempo estimado do áudio). Bot sem conexão: o Dr. Night lê a
  fala dele. "Encerra a reunião" fecha tudo; no fim da sala as vozes dos bots fecham sozinhas (cota).
- **Painel:** seletor "com quem falar" ao lado do botão de voz (NIGHT, Reunião com o Dr. Night, cada bot com a voz);
  a legenda mostra quem falou.
- **Diferenças do pedido:** o Dr. Night chama os bots da sala de ideia (radar, produto, marketing, design, e o Chefe
  fecha o plano) ou os que o Joel citar; a reunião é sobre uma ideia por vez. O Joel interrompe falando com o Dr. Night;
  pedidos durante a reunião vão ao NIGHT normal.
- **Não testado aqui (precisa do login do ChatGPT no PC):** se a OpenAI aceita várias sessões de voz ao mesmo tempo na
  mesma conta (a reunião abre até 6); se `appendSpeech` fala o texto palavra por palavra na voz pedida; se o fim da
  transcrição chega perto do fim do áudio (se as vozes se atropelarem, subir `msPorCaractere`); quanto da cota de voz
  cada reunião gasta; se o navegador toca vários áudios ao mesmo tempo sem pedir clique.
- **Falta:** o bot responder no chat de voz sem rodar uma tarefa inteira (hoje "oi" vira uma rodada do bot); a
  reunião sobre um projeto já aberto (com o quadro); escolher a voz pelo painel.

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
- Do feed (@franklimgui): o Claude Code otimizando campanha de Meta Ads com bidcap a cada 4 h, com um arquivo de
  regras e prints de cada leitura. Para o bot Campanha: ele lê e propõe a mudança com o print; aplicar continua só com
  o "aprovo" do Joel, campanha por campanha (nada de mexer em orçamento sozinho).
- Do feed (time de bots da Orca): 4 bots com missão e horário fixo que pedem revisão um ao outro antes de entregar.
  No NIGHT: rotinas por bot na agenda (fase 4) e um passo "pede revisão a X" antes do pronto, usando o night_mandar.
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
9. **Rotinas rodam sozinhas** (rodada do DougBot): só depois do sim no painel, mas cada uma gasta cota. Ligar o
   `NIGHT_TETO_TOKENS_DIA` antes de ligar várias.
10. **Revisor baixa a mídia na hora de montar** para conferir o hash: URL lenta ou fora do ar recusa a montagem (de
    propósito). Revisar se o Joel prefere guardar a mídia baixada.
11. **`night_cancelar` e `night_mudar_rota` valem pelo MCP**, diferente das outras decisões: parar um bot não gasta nem
    publica. Radar, vídeo e campanha continuam cancelando só pelo painel.
