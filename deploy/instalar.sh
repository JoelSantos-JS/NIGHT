#!/bin/sh
# Liga o DarkLune num servidor Linux que já tem Docker. Na pasta do DarkLune:  sh deploy/instalar.sh night.seudominio.com
set -eu
cd "$(dirname "$0")/.."
docker compose version >/dev/null 2>&1 || { echo "Falta o Docker neste servidor. Instale pelo site docker.com e rode de novo."; exit 1; }
if [ ! -f deploy/.env ]; then
  dominio="${1:-}"
  if [ -z "$dominio" ]; then printf 'Endereço do DarkLune (o domínio já apontado para este servidor): '; read -r dominio; fi
  case "$dominio" in ''|*[!A-Za-z0-9.-]*) echo "Escreva só o domínio, assim: night.seudominio.com"; exit 1;; esac
  umask 077
  printf 'NIGHT_DOMINIO=%s\nSENHA_BANCO=%s\n' "$dominio" "$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')" > deploy/.env
fi
docker compose -f deploy/compose.yml up -d --build
echo "Esperando o DarkLune ligar..."
i=0
while [ $i -lt 60 ]; do
  link="$(docker compose -f deploy/compose.yml logs --no-log-prefix night 2>/dev/null | grep -Eo 'https://[^ ]+/entrar\?convite=[A-Za-z0-9_-]+' | tail -1 || true)"
  [ -n "$link" ] && break
  docker compose -f deploy/compose.yml logs night 2>/dev/null | grep -q 'Ctrl+C para fechar' && break
  i=$((i+1)); sleep 2
done
if [ -n "$link" ]; then echo "Pronto. Abra este link para criar a sua senha (vale uma vez só):"; echo "$link"
elif [ $i -lt 60 ]; then echo "Pronto. O DarkLune já tem dono: abra https://$(sed -n 's/^NIGHT_DOMINIO=//p' deploy/.env) e entre com a sua senha."
else echo "O DarkLune não ligou. Veja o motivo com: docker compose -f deploy/compose.yml logs night"; exit 1; fi
echo "Depois entre nas suas contas:"
echo "  docker compose -f deploy/compose.yml exec night claude auth login"
echo "  docker compose -f deploy/compose.yml exec night codex login --device-auth"
