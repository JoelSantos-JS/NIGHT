# Skills do NIGHT

Skills escritas para o NIGHT (as de terceiros ficam em `openbot/skills`, com a licença de cada uma). Quando um bot
lista uma skill, o NIGHT procura primeiro aqui e depois em `openbot/skills`, e copia a pasta para `.claude/skills` e
`.agents/skills` da pasta de trabalho do bot.

| Skill | Bot | O que faz |
|---|---|---|
| `verificar-design` | design | Abre a página num navegador sem tela, tira print em 390 px e 1440 px e confere links, erros e estouro de largura |
| `verificar-marketing` | marketing | Confere o `anuncios.json`: tamanho de título e texto, fonte de cada promessa e frases proibidas |
| `verificar-night` | chefe | Mapa de onde fica cada coisa no NIGHT, para reproduzir um pedido vago |
| `pesquisa-de-oferta` | radar | Compara o que já está à venda, com rótulo de certeza em cada linha, e tenta derrubar a lacuna antes de recomendar |
| `modelar-oferta` | produto | De 1 a 3 versões de uma oferta, uma mudança por vez, com o teste mais barato |

Regra: uma skill de verificação que nunca rodou de ponta a ponta é rascunho.
