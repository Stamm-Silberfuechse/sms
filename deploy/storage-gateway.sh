#!/bin/sh
# Puts the platform's files (photos, avatars, attachments) behind the storage gateway (rclone, S3): from then on the app decides where they
# live (Verwaltung → Organisation → Speicher: this server, S3, Nextcloud, Google Drive). Storage keeps working as before; row-level security,
# signed URLs and the app stay unchanged.
#
#     deploy/storage-gateway.sh migrate    files of this server's volume into the gateway's, then Storage talks to the gateway
#     deploy/storage-gateway.sh verify     fetch a sample of files through Storage and compare sizes
#     deploy/storage-gateway.sh rollback   files back to Storage's own volume (only while the files are on this server)
#
# The old volume is left alone, so a rollback is possible until it is deleted by hand.
set -eu
cd "$(dirname "$0")"
PROJECT=${COMPOSE_PROJECT_NAME:-sms-dev}
OLD="${PROJECT}_storage-data"
NEW="${PROJECT}_gateway-data"
BUCKET=sms-storage

# key=value in .env, without printing any value
set_env () {
  python3 - "$1" "$2" <<'EOF'
import pathlib, sys
key, value = sys.argv[1], sys.argv[2]
env = pathlib.Path('.env')
lines = env.read_text().splitlines()
line = f"{key}='{value}'"
for i, l in enumerate(lines):
    if l.split('=', 1)[0] == key:
        lines[i] = line
        break
else:
    lines.append(line)
env.write_text('\n'.join(lines) + '\n')
EOF
}

has_env () {
  python3 - "$1" <<'EOF'
import pathlib, sys
for l in pathlib.Path('.env').read_text().splitlines():
    k, _, v = l.partition('=')
    if k == sys.argv[1] and v.strip("'\" "):
        sys.exit(0)
sys.exit(1)
EOF
}

# the old gateway keys (DRIVE_S3_*) stay valid
copy_env () {
  python3 - "$1" "$2" <<'EOF'
import pathlib, sys
src, dst = sys.argv[1], sys.argv[2]
env = pathlib.Path('.env')
lines = env.read_text().splitlines()
value = next((l.partition('=')[2] for l in lines if l.split('=', 1)[0] == src and l.partition('=')[2].strip("'\" ")), None)
if value:
    lines.append(f"{dst}={value}")
    env.write_text('\n'.join(lines) + '\n')
EOF
}

require () {
  has_env GATEWAY_S3_KEY || copy_env DRIVE_S3_KEY GATEWAY_S3_KEY || true
  has_env GATEWAY_S3_KEY || set_env GATEWAY_S3_KEY "$(python3 -c 'import secrets; print(secrets.token_hex(10))')"
  has_env GATEWAY_S3_SECRET || copy_env DRIVE_S3_SECRET GATEWAY_S3_SECRET || true
  has_env GATEWAY_S3_SECRET || set_env GATEWAY_S3_SECRET "$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')"
  has_env GATEWAY_RC_USER || set_env GATEWAY_RC_USER "$(python3 -c 'import secrets; print(secrets.token_hex(6))')"
  has_env GATEWAY_RC_PASS || set_env GATEWAY_RC_PASS "$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')"
}

rclone () {
  docker run --rm -v "$OLD:/old" -v "$NEW:/new" --entrypoint rclone rclone/rclone:1.75.1 "$@"
}

verify () {
  # a sample of objects through Storage itself (as the service): status and size must match
  names=$(docker compose exec -T db psql -U postgres -tA -F '|' -c \
    "select bucket_id, name, coalesce((metadata->>'size')::bigint, -1) from storage.objects order by random() limit 25")
  echo "$names" | docker compose exec -T api node -e '
    const key = process.env.SERVICE_ROLE_KEY
    let bad = 0, n = 0
    const lines = require("fs").readFileSync(0, "utf8").split("\n").filter(Boolean)
    ;(async () => {
      for (const line of lines) {
        const [bucket, name, size] = line.split("|")
        const res = await fetch(`http://storage:5000/object/${bucket}/${name.split("/").map(encodeURIComponent).join("/")}`,
          { headers: { authorization: `Bearer ${key}`, apikey: key } })
        const bytes = (await res.arrayBuffer()).byteLength
        n++
        if (!res.ok || (Number(size) >= 0 && bytes !== Number(size))) {
          bad++
          console.log(`  FEHLT ${bucket}/${name} (${res.status}, ${bytes} von ${size} Bytes)`)
        }
      }
      console.log(bad ? `${bad} von ${n} Dateien fehlerhaft` : `${n} Stichproben in Ordnung`)
      process.exit(bad ? 1 : 0)
    })()'
}

wait_serving () {
  # sms-api tells the gateway what to serve a moment after it starts
  for _ in $(seq 1 30); do
    if docker compose exec -T api node -e 'fetch("http://gateway:9000/").then(r => process.exit(r.status > 0 ? 0 : 1)).catch(() => process.exit(1))' 2>/dev/null; then
      return 0
    fi
    sleep 2
  done
  echo "Das Gateway liefert nach 60 s noch nichts aus: docker compose logs gateway api" >&2
  return 1
}

case "${1:-}" in
  migrate)
    require
    set_env COMPOSE_PROFILES gateway
    set_env GATEWAY_URL http://gateway:5572
    docker compose up -d gateway
    docker compose stop storage
    # file layout of Storage: <volume>/stub/<tenant>/<bucket>/<path>/<version> = S3 key <tenant>/... in the bucket folder of the gateway
    rclone copy /old/stub "/new/$BUCKET" --transfers 4 --checkers 8 --stats 30s --stats-one-line -v
    rclone check /old/stub "/new/$BUCKET" --one-way --size-only
    set_env STORAGE_BACKEND s3
    set_env STORAGE_S3_BUCKET "$BUCKET"
    set_env STORAGE_S3_ENDPOINT http://gateway:9000
    docker compose up -d api gateway storage
    wait_serving
    sleep 3
    verify
    echo "Storage liest und schreibt jetzt über das Gateway. Das alte Volume $OLD bleibt bis zum Löschen von Hand."
    ;;
  verify)
    verify
    ;;
  rollback)
    require
    kind=$(docker compose exec -T db psql -U postgres -tA -c "select coalesce((select kind from public.storage_target where id), 'local')")
    [ "$kind" = local ] || { echo "Die Dateien liegen nicht auf diesem Server ($kind): erst in der App zurück auf „Dieser Server“ umziehen." >&2; exit 1; }
    docker compose stop storage
    # files uploaded since come back to the volume
    rclone copy "/new/$BUCKET" /old/stub --transfers 4 --stats-one-line -v
    set_env STORAGE_BACKEND file
    set_env STORAGE_S3_BUCKET stub
    set_env STORAGE_S3_ENDPOINT ''
    set_env GATEWAY_URL ''
    docker compose up -d api storage
    docker compose stop gateway
    sleep 5
    verify
    ;;
  *)
    sed -n '2,12p' "$0"
    exit 1
    ;;
esac
