# Novelas de IA

Negócio separado do canal dark. O público é todo mundo, em várias línguas. A história da primeira novela **não está aqui**; está com o Joel.

- [moldes-e-mercado.md](moldes-e-mercado.md): o que está se repetindo, dinheiro e riscos
- [radar/](radar/COMO-RODAR.md): script que compara as leituras, com a primeira já feita

## Comportamento esperado
O dono escreve "faz uma novela", ou manda um link. O Dr. Lune toca sozinho até ter algo para ver, avisando a cada etapa pronta. Ele chama os bots que precisar. Antes de gastar ou publicar, espera o sim.

## As seis habilidades
### 1. `novela-radar` (radar)
- Busca vídeos da semana por views, sem a conta do dono. Línguas: pt, es, en, zh, ko, id, hi, tl.
- Guarda id, língua, canal, título, views, idade, inscritos, tipo e duração.
- Calcula views por dia e views por inscrito. Destaca canal com menos de 30 mil inscritos e mais de 20 views por inscrito.
- Compara com a leitura anterior: novo, subiu, parou.
- Termo que traz canal novo gera outro parecido. Termo que só traz lixo em duas leituras descansa. `src/garimpo/palavras.ts` já faz isso para ofertas.
- Que o vídeo é de IA, só pelo visual, é "dedução".

### 2. `novela-molde` (dr-night)
- Recebe de 3 a 5 vídeos em alta e devolve só a estrutura: gancho, quem sabe do segredo, virada de cada capítulo, onde corta, final.
- Não leva nome, fala, cena nem trama. Teste: se dá para reconhecer o original pelo resumo, refaça.

### 3. `novela-roteiro` (marketing)
- Capa e 3 títulos **antes** do roteiro. O vídeo abre na cena da capa, sem introdução.
- Padrão: 8 capítulos de 5 minutos num vídeo só. Cada um termina com pergunta aberta.
- Até 5 personagens e 3 lugares na primeira novela.
- Fala curta, do jeito que se fala na região.
- Um bot leitor aponta onde pararia de assistir, e o roteiro muda.
- Saída em JSON, por cena:

~~~json
{ "capitulo": 1, "cena": 1, "segundos": 12, "lugar": "porto", "quem": ["ana"], "acao": "...", "fala": "...", "emocao": "...", "camera": "...", "som": "..." }
~~~

### 4. `novela-elenco` (design)
- Ficha fixa por personagem: rosto, idade, roupa por capítulo, voz e 4 ângulos. Ficha fixa por lugar.
- Pessoas inventadas. Nada de rosto, nome ou doença de gente real.
- Toda cena usa a mesma ficha como referência. Mudou o rosto, a cena volta.

### 5. `novela-cenas` (video)
- Mostra o custo antes: segundos x preço do modelo x 2, por causa da refação. Lê o preço na hora.
- Gera primeiro só a abertura de 3 minutos. Continua quando o dono aprovar.
- Confere cada cena: rosto, mão, quem está de cada lado, fala na boca certa, emoção. Reprovou 3 vezes? Simplifica a cena.
- Monta com legenda e som. Um bot vê o resultado inteiro antes de mostrar.

### 6. `novela-lancar` (marketing)
- Entrega arquivo, capa, 3 títulos, descrição, capítulos com tempo e a marca de conteúdo com IA. Quem publica é o dono.
- Liga cada vídeo ao próximo tema parecido, na tela final.
- Depois de publicado, anota views, inscritos e retenção no 1º minuto e no meio. Caiu no 1º minuto: muda capa e abertura. Caiu no meio: muda o capítulo. Uma mudança por vez.
- Outra língua só depois de provar na primeira. Não suba a mesma novela dublada várias vezes no mesmo canal.

## Pronto quando
1. "Faz uma novela que se passa num porto" gera capa, 3 títulos, fichas e roteiro inteiro em JSON, sem pergunta desnecessária.
2. O JSON soma a duração pedida (2.400 segundos, com folga de 5%), e nenhuma cena usa personagem ou lugar sem ficha.
3. Nada pago acontece antes do sim, e o custo aparece antes.
4. Com o link de uma novela, o resultado não repete nome, fala nem cena.
5. Duas leituras seguidas do radar mostram o que é novo e o que subiu.
6. Se faltar chave ou modelo, ele entrega até o roteiro e diz em uma linha o que falta.

Nenhum desses testes foi rodado.
