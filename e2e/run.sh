#!/bin/sh
# Browser tests against a running installation (default: the one in deploy/.env), with throwaway
# Authentik accounts that are deleted afterwards, together with everything the tests created.
#
#     AUTHENTIK_ADMIN_TOKEN=... e2e/run.sh              all specs
#     AUTHENTIK_ADMIN_TOKEN=... e2e/run.sh 03-mails     one spec
#     AUTHENTIK_ADMIN_TOKEN=... e2e/run.sh review       screenshots of every page and dialog (desktop + phone)
#     SCHEME=dark AUTHENTIK_ADMIN_TOKEN=... e2e/run.sh review      the same in dark mode
#
# Screenshots land in e2e/out/shots (and e2e/out/review). Needs Docker and the placeholder data.
set -u
: "${AUTHENTIK_ADMIN_TOKEN:?an Authentik admin API token}"
E2E=$(cd "$(dirname "$0")" && pwd)
OUT="$E2E/out"
PLAYWRIGHT=mcr.microsoft.com/playwright:v1.58.0-noble

mkdir -p "$OUT"
cp "$E2E"/*.mjs "$OUT"/
rm -rf "$OUT/mfa"
python3 "$E2E/accounts.py" create "$OUT/env.json" || exit 1

# the playwright package once (the image only brings the browsers)
if [ ! -d "$OUT/node_modules/playwright" ]; then
  docker run --rm -v "$OUT":/w -w /w --user "$(id -u):$(id -g)" -e HOME=/tmp "$PLAYWRIGHT" \
    sh -c 'npm install --silent --no-save --no-package-lock playwright@1.58.0 >/dev/null 2>&1' || exit 1
fi

specs=${*:-$(cd "$E2E" && ls [0-9]*.mjs | sed 's/\.mjs$//')}
status=0
for spec in $specs; do
  echo "== $spec"
  docker run --rm -v "$OUT":/w -w /w -e AUTHENTIK_ADMIN_TOKEN -e SCHEME --user "$(id -u):$(id -g)" -e HOME=/tmp \
    "$PLAYWRIGHT" node "$spec.mjs" || status=1
done

python3 "$E2E/accounts.py" cleanup
rm -rf "$OUT/env.json" "$OUT/mfa"
exit $status
