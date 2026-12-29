#!/bin/sh
# All static checks and unit tests, in containers (nothing to install on the host), dependencies installed without their install
# scripts (#15). The same steps run in CI (.github/workflows/ci.yml); the pre-commit hook runs the lint part.
#
#     scripts/check.sh          lint (ESLint, ruff), type check, Vitest, sms-api tests
#     scripts/check.sh lint     only ESLint and ruff
set -eu
REPO=$(cd "$(dirname "$0")/.." && pwd)
NODE=node:22-alpine
RUFF_VERSION=0.16.10

node_run () {
  docker run --rm -v "$REPO":/app -w /app -e HOME=/tmp -u "$(id -u):$(id -g)" "$NODE" sh -c "$1"
}

echo '== ESLint (app, sms-api, browser tests)'
node_run 'yarn install --frozen-lockfile --non-interactive --silent --ignore-scripts && npx eslint --max-warnings 0 .'

echo '== ruff (Python)'
docker run --rm -v "$REPO":/w -w /w -e HOME=/tmp -u "$(id -u):$(id -g)" python:3.12-slim sh -c \
  "pip install -q --no-warn-script-location --user ruff==$RUFF_VERSION 2>/dev/null && ~/.local/bin/ruff check . && ~/.local/bin/ruff format --check ."

[ "${1:-}" = lint ] && exit 0

echo '== changelog'
! grep -n '!\[' "$REPO/CHANGELOG.md" || { echo 'CHANGELOG.md: no images' >&2; exit 1; }
docker run --rm -v "$REPO":/w -w /w/scripts -e HOME=/tmp -u "$(id -u):$(id -g)" python:3.12-slim python3 -B -m unittest -q test_changelog_release
echo '== Content-Security-Policy'
docker run --rm -v "$REPO":/w -w /w/deploy -e HOME=/tmp -u "$(id -u):$(id -g)" python:3.12-slim python3 -B -m unittest -q test_csp
echo '== release package and installer'
docker run --rm -v "$REPO":/w -w /w/deploy/release -e HOME=/tmp -u "$(id -u):$(id -g)" python:3.12-slim python3 -B -m unittest -q test_release
echo '== type check'
node_run 'yarn -s type-check'
echo '== Vitest'
node_run 'yarn -s test'
echo '== sms-api tests'
node_run 'cd deploy/api && npm ci --silent --no-audit --no-fund --ignore-scripts && npm test --silent'
echo 'all checks passed'
