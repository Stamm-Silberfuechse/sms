#!/bin/sh
# Prints the version of the checked-out commit: <year>.<month>.<day>+<iteration of that day>, e.g. 2026.10.22+3.
# The date is the commit date in Europe/Berlin (without leading zeros); the iteration is the number of commits (first-parent history,
# i.e. one per merged pull request) of that day up to and including this commit, so app and server built from one commit
# always carry the same version, whoever builds and wherever.
#
#     scripts/version.sh [ref]
set -eu
REF=${1:-HEAD}
REPO=$(cd "$(dirname "$0")/.." && pwd)
DAY=$(TZ=Europe/Berlin git -C "$REPO" log -1 --format=%cd --date=format-local:%Y-%m-%d "$REF" 2>/dev/null || true)
if [ -z "$DAY" ]; then
  echo "0.0.0"
  exit 0
fi
N=$(TZ=Europe/Berlin git -C "$REPO" log --first-parent --format=%cd --date=format-local:%Y-%m-%d "$REF" | grep -c "^$DAY\$" || true)
Y=${DAY%%-*}
REST=${DAY#*-}
M=${REST%%-*}
D=${REST#*-}
M=${M#0}
D=${D#0}
echo "$Y.$M.$D+$N"
