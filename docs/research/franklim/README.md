# Franklim: tudo o que foi estudado, num lugar só

Perfil: x.com/franklimgui (Guilherme Franklim). Vende produto digital barato com anúncio na Meta, com foco na Europa. Posts de 30/01 a 28/12/2026, lidos entre 19 e 29/12.

**Esta branch só tem texto.** Nenhum código, bot ou habilidade mudou. É para usar quando for a hora de atualizar o DarkLune.

- Resumo com palavras nossas; o link leva ao original. É material de estudo, não ordem.
- Os números são relato dele, sem auditoria. Print de painel mostra faturamento, não lucro.
- A decisão final é sempre do dono.

## Os arquivos
| Arquivo | O que tem | Quem usa |
|---|---|---|
| [01](01-modelagem-de-produto-e-oferta.md) | modelar produto e oferta, preço, extras | produto |
| [02](02-pesquisa-de-produto-e-mercado.md) | radar, critério de oferta validada, público, 20 análises, país, custo de teste | radar, produto |
| [03](03-copy.md) | copy em 7 blocos, tese, nível de consciência | marketing |
| [04](04-pagina-e-funil.md) | página, quiz, funil, recuperação | design, marketing |
| [05](05-criativos-e-trafego.md) | criativos, linha de produção, time de bots | marketing, video, campanha |
| [06](06-nao-adotar.md) | **o que não adotar** e o que pôr no lugar | todos |
| [07](07-oferta-sazonal.md) | oferta presa a uma data | produto, radar |
| [08](08-posts-23-a-28-dez.md) | **o mais novo:** posts de 23 a 28/12 | radar, produto, trafego |
| [09](09-trafego-funil-e-backend.md) | campanha, upsell, país, página, vídeo de vendas | campanha, trafego, design |

O guia dele do radar, em PDF, já estava no projeto: [radar-de-ofertas-franklim-extracao.md](../radar-de-ofertas-franklim-extracao.md).

## O que implementar, em ordem
Comparado com a main em `c44ad63` (27/12/2026). Confira de novo antes de mexer: o projeto anda rápido.

### 1. Radar que aprende as palavras sozinho
**O que muda:** cada oferta boa vira novas buscas, e palavra que só traz lixo sai da lista. O garimpo de amanhã começa melhor que o de hoje. (08, parte 1)

**O que já existe:**
- `src/garimpo/garimpo.ts` guarda quantos anúncios cada busca trouxe (`lidos`), e cada anúncio sabe de que busca veio (`termos`).
- `src/garimpo/nota.ts` dá nota, conta anúncios novos em 30 dias e já sabe quais ofertas passaram na régua.
- Sem assunto, o garimpo pula palavra já lida.

**O que falta:**
- A fila é montada no começo e não cresce com o que foi achado. `termos()` usa uma lista fixa de áreas.
- Ninguém mede se uma palavra rendeu: `lidos` conta anúncios, não ofertas boas.
- Oferta que depende de famoso só é cortada pelo texto das habilidades, não pelo código.

**Como fazer:**
1. Guardar, por país e palavra: vezes lida, ofertas que passaram, ofertas novas, última leitura e de qual oferta ela nasceu.
2. No fim de cada garimpo, tirar palavras novas das ofertas que passaram: o ofício ou o tema do título, nunca nome de marca ou de pessoa. O bot radar propõe e o código limpa, tira repetida e limita a quantidade.
3. Na próxima vez, dividir as buscas: a maior parte em palavra que rendeu, uma parte em palavra nova. Duas leituras seguidas sem oferta boa: descansa. Não apagar, porque a palavra pode voltar em outra época.
4. Mostrar na tela de onde veio cada palavra e deixar a pessoa fixar ou tirar.

**Manter como está:** o ritmo lento, o limite de buscas e a parada quando a Meta pede login ou pausa. Palavra nova entra na fila; não acelera nem insiste.

**Pronto quando:** com uma Biblioteca de mentira, uma busca de "oficina" acha uma oferta de "afiação", a segunda rodada busca "afiação" sozinha, e uma palavra ruim some da terceira.

**Mexe em:** `src/garimpo/garimpo.ts`, `nota.ts`, `fora.ts`, `src/app/tela/garimpo.js`, `src/app/tela/en.js`, `bots/radar/BOT.md`, `tests/garimpo.test.ts`.

### 2. Raio-X de público, também para oferta que já vende
**O que muda:** antes da copy, um relatório com dores, objeções e frases reais do público. Numa oferta que já vende, ele aponta o que está desalinhado. (02, parte 4; 08, parte 2)

