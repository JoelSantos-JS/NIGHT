-- Fase 4 do guia: Dr. Night, o bot que lê todos os bots. Propostas com prova e as execuções das rotinas.
CREATE TABLE dr_propostas (
  id             text PRIMARY KEY,
  numero         serial UNIQUE,         -- "proposta 3" no painel
  tipo           text NOT NULL CHECK (tipo IN ('regra_bot', 'skill_muda', 'skill_nova', 'regra_dura', 'bot_novo', 'rotina')),
  bot            text,
  classe         text NOT NULL,         -- chave do problema: casos da mesma classe se juntam
  casos          text[] NOT NULL DEFAULT '{}',  -- ids de bots_rodadas
  proposta       jsonb NOT NULL,        -- problema, provas, mudança, vira_checagem, métrica, conversa com o bot
  teste          jsonb,                 -- resultado do teste da fase 5 (antes/depois)
  estado         text NOT NULL DEFAULT 'no_painel'
                 CHECK (estado IN ('rascunho', 'testando', 'no_painel', 'aprovada', 'rejeitada', 'depois', 'aplicada', 'desfeita', 'recusada')),
  arquivo        text,                  -- arquivo que a mudança toca (relativo à raiz do NIGHT)
  conteudo_antes text,                  -- o arquivo inteiro antes (para desfazer)
  conteudo_depois text,
  versao_antes   text,                  -- sha256 do arquivo antes
  versao_depois  text,
  aprovada_por   text CHECK (aprovada_por IN ('joel', 'dr-night')),
  motivo         text,                  -- por que foi recusada pelas travas, ou o motivo do Joel
  metrica        jsonb,                 -- número alvo, valor antes, valor uma semana depois
  criado_em      timestamptz NOT NULL DEFAULT now(),
  decidido_em    timestamptz
);
CREATE INDEX dr_propostas_estado ON dr_propostas (estado, criado_em DESC);
CREATE INDEX dr_propostas_classe ON dr_propostas (classe);

CREATE TABLE dr_leituras (
  id             text PRIMARY KEY,
  rotina         text NOT NULL,         -- leitura | auditoria | semana
  desde          timestamptz NOT NULL,
  ate            timestamptz NOT NULL,
  rodadas_lidas  integer NOT NULL DEFAULT 0,
  achou          integer NOT NULL DEFAULT 0,   -- propostas novas
  tokens         integer,
  pulou          boolean NOT NULL DEFAULT false, -- checagem barata: nada novo, nenhum modelo acordou
  resumo         text                  -- o que a rotina disse (a passada da semana manda 5 linhas)
);
CREATE INDEX dr_leituras_rotina ON dr_leituras (rotina, ate DESC);
