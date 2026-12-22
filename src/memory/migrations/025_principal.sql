-- O bot principal no comando: o que ele mudou no time (com a versão de antes, para desfazer) e as entrevistas.
CREATE TABLE casa_mudancas (
  id          text PRIMARY KEY,
  quem        text NOT NULL,
  tipo        text NOT NULL CHECK (tipo IN ('bot-novo', 'bot', 'cargo', 'habilidade-nova', 'habilidade')),
  alvo        text NOT NULL,
  resumo      text NOT NULL,
  motivo      text NOT NULL DEFAULT '',
  antes       text,
  depois      text NOT NULL,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  desfeita_em timestamptz
);
CREATE INDEX casa_mudancas_data ON casa_mudancas (criado_em DESC);
CREATE TABLE casa_entrevistas (
  id          text PRIMARY KEY,
  bot         text NOT NULL,
  vaga        text NOT NULL,
  canal       text NOT NULL,
  respostas   int NOT NULL DEFAULT 0,
  passou      boolean,
  motivo      text NOT NULL DEFAULT '',
  criado_em   timestamptz NOT NULL DEFAULT now(),
  fechada_em  timestamptz
);
CREATE INDEX casa_entrevistas_bot ON casa_entrevistas (bot, criado_em DESC);
