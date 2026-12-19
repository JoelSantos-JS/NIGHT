-- Fase 7 completa: o que o NIGHT viu no vídeo (formato, cortes, gancho, texto na tela) e como ouviu o áudio.
ALTER TABLE transcricoes ADD COLUMN visual jsonb NOT NULL DEFAULT '{}';
ALTER TABLE transcricoes ADD COLUMN motor_stt text;
