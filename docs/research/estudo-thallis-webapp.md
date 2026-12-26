# Estudo: a fábrica de webapps do Thallis Ribeiro, e o que entrou no DarkLune

Feito em 25/12/2026, lendo posts públicos do perfil x.com/thallisribeiro e o que se fala de "webapp" no X em português. Resumo com palavras nossas. Número é o que a pessoa contou, sem auditoria; é material de estudo, não ordem.

Branch: `estudo-thallis-webapp`, a partir da main em `702ff6c`.

## 1. O que o estudo diz

**A ideia central.** Achar um produto barato que já vende por anúncio (um PDF, um pacote de arquivos) e transformar num programa de navegador que entrega o resultado pronto. O PDF ensina a fazer; o webapp faz.

**"Webapp" quer dizer três coisas:**
| Tipo | Como se paga |
|---|---|
| programa por assinatura | todo mês, com plano anual |
| programa no lugar do PDF | uma vez, com extras |
| anúncio, quiz, pagamento no site e app da loja | varia; é o mais trabalhoso |
O estudo recomenda começar no navegador e deixar a loja para quando a oferta já vende.

**O que mais se aproveita:**
1. **Prova certa.** Anúncio há mais de 30 dias, com várias versões e versão nova no último mês. E na língua de quem vai comprar: ele mesmo se enganou com anúncio antigo que estava em alemão.
2. **Cortes antes da nota.** Fica fora o que só funciona como app instalado, usa conteúdo dos outros, guarda dado sensível sem precisar ou tem custo por uso sem limite.
3. **Uma vez ou todo mês?** Depende de a pessoa precisar de novo no mês que vem e de o programa trazer algo novo sozinho.
4. **Amostra antes do preço.** A pessoa vê o resultado dela antes de cadastrar ou pagar.
5. **Pagar sem sair da página.** Num teste pequeno dele, dobrou as vendas.
6. **Pix automático segura a assinatura.** Na conta dele, 54,9% pagaram de novo, contra 12,6% no Pix avulso. O automático conclui menos na primeira cobrança, então vale oferecer também o cartão.
7. **Parar no primeiro buraco.** Mil impressões, clique, pagamento aberto, venda. Muita gente abre o pagamento e não paga? O anúncio funcionou; o problema é preço, garantia ou forma de pagar.
8. **Cinco vídeos, cinco pessoas.** Um para cada ponto em que o comprador está. A tela do produto só entra para quem já conhece e duvida.
9. **Testar a frase de graça**, no orgânico, antes de pagar anúncio.
10. **Critério de parar escrito antes** de ver o resultado.
11. **"No ar" só depois de abrir o endereço.** Regra no pedido a IA esquece; regra no código, não.

**Não adotado:** personagem que se passa por cliente, contar com quem esquece de cancelar, esconder aumento de preço, usar o conteúdo comprado dos outros e app de jejum, caloria ou emagrecimento.

**Limites do estudo:** foram lidos cerca de 580 posts dele, por assunto, não o perfil inteiro. Vídeos e imagens não foram abertos. Os números de cancelamento e renovação que ele dá não batem entre si; não use como meta.

## 2. O que mudou no DarkLune

**Habilidades novas**
- `skills/transformar-em-webapp`: decide se vale virar programa, corta a primeira versão, desenha amostra, pagamento e entrega. Usam: produto, dr-night.
- `skills/conta-da-assinatura`: máximo por cliente, renovação e onde o dinheiro some. Usam: campanha, trafego, produto.
- `skills/oferta-la-fora`: oferta em outros países e quem está clonando quem. Usam: radar, dr-night.

**Código**
- `src/casa/sites.ts`: depois de publicar, abre o endereço e confere se é mesmo o app. Só então diz que está no ar (campo `abriu`).
- `src/garimpo/fora.ts` (novo): garimpo em 12 países, preço na moeda de lá, língua do anúncio, pistas de oferta de brasileiro e anúncios quase iguais.
- `garimpo_ver` ganhou `pais`, `lingua` e `brasileiros`; `garimpo_comecar` ganhou `paises`.

O garimpo em outros países veio de outro estudo. Está nesta branch porque a leitura de língua foi escrita em cima dele.

## 3. Arquivos que esta branch altera

Para juntar sem perder o que mudou no PC. Os marcados com **novo** não dão conflito com nada da main `702ff6c`.

| Pasta | Arquivos |
|---|---|
| `bots/` | `campanha`, `dr-night`, `marketing`, `produto`, `radar`, `revisor`, `trafego` (só o `BOT.md` de cada um) |
| `skills/` | `README.md`, `ler-resultados`, `modelar-criativo`, `oferta-do-zero`, `verificar-design`; **novo:** `transformar-em-webapp`, `conta-da-assinatura`, `oferta-la-fora` |
| `src/app/tela/` | `en.js`, `estilo.css`, `garimpo.js` |
| `src/casa/` | `http.ts`, `porta-de-ferramentas.ts`, `sites.ts` |
| `src/garimpo/` | `garimpo.ts`, `ler.ts`, `nota.ts`; **novo:** `fora.ts` |
| `tests/` | `computador.test.ts`, `garimpo-ajuda.ts`, `garimpo.test.ts`, `idioma.test.ts` |
| `docs/research/` | **novo:** `estudo-thallis-webapp.md` |

**Como juntar com segurança**
1. Guarde o que está no PC primeiro: `git add -A` e um commit na sua branch.
2. `git fetch origin` e `git diff --stat HEAD...origin/estudo-thallis-webapp`, para ver o tamanho.
3. `git merge origin/estudo-thallis-webapp`. Deu conflito? Os mais prováveis são `porta-de-ferramentas.ts`, `http.ts` e `en.js`: nos três a mudança é quase só linha acrescentada, então fique com os dois lados.
4. `pnpm install` e `pnpm test`.

## 4. O que foi testado
- Testes do programa: passaram, com a Biblioteca de Anúncios e a publicação na internet simuladas.
- **Ainda não rodou de verdade:** a Biblioteca da Meta, a Netlify e as três habilidades novas com o Claude.

Primeiro teste sugerido, para o Dr. Lune: "Pegue uma oferta de PDF do garimpo que venda há mais de 30 dias e siga transformar-em-webapp até o protótipo." Passa se a amostra usar o que a pessoa digitou e se ele disser sozinho que o acesso pago ainda não existe.

## 5. O que falta
- **Acesso pago:** hoje o app publicado é uma página aberta. Para vender assinatura falta um servidor pequeno que receba o aviso do pagamento, um link de entrada sem senha e o corte de acesso no reembolso. É decisão do dono: onde roda, qual meio de pagamento e quem manda o e-mail.
- **Aviso de página caída:** o vigia já olha páginas; falta um pronto para a nossa página de venda.
