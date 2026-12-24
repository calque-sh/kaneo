#!/bin/sh
# calque serve on the pilot's database, from the published image. It shares the
# database container's network, where PostgreSQL answers on loopback.
cd "$(dirname "$0")" || exit 1
. ./env.sh
KANEO_CALQUE_DATABASE_URL="postgresql://calque_pilot:$(cat "$state/calque-password")@127.0.0.1:5432/kaneo"
CALQUE_GRANT_VERIFICATION_KEY="$(cat "$state/grant-key.pub.json")"
export KANEO_CALQUE_DATABASE_URL CALQUE_GRANT_VERIFICATION_KEY
exec docker run --rm --network "container:$database" \
  -e KANEO_CALQUE_DATABASE_URL -e CALQUE_GRANT_VERIFICATION_KEY \
  -v "$PWD":/work:ro -v "$state/serve":/state -w /work \
  --user "$(id -u):$(id -g)" "$image" \
  serve --config calque.config.json --state-dir /state \
  --grant-audience kaneo.local \
  --grant-verification-key-env CALQUE_GRANT_VERIFICATION_KEY \
  --allow-origin http://localhost:5173 --port 8797 --bind-address 0.0.0.0 \
  --expected-host 127.0.0.1:8797
