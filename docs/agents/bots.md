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

## Fase 2: conferência

9. Peça `faz a landing page da oferta 1` de novo. Na pasta da página aparece `verificacao\relatorio.json` e os prints
   `print-390.png` e `print-1440.png`. Se o bot disser pronto sem rodar a verificação, ele volta sozinho.
10. No banco: `SELECT volta, veredito, conferencia->'falta', skill_ignorada FROM bots_rodadas ORDER BY inicio DESC LIMIT 6;`
11. `NIGHT_BOTS_JUIZ=off` desliga o juiz (fica só a regra). O juiz usa a assinatura do outro (Codex ou Claude).
12. Sem Edge ou Chrome no caminho padrão, defina `NIGHT_BROWSER` com o caminho do navegador.

## Fase 3: bots conversando

13. Digite `bot chefe, organiza o lançamento da oferta 1: página, copy e plano de teste`. O Chefe divide e chama os
    outros; a mensagem do fim diz quem trabalhou e o que cada um entregou.
14. Abra o painel na seção Bots (o ícone com duas pessoas): o quadro e a conversa entre os bots.
15. Digite `abre uma sala sobre a ideia de um curso de inglês para mães`. Quatro bots opinam, o Chefe junta o plano e
    os próximos passos ficam no quadro como "a fazer".
16. No banco: `SELECT de, para, corpo->>'objetivo', resposta->>'status' FROM bots_mensagens ORDER BY criado_em DESC;`

## Fase 4: Dr. Night

17. Depois de alguns pedidos aos bots, digite `Dr Night, lê as conversas agora`. Se algum problema aconteceu em 2
    pedidos diferentes, a proposta aparece no painel em Decisões ("Dr. Night: proposta"), com prova e a mudança.
18. Aprovar grava em `bots/<bot>/BOT.md` (veja no `git status`); Desfazer volta. Rejeitar faz ele não propor de novo.
19. `cria um bot que acompanha o preço do dólar e me avisa`: o BOT.md novo vai ao painel para aprovar.
20. `o que o Dr. Night achou?` resume. As rotinas rodam sozinhas (dias úteis 5h, segunda 5h30, sexta 17h) com o NIGHT
    aberto; `NIGHT_DR=off` desliga. A autoaprovação está desligada.

## Fase 5: teste de skill

21. `pnpm skill:avaliar verificar-design --checar`: as checagens fixas (sem modelo, não gasta nada).
22. `pnpm skill:avaliar verificar-design --motores claude`: roda os 3 casos com o bot design sem a skill e com ela
    (6 rodadas, gasta cota). No fim mostra cada caso, "antes X, depois Y" e o veredito; o histórico fica em
    `skills/verificar-design/testes/decisoes.tsv`. Sem `--motores`, roda nos dois (12 rodadas).
23. `pnpm skill:avaliar verificar-marketing --gatilhos`: confere se a descrição faz o modelo abrir a skill nas frases
    certas.
24. Com `NIGHT_DR_TESTAR=on` no `.env`, toda proposta do Dr. Night que muda arquivo é testada antes de ir ao painel;
    a que não melhora fica recusada. Os resultados ficam em `NIGHT_DATA\dr\testes`.

## Voz por bot

25. No painel, ao lado de "Voz ao vivo", escolha com quem falar: NIGHT, Reunião (Dr. Night) ou um bot. Com um bot, a
    voz é a dele (por exemplo design = juniper; precisa do Codex entre 0.156 e 0.173, os mais novos usam uma voz só) e tudo o que você fala vai para ele, como "bot design, ...".
26. Reunião: escolha "Reunião (Dr. Night)", ligue e fale o assunto, por exemplo "reunião sobre um curso de inglês
    para mães". O Dr. Night diz quem vai chamar; o painel abre a voz de cada bot e cada um fala quando terminar de
    pensar (alguns minutos). Diga "encerra a reunião" para fechar antes.
27. Se as vozes falarem uma por cima da outra, ou alguma não tocar, me conte: isso não deu para testar aqui sem o login.

## Fase 6: regras duras

28. Peça ao marketing anúncios com uma promessa de "resultado garantido". A conferência devolve ao bot com o conserto
    escrito ("tem 'resultado garantido': tire o garantido...") e ele refaz. No banco, `conferencia->>'por'` fica
    `regras-duras`.
29. `pnpm regras:provar` (ou `pnpm regras:provar marketing`): mostra o que as regras pegam nos arquivos que os bots já
    entregaram e nas rodadas gravadas. Só lê.
30. As regras e o que garante cada uma estão em `bots/REGRAS.md`. Para uma regra dura aprovada no painel virar tarefa
    de código, cadastre o projeto NIGHT com a pasta (`a pasta do NIGHT é D:\...\NIGHT`).

## Fase 7: transcrição de vídeos (legendas)

31. Precisa do yt-dlp instalado no PC (`pip install yt-dlp` ou `winget install yt-dlp`; para YouTube, o Deno também).
    Se ele estiver fora do PATH, ponha o caminho em `NIGHT_YTDLP`.
32. Cole um link de vídeo do YouTube com legenda. O NIGHT responde "Comecei a transcrição 1" e, depois, o resumo com
    os pontos e os tempos.
