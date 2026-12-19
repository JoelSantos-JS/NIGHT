-- Fase 1 do guia: registro dos bots (bots/<nome>/BOT.md) e a gravação de cada rodada.
-- A rodada guarda o resumo da conversa (mensagens, ferramentas, arquivos e skills lidas): é o que o Dr. Night lê.
CREATE TABLE bots (
  nome        text PRIMARY KEY,
  titulo      text NOT NULL,
  motor       text NOT NULL CHECK (motor IN ('claude', 'codex')),
  arquivo     text NOT NULL,          -- caminho do BOT.md
  hash        text NOT NULL,          -- muda quando o BOT.md muda
  ativo       boolean NOT NULL DEFAULT true,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  visto_em    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE bots_rodadas (
  id               text PRIMARY KEY,
  bot              text NOT NULL REFERENCES bots (nome),
  bot_hash         text NOT NULL,     -- qual versão do BOT.md rodou
  tarefa_id        text,
  motor            text NOT NULL,
  pedido           text NOT NULL,
  estado           text NOT NULL DEFAULT 'rodando' CHECK (estado IN ('rodando', 'terminou', 'falhou')),
  transcricao      jsonb NOT NULL DEFAULT '{}',
  skills_lidas     text[] NOT NULL DEFAULT '{}',
  resultado        text,
  veredito         text CHECK (veredito IN ('pronto', 'continuar', 'perguntar', 'bloqueado')),
  correcao_do_dono text,              -- o que o Joel corrigiu depois, se corrigiu
  tokens_entrada   integer,
  tokens_saida     integer,
  tokens_cache     integer,
  inicio           timestamptz NOT NULL DEFAULT now(),
  fim              timestamptz
);
CREATE INDEX bots_rodadas_bot ON bots_rodadas (bot, inicio DESC);
