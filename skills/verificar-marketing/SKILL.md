---
name: verificar-marketing
description: Use sempre antes de dizer que copy, anúncio ou criativo está pronto. Confere o anuncios.json, cada título e texto dentro do tamanho do formato, cada promessa com fonte e nenhuma frase proibida (cura, resultado garantido, depoimento inventado), e grava o relatório.
---

# Verificar anúncios

Antes de criar a copy ou o anúncio, consulte `especialistas_buscar` e cite o canal, o minuto e o link da ideia que usar.
## Abrir
Os anúncios ficam em `<subpasta>/anuncios.json`, uma lista assim:

```json
[{"formato": "feed", "titulo": "...", "texto": "...", "descricao": "...", "fonte": "de onde veio a promessa"}]
```

`formato` é `feed`, `stories` ou `reels`. `fonte` diz de onde veio a promessa: dado da oferta, página do produto ou o
Joel. Marque a falta de fonte como risco. Entregue o pedido com o parecer, mesmo se o script reprovar. Depoimento fictício só como exemplo identificado.

Rode, a partir da sua pasta de trabalho:

```
node .claude/skills/verificar-marketing/scripts/verificar-anuncios.mjs <subpasta>
```

No Codex o caminho é `.agents/skills/verificar-marketing/scripts/verificar-anuncios.mjs`.

## Saúde
Limites do DarkLune por campo (ficam no começo do script, para o Joel ajustar):

| Campo | feed | stories / reels |
|---|---|---|
| título | 40 | 40 |
| texto | 125 | 125 |
| descrição | 30 | (não usa) |

Também falha quando: falta `fonte`, aparece promessa de saúde ou de resultado garantido, ou depoimento entre aspas
com nome de pessoa (depoimento só se o Joel mandou).

## Dirigir
O script lê cada anúncio, conta os caracteres de cada campo e procura as frases proibidas.

## Prova
`<subpasta>/verificacao/anuncios.json` com cada anúncio, cada checagem e `passou`. Na resposta final, ponha o caminho
na linha Prova.

## Limpeza
Nada a limpar.
