#!/bin/sh
# Builds the documentation (docs/mkdocs.yml, Material for MkDocs) in a container and publishes it atomically (#44).
#     deploy/build-docs.sh <web root>      e.g. /opt/stacks/caddy/site/sms-docs
# The web root becomes a symlink to the newest build; the two builds before it are kept for a quick switch back.
set -eu
target=${1:?usage: build-docs.sh <web root>}
here=$(cd "$(dirname "$0")/.." && pwd)
image=squidfunk/mkdocs-material:9.7.1
builds="$target.builds"
stamp=$(date -u +%Y%m%d%H%M%S)
mkdir -p "$builds"
docker run --rm -u "$(id -u):$(id -g)" -v "$here/docs:/docs:ro" -v "$builds:/out" "$image" \
  build --strict --config-file /docs/mkdocs.yml --site-dir "/out/$stamp"
# imprint and privacy notice (#85, #86, #89): stand-alone pages next to the handbook, linked from its footer and the app
cp "$here/docs/impressum.html" "$here/docs/datenschutz.html" "$builds/$stamp/"
# relative, so the link also resolves inside the web server's container (other mount point)
ln -sfn "$(basename "$builds")/$stamp" "$target.new" && mv -Tf "$target.new" "$target"
# keep the newest three builds
ls -1d "$builds"/*/ | sort | head -n -3 | xargs -r rm -rf
echo "docs published: $target -> $builds/$stamp"
