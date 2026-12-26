-- A tarefa pode ser do próprio dono ('voce'), e não só de um bot. Quem confere se o bot existe é o programa (http.ts, casa.ts).
ALTER TABLE bots_tarefas DROP CONSTRAINT IF EXISTS bots_tarefas_dono_fkey;
