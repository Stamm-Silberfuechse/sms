#!/bin/sh
# Version the next commit on the current branch will get (see version.sh): today in Europe/Berlin and the number of today's
# first-parent commits plus one. Only used by the Release workflow, which writes the version into CHANGELOG.md before committing.
set -eu
REPO=$(cd "$(dirname "$0")/.." && pwd)
DAY=$(TZ=Europe/Berlin date +%Y-%m-%d)
N=$(TZ=Europe/Berlin git -C "$REPO" log --first-parent --format=%cd --date=format-local:%Y-%m-%d HEAD | grep -c "^$DAY\$" || true)
echo "$(TZ=Europe/Berlin date +%Y.%-m.%-d)+$((N + 1))"