**O que já existe:** `pesquisa-de-oferta` tem os rótulos de fato, hipótese e indício, mas olha a oferta, não o comprador. `modelar-oferta` pede público e dor numa linha.

**O que falta:** uma habilidade só do público.

**Como fazer:** criar `skills/raio-x-do-publico/SKILL.md` com dois modos, oferta nova e oferta no ar.
- Entrega: 10 dores, objeções com resposta, 10 ganchos, 10 títulos, perguntas de quiz, o que o mercado já gastou, ângulos novos e a crença central.
- No modo "no ar", some a lista do que não combina entre anúncio, página, preço e público.
- Cada linha com rótulo e link. Faltou dado: escrever que falta e seguir, com a dedução marcada como hipótese.
- Fato errado se corrige; hipótese vira teste.

**Pronto quando:** toda dor tem frase e link, e outro bot abre 3 links ao acaso e acha a frase.

**Mexe em:** a habilidade nova, `skills/README.md`, `bots/produto/BOT.md`, `bots/marketing/BOT.md`.

### 3. Duas contas antes de mexer na campanha
**O que muda:** o Tráfego mostra o custo por venda (CPA) ao lado de quanto cada cliente deixa (AOV), e diz onde mexer: criativo, página ou upsell. (08, parte 3)

**O que já existe:** `src/ads/metricas.ts` calcula CPA, CTR, fadiga e vendas do caixa com valor. `ler-resultados` já manda parar no primeiro degrau ruim, e `conta-da-assinatura` cobre a assinatura.

**O que falta:**
- O valor por cliente não aparece. Dá para somar as vendas do caixa, mas `Venda` não diz se foi a compra principal ou um upsell, nem junta as compras da mesma pessoa.
- O custo de mil impressões não está na tabela, embora a habilidade mande olhar. Dá para calcular com gasto e impressões, que já são lidos.

**Como fazer:**
1. Pôr CPM na tabela.
2. Acrescentar ao arquivo de vendas um campo opcional: principal, extra ou upsell. AOV = tudo que entrou dividido pelo número de compras principais. Sem o campo, escrever "não lido", nunca estimar.
3. Em `ler-resultados`: CPM alto ou CTR baixo, criativo; CTR bom e CPA alto, página; CPA perto do valor por cliente, upsell.

**Pronto quando:** 100 vendas de 50, mais 20 de 150, mais 4 de 250 dão 90 por cliente no teste.

**Mexe em:** `src/ads/metricas.ts`, o leitor do arquivo de vendas, `skills/ler-resultados/SKILL.md`, `tests/trafego.test.ts`.

### 4. Criativo vencedor como régua
**O que muda:** todo teste novo é comparado com o melhor que já temos, e o ângulo dele vai para o título da página. (08, parte 4)

**O que já existe:** `modelar-criativo` separa ganhou, perdeu e cedo demais, e guarda `aprendizado.md`.

**O que falta:** um campeão nomeado por oferta e a regra de trocar uma coisa por vez.

**Como fazer:** em `aprendizado.md`, uma linha "campeão" com ângulo, formato, quem fala, começo, custo por venda e data. O próximo lote mantém o ângulo e troca formato ou pessoa. O novo só vira campeão com custo menor e gasto suficiente.

**Mexe em:** `skills/modelar-criativo/SKILL.md`, `bots/campanha/BOT.md`.

### 5. Depois, se sobrar fôlego
- **Escada de upsell** com ordem, preço em degraus e taxa de cada passo (09, parte 3): `modelar-oferta` e `oferta-do-zero` só citam o extra e a oferta maior.
- **Três ângulos que ninguém usa** ao lado de cada oferta garimpada (09, parte 7): `garimpo_ver` já diz o que quase ninguém usa.
- **Revisor separado para vídeo pronto**, comparando a fala com o roteiro (05, parte 2).
- **País:** renda contra quanto o mercado já viu, e pagamento de lá (09, parte 4): somar em `oferta-la-fora`.

## O que não adotar
Está inteiro em [06](06-nao-adotar.md), com o que pôr no lugar, e no fim do [08](08-posts-23-a-28-dez.md). O principal: depoimento, número de clientes ou contador inventado; produto comprado de outro e revendido; rosto real com fala trocada; conta de anúncio comprada; subir a oferta dele igual.

## O que ficou sem ver
- **O vídeo de 15 minutos de 27/12, sobre a oferta de R$ 103 mil, não foi assistido:** não tem legenda.
- O vídeo de 31 minutos de 22/12 também não foi assistido.
- Umas 50 publicações que o X não carregou, a pasta de prompts dele e a skill grátis de 23/12, que não foram abertas.
- De 4 das 5 imagens do post de CPA e AOV, o lado direito não foi lido inteiro.
