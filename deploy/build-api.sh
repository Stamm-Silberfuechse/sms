#!/bin/sh
# Builds and restarts sms-api with its version stamp (<year>.<month>.<day>+<iteration> + commit).
#
#     deploy/build-api.sh
set -eu
cd "$(dirname "$0")"
SMS_VERSION=$(../scripts/version.sh)
SMS_COMMIT=$(git rev-parse --short HEAD 2>/dev/null || true)
if [ -n "$SMS_COMMIT" ] && [ -n "$(git status --porcelain --untracked-files=no 2>/dev/null)" ]; then
  SMS_COMMIT="$SMS_COMMIT-dirty"
fi
export SMS_VERSION SMS_COMMIT
docker compose up -d --build api
