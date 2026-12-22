#!/bin/sh
# Updates this installation from its git checkout: database backup, pull, new service images, build sms-api, migrate, build the app, check.
# For the beta (and later production) checkout; the development checkout is changed by hand.
#
#     deploy/update.sh              fast-forward to the latest commit of the checked-out branch
#     deploy/update.sh REF          a tag or commit instead (e.g. a tested commit of the development checkout)
#     SKIP_GIT=1 deploy/update.sh   the code is already where it should be (deploy/deploy.sh and the Deploy workflow do that)
#
# Needs in .env: SITE_DIR (where Caddy serves the app from). The backup of the database (the sensitive data
# in it is encrypted, but treat the file as confidential) goes to ${BACKUP_DIR:-~/backups}/<project>/; the last ten are kept.
# Rolling back: check out the old commit, restore the dump (gunzip -c FILE | docker compose exec -T db psql -U supabase_admin),
# run this script again.
set -eu
cd "$(dirname "$0")"

key () { sed -n "s/^$1='\{0,1\}\([^']*\)'\{0,1\}\$/\1/p" .env | head -n 1; }
SITE_DIR=$(key SITE_DIR)
PROJECT=$(key COMPOSE_PROJECT_NAME)
[ -n "$SITE_DIR" ] || { echo "SITE_DIR is missing in .env" >&2; exit 1; }
PROJECT=${PROJECT:-sms-dev}

if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "uncommitted changes in this checkout: refusing to update" >&2
  exit 1
fi

echo "== backup"
DIR="${BACKUP_DIR:-$HOME/backups}/$PROJECT"
mkdir -p "$DIR"
chmod 700 "$DIR"
FILE="$DIR/pre-update-$(date +%Y%m%d-%H%M%S).sql.gz"
(umask 077; docker compose exec -T db pg_dumpall -U supabase_admin | gzip > "$FILE")
[ -s "$FILE" ] || { echo "backup is empty" >&2; exit 1; }
ls -1t "$DIR"/pre-update-*.sql.gz | tail -n +11 | xargs -r rm -f
echo "saved $FILE"

echo "== code"
BEFORE=$(git rev-parse --short HEAD)
if [ -n "${SKIP_GIT:-}" ]; then
  :
elif [ $# -gt 0 ]; then
  git fetch --quiet origin
  git checkout --quiet "$1"
else
  git pull --ff-only --quiet
fi
AFTER=$(git rev-parse --short HEAD)
echo "$BEFORE -> $AFTER"

echo "== services"
# keys of their own for Realtime (#16): an older .env gets them (keeps every other secret, refreshes the Authentik keys)
grep -q '^REALTIME_JWT_JWKS=' .env || python3 generate-env.py >/dev/null
# new images of the services (database, PostgREST, Realtime, Storage, gateway) as named in compose.yaml
docker compose pull --quiet --ignore-buildable
sh ./build-api.sh >/dev/null
# the services build-api.sh did not touch (it only restarts what sms-api depends on)
docker compose up -d >/dev/null

echo "== database"
python3 sms-admin.py migrate
# encrypted values in the current format and key (moves format v1 to v2 after #12; does nothing when all is current)
python3 sms-admin.py seal

echo "== app"
sh ./build-frontend.sh "$SITE_DIR" | tail -n 1

echo "== check"
# the server needs a moment after the restart: ask for up to 60 seconds. Asked inside the api container, because the Deploy
# workflow's runner is a container of its own (127.0.0.1 there is not the host) and only reaches the services through Docker.
i=0
until docker compose exec -T api wget -qO- http://127.0.0.1:3000/api/health 2>/dev/null; do
  i=$((i + 1))
  [ "$i" -lt 60 ] || { echo "the server does not answer" >&2; exit 1; }
  sleep 1
done
echo
echo "updated to $AFTER"
