-- Uma tarefa pode ter passado para outro bot depois do pedido inicial.
CREATE INDEX bots_rodadas_pedido_bot ON bots_rodadas (pedido_bot, inicio) WHERE pedido_bot IS NOT NULL;
