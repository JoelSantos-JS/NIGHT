CREATE INDEX bots_rodadas_usos_skills ON bots_rodadas (bot, inicio DESC)
  WHERE estado = 'terminou' AND veredito = 'pronto' AND origem IS NULL
    AND correcao_do_dono IS NULL AND cardinality(skills_lidas) > 0;
