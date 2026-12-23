---
name: montar-pagina
description: Use para transformar a copy de uma oferta numa página de vendas de verdade, com imagens do produto, e para fazer ou refazer as imagens dela. Vale para quem monta a página (de preferência o ChatGPT, que cria imagem) e para quem escreve o pedido para ele.
---

# Montar a página de vendas

A página é uma vendedora, não um documento bonito. Quem olha tem de ver o produto e querer aquilo antes de ler.

## 1. Antes de abrir o editor
- Leia o `pagina.md` inteiro. A primeira tela passou no `leitor_frio`? Se não, devolva para o Marketing.
- Veja de 2 a 3 páginas que vendem para o mesmo público, no celular. Anote o que faz parecer loja de verdade: tamanho do título, foto, ritmo das seções, card da oferta. Use o jeito, nunca a imagem ou o texto delas.
- Escolha uma direção em uma frase, que venha do público e do produto ("mesa de cozinha, fim de tarde, papel e lápis de cor"). Todas as imagens e cores saem dela.

## 2. As imagens
Faça a lista antes de criar. O mínimo:
| Imagem | O que mostra |
|---|---|
| Produto | o conjunto inteiro como coisa: folhas impressas, capa, tela do celular, cartões, numa cena real |
| Em uso | uma pessoa do público usando, no lugar onde usa, no momento em que dá certo |
| O problema | a cena que a pessoa reconhece, sem drama de banco de imagem |
| Por dentro | 3 a 6 páginas ou telas do produto, grandes, dá para ler |
| Oferta | tudo o que ela recebe junto numa imagem só, ao lado do preço |
- **Crie com a ferramenta de imagem do ChatGPT.** Não desenhe com código, SVG, emoji ou caixa cinza no lugar de foto. Se quem está montando é o Claude, peça as imagens com `parte_com`, tipo imagem.
- O pedido de cada imagem diz: assunto, lugar, luz, enquadramento, o que está em primeiro plano, cores da página, proporção, onde fica o espaço livre para o texto, e "sem texto na imagem".
- **O que está escrito no produto é de verdade.** Imagem criada erra letra: monte a folha ou a tela em HTML com o conteúdo real, tire a foto e encaixe na cena. O produto ainda não existe? Faça pelo menos as páginas que aparecem, com o conteúdo do plano do produto, e avise o Joel que o resto falta.
- Pessoa criada por IA ilustra a cena. Nunca aparece como cliente, com nome ou frase de elogio.
- Abra cada imagem antes de usar: mão, letra, objeto torto, cara de plástico. Ruim, faça de novo. Guarde em `img/`, com 1200 px ou mais no lado maior, em WebP ou JPG, e texto alternativo.

## 3. A página
- **Celular primeiro (390 px).** Na primeira tela, sem rolar: título, o que é, imagem do produto e botão.
- Título de 32 a 40 px no celular, texto de 17 a 19 px, linhas curtas. Uma cor só para o botão, que não aparece em mais nada.
- Alterne o ritmo: foto grande, texto curto, páginas do produto, card da oferta. Não repita três caixas iguais em toda seção.
- **Card da oferta:** a imagem de tudo junto, lista do que recebe com o "para quê", preço cheio, preço de agora, escassez da oferta, botão, garantia e formas de pagar, tudo num quadro só.
- **Monte em volta do que só este produto tem.** Ache o gesto, a tela ou a peça que nenhum outro mostraria e dê a ele uma imagem grande. Descrito só em palavras, ele se perde.
- Caixa só para o que a pessoa faz, compara ou compra, para o resultado que diz a ela o próximo passo (como o de um teste), e para garantia e presente. O resto é texto, lista ou imagem.
- Tirou caixa ou faixa de um texto longo? Ponha no lugar algo para o olho parar: imagem, frase em destaque ou parágrafo mais curto.
- Tire o que serviria igual em qualquer página: faixa colorida do lado do texto, título em duas cores ou degradê, emoji como ícone, bolinha piscando, caixa que parece botão e não é. Não troque um clichê por outro.
- Número só no que se faz em ordem. Duas listas numeradas na mesma página? Escreva o nome junto: "Passo 1", "Fase 1".
- A linha "para quem é" acima do título principal fica. Linha de enfeite em cima de todo título, não.
- Botão fixo embaixo no celular sempre que nenhum outro botão de comprar está inteiro à vista, inclusive na primeira tela: em celular baixo (360 × 640, já sem a barra do navegador) o da abertura pode não caber. Na oferta, ele só some quando o botão do preço aparece inteiro. Deixe embaixo o espaço da barra do celular (`viewport-fit=cover` e `env(safe-area-inset-bottom)`).
- `index.html` com o CSS dentro, sem biblioteca de fora, menos de 2 MB somando as imagens.
- Nada de "[CONFIRMAR]", "imagem de apresentação" ou recado para a equipe na página: isso vai no `LEIA.md`.

## 4. Conferir
1. Rode a verificar-design. Ela reprova primeira tela sem imagem de verdade ou sem botão.
2. Chame `leitor_frio` com `verificacao/primeira-tela.txt`.
3. Olhe os dois prints como comprador: dá para saber o que é só pelas imagens? O olho vai ao botão? Alguma parte parece feita às pressas? Mude as 3 piores e tire os prints de novo.

## O ChatGPT não está ligado?
Monte tudo o que não depende de imagem criada, use fotos das folhas ou telas reais do produto, ou foto livre para uso comercial (Unsplash, Pexels), com o link no `LEIA.md`, e deixe em `imagens.md` o pedido pronto de cada imagem que falta, com o nome do arquivo que ela vai ter na página. Diga ao Joel, em uma frase, que falta ligar o ChatGPT para as fotos.
