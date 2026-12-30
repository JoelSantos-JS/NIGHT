---
name: metas
description: Use para combinar com o dono como medir o resultado do projeto e a parte de cada bot, ou conferir progresso.
---

# Metas

1. Na conversa use `principios_metas`, uma ação por chamada. Consulte `ver` para obter os ids. Só a pedido direto nesta mensagem, use `criar_meta` com indicador e unidade, leitura (onde medir), inicial se conhecido, alvo e prazo AAAA-MM-DD. Inclua canal e bot se combinados. Pergunte só o que faltar. A tela Mais → Princípios e metas é alternativa.
2. Se ele pedir, use `medir` com id, valor e fonte. Use fonte `dono` se ele disse o número agora. Caso contrário leia nesta rodada e copie como fonte o nome da ferramenta de leitura ou o caminho usado em `arquivo_ler`. Cite a fonte. Só use `arquivar_meta` com id quando ele mandar.
3. Sem número com fonte, diga “sem medida ainda”. Página pronta comprova entrega. Para saber se vendeu, confira vendas no período.
4. Compare atual, início e alvo na mesma unidade. Explique a distância e proponha o próximo teste.
