#!/bin/sh
# Builds the app (in a node container, nothing to install on the host) and publishes it to
# TARGET_DIR together with its runtime config. The switch is atomic: the old version stays
# online until the new one is complete, and a failed build changes nothing.
#
#     deploy/build-frontend.sh /opt/stacks/caddy/site/sms-dev
#
# Serve TARGET_DIR as a single-page app (unknown paths -> index.html), e.g. with Caddy:
#     root * /srv/sms-dev
#     try_files {path} /index.html
#     file_server
set -eu

TARGET=${1:?usage: build-frontend.sh TARGET_DIR}
REPO=$(cd "$(dirname "$0")/.." && pwd)

# version stamp: <year>.<month>.<day>+<iteration of the day> (scripts/version.sh) and commit, "-dirty" with uncommitted changes
SMS_VERSION=$("$REPO/scripts/version.sh")
SMS_COMMIT=$(git -C "$REPO" rev-parse --short HEAD 2>/dev/null || true)
if [ -n "$SMS_COMMIT" ] && [ -n "$(git -C "$REPO" status --porcelain --untracked-files=no 2>/dev/null)" ]; then
  SMS_COMMIT="$SMS_COMMIT-dirty"
fi
export SMS_VERSION SMS_COMMIT

docker run --rm -v "$REPO":/app -w /app -e HOME=/tmp -e SMS_VERSION -e SMS_COMMIT -u "$(id -u):$(id -g)" node:22-alpine \
  sh -c 'yarn install --frozen-lockfile --non-interactive --silent && yarn -s build'

python3 "$REPO/deploy/sms-admin.py" frontend-config > "$REPO/dist/config.json"
# Content-Security-Policy for this installation (its sign-in server), #284
python3 "$REPO/deploy/csp.py" "$REPO/dist/config.json" "$REPO/dist/index.html"

rm -rf "${TARGET:?}.new" "${TARGET:?}.old"
cp -r "$REPO/dist" "$TARGET.new"
if [ -d "$TARGET" ]; then
  mv "$TARGET" "$TARGET.old"
fi
mv "$TARGET.new" "$TARGET"
rm -rf "${TARGET:?}.old"
echo "published to $TARGET"