33. `o que os vídeos falam sobre gancho?` busca na base; `como está a transcrição 1`; `cancela a transcrição 1`.
34. Vídeo sem legenda fica em espera (o áudio ainda não está ligado).

## Fase 8: economia de tokens

35. Use o NIGHT normalmente por uns dias e pergunte "quanto gastei de token essa semana?": aparece o gasto por origem
    (chat, pesquisa, cada bot, juiz) e quanto veio do cache. No banco: `SELECT * FROM uso_tokens ORDER BY id DESC LIMIT 20;`
36. Converse mais de 20 mensagens: o resumo da conversa passa a ir junto (veja o "Contexto importante" pedindo ao
    NIGHT "o que a gente decidiu até agora?"). `NIGHT_RESUMO_CONVERSA=off` desliga.
37. Se a conversa com o Claude começar a falhar logo depois de atualizar, me conte: as flags novas são
    `--strict-mcp-config` e `--setting-sources project`.

## Fase 7 completa: ouvir e ver

38. Vídeo sem legenda: o NIGHT ouve o áudio com o Whisper do serviço de voz (o mesmo da voz ao vivo; precisa estar
    instalado em `services/speech/.venv`). Precisa do ffmpeg no PATH (ou `NIGHT_FFMPEG` e `NIGHT_FFPROBE`).
39. Mande `analisa esse criativo <link>`: o NIGHT baixa o vídeo em baixa qualidade, olha os quadros (o gancho e cada
    corte) com o Claude e o resumo vem com gancho, ritmo, texto na tela e chamada.
40. Vídeo de até 3 min é visto sozinho; mais longo só quando você pede. `NIGHT_TRANSCRICAO_VER=off` desliga.
41. Se o Claude não conseguir abrir as imagens, ponha `NIGHT_VISAO_MODEL=sonnet` e me conte.

## Rodada do DougBot (20/12)

42. Painel, Decisões: cada rotina aparece em "Rotina esperando o seu sim". Ligue só as que quiser; "Pausar todas" para
    tudo de uma vez. Antes, ponha `NIGHT_TETO_TOKENS_DIA` (ex.: 2000000) no `.env`.
43. Bot Tráfego: ponha `NIGHT_META_AD_ACCOUNT` e faça login no MCP da Meta. Peça "bot tráfego, como foi ontem?". Sem
    login, ele responde que não leu. Vendas reais: `trafego/vendas.csv` na pasta de dados, uma linha
    `AAAA-MM-DD;oferta;quantidade;valor`. Termos do vigia: `trafego/vigia.txt`, um por linha. CPA de empate:
    `NIGHT_CPA_EMPATE`.
44. Se a ferramenta de leitura da conta tiver outro nome no MCP da Meta, ponha em `NIGHT_META_CONTA_TOOL`.
45. Campanha: antes de "Montar pausada", aperte "Pedir revisão". Teto em `trafego/teto.json`:
    `{"diaCentavos": 5000, "mesCentavos": 100000}`.
46. No Claude Code ou no Codex: `night_status`, `night_tarefas`, `night_mudar_rota`, `night_cancelar`,
    `night_arquivos`, `night_ler_arquivo`.
47. Reunião de voz: os bots avisam quando a fala está pronta; diga "fala, radar" para ouvir.

## Itens que faltavam do DougBot (22/12)

- Um bot com pergunta aparece em Decisões com um campo: escreva a resposta e aperte "Responder e continuar". Bot
  travado tem "Tentar de novo" e "Dispensar".
- "regra pro bot marketing: nunca prometa prazo" vale a partir do próximo pedido. "quais regras o bot marketing tem?"
  lista com número; "tira a regra 1 do bot marketing" tira.
- Com o bot trabalhando: "muda o pedido do design: usa fundo claro" ou "para o bot design".

## Tela nova e primeiro uso (22/12)

- Tela: `src/app/tela/` (JS puro, sem build). Dados e ações: `src/casa/http.ts`. Tudo junto em `src/casa/casa.ts`.
- Primeiro uso: `src/casa/comeco.ts` tem os caminhos (produto barato, canal sem aparecer, vender mais, um bot para mim).
  Cada passo é um pedido pronto para um bot; o próximo só vai quando a pessoa aperta "Fazer este passo".
- Bot que cria bot: `cria_bots: sim` no BOT.md (só o chefe). Skill e bot novos esperam o sim, com a ficha inteira na tela.
  Quem criou passa a poder pedir trabalho ao novo.
- Um bot lê o que outro entregou com `arquivos_da_equipe` e `arquivo_ler`. Só leitura, só dentro das pastas dos bots.
- `web: sim` liga a pesquisa na internet no Claude e no Codex.
- Comparação com OpenBot, agentes.chat e DougBot: `docs/agents/COMPARACAO.md`.

Para testar no PC, com o login de verdade:
1. Mande as imagens ao chefe com "vê se vale a pena ter um bot para isso; se valer, cria ele".
2. Peça ao radar 5 produtos com preço e link, e abra os links.
3. Faça um caminho inteiro em "Começar um projeto".
