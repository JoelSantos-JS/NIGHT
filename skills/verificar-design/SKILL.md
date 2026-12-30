---
name: verificar-design
description: Use sempre antes de dizer que uma página de vendas, landing page ou tela está pronta. Abre a página num navegador sem tela, tira print no celular (390 px) e no PC (1440 px), confere erros, links e estouro de largura, e grava a prova em verificacao/.
---

# Verificar página

Rode esta verificação toda vez que você criar ou mudar uma página. Sem ela, a entrega não está pronta.

## Abrir
A página fica numa subpasta da sua pasta de trabalho, com `index.html`. Rode, a partir da sua pasta de trabalho:

```
node .claude/skills/verificar-design/scripts/verificar-pagina.mjs <subpasta>
```

No Codex o caminho é `.agents/skills/verificar-design/scripts/verificar-pagina.mjs`.

## Saúde
O script falha (código 1) quando:
- falta `<title>`, `<meta name="viewport">` ou `lang` no `<html>`;
- um link ou imagem local aponta para arquivo que não existe, ou um link `#ancora` não tem o alvo;
- sobrou texto de modelo: "lorem ipsum", "R$ XX", "[inserir", "TODO";
- imagem sem `alt`;
- no navegador: erro de JavaScript, recurso que não carregou, ou a página mais larga que a tela no celular.

## Dirigir
Chame `testar_clientes` com `arquivo` apontando para o HTML final. Rode de novo a cada versão.
Registre o resultado e os casos repetidos na Prova. Mostre os achados ao dono em Arquivos,
com o perfil e os passos. Ele decide cada ajuste. Se a ferramenta faltar, diga o que ficou sem testar.

O script abre a página em 390 × 844 e 1440 × 900, rola até o fim e conta botões e links de ação. Ele não clica em
link externo nem em checkout.

É um programa, e não só uma página? O print não basta. Use como quem comprou: abra num navegador limpo, faça o caminho até o ponto antes de
pagar, aperte o botão principal e confira se o resultado usa o que você digitou.

## Prova
Grava em `<subpasta>/verificacao/`:
- `print-390.png` e `print-1440.png` (página inteira);
- `relatorio.json` com cada checagem, `passou` true/false e o tempo de carga.

Na sua resposta final, ponha na linha Prova o caminho do `relatorio.json` e se passou.
Código 2 quer dizer que não achou navegador: a checagem sem navegador rodou, mas a entrega fica com Status: perguntar
e você diz ao Joel que falta o navegador (Edge ou Chrome, ou a variável NIGHT_BROWSER).

## Limpeza
Nada a limpar: os prints ficam como prova. Se refizer a página, rode de novo; o script sobrescreve a pasta verificacao/.
