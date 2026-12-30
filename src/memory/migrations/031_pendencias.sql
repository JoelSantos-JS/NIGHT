CREATE INDEX casa_mensagens_pendencias ON casa_mensagens (criado_em DESC)
  WHERE NOT (meta ? 'dispensada' OR meta ? 'seguiu' OR meta ? 'semNovidade' OR meta ? 'instrucao')
    AND (estado='falhou' OR (estado='parada' AND meta ? 'motivo')
      OR (estado='feita' AND meta->>'status' IN ('continuar','bloqueado')));

CREATE INDEX casa_mensagens_fio ON casa_mensagens (canal, fio, seq DESC) WHERE fio IS NOT NULL;
