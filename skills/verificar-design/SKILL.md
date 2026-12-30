---
name: verificar-design
description: Use sempre antes de dizer que uma página de vendas, landing page ou tela está pronta. Abre a página num navegador sem tela, tira print no celular (390 px) e no PC (1440 px), confere erros, links e estouro de largura, e grava a prova em verificacao/.
---

# Verificar página

Use a ferramenta `ver_pagina`. Ela devolve as fotos e as checagens na resposta, em segundos.
No terminal o navegador não abre. Não procure outro, nem Playwright, nem perfil próprio.

## Aberturas de desenhar-tela

Com a.html e b.html em estudo, chame uma vez `ver_pagina` com `pasta` igual a
`<subpasta>/estudo` e `aberturas` true. As 4 fotos chegam juntas e ficam nessa pasta.
Essa comparação não verifica a página final.

## Uma leva por versão completa

Assim que mostrar a prévia, inicie juntos `ver_pagina` com `pasta` igual a
`<subpasta>` e `testar_clientes` com `arquivo` igual a `<subpasta>/index.html`.
Enquanto os dez perfis usam a página, confira as fotos e faça o teste do leigo
de desenhar-tela.

Tudo fica em `<subpasta>/verificacao/`. A ferramenta já mede HTML, links locais,
âncoras, texto de modelo, alt, erros, carga e largura em 390 × 844 e 1440 × 900.
Em venda confere também imagem real e botão na primeira tela do celular.
Não repita essas medidas.

- `primeira-tela.png`, `primeira-tela-pc.png` e `primeira-tela-360.png` mostram
  a abertura no celular, no PC e no celular baixo (360 × 640).
- `print-390.png` e `print-1440.png` mostram a página inteira.
- `relatorio.json` traz cada checagem e o resultado. INCOMPLETO indica que só o
  HTML foi conferido. Use Status: perguntar e diga que falta Edge ou Chrome.

Sem a ferramenta, rode
`node .claude/skills/verificar-design/scripts/verificar-pagina.mjs <subpasta>`,
com `--aberturas` para comparar a.html e b.html. No Codex o caminho é
`.agents/skills/verificar-design/scripts/verificar-pagina.mjs`.

Na Prova, informe o caminho do relatório, resultado, casos repetidos e pendências.
Defeito se conserta. Dúvida de leitor é opinião: numa só passada, junto dos
defeitos, aproveite as que deixam o texto mais claro. O que faltar do dono, como
o link de pagamento, vira uma linha na entrega e não impede a página pronta.
Mudou a página? Repita a leva na versão nova uma vez. Se ela passar, entregue. Preserve os prints anteriores
para comparar. Quem recebe a prova só completa o que faltou.
