-- NULL identifica o histórico sem vínculo. A tarefa pode não existir no quadro.
ALTER TABLE casa_aprovacoes ADD COLUMN tarefa_id text;
CREATE INDEX casa_aprovacoes_tarefa ON casa_aprovacoes (tarefa_id, bot) WHERE tarefa_id IS NOT NULL;
