-- Fase 2 do guia: a conferência de fim de turno. Cada volta é uma rodada nova do mesmo pedido (tarefa_id igual).
ALTER TABLE bots_rodadas ADD COLUMN volta integer NOT NULL DEFAULT 0;
ALTER TABLE bots_rodadas ADD COLUMN conferencia jsonb;          -- veredito, falta, skill_ignorada, sem_prova, por
ALTER TABLE bots_rodadas ADD COLUMN skill_ignorada text;        -- skill que batia e não foi aberta (o Dr. Night lê)
CREATE INDEX bots_rodadas_tarefa ON bots_rodadas (tarefa_id, volta);
