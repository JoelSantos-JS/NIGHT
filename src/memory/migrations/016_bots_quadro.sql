-- Fase 3 do guia: o quadro das tarefas dos bots e as mensagens entre eles.
-- Cada pedido do Joel vira uma tarefa; cada pedido de um bot a outro vira uma tarefa filha e uma mensagem.
-- O id da mensagem (e da tarefa filha) é estável: o mesmo pedido repetido não duplica.
CREATE TABLE bots_tarefas (
  id            text PRIMARY KEY,
  titulo        text NOT NULL,
  dono          text NOT NULL REFERENCES bots (nome),
  estado        text NOT NULL DEFAULT 'todo' CHECK (estado IN ('todo', 'working', 'blocked', 'review', 'done')),
  pai           text REFERENCES bots_tarefas (id),
  motivo        text,                  -- por que está bloqueada (freio, pergunta, falha)
  criado_em     timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bots_tarefas_pai ON bots_tarefas (pai);
CREATE INDEX bots_tarefas_estado ON bots_tarefas (estado, atualizado_em DESC);

CREATE TABLE bots_mensagens (
  id         text PRIMARY KEY,         -- estável: hash de tarefa pai, remetente, destinatário e objetivo
  tarefa_id  text REFERENCES bots_tarefas (id),
  de         text NOT NULL,            -- quem o NIGHT rodou: o bot não escolhe o próprio nome
  para       text NOT NULL,
  corpo      jsonb NOT NULL,           -- objetivo, arquivos, decisões, dúvidas, próximo portão
  resposta   jsonb,                    -- status, resultado, prova
  criado_em  timestamptz NOT NULL DEFAULT now(),
  respondido_em timestamptz
);
CREATE INDEX bots_mensagens_de_para ON bots_mensagens (de, para, criado_em DESC);
