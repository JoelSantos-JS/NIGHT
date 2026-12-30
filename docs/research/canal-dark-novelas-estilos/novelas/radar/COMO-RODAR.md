# Radar de novelas: como fazer uma leitura

1. Abra o YouTube **sem conta**. A busca da semana, por views, é `https://www.youtube.com/results?search_query=TERMO&sp=CAMSBAgDEAE%253D`. Espere 3 segundos antes de ler.
2. Línguas: pt, es, en, zh, ko, id, hi, tl. O francês trouxe quase só filme comum. O alemão é do canal dark, não daqui.
3. Canal desconhecido ou com menos de 10 mil inscritos: abra `/@canal/videos` e anote os inscritos.
4. Salve em `dados/AAAA-MM-DD.json`. Cada vídeo é `[id, língua, canal, título, views, idade em dias, tipo, observação]`. Anote o id sempre que der: é por ele que o vídeo é reconhecido. Sem id, mantenha o mesmo canal e título.
5. Rode `python3 comparar.py`. Ele mostra os destaques, o que é novo e o que subiu. Com uma leitura só, mostra os destaques.
6. Troque os termos: o que trouxe canal novo fica e puxa outro parecido; o que só trouxe lixo sai.

Views e idade são arredondados pela página. No X, no máximo 1 ou 2 leituras por semana, sem curtir, seguir ou comentar.
