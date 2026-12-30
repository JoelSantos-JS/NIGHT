-- O resumo pertence ao fio, nunca à ficha do bot. Texto vazio mantém o ponto até onde esquecer.
CREATE TABLE casa_resumos (
  canal text NOT NULL REFERENCES casa_canais(id) ON DELETE CASCADE,
  fio text NOT NULL,
  id text UNIQUE NOT NULL DEFAULT ('resumo:' || gen_random_uuid()),
  ate bigint NOT NULL DEFAULT 0,
  texto text NOT NULL DEFAULT '',
  mudou_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (canal, fio)
);

-- Trocar o id invalida também o trabalho que ainda está no modelo.
CREATE FUNCTION invalidar_resumo() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE casa_resumos SET id='resumo:' || gen_random_uuid(),
    texto=CASE WHEN ate >= OLD.seq THEN '' ELSE texto END
    WHERE canal=OLD.canal AND (fio=coalesce(OLD.fio,'') OR fio=OLD.id);
  RETURN NULL;
END $$;
CREATE TRIGGER resumo_apagado AFTER DELETE ON casa_mensagens
  FOR EACH ROW EXECUTE FUNCTION invalidar_resumo();
CREATE TRIGGER resumo_alterado AFTER UPDATE OF canal, fio, texto, anexos, estado ON casa_mensagens
  FOR EACH ROW WHEN (OLD.estado='feita' AND
    (OLD.canal, OLD.fio, OLD.texto, OLD.anexos, OLD.estado) IS DISTINCT FROM
    (NEW.canal, NEW.fio, NEW.texto, NEW.anexos, NEW.estado))
  EXECUTE FUNCTION invalidar_resumo();
