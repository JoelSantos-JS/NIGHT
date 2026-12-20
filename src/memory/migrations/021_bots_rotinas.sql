-- Rotinas por bot (lista do DougBot, item 1): o sim do Joel para cada rotina, preso ao hash da linha do BOT.md.
-- Sem linha aqui, ou com hash diferente, a rotina está pausada.
CREATE TABLE bots_rotinas (
  id                text PRIMARY KEY,          -- <bot>/<nome>
  hash              text NOT NULL,
  estado            text NOT NULL CHECK (estado IN ('ligada', 'pausada')),
  decidido_em       timestamptz NOT NULL DEFAULT now(),
  ultima_execucao   timestamptz,
  ultimo_resultado  text
);
