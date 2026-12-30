ALTER TABLE bots_rodadas ADD COLUMN contexto jsonb, ADD COLUMN rotina text, ADD COLUMN pedido_id text, ADD COLUMN pedido_bot text, ADD COLUMN pedido_texto text;
ALTER TABLE casa_memorias ADD COLUMN usada_em timestamptz, ADD COLUMN editada_em timestamptz, ADD COLUMN canal text REFERENCES casa_canais(id) ON DELETE SET NULL;
ALTER TABLE casa_resumos ADD COLUMN usada_em timestamptz;
ALTER TABLE uso_tokens ADD COLUMN rodada_id text, ADD COLUMN conta_id text, ADD COLUMN rotina text, ADD COLUMN bot text;
CREATE INDEX bots_rodadas_semana ON bots_rodadas USING brin (inicio);
