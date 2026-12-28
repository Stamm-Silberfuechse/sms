#!/bin/sh
# Builds the documentation (docs/mkdocs.yml, Material for MkDocs) in a container and publishes it atomically (#44), by hand.
# The usual way is the app: Verwaltung → Datenschutz → „Dokumentation veröffentlichen“ (#97), which also fills in the imprint and
# privacy notice. Both write the same layout:
#     deploy/build-docs.sh <web root>      e.g. /opt/stacks/caddy/site/sms-docs
#     <web root>/builds/<UTC time>/        one complete site each, the newest three are kept
#     <web root>/current -> builds/...     what the web server serves (Caddy: root /srv/sms-docs/current)
# The imprint and privacy notice of the build that is live now are kept (they hold the organization's details); without one the
# templates are copied with their placeholders.
set -eu
target=${1:?usage: build-docs.sh <web root>}
here=$(cd "$(dirname "$0")/.." && pwd)
image=squidfunk/mkdocs-material:9.7.1
stamp=$(date -u +%Y%m%d%H%M%S)

# the layout before #97: <web root> was itself the link to <web root>.builds/<time>
if [ -L "$target" ]; then
  old=$(cd "$(dirname "$target")" && cd "$(readlink "$target")" && pwd)
  rm "$target"
  mkdir -p "$target/builds"
  cp -a "$old" "$target/builds/$(basename "$old")"
  ln -sfn "builds/$(basename "$old")" "$target/current"
  echo "moved to the new layout; the old builds in $target.builds can be deleted"
fi

mkdir -p "$target/builds"
docker run --rm -u "$(id -u):$(id -g)" -v "$here/docs:/docs:ro" -v "$target/builds:/out" "$image" \
  build --strict --config-file /docs/mkdocs.yml --site-dir "/out/$stamp"
for page in impressum.html datenschutz.html; do
  if [ -f "$target/current/$page" ]; then
    cp "$target/current/$page" "$target/builds/$stamp/"
  else
    cp "$here/docs/$page" "$target/builds/$stamp/"
  fi
done
# relative, so the link also resolves inside the web server's container (other mount point)
ln -sfn "builds/$stamp" "$target/current.new" && mv -Tf "$target/current.new" "$target/current"
# keep the newest three builds
ls -1d "$target/builds"/*/ | sort | head -n -3 | xargs -r rm -rf
echo "docs published: $target/current -> builds/$stamp"
