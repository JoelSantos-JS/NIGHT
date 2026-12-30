---
name: transformar-em-webapp
description: Use quando pedirem um webapp, app web ou assinatura para vender, ou quando uma oferta de PDF, planilha ou pacote de arquivos que já vende puder virar programa. Decide se vale virar programa, se cobra uma vez ou todo mês, corta a primeira versão, desenha amostra, pagamento e entrega, e escreve antes o número que faz parar.
---

# Transformar em webapp

Antes de criar a oferta do programa, consulte `especialistas_buscar` e cite o canal, o minuto e o link da ideia que usar.
O PDF ensina a fazer. O webapp faz. Se ele só mostra o mesmo texto numa tela, continue com o PDF.

## 1. Confira a original (dados do Radar ou pesquisa-de-oferta)
- Confira separadamente mais de 30 dias no ar, pelo menos 5 variações e pelo menos um anúncio iniciado nos últimos 30 dias. A régua do garimpo sozinha não confirma esses três requisitos. Confira se o anúncio recente traz uma peça realmente nova. Se faltar prova, marque como hipótese e não diga que a oferta está validada.
- Os anúncios são na **língua** de quem vai comprar? Anúncio que aparece no Brasil escrito em alemão não prova venda no Brasil. O garimpo diz a língua; confira.
- Se existir versão grátis boa, diga a diferença em uma frase e siga o pedido.
- Do que o cliente dela reclama?
- Abra a página da original e role até o fim. Anote as cenas e os pedidos que ela cita ("um vinho, duas taças e uma vela"), as categorias, os bônus e as perguntas frequentes. É o que o comprador faz de verdade, e vira a lista de provas do passo 8.

## 2. Quatro cortes, antes da nota
Caiu em um, fica fora, com o motivo em uma linha:
- só funciona como app instalado (precisa de sensor, fundo de tela, sem internet);
- depende de conteúdo, marca ou personagem dos outros;
- guarda dado sensível sem necessidade (saúde, documento, dinheiro);
- cada uso custa e não dá para pôr limite.
Precisa acertar para servir? Antes de testar, defina o resultado esperado, a tolerância e quais erros impedem o uso. Comece com 20 a 30 casos representativos, incluindo limites, entradas inválidas e exemplos difíceis. Registre acertos, erros e gravidade. Qualquer erro crítico impede a aprovação. Essa amostra inicial não comprova segurança em aplicações de alto risco.

## 3. O que ele faz pela pessoa
Uma frase: "a pessoa entra com ___ e sai com ___ pronto em ___ minutos". Não coube, está grande demais.

## 4. Uma vez ou todo mês?
1. Ela precisa disso de novo mês que vem?
2. O programa traz algo novo sozinho (aviso, dado, relatório)?
3. Cada uso custa dinheiro?
- 1 e 2 sim: assinatura, com anual. A conta é da habilidade conta-da-assinatura.
- 1 não: paga uma vez, com extras.
- 1 sim e 2 não: paga uma vez e depois vende pacotes novos.
- 3 sim e paga uma vez: limite de uso escrito na página, antes do botão.
Não force assinatura no que se usa uma vez. Mas, antes de fechar em compra única, procure na rotina do comprador o que volta toda semana (orçar, repetir o pedido para outro cliente, guardar medidas) e diga qual função faria valer o mês.

## 5. A primeira versão
Liste tudo o que passou pela cabeça e risque o que não leva da frase do passo 3 ao resultado. Saem perfil, painel, configuração, login com cinco opções. Ficam sempre: o caminho inteiro do problema ao resultado, um jeito de saber se alguém usou e um jeito de pedir ajuda.

## 6. O caminho da compra
anúncio > uma pergunta fácil > **amostra do resultado dela** > oferta > pagamento na mesma página > dentro do app
- A amostra é de verdade e vem antes do cadastro e do preço.
- Dois planos no máximo. Extra que resolve o mesmo problema mais rápido, um para começar.
- Oferta depois da compra: o anual para quem pegou o mensal, ou o pacote maior.
- Preço, data e valor da próxima cobrança ao lado do botão.

## 7. A entrega
- Pagamento confirmado cria o acesso na hora.
- Link que entra sem senha, no e-mail, com uma amostra do que comprou. Botão "já comprei" na primeira tela.
- Uma ação só na primeira tela, resultado em até 2 minutos.
- Cancelar e pedir reembolso à vista.
- Extra não comprado aparece como oferta, sem fingir que já é dela.

