#!/bin/sh
# Deploys a version to one installation. Used by the workflow "Deploy" (.github/workflows/deploy.yml, runs on the VPS runner),
# also fine by hand:
#
#     deploy/deploy.sh dev [REF]       REF empty: build what is checked out in /opt/stacks/sms-dev
#     deploy/deploy.sh beta REF        a tag (v2026.10.23+1), branch or commit; beta only when the user says so
#
# Per target: fetch, check out REF, then the checkout's own deploy/update.sh (database backup, build, migrate, app, health check).
# Production is not set up yet: add a line to the table below (directory of its clone) when it exists.
# GITHUB_TOKEN (set by the workflow) lets git fetch from the private repository; by hand the usual credentials apply.
set -eu

TARGET=${1:-}
REF=${2:-}
case "$TARGET" in
  dev) DIR=/opt/stacks/sms-dev ;;
  beta) DIR=/opt/stacks/sms-beta ;;
  production) echo "production is not set up yet" >&2; exit 1 ;;
  *) echo "usage: deploy.sh dev|beta [REF]" >&2; exit 2 ;;
esac
[ "$TARGET" = dev ] || [ -n "$REF" ] || { echo "$TARGET needs a REF (tag, branch or commit)" >&2; exit 2; }
[ -f "$DIR/deploy/.env" ] || { echo "$DIR is not an installation (deploy/.env missing)" >&2; exit 1; }
cd "$DIR"

if ! (cd deploy && docker compose ps --status running -q db | grep -q .); then
  echo "the stack of $TARGET is not running (cd $DIR/deploy && docker compose start)" >&2
  exit 1
fi

if [ -n "$REF" ]; then
  if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
    echo "uncommitted changes in $DIR: refusing to switch" >&2
    exit 1
  fi
  echo "== fetch $REF"
  if [ -n "${GITHUB_TOKEN:-}" ]; then
    AUTH=$(printf 'x-access-token:%s' "$GITHUB_TOKEN" | base64 -w0)
    git -c credential.helper= -c "http.https://github.com/.extraheader=AUTHORIZATION: basic $AUTH" fetch --quiet --tags --prune origin
  else
    git fetch --quiet --tags --prune origin
  fi
  # the beta needs a changelog entry: for a release tag its own section, otherwise something under "Unveröffentlicht" (checked on the
  # fetched version, before anything is switched)
  if [ "$TARGET" = beta ]; then
    REV=$(git rev-parse --verify --quiet "origin/$REF" || git rev-parse --verify "$REF")
    TMP=$(mktemp)
    TOOL=$(mktemp)
    git show "$REV:CHANGELOG.md" > "$TMP" 2>/dev/null || true
    git show "$REV:scripts/changelog_release.py" > "$TOOL" 2>/dev/null || { rm -f "$TMP" "$TOOL"; echo "$REF has no changelog yet (scripts/changelog_release.py): not deployable to $TARGET" >&2; exit 1; }
    case "$REF" in v[0-9]*) WANT=${REF#v} ;; *) WANT=unreleased ;; esac
    CHANGELOG=$TMP python3 "$TOOL" --has "$WANT" || { rm -f "$TMP" "$TOOL"; echo "Kein Changelog-Eintrag für $REF: erst CHANGELOG.md pflegen bzw. release.yml laufen lassen" >&2; exit 1; }
    rm -f "$TMP" "$TOOL"
  fi
  if git rev-parse --verify --quiet "origin/$REF" >/dev/null; then
    git checkout --quiet -B "$REF" "origin/$REF"
  else
    git checkout --quiet "$REF"
  fi
fi

# the update script of the version being deployed (it may be newer than the one that was there before)
SKIP_GIT=1 sh deploy/update.sh
