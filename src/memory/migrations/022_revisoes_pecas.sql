-- Portão antes do ar (lista do DougBot, item 3): o veredito do bot revisor preso ao hash da peça (bytes da mídia,
-- textos e destino). A montagem da campanha só aceita peça com PASSA ou AVISA para o hash de agora.
CREATE TABLE revisoes_pecas (
  hash       text PRIMARY KEY,
  veredito   text NOT NULL CHECK (veredito IN ('PASSA', 'AVISA', 'BLOQUEIA')),
  motivos    jsonb NOT NULL,
  oferta     integer,
  criado_em  timestamptz NOT NULL DEFAULT now()
);