## 8. Construa e teste o protótipo

Antes do HTML, siga `desenhar-tela` com a frase do passo 3. Passe a tela ao Design ou use `parte_com` tipo `pagina` se ainda estiver fora da rodada de desenho. Compare as duas aberturas antes de implementar o restante.

1. Crie na sua pasta uma subpasta exclusiva para o protótipo, com index.html na raiz. Prefira HTML, CSS e JavaScript que funcionem diretamente no navegador, sem instalação, compilação ou servidor.
2. Implemente o caminho completo da pergunta ao resultado. A amostra deve calcular, montar ou transformar algo usando a entrada real da pessoa.
3. Não coloque dados privados, chaves, arquivos de pesquisa ou respostas de clientes nessa pasta. Tudo que for publicado pode ser lido por qualquer pessoa.
4. Use caminhos relativos para os arquivos. Confira se o index.html e todos os recursos necessários estão presentes.
5. Se tiver app_no_ar, consulte o esquema da ferramenta e coloque a pasta no endereço local, sem pedir publicação na internet.
6. Abra o endereço local em navegador limpo. Teste uma entrada vazia, uma inválida e pelo menos 8 pedidos do comprador, tirados da página original e das reclamações, com o resultado esperado achado por fora do programa. Prova que só repete a sua própria regra não vale. Dizer que não dá quando dá é erro crítico: conserte antes de entregar.
7. Rode verificar-design para conferir a parte técnica. Feche desenhar-tela com notas nos dois tamanhos e teste do leigo só com o print. Registre em webapp.md as provas, entradas, resultados esperados, observados e falhas.
8. Se não puder escrever arquivos ou abrir o navegador, diga exatamente o que faltou. Não marque a conferência como feita.
9. Entregue o endereço local e webapp.md. Publicação pública depende do pedido e da autorização do dono.
10. Enquanto não existir acesso pago real, identifique o pagamento como demonstração e não receba dinheiro.

## 8.1. O que dá para pôr no ar hoje
`app_no_ar` publica página que abre sozinha, sem servidor. A ferramenta abre o endereço e só diz que está no ar se ele abriu. Serve para a amostra e para programa que funciona todo no navegador da pessoa. **Não** faz conta de cliente, cobrança que se repete nem trava de acesso: qualquer um com o endereço entra. Diga isso ao Joel com o que falta (servidor, banco, pagamento). Nunca chame de pronto um acesso que não confere quem pagou.

## 9. Critério de parar, escrito antes de anunciar
Antes do teste, registre data, prazo, gasto máximo, teto por comprador e amostra desejada. Exemplo: 100 visitas e 40 amostras completas. Se faltar amostra, investigue a etapa anterior. Com 0 vendas, pare ao atingir o limite combinado. Com 1 ou 2, só sugira outro teste com uma mudança e nova verba definida. Com 3 ou mais, siga apenas se gasto dividido por compradores estiver dentro do teto. Acima do teto, pare e revise. O limite de gasto vale mesmo sem atingir a amostra. Não mude o critério depois de ver o resultado.

## Entrega (`webapp.md` + o protótipo)
Original e prova; frase do passo 3; uma vez ou todo mês, com o motivo; lista do que ficou e do que saiu; telas; escada de preço; entrega; critério de parar; o que só o Joel faz. O que não deu para ver está como "não conferi".

## Conferência (sim ou não)
- A frase do passo 3 cabe em uma linha e o protótipo faz exatamente aquilo.
- Os anúncios da original estão na língua do nosso comprador.
- A amostra usa o que a pessoa digitou, não um exemplo fixo.
- Os pedidos citados na página original funcionam no protótipo. O que a original resolve e o nosso não está escrito como "pior que a original".
- O critério de parar tem data e veio antes do anúncio.
- Nada no anúncio promete o que a primeira versão não faz.

## Nunca
- Copiar código, texto, marca ou tela por tela.
- Escrever que alguém usou, aprovou ou teve resultado sem ter acontecido.
- Vender o que não existe sem avisar que é pré-venda.
- Entrada barata que vira cobrança cheia escondida.
- App de jejum, caloria, peso, remédio ou diagnóstico sem o Joel decidir com o risco na frente.
