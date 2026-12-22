-- A casa do Night: conversas com os bots e em grupo, avisos, memória, documentos, notas nas peças, aprovações de
-- ferramenta, gatilhos e links de cliente. Tudo em tabelas próprias (casa_*).
CREATE TABLE casa_canais (
  id          text PRIMARY KEY,
  tipo        text NOT NULL CHECK (tipo IN ('direto', 'grupo')),
  nome        text NOT NULL,
  topico      text NOT NULL DEFAULT '',
  bots        jsonb NOT NULL DEFAULT '[]',
  lido_seq    bigint NOT NULL DEFAULT 0,
  arquivado   boolean NOT NULL DEFAULT false,
  criado_em   timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE casa_mensagens (
  seq         bigserial PRIMARY KEY,
  id          text NOT NULL UNIQUE,
  canal       text NOT NULL REFERENCES casa_canais(id) ON DELETE CASCADE,
  fio         text,
  autor       text NOT NULL,
  texto       text NOT NULL,
  anexos      jsonb NOT NULL DEFAULT '[]',
  estado      text NOT NULL DEFAULT 'feita' CHECK (estado IN ('feita', 'fila', 'trabalhando', 'falhou', 'parada')),
  meta        jsonb NOT NULL DEFAULT '{}',
  reacoes     jsonb NOT NULL DEFAULT '[]',
  criado_em   timestamptz NOT NULL DEFAULT now(),
  mudou_em    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX casa_mensagens_canal ON casa_mensagens (canal, seq DESC);
CREATE INDEX casa_mensagens_estado ON casa_mensagens (estado) WHERE estado IN ('fila', 'trabalhando');
CREATE TABLE casa_avisos (
  id          text PRIMARY KEY,
  tipo        text NOT NULL,
  titulo      text NOT NULL,
  texto       text NOT NULL DEFAULT '',
  onde        text NOT NULL DEFAULT '',
  lido_em     timestamptz,
  criado_em   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX casa_avisos_novos ON casa_avisos (criado_em DESC);
-- bot '' = vale para todos.
CREATE TABLE casa_memorias (
  id          text PRIMARY KEY,
  bot         text NOT NULL DEFAULT '',
  texto       text NOT NULL,
  origem      text NOT NULL,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  mudou_em    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX casa_memorias_bot ON casa_memorias (bot, mudou_em DESC);
CREATE TABLE casa_docs (
  id          text PRIMARY KEY,
  titulo      text NOT NULL,
  corpo       text NOT NULL DEFAULT '',
  versao      integer NOT NULL DEFAULT 1,
  autor       text NOT NULL,
  arquivado   boolean NOT NULL DEFAULT false,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  mudou_em    timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE casa_docs_versoes (
  doc         text NOT NULL REFERENCES casa_docs(id) ON DELETE CASCADE,
  versao      integer NOT NULL,
  titulo      text NOT NULL,
  corpo       text NOT NULL,
  autor       text NOT NULL,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (doc, versao)
);
-- Nota numa peça: ponto da imagem (x, y de 0 a 1) ou segundo do vídeo.
CREATE TABLE casa_notas (
  id          text PRIMARY KEY,
  bot         text NOT NULL,
  arquivo     text NOT NULL,
  autor       text NOT NULL,
  texto       text NOT NULL,
  x           double precision,
  y           double precision,
  segundo     double precision,
  resolvida   boolean NOT NULL DEFAULT false,
  criado_em   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX casa_notas_arquivo ON casa_notas (bot, arquivo);
CREATE TABLE casa_aprovacoes (
  id          text PRIMARY KEY,
  bot         text NOT NULL,
  ferramenta  text NOT NULL,
  resumo      text NOT NULL,
  detalhe     text NOT NULL DEFAULT '',
  estado      text NOT NULL DEFAULT 'esperando' CHECK (estado IN ('esperando', 'sim', 'nao', 'venceu')),
  criado_em   timestamptz NOT NULL DEFAULT now(),
  decidido_em timestamptz
);
CREATE TABLE casa_gatilhos (
  id          text PRIMARY KEY,
  tipo        text NOT NULL CHECK (tipo IN ('endereco', 'bot')),
  bot         text NOT NULL,
  nome        text NOT NULL,
  pedido      text NOT NULL,
  -- endereco: sha256 do segredo; bot: o bot que, ao terminar, começa este.
  chave       text NOT NULL,
  ligado      boolean NOT NULL DEFAULT false,
  ultima_vez  timestamptz,
  ultimo      text,
  criado_em   timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE casa_links (
  id          text PRIMARY KEY,
  hash        text NOT NULL UNIQUE,
  titulo      text NOT NULL,
  pecas       jsonb NOT NULL,
  respostas   jsonb NOT NULL DEFAULT '{}',
  vence_em    timestamptz NOT NULL,
  criado_em   timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE casa_aparelhos (
  id          text PRIMARY KEY,
  inscricao   jsonb NOT NULL,
  criado_em   timestamptz NOT NULL DEFAULT now()
);
-- O que falta saber para começar a tarefa (o título é uma linha).
ALTER TABLE bots_tarefas ADD COLUMN detalhe text NOT NULL DEFAULT '';
