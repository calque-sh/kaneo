#!/bin/sh
# A disposable PostgreSQL and the keys. Run api.sh once after it, which creates
# Kaneo's tables, and then prepare.sh.
set -eu
cd "$(dirname "$0")"
. ./env.sh
umask 077
mkdir -p "$state/serve"
for name in auth-secret postgres-password calque-password; do
  [ -f "$state/$name" ] || openssl rand -hex 24 > "$state/$name"
done
[ -f "$state/grant-key.pem" ] ||
  (cd ../apps/api && node_modules/.bin/calque-grant keygen \
    --key-file "$state/grant-key.pem" --key-id pilot-1) > "$state/grant-key.pub.json"
# Calque shares this container's network, so its port is published here too.
docker run -d --name "$database" -p 127.0.0.1:25491:5432 -p 127.0.0.1:8797:8797 \
  -e POSTGRES_PASSWORD="$(cat "$state/postgres-password")" -e POSTGRES_DB=kaneo \
  postgres:18-alpine -c wal_level=logical
