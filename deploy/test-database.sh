#!/bin/sh
# Database tests against a throwaway stack (project sms-ci, ports 543xx, removed afterwards), as run by CI. Needs Docker, Python 3 with
# PyYAML and network access to the Authentik issuer's public keys; touches no other installation.
#
#     deploy/test-database.sh
set -eu
cd "$(dirname "$0")"
[ -f .env ] && { echo ".env exists here: this script creates its own and must run in a fresh checkout" >&2; exit 1; }

python3 generate-env.py --issuer "${OIDC_ISSUER:-https://auth.stamm-silberfuechse.de/application/o/sms-dev/}" --public-url http://localhost >/dev/null
cat >> .env <<'EOT'
COMPOSE_PROJECT_NAME=sms-ci
DB_PORT=54329
STORAGE_PORT=54330
REST_PORT=54331
REALTIME_PORT=54332
API_PORT=54333
EOT
cleanup () { docker compose down -v >/dev/null 2>&1 || true; rm -f .env; }
trap cleanup EXIT

docker compose up -d --wait db storage
# the storage service creates its schema a moment after it reports healthy; the migrations need it
for _ in $(seq 1 60); do
  docker compose exec -T db psql -U supabase_admin -tAc "select to_regclass('storage.buckets')" | grep -q buckets && break
  sleep 2
done
python3 sms-admin.py migrate
python3 sms-admin.py test
