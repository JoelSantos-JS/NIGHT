-- Fase 7 do guia: transcrição de vídeos e a base que o Joel e os bots consultam.
CREATE TABLE transcricoes (
  id           text PRIMARY KEY,
  numero       serial UNIQUE,              -- "transcrição 3"
  fonte        text NOT NULL CHECK (fonte IN ('youtube', 'x', 'instagram', 'tiktok', 'arquivo')),
  external_id  text NOT NULL,
  url          text,
  estado       text NOT NULL DEFAULT 'trabalhando'
               CHECK (estado IN ('trabalhando', 'pronta', 'espera', 'falhou', 'cancelada')),
  erro         text,
  titulo       text NOT NULL DEFAULT '',
  autor        text,
  duracao_s    integer,
  idioma       text,
  origem_texto text CHECK (origem_texto IN ('legenda', 'legenda-auto', 'stt')),
  texto        text NOT NULL DEFAULT '',
  texto_tela   text NOT NULL DEFAULT '',
  resumo_pt    text NOT NULL DEFAULT '',
  pontos       jsonb NOT NULL DEFAULT '[]',
  tags         text[] NOT NULL DEFAULT '{}',
  tags_texto   text NOT NULL DEFAULT '',     -- as tags em texto, para a busca (array_to_string não pode em coluna gerada)
  uso          text NOT NULL DEFAULT '',
  criado_em    timestamptz NOT NULL DEFAULT now(),
  -- O resumo em português é o que deixa um vídeo chinês achável (a busca do Postgres em chinês é fraca).
  search tsvector GENERATED ALWAYS AS (
    to_tsvector('portuguese', titulo || ' ' || resumo_pt || ' ' || uso || ' ' || tags_texto || ' ' || texto) ||
    to_tsvector('english', titulo || ' ' || texto) ||
    to_tsvector('simple', texto_tela)) STORED,
  UNIQUE (fonte, external_id)
);
CREATE INDEX transcricoes_search ON transcricoes USING gin (search);

CREATE TABLE transcricao_trechos (
  transcricao_id text NOT NULL REFERENCES transcricoes (id) ON DELETE CASCADE,
  idx      integer NOT NULL,
  inicio_s real NOT NULL,
  fim_s    real NOT NULL,
  tipo     text NOT NULL CHECK (tipo IN ('fala', 'tela')),
  texto    text NOT NULL,
  search tsvector GENERATED ALWAYS AS (to_tsvector('portuguese', texto) || to_tsvector('english', texto)) STORED,
  PRIMARY KEY (transcricao_id, idx)
);
CREATE INDEX transcricao_trechos_search ON transcricao_trechos USING gin (search);
