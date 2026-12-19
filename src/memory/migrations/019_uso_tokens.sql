-- Fase 8 do guia (economia de tokens): quanto cada chamada às CLIs gastou e quanto veio do cache.
CREATE TABLE uso_tokens (
  id         bigserial PRIMARY KEY,
  origem     text NOT NULL,          -- chat, pesquisa, bot:<nome>, juiz, transcricao, resumo-conversa
  modelo     text NOT NULL,
  entrada    integer NOT NULL,       -- entrada total, com o cache
  saida      integer NOT NULL,
  cache      integer NOT NULL DEFAULT 0,
  criado_em  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX uso_tokens_quando ON uso_tokens (criado_em DESC);
