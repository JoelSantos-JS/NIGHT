-- Somente trabalhos novos. Não é preciso abrir transcrições para montar o turno.
CREATE TABLE bots_tentativas (
  rodada text PRIMARY KEY REFERENCES bots_rodadas(id) ON DELETE CASCADE,
  bot text NOT NULL,
  pedido text NOT NULL,
  falha text NOT NULL,
  desfecho text NOT NULL,
  regra text,
  ativa boolean NOT NULL DEFAULT true,
  em timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE bots_tentativas_termos (
  rodada text REFERENCES bots_tentativas(rodada) ON DELETE CASCADE,
  bot text NOT NULL,
  termo text NOT NULL,
  em timestamptz NOT NULL,
  PRIMARY KEY (rodada, termo)
);
CREATE INDEX bots_tentativas_busca ON bots_tentativas_termos (bot, termo, em DESC);
